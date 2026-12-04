import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getPool, withTransaction } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { parseSingleLineAddress } from '../services/distance.js';
import { geocodeAddressServer } from '../services/routing.js';
import { resolveSchoolActionContext } from '../services/schoolContext.js';
import {
  GEOCODING_FAILED_WARNING,
  loadSchoolSpecialLocations,
  loadStudentSavedLocations,
} from '../services/studentLocations.js';
import { loadInstructorStudents, loadInstructorWorkRules } from '../services/workspace.js';

const studentLocationCategoryEnum = z.enum([
  'home',
  'school',
  'work',
  'transit_hub',
  'custom',
]);

const specialLocationCategoryEnum = z.enum([
  'meeting_point',
  'transit_hub',
  'exam_center',
  'practice_area',
  'custom',
]);

const savedLocationPayloadSchema = z
  .object({
    label: z.string().trim().min(1, 'Bitte eine Bezeichnung angeben.').max(120),
    locationCategory: studentLocationCategoryEnum.default('custom'),
    address: z.string().max(300).optional(),
    street: z.string().max(200).default(''),
    postalCode: z.string().max(20).default(''),
    city: z.string().max(120).default(''),
    latitude: z.number().finite().nullable().optional(),
    longitude: z.number().finite().nullable().optional(),
  })
  .refine(
    (d) => Boolean(d.address?.trim() || d.street.trim() || d.postalCode.trim() || d.city.trim()),
    { message: 'Bitte eine gültige Adresse angeben.' },
  );

const specialLocationPayloadSchema = z
  .object({
    label: z.string().trim().min(1, 'Bitte eine Bezeichnung angeben.').max(120),
    locationCategory: specialLocationCategoryEnum.default('meeting_point'),
    address: z.string().max(300).optional(),
    street: z.string().max(200).default(''),
    postalCode: z.string().max(20).default(''),
    city: z.string().max(120).default(''),
    latitude: z.number().finite().nullable().optional(),
    longitude: z.number().finite().nullable().optional(),
    notes: z.string().trim().max(400).nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .refine(
    (d) => Boolean(d.address?.trim() || d.street.trim() || d.postalCode.trim() || d.city.trim()),
    { message: 'Bitte eine gültige Adresse angeben.' },
  );

function normalizeAddressFields(raw: {
  address?: string;
  street: string;
  postalCode: string;
  city: string;
}): { street: string; postalCode: string; city: string } {
  if (raw.address?.trim()) {
    return parseSingleLineAddress(raw.address);
  }
  if (!raw.postalCode.trim() && !raw.city.trim() && raw.street.trim()) {
    return parseSingleLineAddress(raw.street);
  }
  return {
    street: raw.street.trim(),
    postalCode: raw.postalCode.trim(),
    city: raw.city.trim(),
  };
}

async function resolveSavedOrSpecialCoords(params: {
  instructorId: string | null | undefined;
  schoolId?: string | null;
  addr: { street: string; postalCode: string; city: string };
  incomingLat: number | null | undefined;
  incomingLng: number | null | undefined;
  existing?: {
    street: string;
    postal_code: string;
    city: string;
    latitude: number | null;
    longitude: number | null;
  };
}): Promise<{ lat: number | null; lng: number | null; failedGeocoding: boolean }> {
  const { addr, incomingLat, incomingLng, existing } = params;
  const addressChanged = Boolean(
    existing &&
      ((existing.street ?? '').trim() !== addr.street ||
        (existing.postal_code ?? '').trim() !== addr.postalCode ||
        (existing.city ?? '').trim() !== addr.city),
  );
  const coordsUnchanged = Boolean(
    existing &&
      (incomingLat ?? null) === (existing.latitude ?? null) &&
      (incomingLng ?? null) === (existing.longitude ?? null),
  );

  const hasAddress = Boolean(addr.street || addr.postalCode || addr.city);
  const needsLookup =
    incomingLat == null || incomingLng == null || (addressChanged && coordsUnchanged);

  if (!needsLookup || !hasAddress) {
    return {
      lat: incomingLat ?? null,
      lng: incomingLng ?? null,
      failedGeocoding: false,
    };
  }

  let geocodingMode: 'address' | 'postal_only' = 'address';
  const lookupId = params.instructorId || params.schoolId;
  if (lookupId) {
    try {
      const rules = await loadInstructorWorkRules(lookupId);
      geocodingMode = rules.routingSettings.geocodingMode;
    } catch {
      geocodingMode = 'address';
    }
  }

  const coords = await geocodeAddressServer(addr, geocodingMode);
  if (coords) {
    return { lat: coords.lat, lng: coords.lng, failedGeocoding: false };
  }
  return { lat: null, lng: null, failedGeocoding: true };
}

export async function registerLocationRoutes(app: FastifyInstance): Promise<void> {
  const studentGuard = requireRole('student');
  const staffGuard = requireRole('school_admin', 'instructor', 'dispatcher');

  // ── 1. Gespeicherte Orte des Fahrschülers (Schüler-Portal) ──
  app.get('/api/student/locations', { preHandler: studentGuard }, async (request) => {
    const locations = await loadStudentSavedLocations(request.authUser!.id);
    return { locations };
  });

  app.post('/api/student/locations', { preHandler: studentGuard }, async (request, reply) => {
    const parsed = savedLocationPayloadSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Ortsdaten.',
      });
    }
    const studentId = request.authUser!.id;
    const d = parsed.data;
    const addr = normalizeAddressFields(d);
    const geo = await resolveSavedOrSpecialCoords({
      instructorId: request.authUser!.instructorId,
      schoolId: request.authUser!.schoolId,
      addr,
      incomingLat: d.latitude,
      incomingLng: d.longitude,
    });

    const ins = await getPool().query<{ id: string }>(
      `INSERT INTO student_saved_locations (
         student_id, label, location_category, street, postal_code, city,
         latitude, longitude, is_default_home
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE)
       RETURNING id`,
      [
        studentId,
        d.label.trim(),
        d.locationCategory,
        addr.street,
        addr.postalCode,
        addr.city,
        geo.lat,
        geo.lng,
      ],
    );

    const locations = await loadStudentSavedLocations(studentId);
    const created = locations.find((l) => l.id === ins.rows[0]?.id) ?? null;
    return reply.code(201).send({
      location: created,
      locations,
      geocodingWarning: geo.failedGeocoding ? GEOCODING_FAILED_WARNING : null,
    });
  });

  app.put('/api/student/locations/:id', { preHandler: studentGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = savedLocationPayloadSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({
        error: parsed.success ? 'Ungültige Orts-ID.' : parsed.error.issues[0]?.message || 'Ungültige Ortsdaten.',
      });
    }
    const studentId = request.authUser!.id;
    const curRes = await getPool().query<{
      id: string;
      street: string;
      postal_code: string;
      city: string;
      latitude: number | null;
      longitude: number | null;
      is_default_home: boolean;
    }>(
      `SELECT id, street, postal_code, city, latitude, longitude, is_default_home
         FROM student_saved_locations
        WHERE id = $1 AND student_id = $2`,
      [id, studentId],
    );
    const cur = curRes.rows[0];
    if (!cur) {
      return reply.code(404).send({ error: 'Gespeicherter Ort nicht gefunden.' });
    }

    const d = parsed.data;
    const addr = normalizeAddressFields(d);
    const geo = await resolveSavedOrSpecialCoords({
      instructorId: request.authUser!.instructorId,
      schoolId: request.authUser!.schoolId,
      addr,
      incomingLat: d.latitude,
      incomingLng: d.longitude,
      existing: cur,
    });

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE student_saved_locations
            SET label = $1,
                location_category = $2,
                street = $3,
                postal_code = $4,
                city = $5,
                latitude = $6,
                longitude = $7,
                updated_at = NOW()
          WHERE id = $8 AND student_id = $9`,
        [
          d.label.trim(),
          cur.is_default_home ? 'home' : d.locationCategory,
          addr.street,
          addr.postalCode,
          addr.city,
          geo.lat,
          geo.lng,
          id,
          studentId,
        ],
      );

      if (cur.is_default_home) {
        await client.query(
          `UPDATE users
              SET home_street = $1,
                  home_postal_code = $2,
                  home_city = $3,
                  home_lat = $4,
                  home_lng = $5,
                  updated_at = NOW()
            WHERE id = $6 AND role = 'student'`,
          [addr.street, addr.postalCode, addr.city, geo.lat, geo.lng, studentId],
        );
      }
    });

    const locations = await loadStudentSavedLocations(studentId);
    const updated = locations.find((l) => l.id === id) ?? null;
    return reply.send({
      location: updated,
      locations,
      geocodingWarning: geo.failedGeocoding ? GEOCODING_FAILED_WARNING : null,
    });
  });

  app.delete('/api/student/locations/:id', { preHandler: studentGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Orts-ID.' });
    }
    const studentId = request.authUser!.id;
    const curRes = await getPool().query<{ id: string; is_default_home: boolean }>(
      'SELECT id, is_default_home FROM student_saved_locations WHERE id = $1 AND student_id = $2',
      [id, studentId],
    );
    const cur = curRes.rows[0];
    if (!cur) {
      return reply.code(404).send({ error: 'Gespeicherter Ort nicht gefunden.' });
    }
    if (cur.is_default_home) {
      return reply.code(400).send({ error: 'Der primäre Wohnort kann nicht gelöscht werden.' });
    }

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE student_availabilities
            SET pickup_location_type = CASE
                  WHEN pickup_location_type = 'student_location' AND pickup_location_id = $1 THEN 'student_location'
                  ELSE pickup_location_type
                END,
                pickup_location_id = CASE
                  WHEN pickup_location_type = 'student_location' AND pickup_location_id = $1 THEN NULL
                  ELSE pickup_location_id
                END,
                dropoff_location_type = CASE
                  WHEN dropoff_location_type = 'student_location' AND dropoff_location_id = $1 THEN 'same_as_pickup'
                  ELSE dropoff_location_type
                END,
                dropoff_location_id = CASE
                  WHEN dropoff_location_type = 'student_location' AND dropoff_location_id = $1 THEN NULL
                  ELSE dropoff_location_id
                END
          WHERE student_id = $2`,
        [id, studentId],
      );
      await client.query(
        'DELETE FROM student_saved_locations WHERE id = $1 AND student_id = $2',
        [id, studentId],
      );
    });

    const locations = await loadStudentSavedLocations(studentId);
    return reply.send({ locations });
  });

  // ── 2. Gespeicherte Orte eines Schülers (Fahrlehrer / Zuteiler / Schulleitung) ──
  app.get(
    '/api/instructor/students/:studentId/locations',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { studentId } = request.params as { studentId: string };
      if (!z.string().uuid().safeParse(studentId).success) {
        return reply.code(400).send({ error: 'Ungültige Schüler-ID.' });
      }
      const check = await getPool().query<{ id: string }>(
        `SELECT id FROM users
          WHERE id = $1 AND role = 'student' AND (school_id = $2 OR instructor_id = $2)`,
        [studentId, ctx.schoolId],
      );
      if ((check.rowCount ?? 0) === 0) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }
      const locations = await loadStudentSavedLocations(studentId);
      return reply.send({ locations });
    },
  );

  app.post(
    '/api/instructor/students/:studentId/locations',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { studentId } = request.params as { studentId: string };
      const parsed = savedLocationPayloadSchema.safeParse(request.body);
      if (!z.string().uuid().safeParse(studentId).success || !parsed.success) {
        return reply.code(400).send({
          error: parsed.success ? 'Ungültige Schüler-ID.' : parsed.error.issues[0]?.message || 'Ungültige Ortsdaten.',
        });
      }
      const check = await getPool().query<{ id: string }>(
        `SELECT id FROM users
          WHERE id = $1 AND role = 'student' AND (school_id = $2 OR instructor_id = $2)`,
        [studentId, ctx.schoolId],
      );
      if ((check.rowCount ?? 0) === 0) {
        return reply.code(404).send({ error: 'Fahrschüler nicht gefunden.' });
      }

      const d = parsed.data;
      const addr = normalizeAddressFields(d);
      const geo = await resolveSavedOrSpecialCoords({
        instructorId: ctx.targetInstructorId,
        schoolId: ctx.schoolId,
        addr,
        incomingLat: d.latitude,
        incomingLng: d.longitude,
      });

      const ins = await getPool().query<{ id: string }>(
        `INSERT INTO student_saved_locations (
           student_id, label, location_category, street, postal_code, city,
           latitude, longitude, is_default_home
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE)
         RETURNING id`,
        [
          studentId,
          d.label.trim(),
          d.locationCategory,
          addr.street,
          addr.postalCode,
          addr.city,
          geo.lat,
          geo.lng,
        ],
      );

      const [locations, students] = await Promise.all([
        loadStudentSavedLocations(studentId),
        loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
          targetInstructorId: ctx.targetInstructorId,
        }),
      ]);
      const created = locations.find((l) => l.id === ins.rows[0]?.id) ?? null;
      return reply.code(201).send({
        location: created,
        locations,
        students,
        geocodingWarning: geo.failedGeocoding ? GEOCODING_FAILED_WARNING : null,
      });
    },
  );

  app.put(
    '/api/instructor/students/:studentId/locations/:locationId',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { studentId, locationId } = request.params as {
        studentId: string;
        locationId: string;
      };
      const parsed = savedLocationPayloadSchema.safeParse(request.body);
      if (
        !z.string().uuid().safeParse(studentId).success ||
        !z.string().uuid().safeParse(locationId).success ||
        !parsed.success
      ) {
        return reply.code(400).send({
          error: parsed.success ? 'Ungültige ID.' : parsed.error.issues[0]?.message || 'Ungültige Ortsdaten.',
        });
      }

      const curRes = await getPool().query<{
        id: string;
        street: string;
        postal_code: string;
        city: string;
        latitude: number | null;
        longitude: number | null;
        is_default_home: boolean;
      }>(
        `SELECT ssl.id, ssl.street, ssl.postal_code, ssl.city, ssl.latitude, ssl.longitude, ssl.is_default_home
           FROM student_saved_locations ssl
           JOIN users u ON u.id = ssl.student_id
          WHERE ssl.id = $1
            AND ssl.student_id = $2
            AND u.role = 'student'
            AND (u.school_id = $3 OR u.instructor_id = $3)`,
        [locationId, studentId, ctx.schoolId],
      );
      const cur = curRes.rows[0];
      if (!cur) {
        return reply.code(404).send({ error: 'Gespeicherter Ort nicht gefunden.' });
      }

      const d = parsed.data;
      const addr = normalizeAddressFields(d);
      const geo = await resolveSavedOrSpecialCoords({
        instructorId: ctx.targetInstructorId,
        schoolId: ctx.schoolId,
        addr,
        incomingLat: d.latitude,
        incomingLng: d.longitude,
        existing: cur,
      });

      await withTransaction(async (client) => {
        await client.query(
          `UPDATE student_saved_locations
              SET label = $1,
                  location_category = $2,
                  street = $3,
                  postal_code = $4,
                  city = $5,
                  latitude = $6,
                  longitude = $7,
                  updated_at = NOW()
            WHERE id = $8 AND student_id = $9`,
          [
            d.label.trim(),
            cur.is_default_home ? 'home' : d.locationCategory,
            addr.street,
            addr.postalCode,
            addr.city,
            geo.lat,
            geo.lng,
            locationId,
            studentId,
          ],
        );

        if (cur.is_default_home) {
          await client.query(
            `UPDATE users
                SET home_street = $1,
                    home_postal_code = $2,
                    home_city = $3,
                    home_lat = $4,
                    home_lng = $5,
                    updated_at = NOW()
              WHERE id = $6 AND role = 'student'`,
            [addr.street, addr.postalCode, addr.city, geo.lat, geo.lng, studentId],
          );
        }
      });

      const [locations, students] = await Promise.all([
        loadStudentSavedLocations(studentId),
        loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
          targetInstructorId: ctx.targetInstructorId,
        }),
      ]);
      const updated = locations.find((l) => l.id === locationId) ?? null;
      return reply.send({
        location: updated,
        locations,
        students,
        geocodingWarning: geo.failedGeocoding ? GEOCODING_FAILED_WARNING : null,
      });
    },
  );

  app.delete(
    '/api/instructor/students/:studentId/locations/:locationId',
    { preHandler: staffGuard },
    async (request, reply) => {
      const ctx = await resolveSchoolActionContext(request, reply);
      if (!ctx) return;
      const { studentId, locationId } = request.params as {
        studentId: string;
        locationId: string;
      };
      if (
        !z.string().uuid().safeParse(studentId).success ||
        !z.string().uuid().safeParse(locationId).success
      ) {
        return reply.code(400).send({ error: 'Ungültige ID.' });
      }

      const curRes = await getPool().query<{ id: string; is_default_home: boolean }>(
        `SELECT ssl.id, ssl.is_default_home
           FROM student_saved_locations ssl
           JOIN users u ON u.id = ssl.student_id
          WHERE ssl.id = $1
            AND ssl.student_id = $2
            AND u.role = 'student'
            AND (u.school_id = $3 OR u.instructor_id = $3)`,
        [locationId, studentId, ctx.schoolId],
      );
      const cur = curRes.rows[0];
      if (!cur) {
        return reply.code(404).send({ error: 'Gespeicherter Ort nicht gefunden.' });
      }
      if (cur.is_default_home) {
        return reply.code(400).send({ error: 'Der primäre Wohnort kann nicht gelöscht werden.' });
      }

      await withTransaction(async (client) => {
        await client.query(
          `UPDATE student_availabilities
              SET pickup_location_id = CASE
                    WHEN pickup_location_type = 'student_location' AND pickup_location_id = $1 THEN NULL
                    ELSE pickup_location_id
                  END,
                  dropoff_location_type = CASE
                    WHEN dropoff_location_type = 'student_location' AND dropoff_location_id = $1 THEN 'same_as_pickup'
                    ELSE dropoff_location_type
                  END,
                  dropoff_location_id = CASE
                    WHEN dropoff_location_type = 'student_location' AND dropoff_location_id = $1 THEN NULL
                    ELSE dropoff_location_id
                  END
            WHERE student_id = $2`,
          [locationId, studentId],
        );
        await client.query(
          'DELETE FROM student_saved_locations WHERE id = $1 AND student_id = $2',
          [locationId, studentId],
        );
      });

      const [locations, students] = await Promise.all([
        loadStudentSavedLocations(studentId),
        loadInstructorStudents(ctx.schoolId, undefined, undefined, undefined, {
          targetInstructorId: ctx.targetInstructorId,
        }),
      ]);
      return reply.send({ locations, students });
    },
  );

  // ── 3. Fahrschulweite Sonder-Treffpunkte (special_locations) ──
  app.get('/api/instructor/special-locations', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const specialLocations = await loadSchoolSpecialLocations(ctx.schoolId);
    return reply.send({ specialLocations });
  });

  app.post('/api/instructor/special-locations', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const parsed = specialLocationPayloadSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues[0]?.message || 'Ungültige Sonderort-Daten.',
      });
    }
    const d = parsed.data;
    const addr = normalizeAddressFields(d);
    const geo = await resolveSavedOrSpecialCoords({
      instructorId: ctx.targetInstructorId,
      schoolId: ctx.schoolId,
      addr,
      incomingLat: d.latitude,
      incomingLng: d.longitude,
    });

    const ins = await getPool().query<{ id: string }>(
      `INSERT INTO special_locations (
         school_id, created_by_user_id, label, location_category,
         street, postal_code, city, latitude, longitude, notes, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        ctx.schoolId,
        ctx.authUser.id,
        d.label.trim(),
        d.locationCategory,
        addr.street,
        addr.postalCode,
        addr.city,
        geo.lat,
        geo.lng,
        d.notes?.trim() || null,
        d.isActive,
      ],
    );

    const specialLocations = await loadSchoolSpecialLocations(ctx.schoolId);
    const created = specialLocations.find((s) => s.id === ins.rows[0]?.id) ?? null;
    return reply.code(201).send({
      specialLocation: created,
      specialLocations,
      geocodingWarning: geo.failedGeocoding ? GEOCODING_FAILED_WARNING : null,
    });
  });

  app.put('/api/instructor/special-locations/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const { id } = request.params as { id: string };
    const parsed = specialLocationPayloadSchema.safeParse(request.body);
    if (!z.string().uuid().safeParse(id).success || !parsed.success) {
      return reply.code(400).send({
        error: parsed.success ? 'Ungültige Sonderort-ID.' : parsed.error.issues[0]?.message || 'Ungültige Sonderort-Daten.',
      });
    }

    const curRes = await getPool().query<{
      id: string;
      street: string;
      postal_code: string;
      city: string;
      latitude: number | null;
      longitude: number | null;
    }>(
      `SELECT id, street, postal_code, city, latitude, longitude
         FROM special_locations
        WHERE id = $1 AND school_id = $2`,
      [id, ctx.schoolId],
    );
    const cur = curRes.rows[0];
    if (!cur) {
      return reply.code(404).send({ error: 'Sonderort nicht gefunden.' });
    }

    const d = parsed.data;
    const addr = normalizeAddressFields(d);
    const geo = await resolveSavedOrSpecialCoords({
      instructorId: ctx.targetInstructorId,
      schoolId: ctx.schoolId,
      addr,
      incomingLat: d.latitude,
      incomingLng: d.longitude,
      existing: cur,
    });

    await getPool().query(
      `UPDATE special_locations
          SET label = $1,
              location_category = $2,
              street = $3,
              postal_code = $4,
              city = $5,
              latitude = $6,
              longitude = $7,
              notes = $8,
              is_active = $9,
              updated_at = NOW()
        WHERE id = $10 AND school_id = $11`,
      [
        d.label.trim(),
        d.locationCategory,
        addr.street,
        addr.postalCode,
        addr.city,
        geo.lat,
        geo.lng,
        d.notes?.trim() || null,
        d.isActive,
        id,
        ctx.schoolId,
      ],
    );

    const specialLocations = await loadSchoolSpecialLocations(ctx.schoolId);
    const updated = specialLocations.find((s) => s.id === id) ?? null;
    return reply.send({
      specialLocation: updated,
      specialLocations,
      geocodingWarning: geo.failedGeocoding ? GEOCODING_FAILED_WARNING : null,
    });
  });

  app.delete('/api/instructor/special-locations/:id', { preHandler: staffGuard }, async (request, reply) => {
    const ctx = await resolveSchoolActionContext(request, reply);
    if (!ctx) return;
    const { id } = request.params as { id: string };
    if (!z.string().uuid().safeParse(id).success) {
      return reply.code(400).send({ error: 'Ungültige Sonderort-ID.' });
    }

    const exists = await getPool().query<{ id: string }>(
      'SELECT id FROM special_locations WHERE id = $1 AND school_id = $2',
      [id, ctx.schoolId],
    );
    if ((exists.rowCount ?? 0) === 0) {
      return reply.code(404).send({ error: 'Sonderort nicht gefunden.' });
    }

    await withTransaction(async (client) => {
      await client.query(
        `UPDATE student_availabilities sa
            SET pickup_location_type = CASE
                  WHEN sa.pickup_location_type = 'special_location' AND sa.pickup_location_id = $1 THEN 'student_location'
                  ELSE sa.pickup_location_type
                END,
                pickup_location_id = CASE
                  WHEN sa.pickup_location_type = 'special_location' AND sa.pickup_location_id = $1 THEN NULL
                  ELSE sa.pickup_location_id
                END,
                dropoff_location_type = CASE
                  WHEN sa.dropoff_location_type = 'special_location' AND sa.dropoff_location_id = $1 THEN 'same_as_pickup'
                  ELSE sa.dropoff_location_type
                END,
                dropoff_location_id = CASE
                  WHEN sa.dropoff_location_type = 'special_location' AND sa.dropoff_location_id = $1 THEN NULL
                  ELSE sa.dropoff_location_id
                END
           FROM users u
          WHERE u.id = sa.student_id
            AND u.school_id = $2`,
        [id, ctx.schoolId],
      );
      await client.query('DELETE FROM special_locations WHERE id = $1 AND school_id = $2', [
        id,
        ctx.schoolId,
      ]);
    });

    const specialLocations = await loadSchoolSpecialLocations(ctx.schoolId);
    return reply.send({ specialLocations });
  });
}
