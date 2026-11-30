import { createTransport } from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import {
  type EffectiveSmtpConfig,
  getEffectiveSmtpConfig,
  type UpdateSmtpSettingsInput,
} from './smtpSettings.js';

export interface OutgoingEmailPayload {
  to: string;
  subject: string;
  text: string;
  html: string;
  kind: 'verification' | 'duplicate_notice' | 'admin_test';
  meta?: {
    verificationToken?: string;
    verificationCode?: string;
    verificationUrl?: string;
  };
}

export type TestMailSender = (
  payload: OutgoingEmailPayload,
  config: EffectiveSmtpConfig,
) => Promise<void> | void;

let testMailSender: TestMailSender | null = null;

export function setMailSenderForTest(fn: TestMailSender | null): void {
  testMailSender = fn;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getFrontendOrigin(): string {
  return (
    process.env.FRONTEND_URL?.trim() ||
    'https://instructorroutepilot.vs-net.uk'
  ).replace(/\/+$/, '');
}

export function buildEmailVerificationUrl(rawToken: string): string {
  return `${getFrontendOrigin()}/#/verify-email?token=${encodeURIComponent(rawToken)}`;
}

export function formatSmtpError(err: unknown): {
  errorCode: string;
  message: string;
} {
  const errObj = err as {
    code?: string;
    responseCode?: number;
    message?: string;
  };
  const code = String(errObj?.code || '').toUpperCase();
  const responseCode = Number(errObj?.responseCode || 0);
  const rawMsg =
    err instanceof Error ? err.message : String(err || 'Unbekannter SMTP-Fehler');
  const lower = rawMsg.toLowerCase();

  if (
    code === 'EAUTH' ||
    responseCode === 535 ||
    responseCode === 534 ||
    lower.includes('auth') ||
    lower.includes('invalid login') ||
    lower.includes('authentication failed')
  ) {
    return {
      errorCode: 'SMTP_AUTH_FAILED',
      message:
        'SMTP-Authentifizierung fehlgeschlagen: Benutzername oder Passwort wird vom Mailserver abgelehnt.',
    };
  }

  if (
    code === 'ETIMEDOUT' ||
    code === 'ESOCKETTIMEDOUT' ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    return {
      errorCode: 'SMTP_TIMEOUT',
      message:
        'Zeitüberschreitung beim Verbinden zum SMTP-Server: Bitte Host, Port und Firewall/TLS-Modus (587 STARTTLS vs. 465 SSL/TLS) prüfen.',
    };
  }

  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EHOSTUNREACH' ||
    code === 'ECONNRESET'
  ) {
    return {
      errorCode: 'SMTP_CONNECTION_FAILED',
      message: `Verbindung zum SMTP-Server nicht möglich (${code}): Hostnamen und Port prüfen.`,
    };
  }

  if (
    code.includes('CERT') ||
    code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
    code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
    lower.includes('certificate') ||
    lower.includes('tls') ||
    lower.includes('ssl')
  ) {
    return {
      errorCode: 'SMTP_TLS_ERROR',
      message: `TLS-/Zertifikatsfehler beim SMTP-Handshake: Sicherheitsmodus (STARTTLS / SSL/TLS) prüfen (${rawMsg}).`,
    };
  }

  if (responseCode === 550 || responseCode === 553 || responseCode === 554) {
    return {
      errorCode: 'SMTP_REJECTED',
      message: `Mailserver hat Absender oder Empfänger abgelehnt (SMTP ${responseCode}): Absender-Adresse prüfen.`,
    };
  }

  return {
    errorCode: 'SMTP_ERROR',
    message: `SMTP-Versand fehlgeschlagen: ${rawMsg}`,
  };
}

function createSmtpTransporter(cfg: EffectiveSmtpConfig) {
  const options: SMTPTransport.Options = {
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure === 'tls',
    requireTLS: cfg.secure === 'starttls',
    ignoreTLS: cfg.secure === 'none',
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    ...(cfg.user
      ? {
          auth: {
            user: cfg.user,
            pass: cfg.password,
          },
        }
      : {}),
  };
  return createTransport(options);
}

function formatFromHeader(cfg: EffectiveSmtpConfig): string {
  const cleanName = cfg.fromName.replace(/["\r\n]/g, '').trim() || 'InstructorRoutePilot';
  const cleanEmail = cfg.fromEmail.replace(/[\r\n<>]/g, '').trim();
  return `"${cleanName}" <${cleanEmail}>`;
}

async function dispatchEmail(
  payload: OutgoingEmailPayload,
  cfg: EffectiveSmtpConfig,
): Promise<void> {
  if (!cfg.configured || !cfg.host || !cfg.fromEmail) {
    const err = new Error('SMTP-Dienst ist nicht konfiguriert.');
    (err as Error & { code?: string }).code = 'SMTP_NOT_CONFIGURED';
    throw err;
  }

  if (testMailSender) {
    await testMailSender(payload, cfg);
    return;
  }

  const transporter = createSmtpTransporter(cfg);
  try {
    await transporter.sendMail({
      from: formatFromHeader(cfg),
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
    });
  } finally {
    transporter.close();
  }
}

export async function sendVerificationEmail(params: {
  to: string;
  fullName: string;
  token: string;
  code: string;
  ttlMinutes: number;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const verifyUrl = buildEmailVerificationUrl(params.token);
  const ttlLabel =
    params.ttlMinutes >= 60 && params.ttlMinutes % 60 === 0
      ? `${params.ttlMinutes / 60} Stunde(n)`
      : `${params.ttlMinutes} Minuten`;

  const subject = 'InstructorRoutePilot: E-Mail-Adresse bestätigen';
  const text = [
    `Hallo ${params.fullName},`,
    '',
    'vielen Dank für Ihre Registrierung als Fahrlehrer bei InstructorRoutePilot.',
    'Bitte bestätigen Sie Ihre E-Mail-Adresse über einen der beiden Wege:',
    '',
    `1. Direktlink im Browser öffnen:`,
    verifyUrl,
    '',
    `2. Alternativ Ihren 6-stelligen Bestätigungscode eingeben: ${params.code}`,
    '',
    `Link und Code sind ${ttlLabel} gültig und können genau einmal verwendet werden.`,
    'Falls Sie diese Registrierung nicht angefordert haben, können Sie diese E-Mail ignorieren.',
  ].join('\n');

  const safeName = escapeHtml(params.fullName);
  const safeUrl = escapeHtml(verifyUrl);
  const safeCode = escapeHtml(params.code);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #0f766e;">E-Mail-Adresse bestätigen</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${safeName}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        vielen Dank für Ihre Registrierung als Fahrlehrer bei <strong>InstructorRoutePilot</strong>.
        Erst nach der Bestätigung wird Ihr Konto für die Anmeldung freigeschaltet.
      </p>
      <p style="margin: 22px 0;">
        <a href="${safeUrl}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 20px; border-radius: 10px;">
          E-Mail-Adresse jetzt bestätigen
        </a>
      </p>
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px; margin: 18px 0;">
        <div style="font-size: 12px; color: #475569; margin-bottom: 4px;">Alternativ 6-stelliger Bestätigungscode:</div>
        <div style="font-family: monospace; font-size: 24px; font-weight: 700; letter-spacing: 5px; color: #0f172a;">${safeCode}</div>
      </div>
      <p style="font-size: 12px; color: #475569; line-height: 1.5;">
        Gültigkeit: <strong>${escapeHtml(ttlLabel)}</strong> (Einmalverwendung).<br/>
        Falls der Button nicht funktioniert, kopieren Sie diesen Link in Ihren Browser:<br/>
        <span style="word-break: break-all; color: #0f766e;">${safeUrl}</span>
      </p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="font-size: 12px; color: #64748b;">
        Falls Sie diese Registrierung nicht veranlasst haben, ignorieren Sie diese Nachricht bitte.
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'verification',
      meta: {
        verificationToken: params.token,
        verificationCode: params.code,
        verificationUrl: verifyUrl,
      },
    },
    cfg,
  );
}

export async function sendDuplicateRegistrationNoticeEmail(params: {
  to: string;
  fullName: string;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const subject = 'InstructorRoutePilot: Registrierungsversuch mit Ihrer E-Mail-Adresse';
  const text = [
    `Hallo ${params.fullName},`,
    '',
    'es wurde soeben versucht, ein neues Fahrlehrer-Konto mit Ihrer bereits bestätigten E-Mail-Adresse bei InstructorRoutePilot zu registrieren.',
    'Ihr bestehendes Konto bleibt unverändert geschützt. Falls Sie das selbst waren, melden Sie sich bitte einfach mit Ihren gewohnten Zugangsdaten an.',
  ].join('\n');

  const safeName = escapeHtml(params.fullName);
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #0f766e;">Sicherheitshinweis zu Ihrem Konto</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${safeName}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        es wurde versucht, ein weiteres Konto mit Ihrer bereits registrierten E-Mail-Adresse anzulegen.
        An Ihrem Konto wurden <strong>keine Änderungen</strong> vorgenommen.
      </p>
      <p style="font-size: 13px; color: #475569; line-height: 1.5;">
        Falls Sie sich selbst erneut registrieren wollten, nutzen Sie bitte direkt die Anmeldung.
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'duplicate_notice',
    },
    cfg,
  );
}

export async function sendAdminTestEmail(params: {
  to: string;
  override?: UpdateSmtpSettingsInput;
}): Promise<{ ok: boolean; errorCode?: string; message: string }> {
  const saved = await getEffectiveSmtpConfig();
  const ov = params.override;

  const host = ov?.host !== undefined ? ov.host.trim() : saved.host;
  const secure = ov?.secure ?? saved.secure;
  const port =
    ov?.port !== undefined
      ? Math.floor(ov.port)
      : saved.port || (secure === 'tls' ? 465 : 587);
  const user = ov?.user !== undefined ? ov.user.trim() : saved.user;
  const password = ov?.clearPassword
    ? ''
    : ov?.password && ov.password.length > 0
      ? ov.password
      : saved.password;
  const fromName =
    ov?.fromName !== undefined
      ? ov.fromName.trim() || 'InstructorRoutePilot'
      : saved.fromName;
  const fromEmail =
    ov?.fromEmail !== undefined ? ov.fromEmail.trim() : saved.fromEmail;

  const effective: EffectiveSmtpConfig = {
    ...saved,
    configured: Boolean(host && fromEmail),
    host,
    port,
    secure,
    user,
    password,
    hasPassword: password.length > 0,
    fromName,
    fromEmail,
  };

  if (!effective.configured) {
    return {
      ok: false,
      errorCode: 'SMTP_NOT_CONFIGURED',
      message: 'Bitte mindestens SMTP-Host und Absender-E-Mail-Adresse angeben.',
    };
  }

  const subject = 'InstructorRoutePilot: SMTP-Test-E-Mail erfolgreich';
  const text = [
    'Dies ist eine Test-E-Mail aus der InstructorRoutePilot Admin-Zentrale.',
    `SMTP-Host: ${effective.host}:${effective.port} (${effective.secure.toUpperCase()})`,
    `Absender: ${effective.fromName} <${effective.fromEmail}>`,
    `Zeitstempel: ${new Date().toISOString()}`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 10px; color: #0f766e;">SMTP-Test-E-Mail erfolgreich</h2>
      <p style="font-size: 14px; line-height: 1.6;">
        Die SMTP-Verbindung von <strong>InstructorRoutePilot</strong> funktioniert ordnungsgemäß.
      </p>
      <ul style="font-size: 13px; color: #334155; line-height: 1.6;">
        <li><strong>Host:</strong> ${escapeHtml(effective.host)}:${effective.port} (${escapeHtml(effective.secure.toUpperCase())})</li>
        <li><strong>Absender:</strong> ${escapeHtml(effective.fromName)} &lt;${escapeHtml(effective.fromEmail)}&gt;</li>
      </ul>
    </div>
  `.trim();

  if (testMailSender) {
    try {
      await testMailSender(
        {
          to: params.to,
          subject,
          text,
          html,
          kind: 'admin_test',
        },
        effective,
      );
      return {
        ok: true,
        message: `Test-E-Mail erfolgreich an ${params.to} gesendet.`,
      };
    } catch (err) {
      return { ok: false, ...formatSmtpError(err) };
    }
  }

  const transporter = createSmtpTransporter(effective);
  try {
    await transporter.verify();
    await transporter.sendMail({
      from: formatFromHeader(effective),
      to: params.to,
      subject,
      text,
      html,
    });
    return {
      ok: true,
      message: `Test-E-Mail erfolgreich über ${effective.host}:${effective.port} an ${params.to} gesendet.`,
    };
  } catch (err) {
    return { ok: false, ...formatSmtpError(err) };
  } finally {
    transporter.close();
  }
}
