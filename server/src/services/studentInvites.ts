import { getPool, withTransaction } from '../db.js';
import type { LicenseClass } from '../types.js';
import { recordSecurityAuditEvent } from './audit.js';
import {
  encryptSecret,
  generateOpaqueToken,
  hashOpaqueToken,
  INVITE_TOKEN_TTL_DAYS,
} from './crypto.js';
import { describeSmtpError, sendStudentInviteEmail } from './mailer.js';
import { loadUserPreferredLanguage } from './i18n.js';

export interface IssueStudentInviteResult {
  inviteToken: string;
  expiresAt: string;
  emailSent: boolean;
  deliveryStatus: 'not_sent' | 'sent' | 'failed';
  deliveryError: string | null;
}

export async function issueAndMaybeSendStudentInvite(params: {
  instructorId: string;
  studentId: string;
  studentName: string;
  studentEmail: string | null;
  licenseClass: LicenseClass;
  sendEmail: boolean;
  clientIp: string;
}): Promise<IssueStudentInviteResult> {
  const inviteToken = generateOpaqueToken(32);
  const tokenHash = hashOpaqueToken(inviteToken);
  const tokenEncrypted = encryptSecret(inviteToken);
  const expiresAt = new Date(Date.now() + INVITE_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await withTransaction(async (client) => {
    await client.query(
      'DELETE FROM student_invites WHERE student_id = $1 AND used_at IS NULL',
      [params.studentId],
    );
    await client.query(
      `INSERT INTO student_invites (student_id, token_hash, token_encrypted, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [params.studentId, tokenHash, tokenEncrypted, expiresAt.toISOString()],
    );
  });

  await recordSecurityAuditEvent({
    eventType: 'INVITE_CREATED',
    userId: params.instructorId,
    ip: params.clientIp,
    details: { studentId: params.studentId, sendEmail: params.sendEmail },
  });

  const cleanEmail = params.studentEmail?.trim().toLowerCase() || null;
  if (!cleanEmail || !params.sendEmail) {
    await getPool().query(
      `UPDATE users
          SET invite_delivery_status = CASE
                WHEN invite_delivery_status = 'sent' THEN invite_delivery_status
                ELSE 'not_sent'
              END,
              updated_at = NOW()
        WHERE id = $1`,
      [params.studentId],
    );
    return {
      inviteToken,
      expiresAt: expiresAt.toISOString(),
      emailSent: false,
      deliveryStatus: 'not_sent',
      deliveryError: null,
    };
  }

  const instRes = await getPool().query<{ full_name: string }>(
    'SELECT full_name FROM users WHERE id = $1',
    [params.instructorId],
  );
  const instructorName = instRes.rows[0]?.full_name || 'Deine Fahrschule';

  try {
    const studentLang = await loadUserPreferredLanguage(params.studentId);
    await sendStudentInviteEmail({
      to: cleanEmail,
      studentName: params.studentName,
      instructorName,
      licenseClass: params.licenseClass,
      inviteToken,
      expiresInDays: INVITE_TOKEN_TTL_DAYS,
      language: studentLang,
    });
    await getPool().query(
      `UPDATE users
          SET invite_delivery_status = 'sent',
              invite_delivery_error = NULL,
              invite_last_sent_at = NOW(),
              updated_at = NOW()
        WHERE id = $1`,
      [params.studentId],
    );
    return {
      inviteToken,
      expiresAt: expiresAt.toISOString(),
      emailSent: true,
      deliveryStatus: 'sent',
      deliveryError: null,
    };
  } catch (err) {
    const errInfo = describeSmtpError(err);
    const errMsg = `${errInfo.message}`.slice(0, 400);
    await getPool().query(
      `UPDATE users
          SET invite_delivery_status = 'failed',
              invite_delivery_error = $2,
              invite_last_sent_at = NOW(),
              updated_at = NOW()
        WHERE id = $1`,
      [params.studentId, errMsg],
    );
    await recordSecurityAuditEvent({
      eventType: 'STUDENT_INVITE_EMAIL_FAILED',
      userId: params.instructorId,
      email: cleanEmail,
      ip: params.clientIp,
      details: {
        studentId: params.studentId,
        errorCode: errInfo.errorCode,
        error: errMsg,
      },
    });
    return {
      inviteToken,
      expiresAt: expiresAt.toISOString(),
      emailSent: false,
      deliveryStatus: 'failed',
      deliveryError: errMsg,
    };
  }
}
