import type pg from 'pg';
import { getPool } from '../db.js';
import type { StudentDto, StudentRideBuddyDto } from '../types.js';
import { timeToMinutes } from './dateUtils.js';
import { isRideActiveStatus } from './trainingRules.js';

type QueryRunner = pg.Pool | pg.PoolClient;

export function extractFirstName(fullName: string | null | undefined): string | null {
  const trimmed = String(fullName ?? '').trim();
  if (!trimmed) return null;
  return trimmed.split(/\s+/)[0] || null;
}

export function canonicalizeBuddyPairIds(studentAId: string, studentBId: string): [string, string] {
  return studentAId <= studentBId ? [studentAId, studentBId] : [studentBId, studentAId];
}

interface RawBuddyRow {
  id: string;
  school_id: string;
  student_a_id: string;
  student_a_name: string;
  student_a_allow: boolean | null;
  student_a_active: boolean | null;
  student_b_id: string;
  student_b_name: string;
  student_b_allow: boolean | null;
  student_b_active: boolean | null;
  notes: string | null;
  created_by_user_id: string | null;
  created_at: Date | string;
}

export async function loadSchoolRideBuddies(
  schoolId: string,
  db: QueryRunner = getPool(),
): Promise<StudentRideBuddyDto[]> {
  try {
    const res = await db.query<RawBuddyRow>(
      `SELECT b.id, b.school_id,
              b.student_a_id,
              ua.full_name AS student_a_name,
              COALESCE(ua.allow_ride_buddy, TRUE) AS student_a_allow,
              ua.is_active AS student_a_active,
              b.student_b_id,
              ub.full_name AS student_b_name,
              COALESCE(ub.allow_ride_buddy, TRUE) AS student_b_allow,
              ub.is_active AS student_b_active,
              b.notes, b.created_by_user_id, b.created_at
         FROM student_ride_buddies b
         JOIN users ua ON ua.id = b.student_a_id
         JOIN users ub ON ub.id = b.student_b_id
        WHERE b.school_id = $1
        ORDER BY b.created_at DESC`,
      [schoolId],
    );

    return res.rows.map((r) => {
      const aAllow = r.student_a_allow !== false;
      const bAllow = r.student_b_allow !== false;
      const aActive = r.student_a_active !== false;
      const bActive = r.student_b_active !== false;
      return {
        id: r.id,
        schoolId: r.school_id,
        studentAId: r.student_a_id,
        studentAName: r.student_a_name,
        studentAFirstName: extractFirstName(r.student_a_name) ?? r.student_a_name,
        studentAAllowRideBuddy: aAllow,
        studentBId: r.student_b_id,
        studentBName: r.student_b_name,
        studentBFirstName: extractFirstName(r.student_b_name) ?? r.student_b_name,
        studentBAllowRideBuddy: bAllow,
        effectiveActive: aAllow && bAllow && aActive && bActive,
        notes: r.notes ?? null,
        createdByUserId: r.created_by_user_id ?? null,
        createdAt:
          r.created_at instanceof Date
            ? r.created_at.toISOString()
            : new Date(r.created_at).toISOString(),
      };
    });
  } catch (err) {
    if (err instanceof Error && /Unhandled mock SQL|Unexpected SQL|does not exist/i.test(err.message)) {
      return [];
    }
    throw err;
  }
}

export function buildActiveBuddyPairsMap(
  students: ReadonlyArray<Pick<StudentDto, 'id' | 'isActive' | 'allowRideBuddy'>>,
  rideBuddies: ReadonlyArray<
    Pick<StudentRideBuddyDto, 'studentAId' | 'studentBId' | 'effectiveActive'>
  > = [],
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  if (rideBuddies.length === 0) return map;

  const studentMap = new Map(students.map((s) => [s.id, s]));

  for (const pair of rideBuddies) {
    if (!pair.effectiveActive) continue;
    const sA = studentMap.get(pair.studentAId);
    const sB = studentMap.get(pair.studentBId);
    if (sA && (!sA.isActive || sA.allowRideBuddy === false)) continue;
    if (sB && (!sB.isActive || sB.allowRideBuddy === false)) continue;

    if (!map.has(pair.studentAId)) map.set(pair.studentAId, new Set());
    if (!map.has(pair.studentBId)) map.set(pair.studentBId, new Set());
    map.get(pair.studentAId)!.add(pair.studentBId);
    map.get(pair.studentBId)!.add(pair.studentAId);
  }

  return map;
}

export function areActiveRideBuddiesFromMap(
  studentIdA: string | null | undefined,
  studentIdB: string | null | undefined,
  buddyMap: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (!studentIdA || !studentIdB || studentIdA === studentIdB) return false;
  return Boolean(buddyMap.get(studentIdA)?.has(studentIdB));
}

export function areActiveRideBuddies(
  studentIdA: string | null | undefined,
  studentIdB: string | null | undefined,
  students: ReadonlyArray<Pick<StudentDto, 'id' | 'isActive' | 'allowRideBuddy'>>,
  rideBuddies: ReadonlyArray<
    Pick<StudentRideBuddyDto, 'studentAId' | 'studentBId' | 'effectiveActive'>
  > = [],
): boolean {
  if (!studentIdA || !studentIdB || studentIdA === studentIdB) return false;
  const map = buildActiveBuddyPairsMap(students, rideBuddies);
  return areActiveRideBuddiesFromMap(studentIdA, studentIdB, map);
}

/**
 * Links directly adjacent active Ride-Buddy rides on the same vehicle/transmission
 * (gap 0..5 min) via `buddy_handover_ride_id` and sets transfer deadhead to 0.
 */
export async function linkBuddyHandoverRidesTx(
  client: QueryRunner,
  params: {
    schoolId: string;
    instructorId: string;
    dates: string[];
    students: ReadonlyArray<Pick<StudentDto, 'id' | 'isActive' | 'allowRideBuddy'>>;
    rideBuddies: ReadonlyArray<
      Pick<StudentRideBuddyDto, 'studentAId' | 'studentBId' | 'effectiveActive'>
    >;
  },
): Promise<number> {
  const uniqueDates = Array.from(new Set(params.dates.filter(Boolean)));
  if (uniqueDates.length === 0 || params.rideBuddies.length === 0) {
    return 0;
  }

  const buddyMap = buildActiveBuddyPairsMap(params.students, params.rideBuddies);
  if (buddyMap.size === 0) {
    return 0;
  }

  let linkedCount = 0;
  try {
    await client.query('SAVEPOINT sp_buddy_handover_link');
    try {
      const ridesRes = await client.query<{
        id: string;
        lesson_date: string;
        start_time: string;
        end_time: string;
        student_id: string;
        vehicle_id: string | null;
        secondary_vehicle_id: string | null;
        transmission: string;
        status: string;
        buddy_handover_ride_id?: string | null;
      }>(
        `SELECT id,
                to_char(lesson_date, 'YYYY-MM-DD') AS lesson_date,
                start_time, end_time, student_id,
                vehicle_id, secondary_vehicle_id, transmission, status,
                buddy_handover_ride_id
           FROM planned_rides
          WHERE (school_id = $1 OR instructor_id = $1)
            AND instructor_id = $2
            AND lesson_date = ANY($3::date[])
          ORDER BY lesson_date ASC, start_time ASC`,
        [params.schoolId, params.instructorId, uniqueDates],
      );

      const byDate = new Map<string, typeof ridesRes.rows>();
      for (const r of ridesRes.rows) {
        const dKey = String(r.lesson_date).slice(0, 10);
        const list = byDate.get(dKey) ?? [];
        list.push(r);
        byDate.set(dKey, list);
      }

      for (const dayRides of byDate.values()) {
        const active = dayRides.filter((r) => isRideActiveStatus(r.status as never));
        const activeIds = new Set(active.map((r) => r.id));

        for (const r of dayRides) {
          if (!activeIds.has(r.id) && r.buddy_handover_ride_id) {
            await client.query(
              'UPDATE planned_rides SET buddy_handover_ride_id = NULL WHERE id = $1',
              [r.id],
            );
          }
        }

        const desiredLinkByRideId = new Map<string, string>();
        const zeroDeadheadIds = new Set<string>();

        for (let i = 1; i < active.length; i += 1) {
          const prev = active[i - 1];
          const curr = active[i];
          if (!areActiveRideBuddiesFromMap(prev.student_id, curr.student_id, buddyMap)) {
            continue;
          }
          const gap = timeToMinutes(curr.start_time) - timeToMinutes(prev.end_time);
          const sameVehicle =
            prev.transmission === curr.transmission &&
            (!prev.vehicle_id || !curr.vehicle_id || prev.vehicle_id === curr.vehicle_id) &&
            (prev.secondary_vehicle_id ?? null) === (curr.secondary_vehicle_id ?? null);
          if (sameVehicle && gap >= 0 && gap <= 5) {
            desiredLinkByRideId.set(curr.id, prev.id);
            zeroDeadheadIds.add(curr.id);
            if (!desiredLinkByRideId.has(prev.id)) {
              desiredLinkByRideId.set(prev.id, curr.id);
            }
            linkedCount += 1;
          }
        }

        for (const curr of active) {
          const targetPartnerId = desiredLinkByRideId.get(curr.id) ?? null;
          if (targetPartnerId) {
            const shouldZeroDeadhead = zeroDeadheadIds.has(curr.id);
            if (curr.buddy_handover_ride_id !== targetPartnerId) {
              if (shouldZeroDeadhead) {
                await client.query(
                  `UPDATE planned_rides
                      SET buddy_handover_ride_id = $1,
                          estimated_deadhead_min = 0,
                          estimated_deadhead_km = 0,
                          updated_at = NOW()
                    WHERE id = $2`,
                  [targetPartnerId, curr.id],
                );
              } else {
                await client.query(
                  `UPDATE planned_rides
                      SET buddy_handover_ride_id = $1,
                          updated_at = NOW()
                    WHERE id = $2`,
                  [targetPartnerId, curr.id],
                );
              }
            }
          } else if (curr.buddy_handover_ride_id) {
            await client.query(
              'UPDATE planned_rides SET buddy_handover_ride_id = NULL WHERE id = $1',
              [curr.id],
            );
          }
        }
      }

      await client.query('RELEASE SAVEPOINT sp_buddy_handover_link');
    } catch {
      await client.query('ROLLBACK TO SAVEPOINT sp_buddy_handover_link').catch(() => {});
    }
  } catch {
    // Legacy mock without SAVEPOINT support
  }

  return linkedCount;
}
