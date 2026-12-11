import { createTransport } from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import type { RideCategory, SupportedLanguage } from '../types.js';
import { minutesToTime, timeToMinutes } from './dateUtils.js';
import { buildMultiLessonIcs, buildSingleLessonIcs, type SingleLessonIcsParams } from './icsBuilder.js';
import {
  formatWeekdayDateLocalized,
  getEmailBundle,
  isRtlLanguage,
  normalizeSupportedLanguage,
  translateLessonTopic,
  translateRideCategory,
} from './i18n.js';
import {
  type EffectiveSmtpConfig,
  getEffectiveSmtpConfig,
  type UpdateSmtpSettingsInput,
} from './smtpSettings.js';

export type OutgoingEmailKind =
  | 'verification'
  | 'duplicate_notice'
  | 'admin_test'
  | 'student_invite'
  | 'staff_invite'
  | 'ride_reminder'
  | 'ride_reminder_24h'
  | 'ride_reminder_2h'
  | 'ride_created_notice'
  | 'student_cancellation_alert'
  | 'admin_ai_diagnostic'
  | 'student_availability_request'
  | 'weekly_availability_reminder'
  | 'short_notice_offer'
  | 'practical_exam_reminder'
  | 'ride_cancelled_notice'
  | 'weekly_plan_published'
  | 'ride_reassigned_notice'
  | 'slot_swap_offer'
  | 'slot_swap_filled_notice'
  | 'slot_swap_fee_waived_notice'
  | 'weekly_instructor_briefing';

export interface OutgoingEmailAttachment {
  filename: string;
  content: string;
  contentType: string;
}

export interface OutgoingEmailPayload {
  to: string;
  subject: string;
  text: string;
  html: string;
  kind: OutgoingEmailKind;
  attachments?: OutgoingEmailAttachment[];
  meta?: {
    verificationToken?: string;
    verificationCode?: string;
    verificationUrl?: string;
    inviteToken?: string;
    inviteUrl?: string;
    unsubscribeUrl?: string;
    offerUrl?: string;
    lessonId?: string;
    studentId?: string;
    instructorId?: string;
    weekKey?: string;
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
  const cleanName = cfg.fromName.replace(/["\r\n]/g, '').trim() || 'Fahrschulen RoutePilot';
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
      ...(payload.attachments && payload.attachments.length > 0
        ? {
            attachments: payload.attachments.map((att) => ({
              filename: att.filename,
              content: Buffer.from(att.content, 'utf8'),
              contentType: att.contentType,
              contentDisposition: 'attachment' as const,
            })),
          }
        : {}),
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

  const subject = 'Fahrschulen RoutePilot: E-Mail-Adresse bestätigen';
  const text = [
    `Hallo ${params.fullName},`,
    '',
    'vielen Dank für Ihre Registrierung als Fahrlehrer bei Fahrschulen RoutePilot.',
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
        vielen Dank für Ihre Registrierung als Fahrlehrer bei <strong>Fahrschulen RoutePilot</strong>.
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
  const subject = 'Fahrschulen RoutePilot: Registrierungsversuch mit Ihrer E-Mail-Adresse';
  const text = [
    `Hallo ${params.fullName},`,
    '',
    'es wurde soeben versucht, ein neues Fahrlehrer-Konto mit Ihrer bereits bestätigten E-Mail-Adresse bei Fahrschulen RoutePilot zu registrieren.',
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
      ? ov.fromName.trim() || 'Fahrschulen RoutePilot'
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

  const subject = 'Fahrschulen RoutePilot: SMTP-Test-E-Mail erfolgreich';
  const text = [
    'Dies ist eine Test-E-Mail aus der Fahrschulen RoutePilot Admin-Zentrale.',
    `SMTP-Host: ${effective.host}:${effective.port} (${effective.secure.toUpperCase()})`,
    `Absender: ${effective.fromName} <${effective.fromEmail}>`,
    `Zeitstempel: ${new Date().toISOString()}`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 10px; color: #0f766e;">SMTP-Test-E-Mail erfolgreich</h2>
      <p style="font-size: 14px; line-height: 1.6;">
        Die SMTP-Verbindung von <strong>Fahrschulen RoutePilot</strong> funktioniert ordnungsgemäß.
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

export function describeSmtpError(err: unknown): { errorCode: string; message: string } {
  return formatSmtpError(err);
}

export function buildStudentInviteUrl(inviteToken: string, language?: SupportedLanguage): string {
  const base = `${getFrontendOrigin()}/#/invite?token=${encodeURIComponent(inviteToken)}`;
  return language && language !== 'de' ? `${base}&lang=${encodeURIComponent(language)}` : base;
}

export function buildReminderUnsubscribeUrl(unsubscribeToken: string, language?: SupportedLanguage): string {
  const base = `${getFrontendOrigin()}/#/unsubscribe-reminders?token=${encodeURIComponent(unsubscribeToken)}`;
  return language && language !== 'de' ? `${base}&lang=${encodeURIComponent(language)}` : base;
}

export function buildInstructorCalendarUrl(lessonDate?: string): string {
  if (lessonDate) {
    return `${getFrontendOrigin()}/#/calendar?date=${encodeURIComponent(lessonDate)}`;
  }
  return `${getFrontendOrigin()}/`;
}

function localizedEmailWrapperAttrs(lang: SupportedLanguage): string {
  return isRtlLanguage(lang) ? `dir="rtl" lang="${lang}"` : `lang="${lang}"`;
}

function localizedEmailStyleAlign(lang: SupportedLanguage): string {
  return isRtlLanguage(lang) ? 'text-align: right;' : '';
}

export async function sendStudentInviteEmail(params: {
  to: string;
  studentName: string;
  instructorName: string;
  licenseClass: string;
  inviteToken: string;
  expiresInDays?: number;
  language?: SupportedLanguage;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const lang = normalizeSupportedLanguage(params.language);
  const b = getEmailBundle(lang);
  const inviteUrl = buildStudentInviteUrl(params.inviteToken, lang);
  const days = params.expiresInDays ?? 7;

  const subject =
    lang === 'de'
      ? `Fahrschulen RoutePilot: Einladung von ${params.instructorName} (Fahrschüler-Zugang)`
      : b.inviteSubject(params.instructorName);
  const text =
    lang === 'de'
      ? [
          `Hallo ${params.studentName},`,
          '',
          `dein Fahrlehrer ${params.instructorName} hat für dich einen Zugang bei Fahrschulen RoutePilot (${params.licenseClass}) eingerichtet.`,
          'Aktiviere dein Konto, indem du den folgenden Link öffnest und ein eigenes Passwort vergibst:',
          '',
          inviteUrl,
          '',
          `Der Einladungslink ist ${days} Tage gültig.`,
          'Nach der Aktivierung kannst du geplante Fahrstunden einsehen, Zeitfenster pflegen und Termine per E-Mail-Erinnerung erhalten.',
        ].join('\n')
      : [
          b.greeting(params.studentName),
          '',
          b.inviteIntro(params.instructorName, `Fahrschulen RoutePilot (${params.licenseClass})`),
          '',
          inviteUrl,
        ].join('\n');

  const safeStudent = escapeHtml(params.studentName);
  const safeInstructor = escapeHtml(params.instructorName);
  const safeClass = escapeHtml(params.licenseClass);
  const safeUrl = escapeHtml(inviteUrl);

  const html =
    lang === 'de'
      ? `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #0f766e;">Einladung zu Fahrschulen RoutePilot</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${safeStudent}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        dein Fahrlehrer <strong>${safeInstructor}</strong> hat deinen Schüler-Zugang für Klasse <strong>${safeClass}</strong> vorbereitet.
        Bitte lege über den Button dein persönliches Passwort fest, um dein Portal zu aktivieren:
      </p>
      <p style="margin: 22px 0;">
        <a href="${safeUrl}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 20px; border-radius: 10px;">
          Zugang jetzt aktivieren
        </a>
      </p>
      <p style="font-size: 12px; color: #475569; line-height: 1.5;">
        Gültigkeit: <strong>${days} Tage</strong> (Einmal-Aktivierung).<br/>
        Direktlink zum Kopieren:<br/>
        <span style="word-break: break-all; color: #0f766e;">${safeUrl}</span>
      </p>
    </div>
  `.trim()
      : `
    <div ${localizedEmailWrapperAttrs(lang)} style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px; ${localizedEmailStyleAlign(lang)}">
      <h2 style="margin: 0 0 12px; color: #0f766e;">${escapeHtml(b.inviteHeading('Fahrschulen RoutePilot'))}</h2>
      <p style="font-size: 14px; line-height: 1.6;">${escapeHtml(b.greeting(params.studentName))}</p>
      <p style="font-size: 14px; line-height: 1.6;">${escapeHtml(
        b.inviteIntro(params.instructorName, `Fahrschulen RoutePilot (${params.licenseClass})`),
      )}</p>
      <p style="margin: 22px 0;">
        <a href="${safeUrl}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 20px; border-radius: 10px;">
          ${escapeHtml(b.inviteCta)}
        </a>
      </p>
      <p style="font-size: 12px; color: #475569; line-height: 1.5; word-break: break-all;">${safeUrl}</p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'student_invite',
      meta: {
        inviteToken: params.inviteToken,
        inviteUrl,
      },
    },
    cfg,
  );
}

export interface StudentLessonEmailParams {
  to: string;
  studentId: string;
  lessonId: string;
  studentName: string;
  instructorName: string;
  lessonDate?: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category?: RideCategory;
  categoryLabel: string;
  lessonTopic?: string | null;
  lessonTopicI18nKey?: string | null;
  language?: SupportedLanguage;
  vehicleLabel: string;
  pickupLabel: string;
  pickupAddress: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  pickupNavUrl?: string | null;
  dropoffLabel: string;
  dropoffAddress: string;
  buddyFirstName?: string | null;
  unsubscribeToken: string;
  reminderStage?: '24h' | '2h' | null;
  config?: EffectiveSmtpConfig;
}

async function sendStudentLessonNoticeEmail(
  mode: 'reminder' | 'created',
  params: StudentLessonEmailParams,
): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const lang = normalizeSupportedLanguage(params.language);
  const b = getEmailBundle(lang);
  const unsubscribeUrl = buildReminderUnsubscribeUrl(params.unsubscribeToken, lang);
  const portalUrl = mode === 'reminder' ? `${getFrontendOrigin()}/#/student` : `${getFrontendOrigin()}/`;
  const effectiveNavUrl =
    params.pickupNavUrl?.trim() ||
    (typeof params.pickupLat === 'number' &&
    typeof params.pickupLng === 'number' &&
    Number.isFinite(params.pickupLat) &&
    Number.isFinite(params.pickupLng)
      ? `https://www.google.com/maps/search/?api=1&query=${params.pickupLat},${params.pickupLng}`
      : params.pickupAddress.trim()
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(params.pickupAddress.trim())}`
        : null);

  const durationMin = Math.max(15, Number(params.durationMin) || 45);
  const rawTopic = params.lessonTopic?.trim() || null;
  const cleanTopic =
    rawTopic && lang !== 'de'
      ? (translateLessonTopic(rawTopic, lang, params.lessonTopicI18nKey) ?? rawTopic)
      : rawTopic;
  const effectiveCategoryLabel =
    lang !== 'de' && params.category
      ? translateRideCategory(params.category, lang)
      : params.categoryLabel;
  const effectiveDateLabel =
    lang !== 'de' && params.lessonDate
      ? formatWeekdayDateLocalized(params.lessonDate, lang)
      : params.dateLabel;
  const effectiveEndTime =
    params.endTime.trim() || minutesToTime(timeToMinutes(params.startTime || '09:00') + durationMin);

  const attachments: OutgoingEmailAttachment[] = [];
  if (params.lessonDate && /^\d{4}-\d{2}-\d{2}$/.test(params.lessonDate.trim()) && params.startTime.trim()) {
    attachments.push(
      buildSingleLessonIcs({
        lessonId: params.lessonId,
        lessonDate: params.lessonDate.trim(),
        startTime: params.startTime.trim(),
        endTime: effectiveEndTime,
        durationMin,
        category: params.category,
        categoryLabel: effectiveCategoryLabel,
        lessonTopic: cleanTopic,
        lessonTopicI18nKey: params.lessonTopicI18nKey,
        language: lang,
        vehicleLabel: params.vehicleLabel,
        studentName: params.studentName,
        instructorName: params.instructorName,
        pickupLabel: params.pickupLabel,
        pickupAddress: params.pickupAddress,
        dropoffLabel: params.dropoffLabel,
        dropoffAddress: params.dropoffAddress,
        buddyFirstName: params.buddyFirstName ?? null,
      }),
    );
  }

  const isCreated = mode === 'created';
  const stage = !isCreated ? params.reminderStage ?? null : null;
  const subject =
    lang === 'de'
      ? isCreated
        ? `Neue Fahrstunde geplant: ${effectiveDateLabel} um ${params.startTime} Uhr`
        : stage === '2h'
          ? `Kurz-Erinnerung (in ca. 2 Std.): Fahrstunde heute um ${params.startTime} Uhr`
          : stage === '24h'
            ? `Erinnerung (in 24 Std.): Fahrstunde am ${effectiveDateLabel} um ${params.startTime} Uhr`
            : `Terminerinnerung: Fahrstunde am ${effectiveDateLabel} um ${params.startTime} Uhr`
      : isCreated
        ? b.createdSubject(effectiveDateLabel, params.startTime)
        : stage === '2h'
          ? b.rem2Subject(params.startTime)
          : stage === '24h'
            ? b.rem24Subject(effectiveDateLabel, params.startTime)
            : b.remDefSubject(effectiveDateLabel, params.startTime);

  const heading = isCreated
    ? b.createdHeading
    : stage === '2h'
      ? b.rem2Heading
      : stage === '24h'
        ? b.rem24Heading
        : b.remDefHeading;
  const introText = isCreated
    ? b.createdIntro(params.instructorName)
    : stage === '2h'
      ? b.rem2Intro(params.instructorName)
      : stage === '24h'
        ? b.rem24Intro(params.instructorName)
        : b.remDefIntro(params.instructorName);
  const introHtml =
    lang === 'de'
      ? isCreated
        ? `dein Fahrlehrer <strong>${escapeHtml(params.instructorName)}</strong> hat eine neue Fahrstunde für dich geplant:`
        : stage === '2h'
          ? `deine Fahrstunde bei <strong>${escapeHtml(params.instructorName)}</strong> startet in rund <strong>2 Stunden</strong>:`
          : `deine nächste Fahrstunde bei <strong>${escapeHtml(params.instructorName)}</strong> steht bevor:`
      : escapeHtml(introText);
  const icsHintText = attachments.length > 0 ? b.icsAttachedHint : null;

  const pickupShort = params.pickupLabel.trim() || params.pickupAddress.trim() || b.icsPickupShort;
  const dropoffShort = params.dropoffLabel.trim() || params.dropoffAddress.trim() || b.icsEndShort;
  const pickupAddrClean = params.pickupAddress.trim();
  const dropoffAddrClean = params.dropoffAddress.trim();
  const isOneWay =
    (pickupAddrClean && dropoffAddrClean
      ? pickupAddrClean.toLowerCase() !== dropoffAddrClean.toLowerCase()
      : false) || pickupShort.toLowerCase() !== dropoffShort.toLowerCase();

  const clockSuffix = b.hoursClockSuffix ? ` ${b.hoursClockSuffix}` : '';
  const text = [
    b.greeting(params.studentName),
    '',
    introText,
    `- ${b.dateLabel}: ${effectiveDateLabel}`,
    `- ${b.timeLabel}: ${params.startTime} – ${effectiveEndTime}${clockSuffix} (${durationMin} ${b.minUnit})`,
    `- ${b.instructorLabel}: ${params.instructorName}`,
    `- ${b.categoryLabel}: ${effectiveCategoryLabel}`,
    ...(cleanTopic ? [`- ${b.topicLabel}: ${cleanTopic}`] : []),
    `- ${b.vehicleLabel}: ${params.vehicleLabel}`,
    ...(isOneWay ? [`- ${b.icsOneWay}: ${pickupShort} | ${b.icsEndShort}: ${dropoffShort}`] : []),
    `- ${b.pickupLabel}: ${params.pickupLabel}${params.pickupAddress ? ` (${params.pickupAddress})` : ''}`,
    ...(effectiveNavUrl ? [`- ${b.mapsLabel}: ${effectiveNavUrl}`] : []),
    `- ${b.dropoffLabel}: ${params.dropoffLabel}${params.dropoffAddress ? ` (${params.dropoffAddress})` : ''}`,
    ...(params.buddyFirstName?.trim()
      ? [`- ${b.icsBuddy} ${params.buddyFirstName.trim()}`]
      : []),
    ...(icsHintText ? ['', icsHintText] : []),
    '',
    `${b.openPortalButton}: ${portalUrl}`,
    '',
    '---',
    `${b.unsubscribeAction}: ${unsubscribeUrl}`,
  ].join('\n');

  const safeDate = escapeHtml(effectiveDateLabel);
  const safeTime = `${escapeHtml(params.startTime)} – ${escapeHtml(effectiveEndTime)}${escapeHtml(clockSuffix)} (${durationMin} ${escapeHtml(b.minUnit)})`;
  const safeCategory = escapeHtml(effectiveCategoryLabel);
  const safeVehicle = escapeHtml(params.vehicleLabel);
  const safePickupShort = escapeHtml(pickupShort);
  const safeDropoffShort = escapeHtml(dropoffShort);
  const safePickup = escapeHtml(
    params.pickupAddress ? `${params.pickupLabel} (${params.pickupAddress})` : params.pickupLabel,
  );
  const safeDropoff = escapeHtml(
    params.dropoffAddress ? `${params.dropoffLabel} (${params.dropoffAddress})` : params.dropoffLabel,
  );
  const safePortalUrl = escapeHtml(portalUrl);
  const safeUnsubUrl = escapeHtml(unsubscribeUrl);

  const html = `
    <div ${localizedEmailWrapperAttrs(lang)} style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px; ${localizedEmailStyleAlign(lang)}">
      <h2 style="margin: 0 0 12px; color: #0f766e;">${escapeHtml(heading)}</h2>
      <p style="font-size: 14px; line-height: 1.6;">${escapeHtml(b.greeting(params.studentName))}</p>
      <p style="font-size: 14px; line-height: 1.6;">${introHtml}</p>
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px; margin: 16px 0; font-size: 13px; line-height: 1.7;">
        <div><strong>${escapeHtml(b.dateLabel)}:</strong> ${safeDate}</div>
        <div><strong>${escapeHtml(b.timeLabel)}:</strong> ${safeTime}</div>
        <div><strong>${escapeHtml(b.categoryLabel)}:</strong> ${safeCategory}</div>
        ${cleanTopic ? `<div><strong>${escapeHtml(b.topicLabel)}:</strong> ${escapeHtml(cleanTopic)}</div>` : ''}
        <div><strong>${escapeHtml(b.vehicleLabel)}:</strong> ${safeVehicle}</div>
        ${isOneWay ? `<div style="margin: 6px 0; padding: 6px 10px; background: #ecfeff; border: 1px solid #a5f3fc; border-radius: 6px; color: #155e75;">${lang === 'de' ? '<strong>Einwegfahrt:</strong> ' : ''}${escapeHtml(b.icsOneWay)}: ${safePickupShort} | ${escapeHtml(b.icsEndShort)}: ${safeDropoffShort}</div>` : ''}
        <div><strong>${escapeHtml(b.pickupLabel)}:</strong> ${safePickup}${
          effectiveNavUrl
            ? ` (<a href="${escapeHtml(effectiveNavUrl)}" style="color: #0f766e;">${escapeHtml(b.mapsLabel)}</a>)`
            : ''
        }</div>
        <div><strong>${escapeHtml(b.dropoffLabel)}:</strong> ${safeDropoff}</div>
        ${
          params.buddyFirstName?.trim()
            ? `<div style="margin-top: 6px; padding: 6px 10px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; color: #166534;"><strong>${escapeHtml(b.icsBuddy)}:</strong> ${escapeHtml(params.buddyFirstName.trim())}</div>`
            : ''
        }
      </div>
      ${
        icsHintText
          ? `<p style="font-size: 12px; color: #334155; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; padding: 10px 12px; margin: 14px 0;">
              <strong>.ics:</strong> ${escapeHtml(icsHintText)}
            </p>`
          : ''
      }
      <p style="margin: 18px 0;">
        <a href="${safePortalUrl}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 10px;">
          ${escapeHtml(b.openPortalButton)}
        </a>
      </p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="font-size: 11px; color: #64748b; line-height: 1.5;">
        ${escapeHtml(b.unsubscribeTitle)}<br/>
        <a href="${safeUnsubUrl}" style="color: #0f766e;">${escapeHtml(b.unsubscribeAction)}</a>
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: isCreated
        ? 'ride_created_notice'
        : stage === '2h'
          ? 'ride_reminder_2h'
          : stage === '24h'
            ? 'ride_reminder_24h'
            : 'ride_reminder',
      ...(attachments.length > 0 ? { attachments } : {}),
      meta: {
        lessonId: params.lessonId,
        studentId: params.studentId,
        unsubscribeUrl,
      },
    },
    cfg,
  );
}

export async function sendRideReminderEmail(params: StudentLessonEmailParams): Promise<void> {
  await sendStudentLessonNoticeEmail('reminder', params);
}

export async function sendRideCreatedEmail(
  params: StudentLessonEmailParams & { lessonDate: string },
): Promise<void> {
  await sendStudentLessonNoticeEmail('created', params);
}

export async function sendStudentCancellationAlertEmail(params: {
  to: string;
  studentId: string;
  lessonId: string;
  instructorName: string;
  studentName: string;
  studentEmail?: string | null;
  studentPhone?: string | null;
  lessonDate: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  vehicleLabel: string;
  pickupAddress: string;
  reason?: string | null;
  isShortNotice: boolean;
  minCancelNoticeHours: number;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const calendarUrl = buildInstructorCalendarUrl(params.lessonDate);

  const subject = `Absage durch Fahrschüler: ${params.studentName} am ${params.dateLabel} (${params.startTime} Uhr)`;
  const text = [
    `Hallo ${params.instructorName},`,
    '',
    `der Fahrschüler ${params.studentName} hat folgende Fahrstunde abgesagt:`,
    `- Datum: ${params.dateLabel}`,
    `- Uhrzeit: ${params.startTime} – ${params.endTime} Uhr`,
    `- Fahrzeug: ${params.vehicleLabel}`,
    `- Abholort: ${params.pickupAddress}`,
    `- Grund: ${params.reason?.trim() ? params.reason.trim() : 'Kein Grund angegeben'}`,
    ...(params.isShortNotice
      ? [
          `- HINWEIS: Kurzfristige Absage unterhalb der eingestellten Vorlaufzeit (${params.minCancelNoticeHours} Stunden).`,
        ]
      : []),
    ...(params.studentPhone ? [`- Telefon: ${params.studentPhone}`] : []),
    ...(params.studentEmail ? [`- E-Mail: ${params.studentEmail}`] : []),
    '',
    `Direkt im Kalender prüfen / Lücke neu verplanen:`,
    calendarUrl,
  ].join('\n');

  const safeInstructor = escapeHtml(params.instructorName);
  const safeStudent = escapeHtml(params.studentName);
  const safeDate = escapeHtml(params.dateLabel);
  const safeTime = `${escapeHtml(params.startTime)} – ${escapeHtml(params.endTime)} Uhr`;
  const safeVehicle = escapeHtml(params.vehicleLabel);
  const safePickup = escapeHtml(params.pickupAddress);
  const safeReason = escapeHtml(
    params.reason?.trim() ? params.reason.trim() : 'Kein Grund angegeben',
  );
  const safeUrl = escapeHtml(calendarUrl);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #b91c1c;">Absage durch Fahrschüler</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${safeInstructor}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        <strong>${safeStudent}</strong> hat eine geplante Fahrstunde über das Schüler-Portal abgesagt:
      </p>
      ${
        params.isShortNotice
          ? `<div style="background: #fef2f2; border: 1px solid #fca5a5; color: #991b1b; border-radius: 10px; padding: 10px 14px; margin: 12px 0; font-size: 13px; font-weight: 600;">
              Kurzfristige Absage (weniger als ${params.minCancelNoticeHours} Stunden vor Terminbeginn)
            </div>`
          : ''
      }
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px; margin: 14px 0; font-size: 13px; line-height: 1.7;">
        <div><strong>Datum:</strong> ${safeDate}</div>
        <div><strong>Uhrzeit:</strong> ${safeTime}</div>
        <div><strong>Fahrzeug:</strong> ${safeVehicle}</div>
        <div><strong>Abholort:</strong> ${safePickup}</div>
        <div><strong>Begründung:</strong> ${safeReason}</div>
        ${params.studentPhone ? `<div><strong>Telefon:</strong> ${escapeHtml(params.studentPhone)}</div>` : ''}
        ${params.studentEmail ? `<div><strong>E-Mail:</strong> ${escapeHtml(params.studentEmail)}</div>` : ''}
      </div>
      <p style="margin: 18px 0;">
        <a href="${safeUrl}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 10px;">
          Im Kalender anzeigen &amp; neu verplanen
        </a>
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'student_cancellation_alert',
      meta: {
        lessonId: params.lessonId,
        studentId: params.studentId,
      },
    },
    cfg,
  );
}

export function buildStaffInviteUrl(inviteToken: string): string {
  return `${getFrontendOrigin()}/#/staff-invite?token=${encodeURIComponent(inviteToken)}`;
}

export async function sendStaffInviteEmail(params: {
  to: string;
  fullName: string;
  role: 'school_admin' | 'instructor' | 'dispatcher';
  schoolName: string;
  invitedByName: string;
  inviteToken: string;
  expiresInDays: number;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const inviteUrl = buildStaffInviteUrl(params.inviteToken);
  const roleLabel =
    params.role === 'school_admin'
      ? 'Fahrschulleitung (Admin)'
      : params.role === 'dispatcher'
        ? 'Zuteiler / Bürokraft'
        : 'Fahrlehrer';

  const subject = `Einladung in „${params.schoolName}“ als ${roleLabel} (Fahrschulen RoutePilot)`;
  const text = [
    `Hallo ${params.fullName},`,
    '',
    `${params.invitedByName} hat dich als „${roleLabel}“ in die Fahrschule „${params.schoolName}“ bei Fahrschulen RoutePilot eingeladen.`,
    '',
    `Konto jetzt aktivieren & eigenes Passwort festlegen (gültig für ${params.expiresInDays} Tage):`,
    inviteUrl,
    '',
    'Falls du diese Einladung nicht erwartet hast, kannst du diese E-Mail ignorieren.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #0f766e;">Einladung ins Fahrschul-Team</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${escapeHtml(params.fullName)}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        <strong>${escapeHtml(params.invitedByName)}</strong> hat dich in die Fahrschule
        <strong>${escapeHtml(params.schoolName)}</strong> als <strong>${escapeHtml(roleLabel)}</strong> eingeladen.
      </p>
      <p style="margin: 22px 0;">
        <a href="${escapeHtml(inviteUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 11px 18px; border-radius: 10px;">
          Zugang aktivieren &amp; Passwort festlegen
        </a>
      </p>
      <p style="font-size: 12px; color: #475569; line-height: 1.5;">
        Dieser persönliche Einladungslink ist ${params.expiresInDays} Tage gültig und nur für deine E-Mail-Adresse nutzbar.
      </p>
      <p style="font-size: 11px; color: #64748b; word-break: break-all;">${escapeHtml(inviteUrl)}</p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'staff_invite',
      meta: {
        inviteToken: params.inviteToken,
        inviteUrl,
      },
    },
    cfg,
  );
}

export async function sendAdminAiDiagnosticEmail(params: {
  to: string;
  adminName?: string;
  reportCode: string;
  outcome: string;
  schoolName?: string | null;
  reporterRole?: string | null;
  model?: string | null;
  reasoningEffort?: string | null;
  studentCount: number;
  periodStart?: string | null;
  periodEnd?: string | null;
  failedPhase?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  durationMs?: number | null;
  userNote?: string | null;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const adminUrl = getFrontendOrigin();
  const durationLabel =
    typeof params.durationMs === 'number' && Number.isFinite(params.durationMs)
      ? `${(params.durationMs / 1000).toFixed(1)} s`
      : 'unbekannt';
  const periodLabel =
    params.periodStart && params.periodEnd
      ? `${params.periodStart} bis ${params.periodEnd}`
      : 'nicht angegeben';

  const subject = `[Fahrschulen RoutePilot] KI-Diagnose gemeldet (${params.reportCode})`;
  const text = [
    `Hallo ${params.adminName?.trim() || 'Admin'},`,
    '',
    `es wurde ein KI-Diagnosebericht im KI-Planer gemeldet (${params.reportCode}).`,
    '',
    `Eckdaten (DSGVO-anonymisiert, ohne Schüler-Klarnamen):`,
    `- Diagnose-Code: ${params.reportCode}`,
    `- Ergebnis / Typ: ${params.outcome}`,
    ...(params.schoolName ? [`- Fahrschule: ${params.schoolName}`] : []),
    ...(params.reporterRole ? [`- Melder-Rolle: ${params.reporterRole}`] : []),
    `- Modell / Reasoning: ${params.model || 'unbekannt'} (${params.reasoningEffort || 'default'})`,
    `- Zeitraum / Schüler: ${periodLabel} (${params.studentCount} Schüler)`,
    `- Laufzeit: ${durationLabel}`,
    ...(params.failedPhase ? [`- Abbruch-/Fehlerphase: ${params.failedPhase}`] : []),
    ...(params.errorCode ? [`- Fehlercode: ${params.errorCode}`] : []),
    ...(params.errorMessage ? [`- Meldung: ${params.errorMessage}`] : []),
    ...(params.userNote ? ['', `Hinweis des Melders:`, params.userNote] : []),
    '',
    `Details im Admin-Portal unter „KI-Diagnose“ prüfen:`,
    adminUrl,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 580px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #be123c;">KI-Diagnosebericht gemeldet (${escapeHtml(params.reportCode)})</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${escapeHtml(params.adminName?.trim() || 'Admin')}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        im KI-Planer wurde ein Problem bzw. Diagnosebericht zur Prüfung im Admin-Portal gemeldet:
      </p>
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px; margin: 14px 0; font-size: 13px; line-height: 1.7;">
        <div><strong>Diagnose-Code:</strong> <code>${escapeHtml(params.reportCode)}</code></div>
        <div><strong>Typ / Ergebnis:</strong> ${escapeHtml(params.outcome)}</div>
        ${params.schoolName ? `<div><strong>Fahrschule:</strong> ${escapeHtml(params.schoolName)}</div>` : ''}
        ${params.reporterRole ? `<div><strong>Melder-Rolle:</strong> ${escapeHtml(params.reporterRole)}</div>` : ''}
        <div><strong>Modell / Reasoning:</strong> ${escapeHtml(params.model || 'unbekannt')} (${escapeHtml(params.reasoningEffort || 'default')})</div>
        <div><strong>Zeitraum / Umfang:</strong> ${escapeHtml(periodLabel)} (${params.studentCount} Schüler)</div>
        <div><strong>Laufzeit:</strong> ${escapeHtml(durationLabel)}</div>
        ${params.failedPhase ? `<div><strong>Phase:</strong> ${escapeHtml(params.failedPhase)}</div>` : ''}
        ${params.errorCode ? `<div><strong>Fehlercode:</strong> <code>${escapeHtml(params.errorCode)}</code></div>` : ''}
        ${params.errorMessage ? `<div><strong>Meldung:</strong> ${escapeHtml(params.errorMessage)}</div>` : ''}
      </div>
      ${
        params.userNote
          ? `<div style="background: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px; padding: 12px 14px; margin: 12px 0; font-size: 13px;">
               <div style="font-weight: 700; margin-bottom: 4px;">Hinweis des Melders:</div>
               <div style="white-space: pre-wrap;">${escapeHtml(params.userNote)}</div>
             </div>`
          : ''
      }
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(adminUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 10px;">
          Im Admin-Portal öffnen
        </a>
      </p>
      <p style="font-size: 11px; color: #64748b;">
        DSGVO-Hinweis: Diagnoseberichte enthalten ausschließlich pseudonymisierte Kennungen (S#/F#/V#) und keine Schüler-Klarnamen.
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'admin_ai_diagnostic',
    },
    cfg,
  );
}

export async function sendStudentAvailabilityRequestEmail(params: {
  to: string;
  studentId: string;
  studentName: string;
  instructorName: string;
  schoolName?: string | null;
  examDateDe?: string | null;
  daysUntilExam?: number | null;
  requiredUnitsPerWeek?: number | null;
  totalRemainingUnits?: number | null;
  openOverland?: number;
  openHighway?: number;
  openNight?: number;
  customMessage?: string | null;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const portalUrl = getFrontendOrigin();
  const schoolLabel = params.schoolName?.trim() || params.instructorName;
  const firstName = params.studentName.trim().split(/\s+/)[0] || params.studentName.trim();

  const countdownPart =
    params.examDateDe && params.daysUntilExam !== null && params.daysUntilExam !== undefined
      ? params.daysUntilExam >= 0
        ? `deine praktische Prüfung am ${params.examDateDe} ist in ${params.daysUntilExam} Tagen`
        : `für deine praktische Prüfung (${params.examDateDe})`
      : 'für deine weitere Fahrstundenplanung';

  const specialParts: string[] = [];
  if ((params.openOverland ?? 0) > 0) specialParts.push(`${params.openOverland}× Überland`);
  if ((params.openHighway ?? 0) > 0) specialParts.push(`${params.openHighway}× Autobahn`);
  if ((params.openNight ?? 0) > 0) specialParts.push(`${params.openNight}× Nachtfahrt`);

  const paceLine =
    typeof params.requiredUnitsPerWeek === 'number' && params.requiredUnitsPerWeek > 0
      ? `Empfohlenes Pensum bis zur Prüfung: ca. ${params.requiredUnitsPerWeek
          .toFixed(1)
          .replace('.', ',')} Fahrstunden/Woche (${params.totalRemainingUnits ?? '?'} offene Einheiten${
          specialParts.length > 0 ? `, davon ${specialParts.join(', ')}` : ''
        }).`
      : '';

  const subject = `Bitte weitere Zeitfenster eintragen${
    params.examDateDe ? ` (Prüfung ${params.examDateDe})` : ''
  } · ${schoolLabel}`;

  const text = [
    `Hallo ${firstName},`,
    '',
    `${countdownPart} — bitte trage im Schüler-Portal von Fahrschulen RoutePilot zusätzliche freie Zeitfenster ein, damit ${params.instructorName} (${schoolLabel}) deine noch offenen Stunden rechtzeitig einplanen kann.`,
    ...(paceLine ? ['', paceLine] : []),
    ...(params.customMessage?.trim() ? ['', `Hinweis deiner Fahrschule:`, params.customMessage.trim()] : []),
    '',
    `Zeitfenster jetzt im Portal eintragen:`,
    portalUrl,
    '',
    `Viele Grüße`,
    `${params.instructorName} (${schoolLabel})`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #0f766e;">Bitte zusätzliche Zeitfenster eintragen</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${escapeHtml(firstName)}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        ${escapeHtml(countdownPart)} — bitte ergänze im Schüler-Portal weitere freie Zeitfenster, damit
        <strong>${escapeHtml(params.instructorName)}</strong> (${escapeHtml(schoolLabel)}) deine ausstehenden Stunden rechtzeitig einplanen kann.
      </p>
      ${
        paceLine
          ? `<div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 13px; color: #115e59;">
               ${escapeHtml(paceLine)}
             </div>`
          : ''
      }
      ${
        params.customMessage?.trim()
          ? `<div style="background: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 13px;">
               <div style="font-weight: 700; margin-bottom: 4px;">Nachricht deiner Fahrschule:</div>
               <div style="white-space: pre-wrap;">${escapeHtml(params.customMessage.trim())}</div>
             </div>`
          : ''
      }
      <p style="margin: 22px 0;">
        <a href="${escapeHtml(portalUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 11px 18px; border-radius: 10px;">
          Zeitfenster im Portal ergänzen
        </a>
      </p>
      <p style="font-size: 12px; color: #475569;">${escapeHtml(portalUrl)}</p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'student_availability_request',
      meta: { studentId: params.studentId },
    },
    cfg,
  );
}

export async function sendShortNoticeOfferEmail(params: {
  to: string;
  studentId: string;
  studentName: string;
  instructorName: string;
  lessonDate?: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category?: RideCategory;
  categoryLabel: string;
  lessonTopic?: string | null;
  lessonTopicI18nKey?: string | null;
  language?: SupportedLanguage;
  vehicleLabel: string;
  pickupAddress: string;
  customMessage?: string | null;
  offerToken: string;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const lang = normalizeSupportedLanguage(params.language);
  const b = getEmailBundle(lang);
  const claimUrl = `${getFrontendOrigin()}/?short_notice_offer=${encodeURIComponent(
    params.offerToken,
  )}${lang !== 'de' ? `&lang=${encodeURIComponent(lang)}` : ''}`;
  const firstName = params.studentName.trim().split(/\s+/)[0] || params.studentName.trim();
  const translatedCat =
    lang !== 'de' && params.category
      ? translateRideCategory(params.category, lang)
      : params.categoryLabel;
  const translatedTopic = params.lessonTopic?.trim()
    ? lang !== 'de'
      ? (translateLessonTopic(params.lessonTopic.trim(), lang, params.lessonTopicI18nKey) ??
          params.lessonTopic.trim())
      : params.lessonTopic.trim()
    : null;
  const effectiveDateLabel =
    lang !== 'de' && params.lessonDate
      ? formatWeekdayDateLocalized(params.lessonDate, lang)
      : params.dateLabel;
  const topicText = translatedTopic ? ` (${translatedTopic})` : '';
  const clockSuffix = b.hoursClockSuffix ? ` ${b.hoursClockSuffix}` : '';
  const subject =
    lang === 'de'
      ? `Freier Fahrtermin ${effectiveDateLabel}, ${params.startTime}–${params.endTime} Uhr · ${params.instructorName}`
      : b.shortNoticeSubject(effectiveDateLabel, params.startTime, params.endTime);

  const text = [
    b.greeting(firstName),
    '',
    lang === 'de'
      ? `bei ${params.instructorName} ist kurzfristig ein Fahrtermin frei geworden:`
      : `${params.instructorName} — ${b.shortNoticeIntro}`,
    `${b.dateLabel}: ${effectiveDateLabel}`,
    `${b.timeLabel}: ${params.startTime}–${params.endTime}${clockSuffix} (${params.durationMin} ${b.minUnit})`,
    `${b.categoryLabel}: ${translatedCat}${topicText}`,
    `${b.vehicleLabel}: ${params.vehicleLabel}`,
    `${b.pickupLabel}: ${params.pickupAddress || '—'}`,
    ...(params.customMessage?.trim() ? ['', params.customMessage.trim()] : []),
    '',
    b.shortNoticeCta + ':',
    claimUrl,
  ].join('\n');

  const html = `
    <div ${localizedEmailWrapperAttrs(lang)} style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px; ${localizedEmailStyleAlign(lang)}">
      <h2 style="margin: 0 0 12px; color: #0f766e;">${escapeHtml(b.shortNoticeHeading)}</h2>
      <p style="font-size: 14px; line-height: 1.6;">${escapeHtml(b.greeting(firstName))}</p>
      <p style="font-size: 14px; line-height: 1.6;">
        <strong>${escapeHtml(params.instructorName)}</strong> · ${escapeHtml(b.shortNoticeIntro)}
      </p>
      <div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 12px; padding: 14px 16px; margin: 14px 0; font-size: 13px; color: #115e59;">
        <div><strong>${escapeHtml(b.dateLabel)}:</strong> ${escapeHtml(effectiveDateLabel)}, ${escapeHtml(params.startTime)}–${escapeHtml(params.endTime)}${escapeHtml(clockSuffix)} (${params.durationMin} ${escapeHtml(b.minUnit)})</div>
        <div><strong>${escapeHtml(b.categoryLabel)}:</strong> ${escapeHtml(translatedCat)}${translatedTopic ? ` (${escapeHtml(translatedTopic)})` : ''}</div>
        <div><strong>${escapeHtml(b.vehicleLabel)}:</strong> ${escapeHtml(params.vehicleLabel)}</div>
        <div><strong>${escapeHtml(b.pickupLabel)}:</strong> ${escapeHtml(params.pickupAddress || '—')}</div>
      </div>
      ${
        params.customMessage?.trim()
          ? `<div style="background: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 13px;">
               ${escapeHtml(params.customMessage.trim())}
             </div>`
          : ''
      }
      <p style="margin: 20px 0;">
        <a href="${escapeHtml(claimUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 20px; border-radius: 10px;">
          ${escapeHtml(b.shortNoticeCta)}
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b; word-break: break-all;">${escapeHtml(claimUrl)}</p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'short_notice_offer',
      meta: { studentId: params.studentId, offerUrl: claimUrl },
    },
    cfg,
  );
}

export async function sendWeeklyAvailabilityReminderEmail(params: {
  to: string;
  studentId: string;
  studentName: string;
  instructorName: string;
  schoolName?: string | null;
  targetPeriodLabel: string;
  targetWeekKey: string;
  examDateDe?: string | null;
  daysUntilExam?: number | null;
  openOverland?: number;
  openHighway?: number;
  openNight?: number;
  customMessage?: string | null;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const availabilityUrl = `${getFrontendOrigin()}/#/student/availability`;
  const profileUrl = `${getFrontendOrigin()}/#/student/profile`;
  const schoolLabel = params.schoolName?.trim() || params.instructorName;
  const firstName = params.studentName.trim().split(/\s+/)[0] || params.studentName.trim();

  const countdownLine =
    params.examDateDe && params.daysUntilExam !== null && params.daysUntilExam !== undefined
      ? params.daysUntilExam >= 0
        ? `Hinweis zu deiner praktischen Prüfung am ${params.examDateDe}: Noch ${params.daysUntilExam} Tage!`
        : `Hinweis zu deiner praktischen Prüfung (${params.examDateDe})`
      : '';

  const specialParts: string[] = [];
  if ((params.openOverland ?? 0) > 0) specialParts.push(`${params.openOverland}× Überland`);
  if ((params.openHighway ?? 0) > 0) specialParts.push(`${params.openHighway}× Autobahn`);
  if ((params.openNight ?? 0) > 0) specialParts.push(`${params.openNight}× Nachtfahrt`);
  const specialLine =
    specialParts.length > 0 ? `Offene Sonderfahrten: ${specialParts.join(', ')}.` : '';

  const subject = `Bitte Zeitfenster für ${params.targetPeriodLabel} eintragen · ${schoolLabel}`;

  const text = [
    `Hallo ${firstName},`,
    '',
    `damit ${params.instructorName} (${schoolLabel}) die Touren für ${params.targetPeriodLabel} (${params.targetWeekKey}) optimal planen kann, trage bitte kurz deine freien Zeitfenster im Schüler-Portal ein.`,
    ...(countdownLine ? ['', countdownLine] : []),
    ...(specialLine ? [specialLine] : []),
    ...(params.customMessage?.trim() ? ['', `Hinweis deiner Fahrschule:`, params.customMessage.trim()] : []),
    '',
    `Tipp: Wenn du Ferien oder Urlaub hast, kannst du im Portal direkt angeben, ob du verreist bist (Sperrzeit) oder intensiv fahren möchtest.`,
    '',
    `Meine Zeitfenster jetzt eintragen:`,
    availabilityUrl,
    '',
    `Du kannst diese wöchentliche Erinnerung jederzeit im Portal unter „Mein Profil“ deaktivieren: ${profileUrl}`,
    '',
    `Viele Grüße`,
    `${params.instructorName} (${schoolLabel})`,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #0f766e;">Zeitfenster für ${escapeHtml(params.targetPeriodLabel)} eintragen</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${escapeHtml(firstName)}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        für <strong>${escapeHtml(params.targetPeriodLabel)}</strong> sind bei dir aktuell noch keine ausreichenden Verfügbarkeiten eingetragen. Bitte hinterlege kurz deine freien Zeiten im Schüler-Portal, damit <strong>${escapeHtml(params.instructorName)}</strong> (${escapeHtml(schoolLabel)}) dich direkt mit einplanen kann.
      </p>
      ${
        countdownLine || specialLine
          ? `<div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 13px; color: #115e59;">
               ${countdownLine ? `<div style="font-weight: 700;">${escapeHtml(countdownLine)}</div>` : ''}
               ${specialLine ? `<div style="margin-top: 4px;">${escapeHtml(specialLine)}</div>` : ''}
             </div>`
          : ''
      }
      ${
        params.customMessage?.trim()
          ? `<div style="background: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 13px;">
               <div style="font-weight: 700; margin-bottom: 4px;">Nachricht deiner Fahrschule:</div>
               <div style="white-space: pre-wrap;">${escapeHtml(params.customMessage.trim())}</div>
             </div>`
          : ''
      }
      <p style="font-size: 12.5px; color: #475569; line-height: 1.5;">
        Ferien oder Urlaub? Im Bereich „Meine Zeitfenster“ kannst du klar wählen, ob du verreist bist (Sperrzeit) oder mehr fahren möchtest (Intensiv-Zeitraum).
      </p>
      <p style="margin: 22px 0;">
        <a href="${escapeHtml(availabilityUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 11px 18px; border-radius: 10px;">
          Meine Zeitfenster eintragen
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b;">
        Direktlink: ${escapeHtml(availabilityUrl)}<br />
        Wöchentliche Zeitfenster-Erinnerung abbestellen: <a href="${escapeHtml(profileUrl)}" style="color: #0f766e;">Mein Profil öffnen</a>
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'weekly_availability_reminder',
      meta: { studentId: params.studentId },
    },
    cfg,
  );
}

export async function sendPracticalExamReminderEmail(params: {
  to: string;
  studentId: string;
  lessonId: string;
  studentName: string;
  instructorName: string;
  schoolName?: string | null;
  examDate: string;
  dateLabel: string;
  examStartTime: string;
  examEndTime: string;
  examLocationLabel: string;
  examLocationAddress: string;
  vehicleLabel: string;
  licenseClass?: string | null;
  warmUpStartTime?: string | null;
  warmUpEndTime?: string | null;
  warmUpPickupLabel?: string | null;
  warmUpPickupAddress?: string | null;
  unsubscribeToken: string;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const portalUrl = `${getFrontendOrigin()}/#/student`;
  const unsubscribeUrl = `${getFrontendOrigin()}/#/reminder-unsubscribe?token=${encodeURIComponent(
    params.unsubscribeToken,
  )}`;
  const schoolLabel = params.schoolName?.trim() || params.instructorName;
  const firstName = params.studentName.trim().split(/\s+/)[0] || params.studentName.trim();

  const subject = `Erinnerung: Praktische Fahrprüfung am ${params.dateLabel} · ${schoolLabel}`;
  const hasWarmUp = Boolean(params.warmUpStartTime && params.warmUpEndTime);

  const warmUpTextLines = hasWarmUp
    ? [
        '',
        'Aufwärm-Fahrstunde vorab:',
        `- Uhrzeit: ${params.warmUpStartTime} – ${params.warmUpEndTime} Uhr`,
        `- Treffpunkt / Abholung: ${params.warmUpPickupLabel || 'Prüfungszentrum'}${
          params.warmUpPickupAddress ? ` (${params.warmUpPickupAddress})` : ''
        }`,
      ]
    : [];

  const text = [
    `Hallo ${firstName},`,
    '',
    `morgen steht deine praktische Fahrprüfung bei ${params.instructorName} (${schoolLabel}) an. Hier sind alle Eckdaten:`,
    `- Prüfungsdatum: ${params.dateLabel}`,
    `- Prüfungszeit: ${params.examStartTime} – ${params.examEndTime} Uhr`,
    `- Prüfungsort / Treffpunkt: ${params.examLocationLabel}${
      params.examLocationAddress ? ` (${params.examLocationAddress})` : ''
    }`,
    `- Prüfungsfahrzeug: ${params.vehicleLabel}`,
    ...warmUpTextLines,
    '',
    'Wichtige Checkliste für die Prüfung:',
    '- Gültigen Personalausweis oder Reisepass mitbringen (Pflicht!)',
    '- Falls im Führerscheinantrag eingetragen: Brille bzw. Kontaktlinsen (Sehhilfe)',
    '- Geeignetes, festes Schuhwerk (keine Flip-Flops oder offenen Sandalen)',
    '- Bei Zweiradklassen (A/A2/A1/AM): Vollständige Schutzkleidung inkl. Helm, Handschuhen und festen Stiefeln',
    '',
    `Alle Details im Schüler-Portal: ${portalUrl}`,
    'Wir drücken dir die Daumen – viel Erfolg!',
    '',
    '---',
    'Erinnerungs-E-Mails abbestellen:',
    unsubscribeUrl,
  ].join('\n');

  const warmUpHtml = hasWarmUp
    ? `<div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 13px; color: #115e59;">
         <div style="font-weight: 700; margin-bottom: 4px;">Aufwärm-Fahrstunde direkt vor der Prüfung</div>
         <div><strong>Uhrzeit:</strong> ${escapeHtml(params.warmUpStartTime ?? '')} – ${escapeHtml(params.warmUpEndTime ?? '')} Uhr</div>
         <div><strong>Abholung / Treffpunkt:</strong> ${escapeHtml(params.warmUpPickupLabel || 'Prüfungszentrum')}${
           params.warmUpPickupAddress ? ` (${escapeHtml(params.warmUpPickupAddress)})` : ''
         }</div>
       </div>`
    : '';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #0f766e;">Erinnerung an deine praktische Prüfung</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${escapeHtml(firstName)}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        morgen ist dein großer Tag! <strong>${escapeHtml(params.instructorName)}</strong> (${escapeHtml(schoolLabel)}) hat deine praktische Prüfung fest für dich eingeplant:
      </p>
      <div style="background: #fff1f2; border: 1px solid #fecdd3; border-radius: 10px; padding: 14px; margin: 14px 0; font-size: 13px; line-height: 1.7;">
        <div><strong>Datum:</strong> ${escapeHtml(params.dateLabel)}</div>
        <div><strong>Prüfungszeit:</strong> ${escapeHtml(params.examStartTime)} – ${escapeHtml(params.examEndTime)} Uhr</div>
        <div><strong>Prüfungsort:</strong> ${escapeHtml(params.examLocationLabel)}${
          params.examLocationAddress ? ` (${escapeHtml(params.examLocationAddress)})` : ''
        }</div>
        <div><strong>Fahrzeug:</strong> ${escapeHtml(params.vehicleLabel)}</div>
      </div>
      ${warmUpHtml}
      <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 13px;">
        <div style="font-weight: 700; color: #92400e; margin-bottom: 6px;">Checkliste für morgen:</div>
        <ul style="margin: 0; padding-left: 18px; line-height: 1.6; color: #78350f;">
          <li><strong>Personalausweis oder Reisepass</strong> (unbedingt im Original!)</li>
          <li><strong>Sehhilfe (Brille / Kontaktlinsen)</strong>, sofern eingetragen</li>
          <li><strong>Geeignetes, festes Schuhwerk</strong> (guter Pedalhalt)</li>
          <li>Bei Motorrad-Klassen: vollständige Schutzkleidung &amp; ECE-Helm</li>
        </ul>
      </div>
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(portalUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 10px;">
          Schüler-Portal öffnen
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b; line-height: 1.5;">
        Erinnerungen abbestellen: <a href="${escapeHtml(unsubscribeUrl)}" style="color: #0f766e;">1-Klick-Abmeldung</a>
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'practical_exam_reminder',
      meta: {
        lessonId: params.lessonId,
        studentId: params.studentId,
        unsubscribeUrl,
      },
    },
    cfg,
  );
}

export async function sendRideCancelledEmail(params: {
  to: string;
  studentId: string;
  lessonId: string;
  studentName: string;
  instructorName: string;
  lessonDate: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category?: RideCategory;
  categoryLabel: string;
  language?: SupportedLanguage;
  vehicleLabel: string;
  pickupLabel: string;
  pickupAddress: string;
  reason?: string | null;
  isSchoolAbsence?: boolean;
  unsubscribeToken: string;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const lang = normalizeSupportedLanguage(params.language);
  const b = getEmailBundle(lang);
  const unsubscribeUrl = buildReminderUnsubscribeUrl(params.unsubscribeToken, lang);
  const portalUrl = `${getFrontendOrigin()}/`;
  const effectiveDateLabel =
    lang !== 'de' ? formatWeekdayDateLocalized(params.lessonDate, lang) : params.dateLabel;
  const effectiveCat =
    lang !== 'de' && params.category
      ? translateRideCategory(params.category, lang)
      : params.categoryLabel;
  const cleanReason =
    params.reason?.trim() ||
    (params.isSchoolAbsence
      ? 'Ausfallbedingte Absage durch die Fahrschule (für dich entstehen selbstverständlich keine Nachteile).'
      : 'Der Tourenplan wird neu abgestimmt (du erhältst in Kürze einen neuen Terminvorschlag).');

  const subject =
    lang === 'de'
      ? params.isSchoolAbsence
        ? `Ausfallbedingte Terminabsage: Fahrstunde am ${effectiveDateLabel} (${params.startTime} Uhr)`
        : `Terminabsage / Neuplanung: Fahrstunde am ${effectiveDateLabel} (${params.startTime} Uhr)`
      : b.cancelledSubject(effectiveDateLabel, params.startTime);
  const introLine =
    lang === 'de'
      ? params.isSchoolAbsence
        ? `leider muss die folgende Fahrstunde bei ${params.instructorName} ausfallbedingt von der Fahrschule abgesagt werden (dir wird diese Absage selbstverständlich nicht angelastet):`
        : `dein Fahrlehrer ${params.instructorName} musste folgende geplante Fahrstunde aus dem Tourenplan nehmen:`
      : b.cancelledIntro(params.instructorName, effectiveDateLabel);
  const clockSuffix = b.hoursClockSuffix ? ` ${b.hoursClockSuffix}` : '';
  const text = [
    b.greeting(params.studentName),
    '',
    introLine,
    `- ${b.dateLabel}: ${effectiveDateLabel}`,
    `- ${b.timeLabel}: ${params.startTime} – ${params.endTime}${clockSuffix} (${params.durationMin} ${b.minUnit})`,
    `- ${b.categoryLabel}: ${effectiveCat}`,
    `- ${b.vehicleLabel}: ${params.vehicleLabel}`,
    ...(params.pickupAddress ? [`- ${b.pickupLabel}: ${params.pickupLabel} (${params.pickupAddress})`] : []),
    ...(params.reason?.trim() || lang === 'de' ? [`- Info: ${cleanReason}`] : []),
    '',
    `${b.openPortalButton}: ${portalUrl}`,
    '',
    `${b.unsubscribeAction}: ${unsubscribeUrl}`,
  ].join('\n');

  const html = `
    <div ${localizedEmailWrapperAttrs(lang)} style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px; ${localizedEmailStyleAlign(lang)}">
      <h2 style="margin: 0 0 12px; color: #be123c;">${escapeHtml(
        lang === 'de'
          ? params.isSchoolAbsence
            ? 'Ausfallbedingte Terminabsage durch deine Fahrschule'
            : 'Fahrstunde abgesagt / in Neuplanung'
          : b.cancelledHeading,
      )}</h2>
      <p style="font-size: 14px; line-height: 1.6;">${escapeHtml(b.greeting(params.studentName))}</p>
      <p style="font-size: 14px; line-height: 1.6;">${escapeHtml(introLine)}</p>
      <div style="background: #fff1f2; border: 1px solid #fecdd3; border-radius: 10px; padding: 14px; margin: 14px 0; font-size: 13px; line-height: 1.7;">
        <div><strong>${escapeHtml(b.dateLabel)}:</strong> ${escapeHtml(effectiveDateLabel)}</div>
        <div><strong>${escapeHtml(b.timeLabel)}:</strong> ${escapeHtml(params.startTime)} – ${escapeHtml(params.endTime)}${escapeHtml(clockSuffix)} (${params.durationMin} ${escapeHtml(b.minUnit)})</div>
        <div><strong>${escapeHtml(b.categoryLabel)}:</strong> ${escapeHtml(effectiveCat)}</div>
        <div><strong>${escapeHtml(b.vehicleLabel)}:</strong> ${escapeHtml(params.vehicleLabel)}</div>
        ${
          params.pickupAddress
            ? `<div><strong>${escapeHtml(b.pickupLabel)}:</strong> ${escapeHtml(params.pickupLabel)} (${escapeHtml(params.pickupAddress)})</div>`
            : ''
        }
        ${params.reason?.trim() || lang === 'de' ? `<div><strong>Info:</strong> ${escapeHtml(cleanReason)}</div>` : ''}
      </div>
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(portalUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 10px;">
          ${escapeHtml(b.openPortalButton)}
        </a>
      </p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="font-size: 11px; color: #64748b; line-height: 1.5;">
        ${escapeHtml(b.unsubscribeTitle)}<br/>
        <a href="${escapeHtml(unsubscribeUrl)}" style="color: #0f766e;">${escapeHtml(b.unsubscribeAction)}</a>
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'ride_cancelled_notice',
      meta: {
        lessonId: params.lessonId,
        studentId: params.studentId,
        unsubscribeUrl,
      },
    },
    cfg,
  );
}

export async function sendRideReassignedEmail(params: {
  to: string;
  studentId: string;
  lessonId: string;
  studentName: string;
  newInstructorName: string;
  originalInstructorName: string;
  lessonDate: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category?: RideCategory;
  categoryLabel: string;
  language?: SupportedLanguage;
  vehicleLabel: string;
  pickupLabel: string;
  pickupAddress: string;
  dropoffLabel: string;
  dropoffAddress: string;
  note?: string | null;
  unsubscribeToken: string;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const lang = normalizeSupportedLanguage(params.language);
  const b = getEmailBundle(lang);
  const unsubscribeUrl = buildReminderUnsubscribeUrl(params.unsubscribeToken, lang);
  const portalUrl = `${getFrontendOrigin()}/`;
  const effectiveEndTime =
    params.endTime ||
    minutesToTime(timeToMinutes(params.startTime) + Math.max(15, params.durationMin));
  const cleanNote = params.note?.trim() || null;
  const effectiveDateLabel =
    lang !== 'de' ? formatWeekdayDateLocalized(params.lessonDate, lang) : params.dateLabel;
  const effectiveCat =
    lang !== 'de' && params.category
      ? translateRideCategory(params.category, lang)
      : params.categoryLabel;

  const icsParams: SingleLessonIcsParams = {
    lessonId: params.lessonId,
    lessonDate: params.lessonDate,
    startTime: params.startTime,
    endTime: effectiveEndTime,
    durationMin: params.durationMin,
    category: params.category,
    categoryLabel: effectiveCat,
    language: lang,
    instructorName: params.newInstructorName,
    studentName: params.studentName,
    vehicleLabel: params.vehicleLabel,
    pickupLabel: params.pickupLabel,
    pickupAddress: params.pickupAddress,
    dropoffLabel: params.dropoffLabel,
    dropoffAddress: params.dropoffAddress,
  };
  const icsAttachment: OutgoingEmailAttachment = buildSingleLessonIcs(icsParams);

  const subject =
    lang === 'de'
      ? `Vertretung für deine Fahrstunde: ${effectiveDateLabel}, ${params.startTime} Uhr · mit ${params.newInstructorName}`
      : b.reassignedSubject(effectiveDateLabel, params.startTime, params.newInstructorName);
  const pickupDisplay = params.pickupAddress
    ? `${params.pickupLabel} (${params.pickupAddress})`
    : params.pickupLabel;
  const dropoffDisplay = params.dropoffAddress
    ? `${params.dropoffLabel} (${params.dropoffAddress})`
    : params.dropoffLabel;
  const clockSuffix = b.hoursClockSuffix ? ` ${b.hoursClockSuffix}` : '';

  const text = [
    b.greeting(params.studentName),
    '',
    b.reassignedIntro(params.newInstructorName, params.originalInstructorName),
    `- ${b.dateLabel}: ${effectiveDateLabel}`,
    `- ${b.timeLabel}: ${params.startTime} – ${effectiveEndTime}${clockSuffix} (${params.durationMin} ${b.minUnit})`,
    `- ${b.subInstructorLabel}: ${params.newInstructorName}`,
    `- ${b.vehicleLabel}: ${params.vehicleLabel}`,
    `- ${b.pickupLabel}: ${pickupDisplay}`,
    `- ${b.dropoffLabel}: ${dropoffDisplay}`,
    ...(cleanNote ? [`- Info: ${cleanNote}`] : []),
    '',
    b.icsAttachedHint,
    `${b.openPortalButton}: ${portalUrl}`,
    '',
    `${b.unsubscribeAction}: ${unsubscribeUrl}`,
  ].join('\n');

  const html = `
    <div ${localizedEmailWrapperAttrs(lang)} style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px; ${localizedEmailStyleAlign(lang)}">
      <h2 style="margin: 0 0 12px; color: #0f766e;">${escapeHtml(b.reassignedHeading)}</h2>
      <p style="font-size: 14px; line-height: 1.6;">${escapeHtml(b.greeting(params.studentName))}</p>
      <p style="font-size: 14px; line-height: 1.6;">${escapeHtml(
        b.reassignedIntro(params.newInstructorName, params.originalInstructorName),
      )}</p>
      <div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 10px; padding: 14px; margin: 14px 0; font-size: 13px; line-height: 1.7;">
        <div><strong>${escapeHtml(b.dateLabel)}:</strong> ${escapeHtml(effectiveDateLabel)}</div>
        <div><strong>${escapeHtml(b.timeLabel)}:</strong> ${escapeHtml(params.startTime)} – ${escapeHtml(
          effectiveEndTime,
        )}${escapeHtml(clockSuffix)} (${params.durationMin} ${escapeHtml(b.minUnit)})</div>
        <div><strong>${escapeHtml(b.subInstructorLabel)}:</strong> ${escapeHtml(params.newInstructorName)}</div>
        <div><strong>${escapeHtml(b.categoryLabel)}:</strong> ${escapeHtml(effectiveCat)}</div>
        <div><strong>${escapeHtml(b.vehicleLabel)}:</strong> ${escapeHtml(params.vehicleLabel)}</div>
        <div><strong>${escapeHtml(b.pickupLabel)}:</strong> ${escapeHtml(pickupDisplay)}</div>
        <div><strong>${escapeHtml(b.dropoffLabel)}:</strong> ${escapeHtml(dropoffDisplay)}</div>
        ${cleanNote ? `<div><strong>Info:</strong> ${escapeHtml(cleanNote)}</div>` : ''}
      </div>
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(portalUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 10px;">
          ${escapeHtml(b.openPortalButton)}
        </a>
      </p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="font-size: 11px; color: #64748b; line-height: 1.5;">
        ${escapeHtml(b.unsubscribeTitle)}<br/>
        <a href="${escapeHtml(unsubscribeUrl)}" style="color: #0f766e;">${escapeHtml(b.unsubscribeAction)}</a>
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'ride_reassigned_notice',
      attachments: [icsAttachment],
      meta: {
        lessonId: params.lessonId,
        studentId: params.studentId,
        unsubscribeUrl,
      },
    },
    cfg,
  );
}

export interface WeeklyPlanEmailLessonItem {
  lessonId: string;
  lessonDate: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  categoryLabel: string;
  lessonTopic?: string | null;
  vehicleLabel: string;
  instructorName: string;
  pickupLabel: string;
  pickupAddress: string;
  dropoffLabel: string;
  dropoffAddress: string;
  buddyFirstName?: string | null;
}

export async function sendWeeklyPlanPublishedEmail(params: {
  to: string;
  studentId: string;
  studentName: string;
  instructorName: string;
  schoolName?: string | null;
  lessons: WeeklyPlanEmailLessonItem[];
  unsubscribeToken: string;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const unsubscribeUrl = buildReminderUnsubscribeUrl(params.unsubscribeToken);
  const portalUrl = `${getFrontendOrigin()}/`;
  const sorted = [...params.lessons].sort((a, b) =>
    a.lessonDate !== b.lessonDate
      ? a.lessonDate.localeCompare(b.lessonDate)
      : a.startTime.localeCompare(b.startTime),
  );
  const icsParams: SingleLessonIcsParams[] = sorted.map((l) => ({
    lessonId: l.lessonId,
    lessonDate: l.lessonDate,
    startTime: l.startTime,
    endTime: l.endTime,
    durationMin: l.durationMin,
    categoryLabel: l.categoryLabel,
    lessonTopic: l.lessonTopic ?? null,
    vehicleLabel: l.vehicleLabel,
    studentName: params.studentName,
    instructorName: l.instructorName || params.instructorName,
    pickupLabel: l.pickupLabel,
    pickupAddress: l.pickupAddress,
    dropoffLabel: l.dropoffLabel,
    dropoffAddress: l.dropoffAddress,
    buddyFirstName: l.buddyFirstName ?? null,
  }));
  const attachment = buildMultiLessonIcs(
    icsParams,
    params.schoolName?.trim()
      ? `${params.schoolName.trim()} Wochenplan`
      : 'Fahrschulen RoutePilot Wochenplan',
  );

  const count = sorted.length;
  const firstLabel = sorted[0]?.dateLabel ?? '';
  const lastLabel = sorted[sorted.length - 1]?.dateLabel ?? firstLabel;
  const rangeText =
    firstLabel && lastLabel && firstLabel !== lastLabel
      ? `${firstLabel} bis ${lastLabel}`
      : firstLabel;

  const subject = `Neuer Wochenplan freigegeben: ${count} Fahrstunde${count === 1 ? '' : 'n'}${
    rangeText ? ` (${rangeText})` : ''
  }`;

  const textItems = sorted.map((l, idx) => {
    const pickupText = `${l.pickupLabel}${l.pickupAddress ? ` (${l.pickupAddress})` : ''}`;
    const buddyText = l.buddyFirstName?.trim()
      ? ` | Direkte Übergabe mit ${l.buddyFirstName.trim()}`
      : '';
    return `${idx + 1}. ${l.dateLabel}, ${l.startTime}–${l.endTime} Uhr (${l.durationMin} Min.) · ${l.categoryLabel}${
      l.lessonTopic?.trim() ? ` (${l.lessonTopic.trim()})` : ''
    } · ${l.vehicleLabel} · Abholung: ${pickupText}${buddyText}`;
  });

  const text = [
    `Hallo ${params.studentName},`,
    '',
    `dein Fahrlehrer ${params.instructorName} hat deinen aktuellen Wochenplan mit ${count} neuen Fahrstunde${
      count === 1 ? '' : 'n'
    } freigegeben:`,
    '',
    ...textItems,
    '',
    'Im Anhang findest du die gebündelte Kalenderdatei (.ics) mit allen Terminen.',
    `Alle Details & Treffpunkte im Schüler-Portal: ${portalUrl}`,
    '',
    '---',
    'Keine Termin-E-Mails mehr erhalten? 1-Klick-Abmeldung:',
    unsubscribeUrl,
  ].join('\n');

  const htmlRows = sorted
    .map((l) => {
      const pickupDisplay = l.pickupAddress
        ? `${l.pickupLabel} (${l.pickupAddress})`
        : l.pickupLabel;
      return `
        <tr>
          <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top;">
            <strong>${escapeHtml(l.dateLabel)}</strong><br/>
            <span style="font-family: monospace; font-size: 12px;">${escapeHtml(l.startTime)}–${escapeHtml(l.endTime)} (${l.durationMin} Min.)</span>
          </td>
          <td style="padding: 8px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top;">
            <div><strong>${escapeHtml(l.categoryLabel)}</strong>${l.lessonTopic?.trim() ? ` · ${escapeHtml(l.lessonTopic.trim())}` : ''}</div>
            <div style="font-size: 12px; color: #475569;">Fahrzeug: ${escapeHtml(l.vehicleLabel)}</div>
            <div style="font-size: 12px; color: #475569;">Abholort: ${escapeHtml(pickupDisplay)}</div>
            ${
              l.buddyFirstName?.trim()
                ? `<div style="font-size: 11px; color: #166534; font-weight: 600;">Fahrgemeinschaft: Direkte Übergabe mit ${escapeHtml(l.buddyFirstName.trim())}</div>`
                : ''
            }
          </td>
        </tr>
      `.trim();
    })
    .join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 620px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #0f766e;">Dein neuer Wochenplan (${count} Termine)</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${escapeHtml(params.studentName)}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        dein Fahrlehrer <strong>${escapeHtml(params.instructorName)}</strong> hat deine neuen Fahrstunden${
          rangeText ? ` (${escapeHtml(rangeText)})` : ''
        } verbindlich freigegeben:
      </p>
      <table style="width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 13px; border: 1px solid #cbd5e1; border-radius: 8px;">
        <thead>
          <tr style="background: #f1f5f9; text-align: left;">
            <th style="padding: 8px 10px; border-bottom: 1px solid #cbd5e1;">Datum &amp; Uhrzeit</th>
            <th style="padding: 8px 10px; border-bottom: 1px solid #cbd5e1;">Details &amp; Abholung</th>
          </tr>
        </thead>
        <tbody>
          ${htmlRows}
        </tbody>
      </table>
      <p style="font-size: 12px; color: #334155; background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; padding: 10px 12px;">
        <strong>Kombi-Kalenderdatei (.ics) im Anhang:</strong> Enthält alle ${count} Termine gebündelt für Apple, Google oder Outlook.
      </p>
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(portalUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 10px;">
          Schüler-Portal öffnen
        </a>
      </p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="font-size: 11px; color: #64748b; line-height: 1.5;">
        Du möchtest keine automatischen Termin-E-Mails erhalten?<br/>
        <a href="${escapeHtml(unsubscribeUrl)}" style="color: #0f766e;">Terminerinnerungen mit 1 Klick abbestellen</a>
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'weekly_plan_published',
      attachments: [attachment],
      meta: {
        studentId: params.studentId,
        unsubscribeUrl,
      },
    },
    cfg,
  );
}

export async function sendSlotSwapOfferEmail(params: {
  to: string;
  studentId: string;
  studentName: string;
  instructorName: string;
  schoolName?: string | null;
  lessonDate?: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category?: RideCategory;
  categoryLabel: string;
  lessonTopic?: string | null;
  lessonTopicI18nKey?: string | null;
  language?: SupportedLanguage;
  vehicleLabel: string;
  pickupAddress: string;
  offerToken: string;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const lang = normalizeSupportedLanguage(params.language);
  const b = getEmailBundle(lang);
  const offerUrl = `${getFrontendOrigin()}/#/slot-swap-offer?token=${encodeURIComponent(
    params.offerToken,
  )}${lang !== 'de' ? `&lang=${encodeURIComponent(lang)}` : ''}`;
  const firstName = params.studentName.trim().split(/\s+/)[0] || params.studentName.trim();
  const translatedCat =
    lang !== 'de' && params.category
      ? translateRideCategory(params.category, lang)
      : params.categoryLabel;
  const translatedTopic = params.lessonTopic?.trim()
    ? lang !== 'de'
      ? (translateLessonTopic(params.lessonTopic.trim(), lang, params.lessonTopicI18nKey) ??
          params.lessonTopic.trim())
      : params.lessonTopic.trim()
    : null;
  const effectiveDateLabel =
    lang !== 'de' && params.lessonDate
      ? formatWeekdayDateLocalized(params.lessonDate, lang)
      : params.dateLabel;
  const topicText = translatedTopic ? ` (${translatedTopic})` : '';
  const clockSuffix = b.hoursClockSuffix ? ` ${b.hoursClockSuffix}` : '';
  const subject =
    lang === 'de'
      ? `Freigewordener Termin am ${effectiveDateLabel} um ${params.startTime} Uhr · ${params.instructorName}`
      : b.slotSwapSubject(effectiveDateLabel, params.startTime, params.endTime);

  const text = [
    b.greeting(firstName),
    '',
    `${params.instructorName}${params.schoolName ? ` (${params.schoolName})` : ''}: ${b.slotSwapIntro}`,
    `${b.dateLabel}: ${effectiveDateLabel}`,
    `${b.timeLabel}: ${params.startTime}–${params.endTime}${clockSuffix} (${params.durationMin} ${b.minUnit})`,
    `${b.categoryLabel}: ${translatedCat}${topicText}`,
    `${b.vehicleLabel}: ${params.vehicleLabel}`,
    `${b.pickupLabel}: ${params.pickupAddress || '—'}`,
    '',
    `${b.slotSwapCta}:`,
    offerUrl,
  ].join('\n');

  const html = `
    <div ${localizedEmailWrapperAttrs(lang)} style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 580px; margin: 0 auto; padding: 20px; ${localizedEmailStyleAlign(lang)}">
      <h2 style="margin: 0 0 12px; color: #0f766e;">${escapeHtml(b.slotSwapHeading)}</h2>
      <p style="font-size: 14px; line-height: 1.6;">${escapeHtml(b.greeting(firstName))}</p>
      <p style="font-size: 14px; line-height: 1.6;">
        <strong>${escapeHtml(params.instructorName)}</strong>${
          params.schoolName ? ` (${escapeHtml(params.schoolName)})` : ''
        } · ${escapeHtml(b.slotSwapIntro)}
      </p>
      <div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 12px; padding: 14px 16px; margin: 14px 0; font-size: 13px; color: #115e59; line-height: 1.65;">
        <div><strong>${escapeHtml(b.dateLabel)}:</strong> ${escapeHtml(effectiveDateLabel)}</div>
        <div><strong>${escapeHtml(b.timeLabel)}:</strong> ${escapeHtml(params.startTime)}–${escapeHtml(params.endTime)}${escapeHtml(clockSuffix)} (${params.durationMin} ${escapeHtml(b.minUnit)})</div>
        <div><strong>${escapeHtml(b.categoryLabel)}:</strong> ${escapeHtml(translatedCat)}${translatedTopic ? ` (${escapeHtml(translatedTopic)})` : ''}</div>
        <div><strong>${escapeHtml(b.vehicleLabel)}:</strong> ${escapeHtml(params.vehicleLabel)}</div>
        <div><strong>${escapeHtml(b.pickupLabel)}:</strong> ${escapeHtml(params.pickupAddress || '—')}</div>
      </div>
      <p style="margin: 20px 0;">
        <a href="${escapeHtml(offerUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 20px; border-radius: 10px;">
          ${escapeHtml(b.slotSwapCta)}
        </a>
      </p>
      <p style="font-size: 12px; color: #64748b; word-break: break-all;">${escapeHtml(offerUrl)}</p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'slot_swap_offer',
      meta: { studentId: params.studentId, offerUrl },
    },
    cfg,
  );
}

export async function sendSlotSwapFilledStaffNoticeEmail(params: {
  to: string;
  recipientName: string;
  studentName: string;
  instructorName: string;
  lessonDate: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  vehicleLabel: string;
  pickupAddress: string;
  feeWaived: boolean;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const calendarUrl = buildInstructorCalendarUrl(params.lessonDate);
  const subject = `Storno-Slot am ${params.dateLabel} um ${params.startTime} Uhr wurde automatisch übernommen`;

  const text = [
    `Hallo ${params.recipientName},`,
    '',
    `der Storno-Slot am ${params.dateLabel} um ${params.startTime}–${params.endTime} Uhr (${params.instructorName}) wurde automatisch von ${params.studentName} übernommen.`,
    `Fahrzeug: ${params.vehicleLabel}`,
    `Abholung: ${params.pickupAddress || 'Wie vereinbart'}`,
    ...(params.feeWaived
      ? ['Ausfallgebühr: Für den ursprünglichen Fahrschüler automatisch auf gebührenfrei gesetzt.']
      : []),
    '',
    `Im Kalender öffnen:`,
    calendarUrl,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #047857;">Storno-Slot automatisch neu besetzt</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${escapeHtml(params.recipientName)}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        Storno-Slot am <strong>${escapeHtml(params.dateLabel)}</strong> um <strong>${escapeHtml(params.startTime)}–${escapeHtml(params.endTime)} Uhr</strong> wurde automatisch von <strong>${escapeHtml(params.studentName)}</strong> übernommen.
      </p>
      <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 13px; color: #065f46; line-height: 1.6;">
        <div><strong>Fahrlehrer:</strong> ${escapeHtml(params.instructorName)}</div>
        <div><strong>Fahrzeug:</strong> ${escapeHtml(params.vehicleLabel)}</div>
        <div><strong>Abholort:</strong> ${escapeHtml(params.pickupAddress || 'Wie vereinbart')}</div>
        ${
          params.feeWaived
            ? '<div><strong>Gebührenstatus:</strong> Ursprüngliche Absage automatisch auf <em>gebührenfrei</em> gesetzt.</div>'
            : ''
        }
      </div>
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(calendarUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 10px;">
          Im Kalender anzeigen
        </a>
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'slot_swap_filled_notice',
    },
    cfg,
  );
}

export async function sendSlotSwapFeeWaivedStudentEmail(params: {
  to: string;
  studentName: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const firstName = params.studentName.trim().split(/\s+/)[0] || params.studentName.trim();
  const portalUrl = getFrontendOrigin();
  const subject = `Ausfallgebühr entfällt · Dein abgesagter Termin am ${params.dateLabel} wurde übernommen`;

  const text = [
    `Hallo ${firstName},`,
    '',
    `gute Nachricht: Dein abgesagter Fahrtermin am ${params.dateLabel} (${params.startTime}–${params.endTime} Uhr) konnte automatisch an einen anderen Fahrschüler vermittelt werden.`,
    `Die Ausfallgebühr entfällt daher vollständig für dich.`,
    '',
    `Zum Schüler-Portal:`,
    portalUrl,
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 560px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 12px; color: #047857;">Dein Termin wurde übernommen – Ausfallgebühr entfällt</h2>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${escapeHtml(firstName)}</strong>,</p>
      <p style="font-size: 14px; line-height: 1.6;">
        dein abgesagter Fahrtermin am <strong>${escapeHtml(params.dateLabel)}</strong> (${escapeHtml(params.startTime)}–${escapeHtml(params.endTime)} Uhr) wurde über unseren automatischen Slot-Tausch von einem anderen Fahrschüler übernommen.
      </p>
      <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 13px; color: #065f46;">
        Es fällt <strong>keine Ausfallgebühr</strong> an.
      </div>
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(portalUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 10px;">
          Schüler-Portal öffnen
        </a>
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'slot_swap_fee_waived_notice',
    },
    cfg,
  );
}

export interface WeeklyBriefingEmailDayRow {
  date: string;
  weekdayLabel: string;
  lessonCount: number;
  practicalMinutes: number;
  maxDailyPracticalMinutes: number;
  isHighLoad: boolean;
  limitExceeded: boolean;
  firstStartTime: string | null;
  firstPickupLabel: string | null;
  lastEndTime: string | null;
  vehicleLabels: string[];
  manualVehicleHint: string | null;
}

export async function sendWeeklyInstructorBriefingEmail(params: {
  to: string;
  instructorId: string;
  instructorName: string;
  schoolName?: string | null;
  weekKey: string;
  weekStartLabel: string;
  weekEndLabel: string;
  publishedLessonsCount: number;
  publishedPracticalMinutes: number;
  unpublishedDraftCount: number;
  days: WeeklyBriefingEmailDayRow[];
  exams: Array<{
    examDateLabel: string;
    startTime: string;
    endTime: string;
    locationLabel: string;
    studentNames: string[];
  }>;
  timeBlocks: Array<{
    blockDateLabel: string;
    startTime: string;
    endTime: string;
    categoryLabel: string;
    title: string;
  }>;
  hasAnyManualWeekVehicle: boolean;
  mondayCalendarUrl: string;
  icalFeedEnabled: boolean;
  isTest?: boolean;
  config?: EffectiveSmtpConfig;
}): Promise<void> {
  const cfg = params.config ?? (await getEffectiveSmtpConfig());
  const prefix = params.isTest ? '[Test] ' : '';
  const subject = `${prefix}Wochenbriefing ${params.weekKey} (${params.weekStartLabel}–${params.weekEndLabel}) · ${params.publishedLessonsCount} Fahrstunden`;
  const settingsUrl = `${getFrontendOrigin()}/#/settings`;

  const dayTextLines = params.days.map((d) => {
    if (d.lessonCount === 0) {
      return `- ${d.weekdayLabel}: Keine freigegebenen Fahrstunden${d.manualVehicleHint ? ` (${d.manualVehicleHint})` : ''}`;
    }
    const vehText = d.vehicleLabels.length > 0 ? ` | Fzg: ${d.vehicleLabels.join(', ')}` : '';
    const manualHint = d.manualVehicleHint ? ` [${d.manualVehicleHint}]` : '';
    const loadFlag = d.limitExceeded
      ? ` [ACHTUNG: §28 FahrlG ${d.practicalMinutes}/${d.maxDailyPracticalMinutes} Min.!]`
      : d.isHighLoad
        ? ` [Hohe Auslastung: ${d.practicalMinutes}/${d.maxDailyPracticalMinutes} Min.]`
        : '';
    return `- ${d.weekdayLabel}: ${d.lessonCount} Std. (${d.practicalMinutes} Min.) | Erster Termin: ${d.firstStartTime ?? '–'} (${d.firstPickupLabel ?? '–'}) | Ende: ${d.lastEndTime ?? '–'}${vehText}${manualHint}${loadFlag}`;
  });

  const text = [
    `Hallo ${params.instructorName},`,
    '',
    `hier ist dein kompaktes Wochenbriefing für ${params.weekKey} (${params.weekStartLabel} – ${params.weekEndLabel})${params.schoolName ? ` · ${params.schoolName}` : ''}:`,
    `Freigegebene Fahrstunden: ${params.publishedLessonsCount} (${params.publishedPracticalMinutes} Min.)`,
    ...(params.unpublishedDraftCount > 0
      ? [`Hinweis: Es liegen noch ${params.unpublishedDraftCount} unveröffentlichte Entwurfs-Termine vor.`]
      : []),
    ...(params.hasAnyManualWeekVehicle ? ['Hinweis: Schaltwagen-Woche / Schaltwagen-Einsatz aktiv.'] : []),
    '',
    'Tages-Überblick (Mo–So):',
    ...dayTextLines,
    ...(params.exams.length > 0
      ? [
          '',
          'Prüfungstage:',
          ...params.exams.map(
            (e) =>
              `- ${e.examDateLabel}, ${e.startTime}–${e.endTime} (${e.locationLabel}): ${e.studentNames.join(', ') || 'Prüfling'}`,
          ),
        ]
      : []),
    ...(params.timeBlocks.length > 0
      ? [
          '',
          'Theorie & Wochen-Zeitblöcke:',
          ...params.timeBlocks.map(
            (tb) =>
              `- ${tb.blockDateLabel}, ${tb.startTime}–${tb.endTime} [${tb.categoryLabel}]: ${tb.title}`,
          ),
        ]
      : []),
    '',
    `Montag öffnen: ${params.mondayCalendarUrl}`,
    `Persönliches WebCal/iCal-Abo: ${
      params.icalFeedEnabled ? 'Aktiviert (Änderungen erscheinen automatisch auf dem Smartphone).' : 'In Einstellungen aktivierbar.'
    }`,
    `Wochenbriefing verwalten / deaktivieren: ${settingsUrl}`,
  ].join('\n');

  const htmlDayRows = params.days
    .map((d) => {
      const loadBadge = d.limitExceeded
        ? `<span style="display:inline-block;background:#fee2e2;color:#991b1b;font-size:11px;font-weight:600;padding:1px 6px;border-radius:6px;">§ 28 FahrlG Limit (${d.practicalMinutes}/${d.maxDailyPracticalMinutes} Min.)</span>`
        : d.isHighLoad
          ? `<span style="display:inline-block;background:#fef3c7;color:#92400e;font-size:11px;font-weight:600;padding:1px 6px;border-radius:6px;">Nahe 495-Min.-Limit (${d.practicalMinutes} Min.)</span>`
          : '';
      return `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;white-space:nowrap;vertical-align:top;">
            <strong>${escapeHtml(d.weekdayLabel)}</strong><br/>
            <span style="font-size:11px;color:#64748b;">${d.lessonCount} Termine · ${d.practicalMinutes} Min.</span>
          </td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;vertical-align:top;font-size:12px;">
            ${
              d.lessonCount > 0
                ? `<div><strong>Start:</strong> ${escapeHtml(d.firstStartTime ?? '–')} (${escapeHtml(d.firstPickupLabel ?? '–')}) · <strong>Ende:</strong> ${escapeHtml(d.lastEndTime ?? '–')}</div>
                   ${d.vehicleLabels.length > 0 ? `<div style="color:#475569;">Fahrzeug(e): ${escapeHtml(d.vehicleLabels.join(', '))}</div>` : ''}`
                : '<span style="color:#94a3b8;">Keine freigegebenen Fahrstunden</span>'
            }
            ${d.manualVehicleHint ? `<div style="color:#4338ca;font-weight:600;font-size:11px;">${escapeHtml(d.manualVehicleHint)}</div>` : ''}
            ${loadBadge ? `<div style="margin-top:3px;">${loadBadge}</div>` : ''}
          </td>
        </tr>
      `.trim();
    })
    .join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; max-width: 640px; margin: 0 auto; padding: 20px;">
      <h2 style="margin: 0 0 8px; color: #0f766e;">Dein Wochenbriefing ${escapeHtml(params.weekKey)}</h2>
      <p style="margin: 0 0 14px; font-size: 13px; color: #475569;">
        ${escapeHtml(params.weekStartLabel)} – ${escapeHtml(params.weekEndLabel)}${params.schoolName ? ` · ${escapeHtml(params.schoolName)}` : ''}
      </p>
      <p style="font-size: 14px; line-height: 1.6;">Hallo <strong>${escapeHtml(params.instructorName)}</strong>,</p>
      <div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 12px; padding: 12px 14px; margin: 12px 0; font-size: 13px; color: #115e59;">
        <strong>Wochen-Summe (freigegeben):</strong> ${params.publishedLessonsCount} Fahrstunden · ${params.publishedPracticalMinutes} Unterrichtsminuten
        ${params.hasAnyManualWeekVehicle ? '<br/><strong>Fahrzeug-Hinweis:</strong> Schaltwagen-Woche / Schaltwagen-Einsatz aktiv.' : ''}
      </div>
      ${
        params.unpublishedDraftCount > 0
          ? `<div style="background: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px; padding: 10px 12px; margin: 12px 0; font-size: 12px; color: #92400e;">
               <strong>Entwurf-Hinweis:</strong> Es liegen noch <strong>${params.unpublishedDraftCount}</strong> unveröffentlichte Entwurfs-Termine vor (im Kalender bei Bedarf freigeben).
             </div>`
          : ''
      }
      <table style="width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 13px; border: 1px solid #cbd5e1;">
        <thead>
          <tr style="background: #f1f5f9; text-align: left;">
            <th style="padding: 8px 10px; border-bottom: 1px solid #cbd5e1;">Tag &amp; Pensum</th>
            <th style="padding: 8px 10px; border-bottom: 1px solid #cbd5e1;">Start / Ende, Fahrzeug &amp; Auslastung</th>
          </tr>
        </thead>
        <tbody>
          ${htmlDayRows}
        </tbody>
      </table>
      ${
        params.exams.length > 0
          ? `<div style="background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 12px; color: #312e81;">
               <strong>Prüfungstage (${params.exams.length}):</strong>
               <ul style="margin: 6px 0 0 18px; padding: 0;">
                 ${params.exams
                   .map(
                     (e) =>
                       `<li>${escapeHtml(e.examDateLabel)}, ${escapeHtml(e.startTime)}–${escapeHtml(e.endTime)} (${escapeHtml(e.locationLabel)}): ${escapeHtml(e.studentNames.join(', ') || 'Prüfling')}</li>`,
                   )
                   .join('')}
               </ul>
             </div>`
          : ''
      }
      ${
        params.timeBlocks.length > 0
          ? `<div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: 12px; color: #334155;">
               <strong>Theorie &amp; Wochen-Zeitblöcke (${params.timeBlocks.length}):</strong>
               <ul style="margin: 6px 0 0 18px; padding: 0;">
                 ${params.timeBlocks
                   .map(
                     (tb) =>
                       `<li>${escapeHtml(tb.blockDateLabel)}, ${escapeHtml(tb.startTime)}–${escapeHtml(tb.endTime)} (${escapeHtml(tb.categoryLabel)}): ${escapeHtml(tb.title)}</li>`,
                   )
                   .join('')}
               </ul>
             </div>`
          : ''
      }
      <p style="margin: 18px 0;">
        <a href="${escapeHtml(params.mondayCalendarUrl)}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-weight: 600; padding: 10px 18px; border-radius: 10px;">
          Montag öffnen
        </a>
      </p>
      <p style="font-size: 12px; color: #475569; background: #f8fafc; border-radius: 8px; padding: 10px 12px;">
        <strong>WebCal / iCal-Abo:</strong> ${
          params.icalFeedEnabled
            ? 'Dein persönlicher Live-Kalender-Feed ist aktiv – Verschiebungen synchronisieren sich automatisch auf deinem Smartphone.'
            : 'Tipp: In deinen Einstellungen kannst du deinen Live-Kalender-Feed (WebCal / iCal) für Smartphone &amp; Outlook aktivieren.'
        }
      </p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 18px 0;" />
      <p style="font-size: 11px; color: #64748b;">
        Dieses optionale Wochenbriefing kannst du jederzeit in deinem RoutePilot-Profil (<a href="${escapeHtml(settingsUrl)}" style="color: #0f766e;">Einstellungen</a>) anpassen oder ausschalten.
      </p>
    </div>
  `.trim();

  await dispatchEmail(
    {
      to: params.to,
      subject,
      text,
      html,
      kind: 'weekly_instructor_briefing',
      meta: {
        instructorId: params.instructorId,
        weekKey: params.weekKey,
      },
    },
    cfg,
  );
}
