import type { FastifyReply, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { getPool } from '../db.js';
import type { AuthUser } from '../types.js';
import {
  isDispatcherRole,
  isInstructorCapableRole,
  isSchoolAdminRole,
  isSchoolStaffRole,
} from './roles.js';

export interface ResolvedSchoolActionContext {
  authUser: AuthUser;
  schoolId: string;
  targetInstructorId: string | null;
  canSwitchInstructor: boolean;
  canManageSchool: boolean;
}

function extractRawTargetInstructorId(request: FastifyRequest): string | null {
  const headerVal = request.headers['x-target-instructor-id'];
  if (typeof headerVal === 'string' && headerVal.trim()) {
    return headerVal.trim();
  }
  if (Array.isArray(headerVal) && typeof headerVal[0] === 'string' && headerVal[0].trim()) {
    return headerVal[0].trim();
  }

  const query = request.query as Record<string, unknown> | undefined;
  if (query) {
    const qVal = query.instructorId ?? query.targetInstructorId ?? query.target_instructor_id;
    if (typeof qVal === 'string' && qVal.trim()) {
      return qVal.trim();
    }
  }

  const body = request.body as Record<string, unknown> | undefined;
  if (body && typeof body === 'object') {
    const bVal = body.targetInstructorId ?? body.target_instructor_id;
    if (typeof bVal === 'string' && bVal.trim()) {
      return bVal.trim();
    }
  }

  return null;
}

/**
 * Resolves the active `schoolId` and `targetInstructorId` for authenticated school staff
 * (`school_admin`, `instructor`, `dispatcher`), enforcing tenant isolation and role switching rules.
 */
export async function resolveSchoolActionContext(
  request: FastifyRequest,
  reply: FastifyReply,
  options?: {
    requireTargetInstructor?: boolean;
    db?: pg.Pool | pg.PoolClient;
  },
): Promise<ResolvedSchoolActionContext | null> {
  const authUser = request.authUser;
  if (!authUser || !isSchoolStaffRole(authUser.role)) {
    await reply.code(403).send({ error: 'Keine Berechtigung für diesen Bereich.' });
    return null;
  }

  const db = options?.db ?? getPool();
  const canManageSchool = isSchoolAdminRole(authUser.role);
  const canSwitchInstructor =
    isSchoolAdminRole(authUser.role) || isDispatcherRole(authUser.role);
  const rawTarget = extractRawTargetInstructorId(request);

  // Backward-compatible fallback for minimal unit-test mocks without driving_schools rows
  const effectiveSchoolId =
    authUser.schoolId ?? (isInstructorCapableRole(authUser.role) ? authUser.id : null);

  if (!effectiveSchoolId) {
    await reply.code(403).send({ error: 'Benutzer ist keiner Fahrschule zugeordnet.' });
    return null;
  }

  if (rawTarget && !z.string().uuid().safeParse(rawTarget).success) {
    await reply.code(400).send({ error: 'Ungültige Ziel-Fahrlehrer-ID.' });
    return null;
  }

  // Regular instructor: strictly locked to own instructor context
  if (!canSwitchInstructor) {
    if (rawTarget && rawTarget !== authUser.id) {
      await reply.code(403).send({
        error: 'Als Fahrlehrer können Sie nur Ihren eigenen Arbeitsbereich verwalten.',
      });
      return null;
    }
    return {
      authUser,
      schoolId: effectiveSchoolId,
      targetInstructorId: authUser.id,
      canSwitchInstructor: false,
      canManageSchool: false,
    };
  }

  // school_admin or dispatcher: resolve explicit or default target instructor within SAME school_id
  let targetInstructorId: string | null = null;

  if (rawTarget) {
    if (rawTarget === authUser.id && isInstructorCapableRole(authUser.role)) {
      targetInstructorId = authUser.id;
    } else {
      const targetRes = await db.query<{
        id: string;
        school_id: string | null;
        role: string;
        is_active: boolean;
      }>(
        'SELECT id, school_id, role, is_active FROM users WHERE id = $1',
        [rawTarget],
      );
      const targetRow = targetRes.rows[0];
      if (!targetRow || targetRow.school_id !== authUser.schoolId) {
        await reply.code(403).send({
          error: 'Zugriff verweigert: Ziel-Fahrlehrer gehört nicht zu Ihrer Fahrschule.',
        });
        return null;
      }
      if (!isInstructorCapableRole(targetRow.role)) {
        await reply.code(400).send({
          error: 'Der ausgewählte Benutzer ist kein Fahrlehrer (z. B. reiner Zuteiler).',
        });
        return null;
      }
      if (!targetRow.is_active) {
        await reply.code(400).send({
          error: 'Der ausgewählte Fahrlehrer ist deaktiviert.',
        });
        return null;
      }
      targetInstructorId = targetRow.id;
    }
  } else if (isInstructorCapableRole(authUser.role)) {
    targetInstructorId = authUser.id;
  } else {
    // Dispatcher without explicit selection: default to first active instructor in own school
    const firstRes = await db.query<{ id: string }>(
      `SELECT id
         FROM users
        WHERE school_id = $1
          AND role IN ('school_admin', 'instructor')
          AND is_active = TRUE
        ORDER BY CASE WHEN role = 'school_admin' THEN 0 ELSE 1 END, full_name ASC
        LIMIT 1`,
      [effectiveSchoolId],
    );
    targetInstructorId = firstRes.rows[0]?.id ?? null;
  }

  if (options?.requireTargetInstructor !== false && !targetInstructorId) {
    await reply.code(400).send({
      error: 'Kein aktiver Fahrlehrer in dieser Fahrschule vorhanden oder ausgewählt.',
    });
    return null;
  }

  return {
    authUser,
    schoolId: effectiveSchoolId,
    targetInstructorId,
    canSwitchInstructor: true,
    canManageSchool,
  };
}
