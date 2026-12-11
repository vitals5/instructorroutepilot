import type {
  AdminAiDiagnosticDetailDto,
  AdminAiDiagnosticsListResponseDto,
  AdminAiUsageReportDto,
  AdminBackupsOverviewDto,
  AdminLegalOverviewDto,
  AdminSettingsDto,
  AdminSmtpSettingsDto,
  AdminSmtpTestResultDto,
  AdminStatsDto,
  AdminUserRow,
  AiDiagnosticStatus,
  AiPlanJobLatestResponseDto,
  AiPlanJobPollResponseDto,
  AiPlanJobStartResponseDto,
  AiPlanProposal,
  AiPlanRollbackPayload,
  AiPlanRollbackPreviewDto,
  AiPlanRollbackResponseDto,
  AiPlanningBatchDto,
  AiPlanningOptions,
  AiUsageFeature,
  AlternatingVehicleWizardPayload,
  AutoSlotSwapConfigDto,
  B197ExamGuardMode,
  B197ProgressSummaryDto,
  CompetencyAreaConfigDto,
  CompetencyStatus,
  ReportAiDiagnosticPayload,
  ReportAiDiagnosticResponseDto,
  AuthUser,
  AvailabilityReminderCoverageResponseDto,
  AvailabilitySlotDto,
  BackupConfigDto,
  BackupItemDto,
  BackupRestoreResultDto,
  BackupVerifyResultDto,
  BillingSyncResponseDto,
  BillingSyncStatus,
  BlockedPeriodDto,
  BranchDto,
  BroadcastGapOffersResponseDto,
  CalendarFeedSettingsDto,
  CancellationPolicyDto,
  CopyPrevWeekTimeBlocksPayload,
  CopyPrevWeekTimeBlocksResponseDto,
  CreateExamSessionPayload,
  CreateExamSessionResponse,
  CreateScheduleTimeBlockPayload,
  CreateVehicleAvailabilityRulePayload,
  CsvDuplicateStrategy,
  CsvGeocodingStatusDto,
  CsvImportArchiveDecisionDto,
  CsvImportBatchSummaryDto,
  CsvImportExecuteResultDto,
  CsvImportMode,
  CsvImportPreviewResponseDto,
  CsvMappingConfig,
  CsvMappingTemplateDto,
  CsvSuggestMappingResponseDto,
  CsvUploadSessionResponseDto,
  DelayNoticeResponseDto,
  DiskSpaceInfoDto,
  DrivingSchoolDto,
  EfficiencyReportResponseDto,
  ElectricSeasonProfile,
  EndOfDayAnchorType,
  EndOfDayWeight,
  ExamSessionDto,
  ExternalMessagingChannel,
  ExternalMessagingProvider,
  FahrlgComplianceConfig,
  FahrlgDailyStatusDto,
  FahrlgEnforcementMode,
  FahrlgProtocolReportDto,
  FindBestSlotsRequest,
  FindBestSlotsResponse,
  GapFillerRequestDto,
  GapFillerSearchResponseDto,
  HandoffAffectedStudentDto,
  InactiveStudentRetentionOverview,
  InstructorAbsenceApplyPayload,
  InstructorAbsenceApplyResponseDto,
  InstructorAbsencePreviewPayload,
  InstructorAbsencePreviewResponseDto,
  InstructorCostProfileDto,
  InstructorProfileDto,
  InstructorWorkspaceDto,
  IntensiveDropoffLocationType,
  IntensiveWeekdayWindow,
  LegalDocType,
  LegalDocumentDto,
  LegalOperatorConfigDto,
  LessonTopicTemplateDto,
  LicenseClass,
  MessagingChannel,
  MyConsentsResponseDto,
  NightRideRuleMode,
  NotificationLogDto,
  NotificationLogStatus,
  OpenBookingSlotDto,
  OpenRouterModelInfo,
  OpenRouterReasoningEffort,
  PlannableRideCategory,
  PlannedRideDto,
  PublishRidesPayload,
  PublishRidesResponseDto,
  PushOverviewDto,
  PushSubscriptionDto,
  PushTestResultDto,
  RecordExamResultPayload,
  RecordExamResultResponse,
  RegisterInstructorResponseDto,
  RideCategory,
  RideTransmissionType,
  RideSeriesCreateResponseDto,
  RideSeriesFutureMutationResponseDto,
  RideSeriesFutureUpdatePayload,
  RideSeriesPayload,
  RideSeriesPreviewResponseDto,
  ScheduleTimeBlockConflictRideDto,
  ScheduleTimeBlockDto,
  ScheduleTimeBlockMutationResponseDto,
  SchoolFinancialSettingsDto,
  SchoolIntegrationConfigDto,
  SchoolIntegrationSummaryDto,
  SchoolInstructorSummaryDto,
  SchoolStaffMemberDto,
  SchoolTariffRateDto,
  ShortNoticeOfferClaimResponseDto,
  ShortNoticeOfferStatusDto,
  SlotRequestDto,
  SlotRequestStatus,
  SlotSwapOfferDto,
  SlotSwapPublicStatusDto,
  SpecialLocationCategory,
  SpecialLocationDto,
  SpecialRideChainConfig,
  StaffInviteDto,
  StandbyRadarCandidateSummaryDto,
  StudentCompetencyCheckDto,
  StudentCompetencySummaryDto,
  StudentDto,
  StudentIntensivePeriodDto,
  StudentLocationCategory,
  StudentMessagingPreferencesDto,
  StudentPortalLesson,
  StudentPortalProfile,
  StudentRideBuddyDto,
  StudentSavedLocationDto,
  StudentTrainingProofDto,
  SupportedLanguage,
  TrainingStatus,
  UpdateScheduleTimeBlockPayload,
  UpdateStudentMilestonesPayload,
  SystemPromptDiffStatsDto,
  SystemPromptExportBundleDto,
  SystemPromptImportResultDto,
  SystemPromptOverviewDto,
  SystemPromptProposeEditResponseDto,
  SystemPromptRepairDraftResponseDto,
  SystemPromptSandboxResultDto,
  SystemPromptValidationResult,
  SystemPromptVersionDto,
  UpdateAdminSmtpPayload,
  UpdateCalendarFeedSettingsPayload,
  UpdateVehicleAvailabilityRulePayload,
  UserRole,
  VehicleAvailabilityConflictRideDto,
  VehicleAvailabilityMode,
  VehicleAvailabilityRuleDto,
  VehicleBlockType,
  VehicleBlockedPeriodDto,
  VehicleBlockerConflictRideDto,
  VehicleCostProfileDto,
  VehicleDto,
  VehicleLiveLocationsResponse,
  VerifyEmailResponseDto,
  WeeklyAvailabilityReminderSettingsDto,
  WeeklyBriefingSettingsDto,
  WeeklyBriefingSummaryDto,
  WorkRulesDto,
  TrafficCalibrationSuggestionDto,
  TrafficEstimateContextType,
  TrafficEstimateResponseDto,
  TrafficPresetKey,
  TrafficProfileBundleResponseDto,
  TrafficProfileDto,
  TrafficTimeWindowDto,
} from '../types/api';

const TOKEN_STORAGE_KEY = 'irp_auth_token_v1';
const REFRESH_TOKEN_STORAGE_KEY = 'irp_refresh_token_v1';

export const API_BASE_URL = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
  'https://instructorroutepilot-api.vs-net.uk'
)
  .trim()
  .replace(/\/+$/, '');

export type ApiFahrlgErrorDetails = FahrlgDailyStatusDto & {
  enforcementMode?: FahrlgEnforcementMode;
  canOverrideWithConfirmation?: boolean;
};

export interface ApiB197ErrorCandidateDetail {
  studentId: string;
  studentName: string;
  missingManualMinutes: number;
  missingManualUnits: number;
  missingTestDrive: boolean;
  completedManualMinutes: number;
  requiredMinutes: number;
  warningMessage: string;
}

export interface ApiB197ErrorDetails {
  guardMode: B197ExamGuardMode;
  canOverrideWithConfirmation: boolean;
  studentId: string;
  studentName: string;
  missingManualMinutes: number;
  missingManualUnits: number;
  missingTestDrive: boolean;
  completedManualMinutes: number;
  requiredMinutes: number;
  incompleteCandidates?: ApiB197ErrorCandidateDetail[];
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly retryAfterSec?: number;
  public readonly requireCaptcha?: boolean;
  public readonly turnstileSiteKey?: string;
  public readonly fahrlg?: ApiFahrlgErrorDetails;
  public readonly b197?: ApiB197ErrorDetails;

  constructor(
    message: string,
    status = 0,
    meta?: {
      code?: string;
      retryAfterSec?: number;
      requireCaptcha?: boolean;
      turnstileSiteKey?: string;
      fahrlg?: ApiFahrlgErrorDetails;
      b197?: ApiB197ErrorDetails;
    },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = meta?.code;
    this.retryAfterSec = meta?.retryAfterSec;
    this.requireCaptcha = meta?.requireCaptcha;
    this.turnstileSiteKey = meta?.turnstileSiteKey;
    this.fahrlg = meta?.fahrlg;
    this.b197 = meta?.b197;
  }
}

const ERROR_CODE_LABELS: Record<string, string> = {
  INVALID_CREDENTIALS: 'E-Mail-Adresse oder Passwort ungültig.',
  ACCOUNT_LOCKED: 'Zu viele fehlgeschlagene Anmeldeversuche. Konto temporär gesperrt.',
  RATE_LIMITED: 'Zu viele Anfragen. Bitte warten Sie einen Moment.',
  CAPTCHA_REQUIRED: 'Bitte bestätigen Sie die Sicherheitsprüfung (Turnstile).',
  ACCOUNT_DISABLED: 'Dieses Konto wurde vom Administrator deaktiviert.',
  ACCOUNT_PENDING_ACTIVATION:
    'Dein Fahrschüler-Konto wurde noch nicht aktiviert. Bitte öffne den Einladungslink deines Fahrlehrers.',
  INVALID_UNSUBSCRIBE_TOKEN:
    'Dieser Abmeldelink für Terminerinnerungen ist ungültig oder abgelaufen.',
  INVALID_OFFER_TOKEN:
    'Dieser Angebotslink für den spontanen Fahrtermin ist ungültig oder abgelaufen.',
  SLOT_ALREADY_TAKEN:
    'Dieser kurzfristige Termin wurde leider bereits vergeben.',
  EMAIL_NOT_VERIFIED:
    'Bitte bestätigen Sie zuerst Ihre E-Mail-Adresse über den Link oder Bestätigungscode.',
  ADMIN_APPROVAL_REQUIRED:
    'Ihre E-Mail-Adresse ist bestätigt, aber Ihr Konto wartet noch auf Admin-Freigabe.',
  DISPOSABLE_EMAIL_NOT_ALLOWED:
    'Wegwerf-E-Mail-Adressen sind für die Registrierung nicht zugelassen.',
  EMAIL_DOMAIN_NOT_ALLOWED:
    'Diese E-Mail-Domain ist aktuell nicht für die Registrierung freigeschaltet.',
  VERIFICATION_INVALID: 'Der Bestätigungslink ist ungültig oder abgelaufen.',
  VERIFICATION_CODE_INVALID: 'Bestätigungscode ist falsch oder abgelaufen.',
  VERIFICATION_CODE_LOCKED:
    'Zu viele Fehlversuche. Bitte fordern Sie eine neue Bestätigungs-E-Mail an.',
  SMTP_NOT_CONFIGURED:
    'Die E-Mail-Zustellung (SMTP) ist aktuell nicht im Admin-Bereich konfiguriert.',
  SMTP_DELIVERY_FAILED: 'Die Bestätigungs-E-Mail konnte nicht versendet werden.',
  WEAK_PASSWORD: 'Das Passwort entspricht nicht den Sicherheitsanforderungen.',
  CONSENT_REQUIRED:
    'Bitte bestätigen Sie alle erforderlichen rechtlichen Hinweise (Datenschutz, AGB und ggf. AVV).',
  INVITE_INVALID: 'Einladungslink ist ungültig oder abgelaufen.',
  EMAIL_EXISTS: 'Ein Benutzerkonto mit dieser E-Mail-Adresse existiert bereits.',
  VEHICLE_CONFLICT:
    'Fahrzeug-Doppelbelegung: Das gewählte Fahrzeug ist zu dieser Zeit bereits verplant.',
  STUDENT_CONFLICT:
    'Schüler-Doppelbuchung: Der Fahrschüler hat in diesem Zeitraum bereits einen Termin.',
  INSTRUCTOR_CONFLICT:
    'Zeitüberschneidung: Für diesen Fahrlehrer existiert in diesem Zeitraum bereits ein Termin.',
  REFRESH_TOKEN_REUSED: 'Sitzung aus Sicherheitsgründen beendet. Bitte neu anmelden.',
  REFRESH_TOKEN_EXPIRED: 'Sitzung abgelaufen. Bitte neu anmelden.',
  MAINTENANCE_MODE:
    'Wartungsmodus aktiv: Datenbank-Wiederherstellung läuft. Bitte in wenigen Sekunden erneut versuchen.',
  AI_LIMIT_MAX_STUDENTS:
    'Für diesen KI-Planungslauf sind zu viele Fahrschüler ausgewählt.',
  AI_LIMIT_MAX_DAYS:
    'Der ausgewählte Planungszeitraum überschreitet das maximal zulässige Limit.',
  AI_LIMIT_DAILY_RUNS:
    'Das tägliche KI-Planungslimit für diesen Fahrlehrer ist heute erreicht.',
  AI_LIMIT_MONTHLY_BUDGET:
    'Das monatliche Token-Budget dieser Fahrschule ist ausgeschöpft.',
  SIGNATURE_LOCKED:
    'Diese Fahrstunde ist durch eine Schüler-Unterschrift geschützt. Bitte setzen Sie die Unterschrift bei Bedarf zuerst zurück.',
  ALREADY_SIGNED: 'Diese Fahrstunde wurde bereits vom Fahrschüler quittiert.',
  FAHRLG_DAILY_LIMIT_EXCEEDED:
    'Gesetzliches Tageslimit (§ 28 FahrlG – max. 495 Min. / 11 Einheiten) für diesen Tag überschritten.',
  B197_EXAM_READINESS_INCOMPLETE:
    'B197-Prüfungsreife (§ 17a FeV) noch nicht vollständig erfüllt.',
  PAIRED_VEHICLE_UNAVAILABLE:
    'Das erforderliche Begleit- bzw. Zugfahrzeug ist in diesem Zeitraum nicht verfügbar.',
};

let onUnauthorizedCallback: (() => void) | null = null;
let targetInstructorHeaderId: string | null = null;

export function setTargetInstructorHeader(id: string | null): void {
  targetInstructorHeaderId = id && id.trim() ? id.trim() : null;
}

export function getTargetInstructorHeader(): string | null {
  return targetInstructorHeaderId;
}

export function setOnUnauthorizedHandler(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

export function getStoredAuthToken(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredAuthToken(token: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (token) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
}

export function setStoredRefreshToken(token: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (token) {
    window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
  }
}

export function clearStoredAuthTokens(): void {
  setStoredAuthToken(null);
  setStoredRefreshToken(null);
}

export interface AuthSessionResponse {
  token: string;
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  user: AuthUser;
}

let refreshInFlight: Promise<string | null> | null = null;

export async function refreshAuthSession(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) return null;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refreshToken }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        clearStoredAuthTokens();
        return null;
      }
      const data = (await res.json()) as AuthSessionResponse;
      const nextAccess = data.accessToken || data.token;
      if (!nextAccess) {
        clearStoredAuthTokens();
        return null;
      }
      setStoredAuthToken(nextAccess);
      if (data.refreshToken) {
        setStoredRefreshToken(data.refreshToken);
      }
      return nextAccess;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    auth?: boolean;
    timeoutMs?: number;
    targetInstructorId?: string | null;
    _retried?: boolean;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.auth !== false) {
    const token = getStoredAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const effectiveTargetInstructorId =
      options.targetInstructorId !== undefined
        ? options.targetInstructorId?.trim() || null
        : targetInstructorHeaderId;
    if (
      effectiveTargetInstructorId &&
      (path.startsWith('/api/instructor') ||
        path.startsWith('/api/plan') ||
        path.startsWith('/api/rides'))
    ) {
      headers['X-Target-Instructor-Id'] = effectiveTargetInstructorId;
    }
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(options.timeoutMs ?? 65_000),
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error
        ? `Server nicht erreichbar: ${err.message}`
        : 'Netzwerkfehler zur Cloud-API.',
      0,
    );
  }

  if (
    res.status === 401 &&
    options.auth !== false &&
    !options._retried &&
    !path.startsWith('/api/auth/refresh') &&
    !path.startsWith('/api/auth/login')
  ) {
    const refreshedAccess = await refreshAuthSession();
    if (refreshedAccess) {
      return apiRequest<T>(path, { ...options, _retried: true });
    }
    clearStoredAuthTokens();
    onUnauthorizedCallback?.();
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Non-JSON error response
    }
  }

  if (!res.ok) {
    const conflictCode = typeof parsed.code === 'string' ? parsed.code : undefined;
    const rawCode =
      conflictCode || (typeof parsed.error === 'string' ? parsed.error : undefined);
    const rawRetryHeader = res.headers.get('Retry-After');
    const retryAfterSec =
      typeof parsed.retryAfterSec === 'number'
        ? parsed.retryAfterSec
        : rawRetryHeader && Number.isFinite(Number(rawRetryHeader))
          ? Number(rawRetryHeader)
          : undefined;
    const msg =
      typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message
        : typeof parsed.error === 'string' && parsed.error.trim() && conflictCode
          ? parsed.error
          : rawCode && ERROR_CODE_LABELS[rawCode]
            ? ERROR_CODE_LABELS[rawCode]
            : typeof parsed.error === 'string' && parsed.error.trim()
              ? parsed.error
              : `Anfrage fehlgeschlagen (HTTP ${res.status})`;

    if (res.status === 401 && options.auth !== false && onUnauthorizedCallback) {
      clearStoredAuthTokens();
      onUnauthorizedCallback();
    }

    throw new ApiError(msg, res.status, {
      code: rawCode,
      retryAfterSec,
      requireCaptcha: parsed.require_captcha === true,
      turnstileSiteKey:
        typeof parsed.turnstile_site_key === 'string' ? parsed.turnstile_site_key : undefined,
      fahrlg:
        parsed.fahrlg && typeof parsed.fahrlg === 'object'
          ? (parsed.fahrlg as ApiFahrlgErrorDetails)
          : undefined,
      b197:
        parsed.b197 && typeof parsed.b197 === 'object'
          ? (parsed.b197 as ApiB197ErrorDetails)
          : undefined,
    });
  }

  return parsed as unknown as T;
}

// --- Health & Auth ---
export const apiCheckHealth = () =>
  apiRequest<{ ok: boolean; service: string; version: string; db: string }>('/health', {
    auth: false,
  });

export const apiLogin = (email: string, password: string, turnstileToken?: string) =>
  apiRequest<AuthSessionResponse>('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: {
      email,
      password,
      ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
    },
  });

export const apiRegisterInstructor = (payload: {
  email: string;
  password: string;
  fullName: string;
  schoolName?: string;
  acceptTermsAndPrivacy: boolean;
  acceptDpaAvv: boolean;
}) =>
  apiRequest<RegisterInstructorResponseDto>('/api/auth/register-instructor', {
    method: 'POST',
    auth: false,
    body: payload,
  });

export const apiVerifyEmail = (
  payload: { token: string } | { email: string; code: string },
) =>
  apiRequest<VerifyEmailResponseDto>('/api/auth/verify-email', {
    method: 'POST',
    auth: false,
    body: payload,
  });

export const apiResendVerification = (email: string) =>
  apiRequest<{ ok: boolean; cooldownSec?: number; message: string }>(
    '/api/auth/resend-verification',
    {
      method: 'POST',
      auth: false,
      body: { email },
    },
  );

export const apiLogout = (refreshToken?: string | null) =>
  apiRequest<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
    auth: false,
    body: refreshToken ? { refreshToken } : {},
  });

export const apiFetchMe = () =>
  apiRequest<{ user: AuthUser }>('/api/auth/me');

export const apiUpdateUserLanguage = (preferredLanguage: SupportedLanguage) =>
  apiRequest<{ ok?: boolean; preferredLanguage: SupportedLanguage }>('/api/auth/language', {
    method: 'PATCH',
    body: { preferredLanguage },
  });

export const apiChangePassword = async (currentPassword: string, newPassword: string) => {
  const res = await apiRequest<{
    ok: boolean;
    message: string;
    token?: string;
    accessToken?: string;
    refreshToken?: string;
  }>('/api/auth/change-password', {
    method: 'POST',
    body: { currentPassword, newPassword },
  });
  const nextAccess = res.accessToken || res.token;
  if (nextAccess) setStoredAuthToken(nextAccess);
  if (res.refreshToken) setStoredRefreshToken(res.refreshToken);
  return res;
};

export interface StudentInviteInfo {
  valid: boolean;
  studentName: string;
  email: string;
  expiresAt: string;
  instructorName?: string | null;
  privacyVersion?: string;
  termsVersion?: string;
}

export const apiGetStudentInvite = (token: string) =>
  apiRequest<StudentInviteInfo>(`/api/auth/invite/${encodeURIComponent(token)}`, {
    auth: false,
  });

export const apiAcceptStudentInvite = (payload: {
  token: string;
  email?: string;
  password: string;
  acceptStudentNotice: boolean;
}) =>
  apiRequest<AuthSessionResponse>('/api/auth/invite/accept', {
    method: 'POST',
    auth: false,
    body: payload,
  });

export const apiActivateStudentInvite = (payload: {
  token: string;
  email?: string;
  password: string;
  acceptStudentNotice: boolean;
}) =>
  apiRequest<AuthSessionResponse>('/api/auth/activate-invite', {
    method: 'POST',
    auth: false,
    body: payload,
  });

export interface StaffInviteInfo {
  valid: boolean;
  fullName: string;
  email: string;
  role: 'school_admin' | 'instructor' | 'dispatcher';
  schoolName: string;
  privacyVersion: string;
  termsVersion: string;
  expiresAt: string;
}

export const apiGetStaffInvite = (token: string) =>
  apiRequest<StaffInviteInfo>(`/api/auth/staff-invite/${encodeURIComponent(token)}`, {
    auth: false,
  });

export const apiAcceptStaffInvite = (payload: {
  token: string;
  fullName?: string;
  password: string;
  acceptTermsAndPrivacy: boolean;
}) =>
  apiRequest<AuthSessionResponse>('/api/auth/activate-staff-invite', {
    method: 'POST',
    auth: false,
    body: payload,
  });

export const apiGetUnsubscribeReminderStatus = (token: string) =>
  apiRequest<{ valid: boolean; studentName: string; reminderEmailsEnabled: boolean }>(
    `/api/auth/unsubscribe-reminders?token=${encodeURIComponent(token)}`,
    { auth: false },
  );

export const apiUnsubscribeReminders = (token: string, enabled?: boolean) =>
  apiRequest<{
    ok: boolean;
    studentName: string;
    reminderEmailsEnabled: boolean;
    message: string;
  }>('/api/auth/unsubscribe-reminders', {
    method: 'POST',
    auth: false,
    body: enabled !== undefined ? { token, enabled } : { token },
  });

export const apiGetShortNoticeOfferStatus = (token: string) =>
  apiRequest<ShortNoticeOfferStatusDto>(
    `/api/auth/short-notice-offer?token=${encodeURIComponent(token)}`,
    { auth: false },
  );

export const apiClaimShortNoticeOffer = (token: string) =>
  apiRequest<ShortNoticeOfferClaimResponseDto>('/api/auth/short-notice-offer/claim', {
    method: 'POST',
    auth: false,
    body: { token },
  });

// --- Admin ---
export const apiGetAdminSettings = () =>
  apiRequest<AdminSettingsDto>('/api/admin/settings');

export const apiUpdateAdminSettings = (payload: {
  openrouterApiKey?: string;
  openrouterModel?: string;
  openrouterTemperature?: number;
  openrouterReasoningEffort?: OpenRouterReasoningEffort;
  openrouterTimeoutSeconds?: number;
  aiMaxStudentsPerPlan?: number;
  aiMaxPlanningDays?: number;
  aiMaxRunsPerInstructorPerDay?: number;
  aiMonthlyTokenBudgetPerSchool?: number;
  aiAllowAutoRepair?: boolean;
  aiUsdToEurRate?: number;
  aiSystemPrompt?: string;
  resetAiSystemPrompt?: boolean;
}) =>
  apiRequest<AdminSettingsDto>('/api/admin/settings', {
    method: 'PUT',
    body: payload,
  });

export const apiGetAdminOpenRouterModels = () =>
  apiRequest<{ models: OpenRouterModelInfo[] }>('/api/admin/openrouter/models');

export const apiTestAdminOpenRouter = (
  payload: {
    apiKey?: string;
    model?: string;
    temperature?: number;
    reasoningEffort?: OpenRouterReasoningEffort;
  } = {},
) =>
  apiRequest<{ ok: boolean; model: string; message: string }>(
    '/api/admin/openrouter/test',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiGetAdminSmtpSettings = () =>
  apiRequest<AdminSmtpSettingsDto>('/api/admin/smtp');

export const apiUpdateAdminSmtpSettings = (payload: UpdateAdminSmtpPayload) =>
  apiRequest<AdminSmtpSettingsDto>('/api/admin/smtp', {
    method: 'PUT',
    body: payload,
  });

export const apiTestAdminSmtp = (
  payload: UpdateAdminSmtpPayload & { toEmail?: string } = {},
) =>
  apiRequest<AdminSmtpTestResultDto>('/api/admin/smtp/test', {
    method: 'POST',
    body: payload,
  });

export const apiRunUnverifiedCleanup = () =>
  apiRequest<{ ok: boolean; deletedAccounts: number; deletedTokens: number }>(
    '/api/admin/cleanup/unverified',
    {
      method: 'POST',
      body: {},
    },
  );

export const apiGetAdminUsers = () =>
  apiRequest<{ users: AdminUserRow[] }>('/api/admin/users');

export const apiAdminCreateUser = (payload: {
  email: string;
  password: string;
  fullName: string;
  role: 'school_admin' | 'instructor' | 'dispatcher' | 'admin';
  schoolId?: string;
  schoolName?: string;
}) =>
  apiRequest<{ user: AdminUserRow }>('/api/admin/users', {
    method: 'POST',
    body: payload,
  });

export const apiAdminPatchUser = (
  id: string,
  payload: {
    isActive?: boolean;
    emailVerified?: boolean;
    adminApproved?: boolean;
    fullName?: string;
    password?: string;
    role?: UserRole;
  },
) =>
  apiRequest<{ ok: boolean; upcomingRidesCount?: number }>(`/api/admin/users/${id}`, {
    method: 'PATCH',
    body: payload,
  });

export const apiAdminDeleteUser = (id: string) =>
  apiRequest<{ ok: boolean }>(`/api/admin/users/${id}`, {
    method: 'DELETE',
  });

export const apiGetAdminStats = () =>
  apiRequest<AdminStatsDto>('/api/admin/stats');

// --- Admin System-Prompt-Verwaltung & Versionierung ---
export const apiGetAdminSystemPrompts = (params?: {
  promptKey?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) => {
  const qs = new URLSearchParams();
  if (params?.promptKey) qs.set('promptKey', params.promptKey);
  if (params?.search) qs.set('search', params.search);
  if (typeof params?.limit === 'number') qs.set('limit', String(params.limit));
  if (typeof params?.offset === 'number') qs.set('offset', String(params.offset));
  const query = qs.toString();
  return apiRequest<SystemPromptOverviewDto>(
    `/api/admin/system-prompts${query ? `?${query}` : ''}`,
  );
};

export const apiGetAdminSystemPromptById = (id: string) =>
  apiRequest<{ version: SystemPromptVersionDto }>(
    `/api/admin/system-prompts/${encodeURIComponent(id)}`,
  );

export const apiUpdateAdminSystemPromptConfig = (payload: { metaPromptModel: string }) =>
  apiRequest<{ metaPromptModel: string; effectiveMetaPromptModel: string }>(
    '/api/admin/system-prompts/config',
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiProposeAdminSystemPromptEdit = (payload: {
  promptKey?: string;
  instruction: string;
  basePromptText?: string;
  modelOverride?: string;
}) =>
  apiRequest<SystemPromptProposeEditResponseDto>(
    '/api/admin/system-prompts/propose-edit',
    {
      method: 'POST',
      body: payload,
      timeoutMs: 140_000,
    },
  );

export const apiRepairAdminSystemPromptDraft = (payload: {
  promptKey?: string;
  basePromptText?: string;
  draftPromptText: string;
  changeInstruction?: string;
  modelOverride?: string;
}) =>
  apiRequest<SystemPromptRepairDraftResponseDto>(
    '/api/admin/system-prompts/repair-draft',
    {
      method: 'POST',
      body: payload,
      timeoutMs: 110_000,
    },
  );

export const apiValidateAdminSystemPromptDraft = (payload: {
  promptText: string;
  baselineText?: string;
}) =>
  apiRequest<{ validation: SystemPromptValidationResult; diffStats: SystemPromptDiffStatsDto }>(
    '/api/admin/system-prompts/validate',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiRunAdminSystemPromptSandbox = (payload: {
  promptText: string;
  modelOverride?: string;
}) =>
  apiRequest<SystemPromptSandboxResultDto>('/api/admin/system-prompts/sandbox-test', {
    method: 'POST',
    body: payload,
    timeoutMs: 195_000,
  });

export const apiCreateAdminSystemPromptVersion = (payload: {
  promptKey?: string;
  promptText: string;
  changeInstruction?: string;
}) =>
  apiRequest<{
    version: SystemPromptVersionDto;
    validation: SystemPromptValidationResult;
  }>('/api/admin/system-prompts', {
    method: 'POST',
    body: payload,
  });

export const apiActivateAdminSystemPromptVersion = (
  id: string,
  payload: { mode?: 'switch' | 'clone_new'; changeInstruction?: string } = {},
) =>
  apiRequest<{ version: SystemPromptVersionDto; mode: 'switch' | 'clone_new' }>(
    `/api/admin/system-prompts/${encodeURIComponent(id)}/activate`,
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiResetAdminSystemPromptDefault = (
  payload: { promptKey?: string; mode?: 'switch' | 'clone_new' } = {},
) =>
  apiRequest<{ version: SystemPromptVersionDto; mode: 'switch' | 'clone_new' }>(
    '/api/admin/system-prompts/reset-default',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiExportAdminSystemPrompts = async (
  promptKey = 'ride_planner_system',
): Promise<{ filename: string; sizeBytes: number; bundle: SystemPromptExportBundleDto }> => {
  const res = await fetchWithAuthRetry(
    `/api/admin/system-prompts/export?promptKey=${encodeURIComponent(promptKey)}`,
    { method: 'GET' },
  );
  const text = await res.text();
  const bundle = JSON.parse(text) as SystemPromptExportBundleDto;
  const filename = parseFilenameFromDisposition(
    res.headers.get('Content-Disposition'),
    `routepilot-system-prompts-${promptKey}.json`,
  );
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { filename, sizeBytes: blob.size, bundle };
};

export const apiImportAdminSystemPrompts = (payload: {
  promptKey?: string;
  promptText?: string;
  changeInstruction?: string;
  versions?: Array<{ promptText: string; changeInstruction?: string }>;
  activateLatest?: boolean;
}) =>
  apiRequest<SystemPromptImportResultDto>('/api/admin/system-prompts/import', {
    method: 'POST',
    body: payload,
  });

// --- Admin AI Diagnostics ---
export const apiGetAdminAiDiagnostics = (params?: {
  filter?: 'all' | 'reported' | 'open_reported' | 'issues';
  limit?: number;
}) => {
  const qs = new URLSearchParams();
  if (params?.filter) qs.set('filter', params.filter);
  if (typeof params?.limit === 'number') qs.set('limit', String(params.limit));
  const query = qs.toString();
  return apiRequest<AdminAiDiagnosticsListResponseDto>(
    `/api/admin/ai-diagnostics${query ? `?${query}` : ''}`,
  );
};

export const apiGetAdminAiDiagnosticDetail = (id: string) =>
  apiRequest<AdminAiDiagnosticDetailDto>(
    `/api/admin/ai-diagnostics/${encodeURIComponent(id)}`,
  );

export const apiPatchAdminAiDiagnostic = (
  id: string,
  payload: { status?: AiDiagnosticStatus; adminNote?: string | null },
) =>
  apiRequest<AdminAiDiagnosticDetailDto>(
    `/api/admin/ai-diagnostics/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: payload,
    },
  );

export const apiDeleteAdminAiDiagnostic = (id: string) =>
  apiRequest<{ ok: boolean }>(
    `/api/admin/ai-diagnostics/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

// --- Admin AI Usage & Costs ---
export const apiGetAdminAiUsage = (params?: {
  range?: 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';
  from?: string;
  to?: string;
  feature?: 'all' | AiUsageFeature;
}) => {
  const qs = new URLSearchParams();
  if (params?.range) qs.set('range', params.range);
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  if (params?.feature) qs.set('feature', params.feature);
  const query = qs.toString();
  return apiRequest<AdminAiUsageReportDto>(
    `/api/admin/ai-usage${query ? `?${query}` : ''}`,
  );
};

export const apiDownloadAdminAiUsageCsv = async (params?: {
  range?: 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';
  from?: string;
  to?: string;
  feature?: 'all' | AiUsageFeature;
}): Promise<{ filename: string; sizeBytes: number }> => {
  const qs = new URLSearchParams();
  if (params?.range) qs.set('range', params.range);
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  if (params?.feature) qs.set('feature', params.feature);
  const query = qs.toString();
  const res = await fetchWithAuthRetry(
    `/api/admin/ai-usage/export.csv${query ? `?${query}` : ''}`,
    { method: 'GET' },
  );
  const blob = await res.blob();
  const filename = parseFilenameFromDisposition(
    res.headers.get('Content-Disposition'),
    'routepilot-ki-verbrauch.csv',
  );
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { filename, sizeBytes: blob.size };
};

// --- Admin Backup & Restore ---
export const apiGetAdminBackups = () =>
  apiRequest<AdminBackupsOverviewDto>('/api/admin/backups');

export const apiUpdateAdminBackupConfig = (payload: {
  enabled: boolean;
  intervalHours: number;
  retentionCount: number;
}) =>
  apiRequest<{ config: BackupConfigDto }>('/api/admin/backups/config', {
    method: 'PUT',
    body: payload,
  });

export const apiCreateAdminBackup = (note?: string) =>
  apiRequest<{ backup: BackupItemDto; backups: BackupItemDto[]; disk: DiskSpaceInfoDto }>(
    '/api/admin/backups',
    {
      method: 'POST',
      body: note?.trim() ? { note: note.trim() } : {},
      timeoutMs: 180_000,
    },
  );

export const apiVerifyAdminBackup = (id: string) =>
  apiRequest<BackupVerifyResultDto>(`/api/admin/backups/${encodeURIComponent(id)}/verify`, {
    method: 'POST',
    timeoutMs: 180_000,
  });

export const apiRestoreAdminBackup = (
  id: string,
  payload: { confirmText: string; allowSchemaMismatch?: boolean },
) =>
  apiRequest<BackupRestoreResultDto>(
    `/api/admin/backups/${encodeURIComponent(id)}/restore`,
    {
      method: 'POST',
      body: payload,
      timeoutMs: 180_000,
    },
  );

export const apiDeleteAdminBackup = (id: string) =>
  apiRequest<{ ok: boolean; backups: BackupItemDto[]; disk: DiskSpaceInfoDto }>(
    `/api/admin/backups/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

function parseFilenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = header.match(/filename="?([^";\n]+)"?/i);
  return match?.[1]?.trim() || fallback;
}

async function fetchWithAuthRetry(
  path: string,
  init: RequestInit,
  _retried = false,
): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getStoredAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(180_000),
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error ? `Server nicht erreichbar: ${err.message}` : 'Netzwerkfehler.',
      0,
    );
  }

  if (res.status === 401 && !_retried) {
    const nextToken = await refreshAuthSession();
    if (nextToken) {
      return fetchWithAuthRetry(path, init, true);
    }
    clearStoredAuthTokens();
    onUnauthorizedCallback?.();
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let msg = `Anfrage fehlgeschlagen (HTTP ${res.status})`;
    try {
      const parsed = JSON.parse(errText) as { error?: string; message?: string };
      if (parsed.message) msg = parsed.message;
      else if (parsed.error && ERROR_CODE_LABELS[parsed.error]) {
        msg = ERROR_CODE_LABELS[parsed.error];
      } else if (parsed.error) msg = parsed.error;
    } catch {
      // Keep default HTTP message
    }
    throw new ApiError(msg, res.status);
  }

  return res;
}

async function triggerBackupBinaryDownload(
  path: string,
  method: 'GET' | 'POST',
  body?: unknown,
): Promise<{ filename: string; sha256: string | null; sizeBytes: number }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetchWithAuthRetry(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const blob = await res.blob();
  const filename = parseFilenameFromDisposition(
    res.headers.get('Content-Disposition'),
    'instructorroutepilot-backup.dump',
  );
  const sha256 = res.headers.get('X-Backup-Sha256');

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);

  return { filename, sha256, sizeBytes: blob.size };
}

export const apiDownloadNowAdminBackup = (note?: string) =>
  triggerBackupBinaryDownload(
    '/api/admin/backups/download-now',
    'POST',
    note?.trim() ? { note: note.trim() } : {},
  );

export const apiDownloadAdminBackup = (id: string) =>
  triggerBackupBinaryDownload(`/api/admin/backups/${encodeURIComponent(id)}/download`, 'GET');

export const apiUploadRestoreAdminBackup = async (
  file: File,
  options: {
    confirmText: string;
    expectedSha256?: string;
    note?: string;
    allowSchemaMismatch?: boolean;
  },
): Promise<BackupRestoreResultDto> => {
  const arrayBuffer = await file.arrayBuffer();
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'X-Backup-Filename': file.name,
    'X-Confirm-Restore': options.confirmText.trim(),
  };
  if (options.expectedSha256?.trim()) {
    headers['X-Backup-Sha256'] = options.expectedSha256.trim();
  }
  if (options.note?.trim()) {
    headers['X-Backup-Note'] = options.note.trim();
  }
  if (options.allowSchemaMismatch) {
    headers['X-Allow-Schema-Mismatch'] = 'true';
  }

  const res = await fetchWithAuthRetry('/api/admin/backups/upload-restore', {
    method: 'POST',
    headers,
    body: arrayBuffer,
  });

  return (await res.json()) as BackupRestoreResultDto;
};

// --- Instructor ---
export const apiGetInstructorWorkspace = () =>
  apiRequest<InstructorWorkspaceDto>('/api/instructor/workspace');

export const apiCreateBranch = (payload: Omit<BranchDto, 'id' | 'instructorId'>) =>
  apiRequest<{ branches: BranchDto[] }>('/api/instructor/branches', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateBranch = (
  id: string,
  payload: Omit<BranchDto, 'id' | 'instructorId'>,
) =>
  apiRequest<{ branches: BranchDto[]; lessons?: PlannedRideDto[] }>(
    `/api/instructor/branches/${id}`,
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiDeleteBranch = (id: string) =>
  apiRequest<{ branches: BranchDto[] }>(`/api/instructor/branches/${id}`, {
    method: 'DELETE',
  });

export const apiCreateVehicle = (payload: Omit<VehicleDto, 'id' | 'instructorId'>) =>
  apiRequest<{ vehicles: VehicleDto[] }>('/api/instructor/vehicles', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateVehicle = (
  id: string,
  payload: Omit<VehicleDto, 'id' | 'instructorId'>,
) =>
  apiRequest<{ vehicles: VehicleDto[] }>(`/api/instructor/vehicles/${id}`, {
    method: 'PUT',
    body: payload,
  });

export const apiDeleteVehicle = (id: string) =>
  apiRequest<{ vehicles: VehicleDto[] }>(`/api/instructor/vehicles/${id}`, {
    method: 'DELETE',
  });

export const apiUpdateWorkRules = (payload: Omit<WorkRulesDto, 'instructorId'>) =>
  apiRequest<{ workRules: WorkRulesDto; students: StudentDto[] }>(
    '/api/instructor/work-rules',
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiCreateBlockedPeriod = (
  payload: Omit<BlockedPeriodDto, 'id' | 'instructorId'>,
) =>
  apiRequest<{
    blockedPeriods: BlockedPeriodDto[];
    schoolInstructors?: SchoolInstructorSummaryDto[];
  }>('/api/instructor/blocked-periods', {
    method: 'POST',
    body: payload,
  });

export const apiDeleteBlockedPeriod = (id: string) =>
  apiRequest<{
    blockedPeriods: BlockedPeriodDto[];
    schoolInstructors?: SchoolInstructorSummaryDto[];
  }>(`/api/instructor/blocked-periods/${id}`, {
    method: 'DELETE',
  });

// --- Driving School Management (school_admin only) ---
export const apiGetSchoolOverview = () =>
  apiRequest<{
    school: DrivingSchoolDto | null;
    staff: SchoolStaffMemberDto[];
    invites: StaffInviteDto[];
  }>('/api/school');

export const apiUpdateSchool = (payload: {
  name: string;
  address: string;
  avgUnitRevenueEur?: number | null;
}) =>
  apiRequest<{ school: DrivingSchoolDto | null }>('/api/school', {
    method: 'PUT',
    body: payload,
  });

export const apiUpdateSchoolRevenueRate = (avgUnitRevenueEur: number | null) =>
  apiRequest<{ school: DrivingSchoolDto | null; avgUnitRevenueEur: number | null }>(
    '/api/school/revenue-rate',
    {
      method: 'PATCH',
      body: { avgUnitRevenueEur },
    },
  );

export const apiUpdateSchoolFahrlgCompliance = (payload: FahrlgComplianceConfig) =>
  apiRequest<{ school: DrivingSchoolDto | null }>('/api/school/fahrlg-compliance', {
    method: 'PATCH',
    body: payload,
  });

export const apiUpdateSchoolNightRideRules = (payload: {
  nightRideRuleMode: NightRideRuleMode;
  nightRideOffsetMinutes: number;
}) =>
  apiRequest<{ school: DrivingSchoolDto | null }>('/api/school/night-ride-rules', {
    method: 'PATCH',
    body: payload,
  });

export const apiUpdateSchoolSpecialRideChains = (payload: SpecialRideChainConfig) =>
  apiRequest<{ school: DrivingSchoolDto | null }>('/api/school/special-ride-chains', {
    method: 'PATCH',
    body: payload,
  });

export const apiUpdateSchoolB197Guard = (payload: {
  b197ExamGuardMode: B197ExamGuardMode;
  b197RequiredManualMinutes: number;
}) =>
  apiRequest<{ school: DrivingSchoolDto | null }>('/api/school/b197-guard', {
    method: 'PATCH',
    body: payload,
  });

export const apiUpdateSchoolStudentPortalAvailability = (payload: {
  allowStudentPreferredSlots: boolean;
}) =>
  apiRequest<{ school: DrivingSchoolDto | null }>('/api/school/student-portal-availability', {
    method: 'PATCH',
    body: payload,
  });

export const apiUpdateSchoolReminderDefaults = (payload: {
  reminder24hDefaultEnabled: boolean;
  reminder2hDefaultEnabled: boolean;
  applyToExistingStudents?: boolean;
}) =>
  apiRequest<{ school: DrivingSchoolDto | null }>('/api/school/reminder-defaults', {
    method: 'PATCH',
    body: payload,
  });

export const apiCreateStaffInvite = (payload: {
  email: string;
  fullName: string;
  role: 'school_admin' | 'instructor' | 'dispatcher';
  sendEmail?: boolean;
}) =>
  apiRequest<{
    inviteToken: string;
    expiresAt: string;
    emailSent: boolean;
    emailError: string | null;
    invites: StaffInviteDto[];
  }>('/api/school/invites', {
    method: 'POST',
    body: payload,
  });

export const apiDeleteStaffInvite = (id: string) =>
  apiRequest<{ invites: StaffInviteDto[] }>(`/api/school/invites/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const apiUpdateSchoolStaff = (
  id: string,
  payload: {
    role?: 'school_admin' | 'instructor' | 'dispatcher';
    isActive?: boolean;
    fullName?: string;
    teachingLicenseClasses?: LicenseClass[] | null;
  },
) =>
  apiRequest<{ staff: SchoolStaffMemberDto[]; upcomingRidesCount?: number }>(
    `/api/school/staff/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: payload,
    },
  );

export const apiDeleteSchoolStaff = (id: string) =>
  apiRequest<{ staff: SchoolStaffMemberDto[] }>(`/api/school/staff/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

// --- Instructor Favorites & Vacation Handoff ---
export const apiSetStudentFavorite = (studentId: string, isFavorite: boolean) =>
  apiRequest<{
    favoriteStudentIds: string[];
    students: StudentDto[];
    schoolInstructors?: SchoolInstructorSummaryDto[];
  }>(`/api/instructor/favorites/${encodeURIComponent(studentId)}`, {
    method: 'PUT',
    body: { isFavorite },
  });

export const apiBulkSetStudentFavorites = (studentIds: string[], isFavorite: boolean) =>
  apiRequest<{
    favoriteStudentIds: string[];
    students: StudentDto[];
    schoolInstructors?: SchoolInstructorSummaryDto[];
  }>('/api/instructor/favorites/bulk', {
    method: 'POST',
    body: { studentIds, isFavorite },
  });

export const apiGetHandoffSuggestions = (params: {
  startDate?: string;
  endDate?: string;
  substituteInstructorId?: string;
}) => {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.substituteInstructorId) {
    qs.set('substituteInstructorId', params.substituteInstructorId);
  }
  return apiRequest<{ affectedStudents: HandoffAffectedStudentDto[] }>(
    `/api/instructor/handoff-suggestions?${qs.toString()}`,
  );
};

export const apiApplyHandoff = (payload: {
  substituteInstructorId: string;
  studentIds: string[];
}) =>
  apiRequest<{
    addedCount: number;
    schoolInstructors: SchoolInstructorSummaryDto[];
    favoriteStudentIds: string[];
    students: StudentDto[];
  }>('/api/instructor/handoff-apply', {
    method: 'POST',
    body: payload,
  });

export interface UpsertStudentPayload {
  fullName: string;
  shortCode?: string | null;
  phone?: string | null;
  email?: string | null;
  password?: string;
  primaryInstructorId?: string | null;
  addToFavorites?: boolean;
  homeStreet: string;
  homePostalCode: string;
  homeCity: string;
  homeLat?: number | null;
  homeLng?: number | null;
  defaultBranchId?: string | null;
  licenseClass: StudentDto['licenseClass'];
  completedLessonsCount: number;
  completedRegularUnits?: number;
  completedOverlandUnits?: number;
  completedHighwayUnits?: number;
  completedNightUnits?: number;
  completedSpecialUnits?: number;
  b197SwitchAtLesson?: number | null;
  vehicleOverrideId?: string | null;
  secondaryVehicleOverrideId?: string | null;
  transmissionOverride?: StudentDto['transmissionOverride'];
  desiredLessonsPerWeek: number;
  lessonDurationMin: 45 | 90 | 135;
  studentStatus: StudentDto['studentStatus'];
  notes?: string | null;
  isActive: boolean;
  reminderEmailsEnabled?: boolean;
  reminder24hEnabled?: boolean;
  reminder2hEnabled?: boolean;
  sendInviteEmail?: boolean;
  availabilities?: AvailabilitySlotDto[];
  practicalExamDate?: string | null;
  practicalExamTime?: string | null;
  practicalExamDurationMin?: number;
  practicalExamStatus?: StudentDto['practicalExamStatus'];
  practicalExamVisibleToStudent?: boolean;
  estimatedRemainingRegularUnits?: number;
  examCountdownBufferDays?: number;
  examAutoAdjustWeeklyTarget?: boolean;
  syncExamCalendarBlock?: boolean;
  removeExamCalendarBlock?: boolean;
  openForShortNotice?: boolean;
  customFreeCancellationHours?: number | null;
  availabilityReminderOptIn?: boolean;
  trainingStatus?: TrainingStatus;
  allowRideBuddy?: boolean;
  theoryExamPassed?: boolean;
  theoryExamPassedDate?: string | null;
  basicTrainingCompleted?: boolean;
  examReadinessApproved?: boolean;
  preferredLanguage?: SupportedLanguage;
}

export interface QuickCreateStudentPayload {
  fullName: string;
  licenseClass: LicenseClass;
  phone?: string | null;
  email?: string | null;
  homeAddress?: string;
  homeStreet?: string;
  homePostalCode?: string;
  homeCity?: string;
  defaultBranchId?: string | null;
  notes?: string | null;
}

export interface ArchiveStudentPayload {
  targetStatus: 'archived' | 'passed';
  cancelFutureRides: boolean;
}

export interface StudentInviteIssueResult {
  inviteToken: string;
  expiresAt: string;
  emailSent: boolean;
  deliveryStatus: 'not_sent' | 'sent' | 'failed';
  deliveryError: string | null;
}

export const apiCreateStudent = (payload: UpsertStudentPayload) =>
  apiRequest<{
    students: StudentDto[];
    lessons?: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
    favoriteStudentIds?: string[];
    schoolInstructors?: SchoolInstructorSummaryDto[];
    inviteResult?: StudentInviteIssueResult | null;
    geocodingWarning?: string | null;
  }>('/api/instructor/students', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateStudent = (id: string, payload: UpsertStudentPayload) =>
  apiRequest<{
    students: StudentDto[];
    lessons?: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
    inviteResult?: StudentInviteIssueResult | null;
    geocodingWarning?: string | null;
  }>(`/api/instructor/students/${id}`, {
    method: 'PUT',
    body: payload,
  });

export const apiQuickCreateStudent = (payload: QuickCreateStudentPayload) =>
  apiRequest<{
    student: StudentDto | null;
    students: StudentDto[];
    favoriteStudentIds?: string[];
  }>('/api/instructor/students/quick', {
    method: 'POST',
    body: payload,
  });

export const apiArchiveStudent = (id: string, payload: ArchiveStudentPayload) =>
  apiRequest<{
    students: StudentDto[];
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
    cancelledRidesCount: number;
  }>(`/api/instructor/students/${encodeURIComponent(id)}/archive`, {
    method: 'POST',
    body: payload,
  });

export const apiRestoreStudent = (
  id: string,
  payload?: { resetExamStatus?: boolean },
) =>
  apiRequest<{
    students: StudentDto[];
  }>(`/api/instructor/students/${encodeURIComponent(id)}/restore`, {
    method: 'POST',
    body: payload ?? {},
  });

export const apiRequestStudentAvailability = (
  studentId: string,
  payload?: { customMessage?: string },
) =>
  apiRequest<{ ok: boolean; sentTo: string; sentAt: string }>(
    `/api/instructor/students/${studentId}/request-availability`,
    {
      method: 'POST',
      body: payload ?? {},
    },
  );

export interface UpsertInstructorProfilePayload {
  homeAddress?: string;
  homeStreet: string;
  homePostalCode: string;
  homeCity: string;
  homeLat?: number | null;
  homeLng?: number | null;
  notifyStudentOnLessonCreated?: boolean;
  endOfDayAnchorEnabled?: boolean;
  endOfDayAnchorType?: EndOfDayAnchorType;
  endOfDayAnchorBranchId?: string | null;
  endOfDayAnchorAddress?: string | null;
  endOfDayAnchorLat?: number | null;
  endOfDayAnchorLng?: number | null;
  endOfDayWeight?: EndOfDayWeight;
}

export const apiUpdateInstructorProfile = (payload: UpsertInstructorProfilePayload) =>
  apiRequest<{ instructorProfile: InstructorProfileDto }>('/api/instructor/profile', {
    method: 'PUT',
    body: payload,
  });

export interface InstructorNotificationSettingsPayload {
  remindersMasterEnabled: boolean;
  reminderOffsetHours?: number;
  notifyOnStudentCancel: boolean;
  minCancelNoticeHours: number;
  notifyStudentOnLessonCreated?: boolean;
}

export const apiUpdateInstructorNotificationSettings = (
  payload: InstructorNotificationSettingsPayload,
) =>
  apiRequest<{ instructorProfile: InstructorProfileDto }>(
    '/api/instructor/notification-settings',
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiGeocodeMissingCoordinates = () =>
  apiRequest<{
    updatedBranches: number;
    updatedStudents: number;
    updatedInstructor?: boolean;
    instructorProfile?: InstructorProfileDto;
    branches: BranchDto[];
    students: StudentDto[];
    lessons: PlannedRideDto[];
  }>('/api/instructor/geocode-missing', {
    method: 'POST',
  });

export const apiDeleteStudent = (id: string) =>
  apiRequest<{
    students: StudentDto[];
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
  }>(
    `/api/instructor/students/${id}`,
    {
      method: 'DELETE',
    },
  );

export const apiCreateStudentInvite = (
  studentId: string,
  options?: { sendEmail?: boolean; email?: string },
) =>
  apiRequest<{
    inviteToken: string;
    expiresAt: string;
    studentId: string;
    studentName: string;
    studentEmail: string | null;
    emailSent?: boolean;
    deliveryStatus?: 'not_sent' | 'sent' | 'failed';
    deliveryError?: string | null;
    students?: StudentDto[];
  }>(`/api/instructor/students/${studentId}/invite`, {
    method: 'POST',
    body: {
      ...(options?.sendEmail !== undefined ? { sendEmail: options.sendEmail } : {}),
      ...(options?.email?.trim() ? { email: options.email.trim() } : {}),
    },
  });

// --- DSGVO-compliant CSV/XLSX Student Import ---
export const apiGetStudentImportSampleCsv = async (): Promise<string> => {
  const res = await fetchWithAuthRetry('/api/instructor/students/import/sample-csv', {
    method: 'GET',
  });
  return res.text();
};

export const apiUploadStudentImportFile = async (
  file: File,
  options?: {
    delimiter?: 'auto' | ';' | ',' | '\t';
    sheetName?: string;
    headerRowIndex?: number;
  },
): Promise<CsvUploadSessionResponseDto> => {
  const params = new URLSearchParams();
  if (options?.delimiter && options.delimiter !== 'auto') {
    params.set('delimiter', options.delimiter);
  }
  if (options?.sheetName?.trim()) params.set('sheetName', options.sheetName.trim());
  if (options?.headerRowIndex !== undefined) {
    params.set('headerRowIndex', String(options.headerRowIndex));
  }
  const qs = params.toString();
  const path = `/api/instructor/students/import/upload${qs ? `?${qs}` : ''}`;

  const arrayBuffer = await file.arrayBuffer();
  const res = await fetchWithAuthRetry(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Import-Filename': encodeURIComponent(file.name),
    },
    body: arrayBuffer,
  });
  return (await res.json()) as CsvUploadSessionResponseDto;
};

export const apiReparseStudentImportFile = (payload: {
  sessionId: string;
  delimiterOverride?: 'auto' | ';' | ',' | '\t';
  sheetName?: string;
  headerRowIndex?: number;
}) =>
  apiRequest<CsvUploadSessionResponseDto>('/api/instructor/students/import/reparse', {
    method: 'POST',
    body: payload,
  });

export const apiSuggestStudentImportMapping = (payload: {
  sessionId: string;
  useAi: boolean;
  templateId?: string;
  defaultLicenseClass?: StudentDto['licenseClass'];
  defaultBranchId?: string | null;
}) =>
  apiRequest<CsvSuggestMappingResponseDto>(
    '/api/instructor/students/import/suggest-mapping',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiPreviewStudentImport = (payload: {
  sessionId: string;
  mappingConfig: CsvMappingConfig;
  importMode?: CsvImportMode;
  suggestArchiveMissing?: boolean;
}) =>
  apiRequest<CsvImportPreviewResponseDto>('/api/instructor/students/import/preview', {
    method: 'POST',
    body: payload,
  });

export const apiExecuteStudentImport = (payload: {
  sessionId: string;
  mappingConfig: CsvMappingConfig;
  duplicateStrategy: CsvDuplicateStrategy;
  sendInviteEmails: boolean;
  addToFavorites: boolean;
  saveTemplateName?: string | null;
  importMode?: CsvImportMode;
  archiveDecisions?: CsvImportArchiveDecisionDto[];
}) =>
  apiRequest<CsvImportExecuteResultDto>('/api/instructor/students/import/execute', {
    method: 'POST',
    body: payload,
  });

export const apiCancelStudentImportSession = (sessionId: string) =>
  apiRequest<{ ok: boolean }>(`/api/instructor/students/import/sessions/${sessionId}`, {
    method: 'DELETE',
  });

export const apiGetStudentImportTemplates = () =>
  apiRequest<{ templates: CsvMappingTemplateDto[] }>(
    '/api/instructor/students/import/templates',
  );

export const apiDeleteStudentImportTemplate = (id: string) =>
  apiRequest<{ templates: CsvMappingTemplateDto[] }>(
    `/api/instructor/students/import/templates/${id}`,
    { method: 'DELETE' },
  );

export const apiGetStudentImportBatches = () =>
  apiRequest<{ batches: CsvImportBatchSummaryDto[] }>(
    '/api/instructor/students/import/batches',
  );

export const apiRollbackStudentImportBatch = (batchId: string) =>
  apiRequest<{
    deletedCount: number;
    batches: CsvImportBatchSummaryDto[];
    students: StudentDto[];
    favoriteStudentIds: string[];
    schoolInstructors: SchoolInstructorSummaryDto[];
  }>(`/api/instructor/students/import/batches/${batchId}`, {
    method: 'DELETE',
  });

export const apiGetStudentImportGeocodingStatus = () =>
  apiRequest<
    CsvGeocodingStatusDto & { batches: CsvImportBatchSummaryDto[] }
  >('/api/instructor/students/import/geocoding-status');

export interface UpsertLessonPayload {
  studentId: string;
  branchId?: string | null;
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
  transmission?: PlannedRideDto['transmission'];
  category?: RideCategory;
  date: string;
  startTime: string;
  endTime: string;
  pickupType: PlannedRideDto['pickupType'];
  pickupLabel: string;
  pickupAddress: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffType: PlannedRideDto['dropoffType'];
  dropoffLabel: string;
  dropoffAddress: string;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
  estimatedDeadheadMin?: number;
  estimatedDeadheadKm?: number;
  status: PlannedRideDto['status'];
  lessonTopic?: string | null;
  internalNotes?: string | null;
  aiNote?: string | null;
  source?: 'manual' | 'ai';
  sendCreationEmail?: boolean;
  filledCancelledRideId?: string | null;
  confirmFahrlgOverride?: boolean;
  confirmB197Override?: boolean;
  b197OverrideReason?: string | null;
  isPublished?: boolean;
  buddyHandoverRideId?: string | null;
  targetInstructorId?: string | null;
}

export const apiCreateLesson = (payload: UpsertLessonPayload) =>
  apiRequest<{
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
    students?: StudentDto[];
    notificationsQueued?: number;
    complianceWarnings?: string[];
  }>('/api/instructor/lessons', {
    method: 'POST',
    body: payload,
    targetInstructorId: payload.targetInstructorId,
  });

export const apiBatchCreateLessons = (payload: {
  lessons: UpsertLessonPayload[];
  status?: 'draft' | 'confirmed' | 'locked';
  isPublished?: boolean;
  sendCreationEmail?: boolean;
  confirmFahrlgOverride?: boolean;
  batchMeta?: {
    periodStart?: string;
    periodEnd?: string;
    promptVersionNumber?: number | null;
    usedModel?: string | null;
  };
}) =>
  apiRequest<{
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
    students?: StudentDto[];
    notificationsQueued?: number;
    complianceWarnings?: string[];
    planBatch?: AiPlanningBatchDto | null;
    recentPlanBatches?: AiPlanningBatchDto[];
  }>('/api/instructor/lessons/batch', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateLesson = (id: string, payload: UpsertLessonPayload) =>
  apiRequest<{
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
    students?: StudentDto[];
    complianceWarnings?: string[];
  }>(`/api/instructor/lessons/${id}`, {
    method: 'PUT',
    body: payload,
  });

export const apiUpdateLessonStatus = (
  id: string,
  status: PlannedRideDto['status'],
  note?: string | null,
  confirmFahrlgOverride?: boolean,
) =>
  apiRequest<{
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
    students?: StudentDto[];
    complianceWarnings?: string[];
  }>(`/api/instructor/lessons/${id}/status`, {
    method: 'PATCH',
    body: {
      status,
      ...(note !== undefined ? { note } : {}),
      ...(confirmFahrlgOverride !== undefined ? { confirmFahrlgOverride } : {}),
    },
  });

export const apiDeleteLesson = (id: string) =>
  apiRequest<{
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
    students?: StudentDto[];
  }>(`/api/instructor/lessons/${id}`, {
    method: 'DELETE',
  });

export const apiPatchRideDetails = (
  id: string,
  payload: {
    lessonTopic?: string | null;
    internalNotes?: string | null;
  },
) =>
  apiRequest<{
    lesson: PlannedRideDto | null;
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
  }>(`/api/rides/${id}`, {
    method: 'PATCH',
    body: payload,
  });

export const apiGetTopicTemplates = () =>
  apiRequest<{ topicTemplates: LessonTopicTemplateDto[] }>('/api/instructor/topic-templates');

export const apiCreateTopicTemplate = (payload: {
  category: RideCategory;
  title: string;
  sortOrder?: number;
}) =>
  apiRequest<{ topicTemplates: LessonTopicTemplateDto[] }>('/api/instructor/topic-templates', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateTopicTemplate = (
  id: string,
  payload: {
    category?: RideCategory;
    title?: string;
    sortOrder?: number;
  },
) =>
  apiRequest<{ topicTemplates: LessonTopicTemplateDto[] }>(
    `/api/instructor/topic-templates/${id}`,
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiReorderTopicTemplates = (payload: {
  category: RideCategory;
  orderedIds: string[];
}) =>
  apiRequest<{ topicTemplates: LessonTopicTemplateDto[] }>(
    '/api/instructor/topic-templates/reorder',
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiSearchGapFillers = (payload: GapFillerRequestDto) =>
  apiRequest<GapFillerSearchResponseDto>('/api/rides/gap-fillers', {
    method: 'POST',
    body: payload,
    timeoutMs: 15_000,
  });

export interface SendShortNoticeOfferEmailPayload {
  studentId: string;
  date: string;
  startTime: string;
  endTime: string;
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
  category?: RideCategory;
  lessonTopic?: string | null;
  pickupType?: 'home' | 'custom';
  pickupLabel?: string;
  pickupAddress?: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  filledCancelledRideId?: string | null;
  customMessage?: string | null;
}

export const apiSendShortNoticeOfferEmail = (payload: SendShortNoticeOfferEmailPayload) =>
  apiRequest<{ ok: boolean; queued: boolean; sentTo: string }>(
    '/api/rides/gap-fillers/offer-email',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiDeleteTopicTemplate = (id: string) =>
  apiRequest<{ topicTemplates: LessonTopicTemplateDto[] }>(
    `/api/instructor/topic-templates/${id}`,
    {
      method: 'DELETE',
    },
  );

export const apiGenerateAiPlan = (payload: {
  rangeStart: string;
  rangeEnd: string;
  selectedStudentIds?: string[];
  targetInstructorId?: string;
  customInstruction?: string;
  planningOptions?: AiPlanningOptions;
}) =>
  apiRequest<AiPlanProposal>('/api/instructor/ai/plan', {
    method: 'POST',
    body: payload,
    timeoutMs: 930_000,
  });

export const apiStartAiPlanJob = (payload: {
  rangeStart: string;
  rangeEnd: string;
  selectedStudentIds?: string[];
  targetInstructorId?: string;
  customInstruction?: string;
  planningOptions?: AiPlanningOptions;
}) =>
  apiRequest<AiPlanJobStartResponseDto>('/api/instructor/ai/plan/jobs', {
    method: 'POST',
    body: payload,
    timeoutMs: 30_000,
  });

export const apiPollAiPlanJob = (jobId: string, reasoningOffset = 0) =>
  apiRequest<AiPlanJobPollResponseDto>(
    `/api/instructor/ai/plan/jobs/${encodeURIComponent(jobId)}?reasoningOffset=${Math.max(0, Math.floor(reasoningOffset))}`,
    {
      method: 'GET',
      timeoutMs: 15_000,
    },
  );

export const apiGetLatestAiPlanJob = (reasoningOffset = 0) =>
  apiRequest<AiPlanJobLatestResponseDto>(
    `/api/instructor/ai/plan/jobs/latest?reasoningOffset=${Math.max(0, Math.floor(reasoningOffset))}`,
    {
      method: 'GET',
      timeoutMs: 15_000,
    },
  );

export const apiAcknowledgeAiPlanJob = (jobId: string) =>
  apiRequest<{ ok: boolean }>(
    `/api/instructor/ai/plan/jobs/${encodeURIComponent(jobId)}/acknowledge`,
    {
      method: 'POST',
      body: {},
      timeoutMs: 15_000,
    },
  );

export const apiCancelAiPlanJob = (jobId: string) =>
  apiRequest<{ ok: boolean; status: string }>(
    `/api/instructor/ai/plan/jobs/${encodeURIComponent(jobId)}/cancel`,
    {
      method: 'POST',
      body: {},
      timeoutMs: 15_000,
    },
  );

export const apiReportAiDiagnostic = (payload: ReportAiDiagnosticPayload) =>
  apiRequest<ReportAiDiagnosticResponseDto>('/api/instructor/ai/diagnostics/report', {
    method: 'POST',
    body: payload,
    timeoutMs: 25_000,
  });

// --- Student Portal ---
export const apiGetStudentProfile = () =>
  apiRequest<{ profile: StudentPortalProfile }>('/api/student/me');

export const apiGetStudentLessons = () =>
  apiRequest<{ lessons: StudentPortalLesson[] }>('/api/student/lessons');

export const apiUpdateStudentLessonStatus = (
  id: string,
  status: 'confirmed' | 'cancelled',
  reason?: string,
  acknowledgeCancellationFee?: boolean,
) => {
  const body: {
    status: 'confirmed' | 'cancelled';
    reason?: string;
    acknowledgeCancellationFee?: boolean;
  } = { status };
  if (reason?.trim()) body.reason = reason.trim();
  if (typeof acknowledgeCancellationFee === 'boolean') {
    body.acknowledgeCancellationFee = acknowledgeCancellationFee;
  }
  return apiRequest<{
    lessons: StudentPortalLesson[];
    isShortNotice?: boolean;
    isBillable?: boolean;
    billableReason?: string | null;
    minCancelNoticeHours?: number;
    effectiveFreeCancellationHours?: number;
    effectiveRuleLabel?: string;
    autoSlotSwap?: { triggered: boolean; offersSentCount: number };
    standbyRadar?: {
      triggered: boolean;
      candidateCount: number;
      topCandidates: StandbyRadarCandidateSummaryDto[];
      pushSentDevices: number;
    };
  }>(`/api/student/lessons/${id}/status`, {
    method: 'PATCH',
    body,
  });
};

export const apiUpdateStudentPreferences = (payload: {
  reminderEmailsEnabled?: boolean;
  reminder24hEnabled?: boolean;
  reminder2hEnabled?: boolean;
  reminderPushEnabled?: boolean;
  openForShortNotice?: boolean;
  allowSpontaneousSlotOffers?: boolean;
  availabilityReminderOptIn?: boolean;
  allowRideBuddy?: boolean;
  preferredLanguage?: SupportedLanguage;
}) =>
  apiRequest<{
    reminderEmailsEnabled?: boolean;
    reminder24hEnabled?: boolean;
    reminder2hEnabled?: boolean;
    reminderPushEnabled?: boolean;
    openForShortNotice?: boolean;
    allowSpontaneousSlotOffers?: boolean;
    availabilityReminderOptIn?: boolean;
    allowRideBuddy?: boolean;
    preferredLanguage?: SupportedLanguage;
  }>(
    '/api/student/preferences',
    {
      method: 'PATCH',
      body: payload,
    },
  );

export const apiGetStudentAvailabilities = () =>
  apiRequest<{ availabilities: AvailabilitySlotDto[] }>('/api/student/availabilities');

export const apiSaveStudentAvailabilities = (availabilities: AvailabilitySlotDto[]) =>
  apiRequest<{
    availabilities: AvailabilitySlotDto[];
    geocodingWarning?: string | null;
    geocodingFailedAddresses?: string[];
  }>('/api/student/availabilities', {
    method: 'PUT',
    body: { availabilities },
  });

// --- Gespeicherte Schülerorte & Fahrschul-Sonder-Treffpunkte ---
export interface UpsertStudentSavedLocationPayload {
  label: string;
  locationCategory: StudentLocationCategory;
  address?: string;
  street?: string;
  postalCode?: string;
  city?: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface UpsertSpecialLocationPayload {
  label: string;
  locationCategory: SpecialLocationCategory;
  address?: string;
  street?: string;
  postalCode?: string;
  city?: string;
  latitude?: number | null;
  longitude?: number | null;
  notes?: string | null;
  isActive?: boolean;
}

export const apiGetStudentLocations = () =>
  apiRequest<{ locations: StudentSavedLocationDto[] }>('/api/student/locations');

export const apiCreateStudentLocation = (payload: UpsertStudentSavedLocationPayload) =>
  apiRequest<{
    location: StudentSavedLocationDto | null;
    locations: StudentSavedLocationDto[];
    geocodingWarning: string | null;
  }>('/api/student/locations', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateStudentLocation = (
  id: string,
  payload: UpsertStudentSavedLocationPayload,
) =>
  apiRequest<{
    location: StudentSavedLocationDto | null;
    locations: StudentSavedLocationDto[];
    geocodingWarning: string | null;
  }>(`/api/student/locations/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  });

export const apiDeleteStudentLocation = (id: string) =>
  apiRequest<{ locations: StudentSavedLocationDto[] }>(
    `/api/student/locations/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

export const apiCreateInstructorStudentLocation = (
  studentId: string,
  payload: UpsertStudentSavedLocationPayload,
) =>
  apiRequest<{
    location: StudentSavedLocationDto | null;
    locations: StudentSavedLocationDto[];
    students: StudentDto[];
    geocodingWarning: string | null;
  }>(`/api/instructor/students/${encodeURIComponent(studentId)}/locations`, {
    method: 'POST',
    body: payload,
  });

export const apiUpdateInstructorStudentLocation = (
  studentId: string,
  locationId: string,
  payload: UpsertStudentSavedLocationPayload,
) =>
  apiRequest<{
    location: StudentSavedLocationDto | null;
    locations: StudentSavedLocationDto[];
    students: StudentDto[];
    geocodingWarning: string | null;
  }>(
    `/api/instructor/students/${encodeURIComponent(studentId)}/locations/${encodeURIComponent(locationId)}`,
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiDeleteInstructorStudentLocation = (
  studentId: string,
  locationId: string,
) =>
  apiRequest<{
    locations: StudentSavedLocationDto[];
    students: StudentDto[];
  }>(
    `/api/instructor/students/${encodeURIComponent(studentId)}/locations/${encodeURIComponent(locationId)}`,
    { method: 'DELETE' },
  );

export const apiGetSpecialLocations = () =>
  apiRequest<{ specialLocations: SpecialLocationDto[] }>('/api/instructor/special-locations');

export const apiCreateSpecialLocation = (payload: UpsertSpecialLocationPayload) =>
  apiRequest<{
    specialLocation: SpecialLocationDto | null;
    specialLocations: SpecialLocationDto[];
    geocodingWarning: string | null;
  }>('/api/instructor/special-locations', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateSpecialLocation = (
  id: string,
  payload: UpsertSpecialLocationPayload,
) =>
  apiRequest<{
    specialLocation: SpecialLocationDto | null;
    specialLocations: SpecialLocationDto[];
    geocodingWarning: string | null;
  }>(`/api/instructor/special-locations/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  });

export const apiDeleteSpecialLocation = (id: string) =>
  apiRequest<{ specialLocations: SpecialLocationDto[] }>(
    `/api/instructor/special-locations/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

// --- Rechtstexte, Einwilligungen (DSGVO / TDDDG / AVV) & Betroffenenrechte ---
export const apiGetLegalDocuments = () =>
  apiRequest<AdminLegalOverviewDto>('/api/legal/documents', { auth: false });

export const apiGetLegalDocument = (docType: LegalDocType) =>
  apiRequest<{ operator: LegalOperatorConfigDto; document: LegalDocumentDto }>(
    `/api/legal/documents/${docType}`,
    { auth: false },
  );

export const apiGetMyConsents = () =>
  apiRequest<MyConsentsResponseDto>('/api/legal/my-consents');

export const apiAcceptConsents = (payload: {
  acceptTermsAndPrivacy?: boolean;
  acceptDpaAvv?: boolean;
  acceptStudentNotice?: boolean;
}) =>
  apiRequest<MyConsentsResponseDto>('/api/legal/consents/accept', {
    method: 'POST',
    body: payload,
  });

export const apiGetAdminLegalOverview = () =>
  apiRequest<AdminLegalOverviewDto>('/api/admin/legal');

export const apiUpdateLegalOperatorConfig = (payload: Partial<LegalOperatorConfigDto>) =>
  apiRequest<AdminLegalOverviewDto>('/api/admin/legal/operator', {
    method: 'PUT',
    body: payload,
  });

export const apiUpdateLegalDocument = (
  docType: LegalDocType,
  payload: { version: string; contentMarkdown?: string; resetToDefault?: boolean },
) =>
  apiRequest<AdminLegalOverviewDto>(`/api/admin/legal/documents/${docType}`, {
    method: 'PUT',
    body: payload,
  });

export const apiGetInstructorDataExport = () =>
  apiRequest<Record<string, unknown>>('/api/instructor/data-export');

export const apiGetStudentDataExport = () =>
  apiRequest<Record<string, unknown>>('/api/student/data-export');

export const apiAnonymizeStudent = (studentId: string) =>
  apiRequest<{
    ok: boolean;
    students: StudentDto[];
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
  }>(
    `/api/instructor/students/${encodeURIComponent(studentId)}/anonymize`,
    { method: 'POST' },
  );

export const apiGetInactiveStudentRetention = () =>
  apiRequest<InactiveStudentRetentionOverview>('/api/instructor/retention/inactive-students');

export const apiRunInactiveStudentCleanup = () =>
  apiRequest<{ deletedCount: number; students: StudentDto[]; lessons: PlannedRideDto[] }>(
    '/api/instructor/retention/cleanup',
    { method: 'POST' },
  );

export const apiDeleteInstructorAccount = (password: string, confirmText: string) =>
  apiRequest<{ ok: boolean; message: string }>('/api/instructor/account', {
    method: 'DELETE',
    body: { password, confirmText },
  });

export const apiDeleteStudentAccount = (password: string, confirmText: string) =>
  apiRequest<{ ok: boolean; message: string }>('/api/student/account', {
    method: 'DELETE',
    body: { password, confirmText },
  });

// --- Abrechnungs-Abgleich (Billing Sync) ---
export interface BillingSyncFilterParams {
  startDate?: string;
  endDate?: string;
  instructorId?: string;
  branchId?: string;
  studentId?: string;
  status?: 'open' | 'all' | 'pending' | 'exported' | 'synced' | 'ignored';
}

export const apiGetBillingSync = (filters: BillingSyncFilterParams = {}) => {
  const qs = new URLSearchParams();
  if (filters.startDate) qs.set('startDate', filters.startDate);
  if (filters.endDate) qs.set('endDate', filters.endDate);
  if (filters.instructorId) qs.set('instructorId', filters.instructorId);
  if (filters.branchId) qs.set('branchId', filters.branchId);
  if (filters.studentId) qs.set('studentId', filters.studentId);
  if (filters.status) qs.set('status', filters.status);
  const suffix = qs.toString();
  return apiRequest<BillingSyncResponseDto>(`/api/billing-sync${suffix ? `?${suffix}` : ''}`);
};

export const apiMarkBillingSyncStatus = (payload: {
  rideIds: string[];
  status?: BillingSyncStatus;
}) =>
  apiRequest<{
    updatedCount: number;
    rideIds: string[];
    status: BillingSyncStatus;
    syncedAt: string | null;
    syncedByUserId: string | null;
    syncedByName: string | null;
    openBillingSyncCount: number;
  }>('/api/billing-sync/mark-synced', {
    method: 'POST',
    body: payload,
  });

// --- Fuhrpark-Werkstatt-, HU/AU- & E-Auto-Lade-Blocker ---
export interface VehicleBlockerUpsertPayload {
  vehicleId: string;
  blockType: VehicleBlockType;
  startAt: string;
  endAt: string;
  locationBranchId?: string | null;
  locationLabel?: string | null;
  notes?: string | null;
  conflictAction?: 'none' | 'reassign_vehicle' | 'mark_reschedule';
  reassignments?: Array<{ rideId: string; replacementVehicleId: string }>;
  replacementVehicleId?: string | null;
}

export const apiGetVehicleBlockers = (params?: {
  vehicleId?: string;
  from?: string;
  to?: string;
}) => {
  const qs = new URLSearchParams();
  if (params?.vehicleId) qs.set('vehicleId', params.vehicleId);
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  const suffix = qs.toString();
  return apiRequest<{ blockers: VehicleBlockedPeriodDto[] }>(
    `/api/vehicle-blockers${suffix ? `?${suffix}` : ''}`,
  );
};

export const apiCheckVehicleBlockerConflicts = (payload: {
  vehicleId: string;
  startAt: string;
  endAt: string;
  excludeBlockerId?: string;
}) =>
  apiRequest<{ conflicts: VehicleBlockerConflictRideDto[] }>(
    '/api/vehicle-blockers/check-conflicts',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiCreateVehicleBlocker = (payload: VehicleBlockerUpsertPayload) =>
  apiRequest<{
    blocker: VehicleBlockedPeriodDto | null;
    blockers: VehicleBlockedPeriodDto[];
    resolvedCount: number;
    conflicts: VehicleBlockerConflictRideDto[];
  }>('/api/vehicle-blockers', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateVehicleBlocker = (id: string, payload: VehicleBlockerUpsertPayload) =>
  apiRequest<{
    blocker: VehicleBlockedPeriodDto | null;
    blockers: VehicleBlockedPeriodDto[];
    resolvedCount: number;
    conflicts: VehicleBlockerConflictRideDto[];
  }>(`/api/vehicle-blockers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  });

export const apiDeleteVehicleBlocker = (id: string) =>
  apiRequest<{ blockers: VehicleBlockedPeriodDto[] }>(
    `/api/vehicle-blockers/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

export const apiSetVehicleElectricProfile = (
  id: string,
  electricSeasonProfile: ElectricSeasonProfile,
) =>
  apiRequest<{ vehicles: VehicleDto[] }>(
    `/api/instructor/vehicles/${encodeURIComponent(id)}/electric-profile`,
    {
      method: 'PATCH',
      body: { electricSeasonProfile },
    },
  );

// --- Web Push (VAPID & Service Worker) ---
export const apiGetVapidPublicKey = () =>
  apiRequest<{ configured: boolean; publicKey: string | null }>(
    '/api/push/vapid-public-key',
  );

export const apiGetPushSubscriptions = () =>
  apiRequest<PushOverviewDto>('/api/push/subscriptions');

export const apiSubscribePush = (payload: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceLabel?: string;
}) =>
  apiRequest<{
    subscription: PushSubscriptionDto | null;
    subscriptions: PushSubscriptionDto[];
  }>('/api/push/subscribe', {
    method: 'POST',
    body: payload,
  });

export const apiDeletePushSubscription = (id: string) =>
  apiRequest<{ ok: boolean; subscriptions: PushSubscriptionDto[] }>(
    `/api/push/subscriptions/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

export const apiUnsubscribePushEndpoint = (endpoint: string) =>
  apiRequest<{
    ok: boolean;
    removed: boolean;
    subscriptions: PushSubscriptionDto[];
  }>('/api/push/unsubscribe', {
    method: 'POST',
    body: { endpoint },
  });

export const apiUpdatePushPreferences = (pushOnStudentCancel: boolean) =>
  apiRequest<{ pushOnStudentCancel: boolean }>('/api/push/preferences', {
    method: 'PATCH',
    body: { pushOnStudentCancel },
  });

export const apiSendTestPush = (subscriptionId?: string) =>
  apiRequest<PushTestResultDto>('/api/push/test', {
    method: 'POST',
    body: subscriptionId ? { subscriptionId } : {},
  });

export const apiGetStudentVapidPublicKey = () =>
  apiRequest<{ configured: boolean; publicKey: string | null }>(
    '/api/student/push/vapid-public-key',
  );

export const apiGetStudentPushSubscriptions = () =>
  apiRequest<{
    configured: boolean;
    publicKey: string | null;
    reminderPushEnabled: boolean;
    subscriptions: PushSubscriptionDto[];
  }>('/api/student/push/subscriptions');

export const apiSubscribeStudentPush = (payload: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceLabel?: string;
}) =>
  apiRequest<{
    subscription: PushSubscriptionDto | null;
    subscriptions: PushSubscriptionDto[];
  }>('/api/student/push/subscribe', {
    method: 'POST',
    body: payload,
  });

export const apiUnsubscribeStudentPushEndpoint = (endpoint: string) =>
  apiRequest<{
    ok: boolean;
    removed: boolean;
    subscriptions: PushSubscriptionDto[];
  }>('/api/student/push/unsubscribe', {
    method: 'POST',
    body: { endpoint },
  });

export const apiDeleteStudentPushSubscription = (id: string) =>
  apiRequest<{ ok: boolean; subscriptions: PushSubscriptionDto[] }>(
    `/api/student/push/subscriptions/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

// --- Automatischer wöchentlicher Zeitfenster-Reminder & Intensiv-/Ferien-Modus ---
export const apiGetAvailabilityReminderSettings = () =>
  apiRequest<{ settings: WeeklyAvailabilityReminderSettingsDto }>(
    '/api/instructor/availability-reminder/settings',
  );

export const apiUpdateAvailabilityReminderSettings = (payload: {
  enabled: boolean;
  weekday: number;
  time: string;
  horizonDays: number;
  minSlots: number;
  scope?: 'school' | 'instructor';
}) =>
  apiRequest<{ settings: WeeklyAvailabilityReminderSettingsDto }>(
    '/api/instructor/availability-reminder/settings',
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiGetAvailabilityReminderCoverage = (payload: {
  rangeStart: string;
  rangeEnd: string;
  selectedStudentIds?: string[];
}) =>
  apiRequest<{ coverage: AvailabilityReminderCoverageResponseDto }>(
    '/api/instructor/availability-reminder/coverage',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiSendMissingAvailabilityReminders = (payload: {
  rangeStart: string;
  rangeEnd: string;
  selectedStudentIds?: string[];
  studentIds?: string[];
  customMessage?: string;
}) =>
  apiRequest<{
    ok: boolean;
    weekKey: string;
    evaluatedCount: number;
    enqueuedCount: number;
    skippedAlreadyRemindedCount: number;
    skippedCoveredCount: number;
    skippedIneligibleCount: number;
    enqueuedStudentIds: string[];
    coverage: AvailabilityReminderCoverageResponseDto;
  }>('/api/instructor/availability-reminder/send-missing', {
    method: 'POST',
    body: payload,
  });

export interface IntensivePeriodUpsertPayload {
  title: string;
  startDate: string;
  endDate: string;
  dailyStartTime: string;
  dailyEndTime: string;
  activeWeekdays: number[];
  weekdaySchedules?: Partial<Record<string, IntensiveWeekdayWindow>> | null;
  intensiveUnitsPerWeek: number;
  intensiveMaxBlockUnits: 1 | 2 | 3 | 4;
  focusGoal?: string | null;
  defaultPickupLocationId?: string | null;
  defaultDropoffLocationType: IntensiveDropoffLocationType;
  defaultDropoffLocationId?: string | null;
}

export const apiListInstructorStudentIntensivePeriods = (studentId: string) =>
  apiRequest<{ intensivePeriods: StudentIntensivePeriodDto[] }>(
    `/api/instructor/students/${encodeURIComponent(studentId)}/intensive-periods`,
  );

export const apiCreateInstructorStudentIntensivePeriod = (
  studentId: string,
  payload: IntensivePeriodUpsertPayload,
) =>
  apiRequest<{
    intensivePeriod: StudentIntensivePeriodDto | null;
    intensivePeriods: StudentIntensivePeriodDto[];
  }>(`/api/instructor/students/${encodeURIComponent(studentId)}/intensive-periods`, {
    method: 'POST',
    body: payload,
  });

export const apiUpdateInstructorStudentIntensivePeriod = (
  studentId: string,
  periodId: string,
  payload: IntensivePeriodUpsertPayload,
) =>
  apiRequest<{
    intensivePeriod: StudentIntensivePeriodDto | null;
    intensivePeriods: StudentIntensivePeriodDto[];
  }>(
    `/api/instructor/students/${encodeURIComponent(studentId)}/intensive-periods/${encodeURIComponent(periodId)}`,
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiDeleteInstructorStudentIntensivePeriod = (
  studentId: string,
  periodId: string,
) =>
  apiRequest<{ ok: boolean; intensivePeriods: StudentIntensivePeriodDto[] }>(
    `/api/instructor/students/${encodeURIComponent(studentId)}/intensive-periods/${encodeURIComponent(periodId)}`,
    { method: 'DELETE' },
  );

export const apiListStudentIntensivePeriods = () =>
  apiRequest<{ intensivePeriods: StudentIntensivePeriodDto[] }>(
    '/api/student/intensive-periods',
  );

export const apiCreateStudentIntensivePeriod = (payload: IntensivePeriodUpsertPayload) =>
  apiRequest<{
    intensivePeriod: StudentIntensivePeriodDto | null;
    intensivePeriods: StudentIntensivePeriodDto[];
  }>('/api/student/intensive-periods', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateStudentIntensivePeriod = (
  periodId: string,
  payload: IntensivePeriodUpsertPayload,
) =>
  apiRequest<{
    intensivePeriod: StudentIntensivePeriodDto | null;
    intensivePeriods: StudentIntensivePeriodDto[];
  }>(`/api/student/intensive-periods/${encodeURIComponent(periodId)}`, {
    method: 'PUT',
    body: payload,
  });

export const apiDeleteStudentIntensivePeriod = (periodId: string) =>
  apiRequest<{ ok: boolean; intensivePeriods: StudentIntensivePeriodDto[] }>(
    `/api/student/intensive-periods/${encodeURIComponent(periodId)}`,
    { method: 'DELETE' },
  );

// --- Wirtschaftlichkeits-, Leerfahrten- & Auslastungs-Report ---
export interface EfficiencyReportFilterParams {
  startDate?: string;
  endDate?: string;
  instructorId?: string;
  vehicleId?: string;
  branchId?: string;
  licenseClass?: LicenseClass | '';
}

export const apiGetEfficiencyReport = (filters: EfficiencyReportFilterParams = {}) => {
  const qs = new URLSearchParams();
  if (filters.startDate) qs.set('startDate', filters.startDate);
  if (filters.endDate) qs.set('endDate', filters.endDate);
  if (filters.instructorId) qs.set('instructorId', filters.instructorId);
  if (filters.vehicleId) qs.set('vehicleId', filters.vehicleId);
  if (filters.branchId) qs.set('branchId', filters.branchId);
  if (filters.licenseClass) qs.set('licenseClass', filters.licenseClass);
  const suffix = qs.toString();
  return apiRequest<EfficiencyReportResponseDto>(
    `/api/reports/efficiency${suffix ? `?${suffix}` : ''}`,
  );
};

export const apiGetSchoolFinancialSettings = () =>
  apiRequest<{ settings: SchoolFinancialSettingsDto }>('/api/school/financial-settings');

export const apiUpdateSchoolFinancialSettings = (payload: {
  tariffRates?: SchoolTariffRateDto[];
  vehicleCostProfiles?: VehicleCostProfileDto[];
  instructorCostProfiles?: InstructorCostProfileDto[];
}) =>
  apiRequest<{ ok: boolean; settings: SchoolFinancialSettingsDto }>(
    '/api/school/financial-settings',
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiGetFahrlgProtocolReport = (
  filters: { month?: string; startDate?: string; endDate?: string; instructorId?: string } = {},
) => {
  const qs = new URLSearchParams();
  if (filters.month) qs.set('month', filters.month);
  if (filters.startDate) qs.set('startDate', filters.startDate);
  if (filters.endDate) qs.set('endDate', filters.endDate);
  if (filters.instructorId) qs.set('instructorId', filters.instructorId);
  const suffix = qs.toString();
  return apiRequest<FahrlgProtocolReportDto>(
    `/api/reports/fahrlg-protocol${suffix ? `?${suffix}` : ''}`,
  );
};

// --- Digitaler Ausbildungsnachweis & Schüler-Quittung ---
export const apiSignRideInCar = (
  rideId: string,
  payload: {
    signatureData: string;
    lessonTopic?: string | null;
    signedAt?: string;
    transmissionUsed?: RideTransmissionType | null;
    manualMinutes?: number | null;
    isB197TestDrive?: boolean;
    b197TestDriveDurationMin?: number | null;
    b197TestDriveUrbanRuralConfirmed?: boolean;
    b197TestDrivePassed?: boolean;
    competencyUpdates?: Array<{ competencyKey: string; status: CompetencyStatus }>;
  },
) =>
  apiRequest<{
    ok: boolean;
    alreadySynced?: boolean;
    ride: PlannedRideDto | null;
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
    students?: StudentDto[];
  }>(`/api/rides/${encodeURIComponent(rideId)}/sign-in-car`, {
    method: 'POST',
    body: payload,
  });

export const apiResetRideSignature = (rideId: string, reason: string) =>
  apiRequest<{
    ok: boolean;
    ride: PlannedRideDto | null;
    lessons: PlannedRideDto[];
    schoolLessons?: PlannedRideDto[];
    students?: StudentDto[];
  }>(`/api/rides/${encodeURIComponent(rideId)}/reset-signature`, {
    method: 'POST',
    body: { reason },
  });

export const apiConfirmStudentLessonProof = (
  lessonId: string,
  payload: { signatureData?: string | null } = {},
) =>
  apiRequest<{ ok: boolean; lessons: StudentPortalLesson[] }>(
    `/api/student/lessons/${encodeURIComponent(lessonId)}/confirm-proof`,
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiGetStudentTrainingProof = (
  studentId: string,
  params: { startDate?: string; endDate?: string; onlySpecialRides?: boolean } = {},
) => {
  const qs = new URLSearchParams();
  if (params.startDate) qs.set('startDate', params.startDate);
  if (params.endDate) qs.set('endDate', params.endDate);
  if (params.onlySpecialRides) qs.set('onlySpecialRides', 'true');
  const suffix = qs.toString();
  return apiRequest<StudentTrainingProofDto>(
    `/api/students/${encodeURIComponent(studentId)}/training-proof${suffix ? `?${suffix}` : ''}`,
  );
};

export const apiGetStudentB197Progress = (studentId: string) =>
  apiRequest<{
    studentId: string;
    progress: B197ProgressSummaryDto;
    guardConfig: { mode: B197ExamGuardMode; requiredManualMinutes: number };
  }>(`/api/students/${encodeURIComponent(studentId)}/b197-progress`);

export const apiIssueB197Certificate = (studentId: string) =>
  apiRequest<{
    ok: boolean;
    certificateIssuedAt: string;
    certificateNumber: string;
    progress: B197ProgressSummaryDto;
  }>(`/api/students/${encodeURIComponent(studentId)}/b197-certificate/issue`, {
    method: 'POST',
    body: {},
  });

// --- TÜV/DEKRA-Prüfungstag-Bündelung & Aufwärm-Fahrstunde ---
export const apiListExamSessions = (
  filters: { examDate?: string; from?: string; to?: string; instructorId?: string } = {},
) => {
  const qs = new URLSearchParams();
  if (filters.examDate) qs.set('examDate', filters.examDate);
  if (filters.from) qs.set('from', filters.from);
  if (filters.to) qs.set('to', filters.to);
  if (filters.instructorId) qs.set('instructorId', filters.instructorId);
  const suffix = qs.toString();
  return apiRequest<{ sessions: ExamSessionDto[] }>(
    `/api/exam-sessions${suffix ? `?${suffix}` : ''}`,
  );
};

export const apiGetExamSession = (sessionId: string) =>
  apiRequest<{ session: ExamSessionDto }>(
    `/api/exam-sessions/${encodeURIComponent(sessionId)}`,
  );

export const apiCreateExamSession = (payload: CreateExamSessionPayload) =>
  apiRequest<CreateExamSessionResponse>('/api/exam-sessions', {
    method: 'POST',
    body: payload,
  });

export const apiDeleteExamSession = (sessionId: string) =>
  apiRequest<{ ok: boolean; deletedSessionId: string; removedRideCount: number }>(
    `/api/exam-sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
  );

export const apiRecordExamResult = (
  rideId: string,
  payload: RecordExamResultPayload,
  sessionId?: string | null,
) =>
  apiRequest<RecordExamResultResponse>(
    sessionId
      ? `/api/exam-sessions/${encodeURIComponent(sessionId)}/slots/${encodeURIComponent(rideId)}/result`
      : `/api/rides/${encodeURIComponent(rideId)}/exam-result`,
    {
      method: 'POST',
      body: payload,
    },
  );

// --- Flexible Wochen-Zeitblöcke (Theorieunterricht / Sperrblöcke vor KI-Planung) ---
export const apiListScheduleTimeBlocks = (
  filters: {
    from?: string;
    to?: string;
    instructorId?: string;
    includeSchoolWide?: boolean;
  } = {},
) => {
  const qs = new URLSearchParams();
  if (filters.from) qs.set('from', filters.from);
  if (filters.to) qs.set('to', filters.to);
  if (filters.instructorId) qs.set('instructorId', filters.instructorId);
  if (filters.includeSchoolWide === false) qs.set('includeSchoolWide', 'false');
  const suffix = qs.toString();
  return apiRequest<{ blocks: ScheduleTimeBlockDto[] }>(
    `/api/schedule-time-blocks${suffix ? `?${suffix}` : ''}`,
  );
};

export const apiCheckScheduleTimeBlockConflicts = (payload: {
  instructorId?: string | null;
  blockDate: string;
  startTime: string;
  endTime: string;
  bufferBeforeMin?: number;
  bufferAfterMin?: number;
}) =>
  apiRequest<{ conflictingRides: ScheduleTimeBlockConflictRideDto[] }>(
    '/api/schedule-time-blocks/check-conflicts',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiCreateScheduleTimeBlock = (payload: CreateScheduleTimeBlockPayload) =>
  apiRequest<ScheduleTimeBlockMutationResponseDto>('/api/schedule-time-blocks', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateScheduleTimeBlock = (
  id: string,
  payload: UpdateScheduleTimeBlockPayload,
) =>
  apiRequest<ScheduleTimeBlockMutationResponseDto>(
    `/api/schedule-time-blocks/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiDeleteScheduleTimeBlock = (id: string) =>
  apiRequest<{ ok: boolean; blocks: ScheduleTimeBlockDto[] }>(
    `/api/schedule-time-blocks/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

export const apiCopyPrevWeekScheduleTimeBlocks = (payload: CopyPrevWeekTimeBlocksPayload) =>
  apiRequest<CopyPrevWeekTimeBlocksResponseDto>(
    '/api/schedule-time-blocks/copy-prev-week',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiListAiPlanBatches = (params?: {
  days?: number;
  limit?: number;
  instructorId?: string | null;
}) => {
  const qs = new URLSearchParams();
  if (params?.days !== undefined) qs.set('days', String(params.days));
  if (params?.limit !== undefined) qs.set('limit', String(params.limit));
  if (params?.instructorId) qs.set('instructorId', params.instructorId);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<{ batches: AiPlanningBatchDto[] }>(`/api/plan/batches${suffix}`);
};

export const apiPreviewAiPlanRollback = (batchId: string) =>
  apiRequest<AiPlanRollbackPreviewDto>(
    `/api/plan/batches/${encodeURIComponent(batchId)}/preview-rollback`,
  );

export const apiExecuteAiPlanRollback = (
  batchId: string,
  payload?: AiPlanRollbackPayload,
) =>
  apiRequest<AiPlanRollbackResponseDto>(
    `/api/plan/batches/${encodeURIComponent(batchId)}/rollback`,
    {
      method: 'POST',
      body: payload ?? {},
    },
  );

export interface CheckVehicleAvailabilityConflictsPayload {
  vehicleId: string;
  mode?: VehicleAvailabilityMode;
  candidateRule?: Omit<CreateVehicleAvailabilityRulePayload, 'vehicleId'>;
  replaceRuleId?: string;
  deleteRuleId?: string;
  wizard?: Omit<AlternatingVehicleWizardPayload, 'vehicleId'>;
}

export const apiListVehicleAvailability = (params?: {
  vehicleId?: string;
  instructorId?: string;
}) => {
  const qs = new URLSearchParams();
  if (params?.vehicleId) qs.set('vehicleId', params.vehicleId);
  if (params?.instructorId) qs.set('instructorId', params.instructorId);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<{ rules: VehicleAvailabilityRuleDto[] }>(
    `/api/vehicle-availability${suffix}`,
  );
};

export const apiSetVehicleAvailabilityMode = (
  vehicleId: string,
  availabilityMode: VehicleAvailabilityMode,
) =>
  apiRequest<{
    ok: true;
    vehicleId: string;
    availabilityMode: VehicleAvailabilityMode;
    rules: VehicleAvailabilityRuleDto[];
    conflictingRides: VehicleAvailabilityConflictRideDto[];
  }>(`/api/vehicles/${encodeURIComponent(vehicleId)}/availability-mode`, {
    method: 'PATCH',
    body: { availabilityMode },
  });

export const apiCheckVehicleAvailabilityConflicts = (
  payload: CheckVehicleAvailabilityConflictsPayload,
) =>
  apiRequest<{ conflictingRides: VehicleAvailabilityConflictRideDto[] }>(
    '/api/vehicle-availability/check-conflicts',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiCreateVehicleAvailabilityRule = (
  payload: CreateVehicleAvailabilityRulePayload,
) =>
  apiRequest<{
    ok: true;
    rule: VehicleAvailabilityRuleDto | null;
    availabilityMode: VehicleAvailabilityMode;
    rules: VehicleAvailabilityRuleDto[];
    conflictingRides: VehicleAvailabilityConflictRideDto[];
  }>('/api/vehicle-availability', {
    method: 'POST',
    body: payload,
  });

export const apiApplyAlternatingVehicleWizard = (
  payload: AlternatingVehicleWizardPayload,
) =>
  apiRequest<{
    ok: true;
    availabilityMode: VehicleAvailabilityMode;
    rules: VehicleAvailabilityRuleDto[];
    conflictingRides: VehicleAvailabilityConflictRideDto[];
    previewWeeksA: number[];
    previewWeeksB: number[];
  }>('/api/vehicle-availability/alternating-wizard', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateVehicleAvailabilityRule = (
  id: string,
  payload: UpdateVehicleAvailabilityRulePayload,
) =>
  apiRequest<{
    ok: true;
    rule: VehicleAvailabilityRuleDto | null;
    rules: VehicleAvailabilityRuleDto[];
    conflictingRides: VehicleAvailabilityConflictRideDto[];
  }>(`/api/vehicle-availability/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: payload,
  });

export const apiDeleteVehicleAvailabilityRule = (id: string) =>
  apiRequest<{
    ok: true;
    rules: VehicleAvailabilityRuleDto[];
    conflictingRides: VehicleAvailabilityConflictRideDto[];
  }>(`/api/vehicle-availability/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const apiGetCalendarFeedSettings = () =>
  apiRequest<CalendarFeedSettingsDto>('/api/calendar/feed/settings');

export const apiUpdateCalendarFeedSettings = (
  payload: UpdateCalendarFeedSettingsPayload,
) =>
  apiRequest<CalendarFeedSettingsDto>('/api/calendar/feed/settings', {
    method: 'PATCH',
    body: payload,
  });

export const apiRotateCalendarFeedToken = () =>
  apiRequest<CalendarFeedSettingsDto>('/api/calendar/feed/rotate-token', {
    method: 'POST',
  });

export const apiPublishRides = (payload: PublishRidesPayload) =>
  apiRequest<PublishRidesResponseDto>('/api/rides/publish', {
    method: 'POST',
    body: payload,
  });

export const apiGetRideBuddies = () =>
  apiRequest<{ rideBuddies: StudentRideBuddyDto[] }>('/api/ride-buddies');

export const apiCreateRideBuddy = (payload: {
  studentAId: string;
  studentBId: string;
  notes?: string | null;
}) =>
  apiRequest<{
    pair: StudentRideBuddyDto;
    rideBuddies: StudentRideBuddyDto[];
  }>('/api/ride-buddies', {
    method: 'POST',
    body: payload,
  });

export const apiDeleteRideBuddy = (id: string) =>
  apiRequest<{ ok: true; rideBuddies: StudentRideBuddyDto[] }>(
    `/api/ride-buddies/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );

export const apiUpdateStudentMilestones = (
  studentId: string,
  payload: UpdateStudentMilestonesPayload,
) =>
  apiRequest<{
    student: StudentDto | null;
    students: StudentDto[];
  }>(`/api/instructor/students/${encodeURIComponent(studentId)}/milestones`, {
    method: 'PATCH',
    body: payload,
  });

// --- Fahrlehrer-Vertretungs- & Krankheits-Assistent ---
export const apiPreviewInstructorAbsence = (
  instructorId: string,
  payload: InstructorAbsencePreviewPayload,
) =>
  apiRequest<InstructorAbsencePreviewResponseDto>(
    `/api/instructors/${encodeURIComponent(instructorId)}/absence-preview`,
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiApplyInstructorAbsence = (
  instructorId: string,
  payload: InstructorAbsenceApplyPayload,
) =>
  apiRequest<InstructorAbsenceApplyResponseDto>(
    `/api/instructors/${encodeURIComponent(instructorId)}/absence-apply`,
    {
      method: 'POST',
      body: payload,
    },
  );

// --- Wiederkehrende Serientermine ---
export const apiPreviewRideSeries = (payload: RideSeriesPayload) =>
  apiRequest<RideSeriesPreviewResponseDto>('/api/rides/series/preview', {
    method: 'POST',
    body: payload,
  });

export const apiCreateRideSeries = (payload: RideSeriesPayload) =>
  apiRequest<RideSeriesCreateResponseDto>('/api/rides/series', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateRideSeriesFuture = (
  seriesId: string,
  payload: RideSeriesFutureUpdatePayload,
) =>
  apiRequest<RideSeriesFutureMutationResponseDto>(
    `/api/rides/series/${encodeURIComponent(seriesId)}/future`,
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiCancelRideSeriesFuture = (
  seriesId: string,
  payload: {
    anchorRideId: string;
    mode?: 'cancel' | 'delete';
    cancelStatus?: 'cancelled' | 'cancelled_by_school';
    reason?: string | null;
    notifyStudent?: boolean;
  },
) =>
  apiRequest<RideSeriesFutureMutationResponseDto>(
    `/api/rides/series/${encodeURIComponent(seriesId)}/cancel-future`,
    {
      method: 'POST',
      body: payload,
    },
  );

// --- Schüler-Onboarding (Wohnadresse & Abschluss) ---
export const apiUpdateStudentHomeAddress = (payload: {
  address?: string;
  street?: string;
  postalCode?: string;
  city?: string;
}) =>
  apiRequest<{
    homeAddress: {
      street: string;
      postalCode: string;
      city: string;
      lat: number | null;
      lng: number | null;
    };
    savedLocations: StudentSavedLocationDto[];
    geocodingWarning: string | null;
  }>('/api/student/home-address', {
    method: 'PATCH',
    body: payload,
  });

export const apiCompleteStudentOnboarding = () =>
  apiRequest<{ onboardingCompletedAt: string }>('/api/student/onboarding/complete', {
    method: 'POST',
    body: {},
  });

// --- Konto-übergreifender Onboarding-Abschluss (Fahrschulleitung, Fahrlehrer, Zuteiler, Admin) ---
export const apiCompleteAccountOnboarding = () =>
  apiRequest<{ onboardingCompletedAt: string }>('/api/auth/onboarding/complete', {
    method: 'POST',
    body: {},
  });

// --- Selbstständiger Schüler-Slot-Tausch (Opt-In) ---
export const apiUpdateSchoolAutoSlotSwap = (payload: AutoSlotSwapConfigDto) =>
  apiRequest<{ school: DrivingSchoolDto | null }>('/api/school/auto-slot-swap', {
    method: 'PATCH',
    body: payload,
  });

// --- Konfigurierbare Absagefristen, offene Buchungs-Slots & Terminwünsche (LH-M03) ---
export const apiUpdateSchoolCancellationPolicy = (payload: CancellationPolicyDto) =>
  apiRequest<{ school: DrivingSchoolDto | null }>('/api/school/cancellation-policy', {
    method: 'PATCH',
    body: payload,
  });

export const apiGetOpenBookingSlots = (params?: {
  includePast?: boolean;
  instructorId?: string;
}) => {
  const qs = new URLSearchParams();
  if (params?.includePast) qs.set('includePast', 'true');
  if (params?.instructorId) qs.set('instructorId', params.instructorId);
  const q = qs.toString();
  return apiRequest<{ slots: OpenBookingSlotDto[] }>(
    `/api/open-slots${q ? `?${q}` : ''}`,
  );
};

export interface CreateOpenBookingSlotPayload {
  slotDate: string;
  startTime: string;
  endTime: string;
  branchId?: string | null;
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
  category: RideCategory;
  allowedLicenseClasses?: LicenseClass[] | null;
  pickupNote?: string | null;
}

export const apiCreateOpenBookingSlot = (payload: CreateOpenBookingSlotPayload) =>
  apiRequest<{ slot: OpenBookingSlotDto }>('/api/open-slots', {
    method: 'POST',
    body: payload,
  });

export const apiDeleteOpenBookingSlot = (id: string) =>
  apiRequest<{ ok: boolean }>(`/api/open-slots/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const apiGetSlotRequests = (status: SlotRequestStatus | 'all' = 'all') =>
  apiRequest<{ requests: SlotRequestDto[] }>(
    `/api/slot-requests?status=${encodeURIComponent(status)}`,
  );

export interface ApproveSlotRequestPayload {
  instructorId?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
  category?: RideCategory;
  lessonTopic?: string | null;
  decisionNote?: string | null;
  confirmFahrlgOverride?: boolean;
}

export const apiApproveSlotRequest = (
  id: string,
  payload: ApproveSlotRequestPayload = {},
) =>
  apiRequest<{ slotRequest: SlotRequestDto; rideId: string; warnings: string[] }>(
    `/api/slot-requests/${encodeURIComponent(id)}/approve`,
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiRejectSlotRequest = (id: string, decisionNote?: string | null) =>
  apiRequest<{ slotRequest: SlotRequestDto }>(
    `/api/slot-requests/${encodeURIComponent(id)}/reject`,
    {
      method: 'POST',
      body: decisionNote?.trim() ? { decisionNote: decisionNote.trim() } : {},
    },
  );

export const apiGetStudentOpenSlots = () =>
  apiRequest<{ slots: OpenBookingSlotDto[] }>('/api/student/open-slots');

export const apiBookStudentOpenSlot = (id: string) =>
  apiRequest<{ rideId: string; slot: OpenBookingSlotDto }>(
    `/api/student/open-slots/${encodeURIComponent(id)}/book`,
    {
      method: 'POST',
      body: {},
    },
  );

export const apiGetStudentSlotRequests = () =>
  apiRequest<{ requests: SlotRequestDto[] }>('/api/student/slot-requests');

export interface CreateStudentSlotRequestPayload {
  instructorId?: string | null;
  requestedDate: string;
  windowStart: string;
  windowEnd: string;
  preferredDurationMin: number;
  category: RideCategory;
  pickupType: 'home' | 'branch' | 'meeting_point' | 'custom';
  pickupLabel?: string | null;
  pickupAddress?: string | null;
  studentNote?: string | null;
}

export const apiCreateStudentSlotRequest = (payload: CreateStudentSlotRequestPayload) =>
  apiRequest<{ slotRequest: SlotRequestDto }>('/api/student/slot-requests', {
    method: 'POST',
    body: payload,
  });

export const apiWithdrawStudentSlotRequest = (id: string) =>
  apiRequest<{ slotRequest: SlotRequestDto }>(
    `/api/student/slot-requests/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
  );

export const apiGetSlotSwapOfferStatus = (token: string) =>
  apiRequest<SlotSwapPublicStatusDto>(
    `/api/rides/swap-offers/${encodeURIComponent(token)}`,
  );

export const apiAcceptSlotSwapOffer = (token: string) =>
  apiRequest<{
    ok: boolean;
    lessonId?: string;
    feeWaived?: boolean;
    date?: string;
    startTime?: string;
    endTime?: string;
    studentName?: string;
    alreadyTaken?: boolean;
    expired?: boolean;
    error?: string;
    message: string;
  }>(`/api/rides/swap-offers/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
    body: {},
  });

export const apiDeclineSlotSwapOffer = (token: string) =>
  apiRequest<{ ok: boolean; message: string }>(
    `/api/rides/swap-offers/${encodeURIComponent(token)}/decline`,
    {
      method: 'POST',
      body: {},
    },
  );

export const apiGetStudentSwapOffers = () =>
  apiRequest<{ offers: SlotSwapOfferDto[] }>('/api/student/swap-offers');

export const apiGetInstructorSwapOffers = (cancelledRideId?: string | null) => {
  const qs = cancelledRideId
    ? `?cancelledRideId=${encodeURIComponent(cancelledRideId)}`
    : '';
  return apiRequest<{ offers: SlotSwapOfferDto[] }>(
    `/api/instructor/swap-offers${qs}`,
  );
};

// --- Prüfungsreife-Checkliste / Kompetenz-Ampel ---
export const apiGetStudentCompetencies = (studentId: string) =>
  apiRequest<{
    studentId: string;
    areas: CompetencyAreaConfigDto[];
    checks: StudentCompetencyCheckDto[];
    summary: StudentCompetencySummaryDto;
  }>(`/api/students/${encodeURIComponent(studentId)}/competencies`);

export const apiUpdateStudentCompetencies = (
  studentId: string,
  updates: Array<{ competencyKey: string; status: CompetencyStatus }>,
) =>
  apiRequest<{
    ok: boolean;
    student: StudentDto | null;
    students: StudentDto[];
    areas: CompetencyAreaConfigDto[];
    checks: StudentCompetencyCheckDto[];
    summary: StudentCompetencySummaryDto | null;
  }>(`/api/students/${encodeURIComponent(studentId)}/competencies`, {
    method: 'PATCH',
    body: { updates },
  });

export const apiUpdateSchoolCompetencyAreas = (payload: {
  resetToDefault?: boolean;
  areas?: Array<{ key?: string; label: string; description?: string }>;
}) =>
  apiRequest<{
    school: DrivingSchoolDto | null;
    competencyAreas: CompetencyAreaConfigDto[];
  }>('/api/school/competency-areas', {
    method: 'PUT',
    body: payload,
  });

// --- Optionales Fahrlehrer-Wochenbriefing ---
export const apiGetWeeklyBriefingSettings = () =>
  apiRequest<{ settings: WeeklyBriefingSettingsDto }>(
    '/api/instructor/weekly-briefing/settings',
  );

export const apiUpdateWeeklyBriefingSettings = (payload: {
  enabled: boolean;
  weekday: 1 | 7;
  time: string;
}) =>
  apiRequest<{
    settings: WeeklyBriefingSettingsDto;
    instructorProfile: InstructorProfileDto;
  }>('/api/instructor/weekly-briefing/settings', {
    method: 'PUT',
    body: payload,
  });

export const apiGetWeeklyBriefingPreview = () =>
  apiRequest<{
    summary: WeeklyBriefingSummaryDto;
    settings: WeeklyBriefingSettingsDto;
  }>('/api/instructor/weekly-briefing/preview');

export const apiSendTestWeeklyBriefing = () =>
  apiRequest<{
    ok: boolean;
    sentTo: string;
    weekKey: string;
  }>('/api/instructor/weekly-briefing/send-test', {
    method: 'POST',
    body: {},
  });

// --- Live-Fahrzeugstandort (#12) & Büro-Terminfinder (#21) ---
export const apiGetVehicleLiveLocations = (params?: { date?: string; at?: string }) => {
  const sp = new URLSearchParams();
  if (params?.date) sp.set('date', params.date);
  if (params?.at) sp.set('at', params.at);
  const qs = sp.toString();
  return apiRequest<VehicleLiveLocationsResponse>(
    `/api/vehicles/locations${qs ? `?${qs}` : ''}`,
  );
};

export const apiFindBestSlots = (payload: FindBestSlotsRequest) =>
  apiRequest<FindBestSlotsResponse>('/api/slots/find-best', {
    method: 'POST',
    body: payload,
  });

// --- Realistische Fahrzeiten & Stau-/Verkehrsprofile (LH-IRP-TRAFFIC-001) ---
export const apiGetSchoolTrafficProfile = (
  schoolId: string,
  params?: { branchId?: string | null; preset?: TrafficPresetKey },
) => {
  const sp = new URLSearchParams();
  if (params?.branchId) sp.set('branchId', params.branchId);
  if (params?.preset) sp.set('preset', params.preset);
  const qs = sp.toString();
  return apiRequest<TrafficProfileBundleResponseDto>(
    `/api/schools/${encodeURIComponent(schoolId)}/traffic-profile${qs ? `?${qs}` : ''}`,
  );
};

export interface UpsertTrafficProfilePayload {
  branchId?: string | null;
  name: string;
  presetKey: TrafficPresetKey;
  isActive: boolean;
  federalState: string | null;
  handoverBufferMin: number;
  vehicleSwitchBufferMin: number;
  examSafetyFactor: number;
  examMinExtraMin: number;
  windows: Array<Omit<TrafficTimeWindowDto, 'id'> & { id?: string }>;
}

export const apiUpdateSchoolTrafficProfile = (
  schoolId: string,
  payload: UpsertTrafficProfilePayload,
) =>
  apiRequest<TrafficProfileBundleResponseDto>(
    `/api/schools/${encodeURIComponent(schoolId)}/traffic-profile`,
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiApplyTrafficCalibration = (
  schoolId: string,
  payload: {
    windowId: string | null;
    windowLabel: string;
    weekday: number;
    departureHour: number;
    dominantSegment: 'urban' | 'rural' | 'highway';
    suggestedFactor: number;
  },
) =>
  apiRequest<{
    profile: TrafficProfileDto;
    calibrationSuggestions: TrafficCalibrationSuggestionDto[];
  }>(`/api/schools/${encodeURIComponent(schoolId)}/traffic-profile/apply-calibration`, {
    method: 'POST',
    body: payload,
  });

export const apiEstimateRoutingTravel = (payload: {
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  departureAt?: string;
  departureDate?: string;
  departureTime?: string;
  contextType?: TrafficEstimateContextType;
  bookedDurationMin?: number;
  isVehicleSwitch?: boolean;
  isBuddyHandover?: boolean;
  includeHandoverBuffer?: boolean;
  branchId?: string | null;
}) =>
  apiRequest<TrafficEstimateResponseDto>('/api/routing/estimate', {
    method: 'POST',
    body: payload,
  });

export const apiSubmitLessonTrafficFeedback = (
  lessonId: string,
  payload: {
    reportedExtraMin: number;
    dominantSegment?: 'urban' | 'rural' | 'highway';
    plannedTransferMin?: number;
    windowLabel?: string | null;
    note?: string | null;
  },
) =>
  apiRequest<{
    ok: boolean;
    feedbackId: string;
    reportedExtraMin: number;
  }>(`/api/lessons/${encodeURIComponent(lessonId)}/traffic-feedback`, {
    method: 'POST',
    body: payload,
  });

// --- Multi-Channel Messaging (WhatsApp Cloud API, EU SMS, Cascade & Logs) ---

export const apiGetSchoolMessagingIntegrations = () =>
  apiRequest<{ integrations: SchoolIntegrationSummaryDto[] }>(
    '/api/school/integrations/messaging',
  );

export const apiUpdateSchoolMessagingIntegration = (
  channel: ExternalMessagingChannel,
  payload: {
    provider: ExternalMessagingProvider;
    isEnabled: boolean;
    clearCredentials?: boolean;
    credentials?: {
      accessToken?: string;
      appSecret?: string;
      webhookVerifyToken?: string;
      apiKey?: string;
      accountSid?: string;
      authToken?: string;
      tokenId?: string;
      tokenSecret?: string;
    };
    config?: SchoolIntegrationConfigDto;
    monthlyMessageLimit?: number;
    monthlyCostLimitEur?: number;
    estimatedCostPerMessageEur?: number;
  },
) =>
  apiRequest<{ ok: boolean; integration: SchoolIntegrationSummaryDto }>(
    `/api/school/integrations/messaging/${encodeURIComponent(channel)}`,
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiTestSchoolMessagingIntegration = (
  channel: ExternalMessagingChannel,
  payload: { toPhone: string; customText?: string },
) =>
  apiRequest<{ ok: boolean; providerMessageId: string | null }>(
    `/api/school/integrations/messaging/${encodeURIComponent(channel)}/test`,
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiGetNotificationLogs = (params?: {
  channel?: MessagingChannel | '';
  status?: NotificationLogStatus | '';
  limit?: number;
}) => {
  const qs = new URLSearchParams();
  if (params?.channel) qs.set('channel', params.channel);
  if (params?.status) qs.set('status', params.status);
  if (params?.limit) qs.set('limit', String(params.limit));
  const queryStr = qs.toString();
  return apiRequest<{
    logs: NotificationLogDto[];
    monthlySummary: {
      totalSent: number;
      totalDelivered: number;
      totalRead: number;
      totalFailed: number;
      whatsappCount: number;
      smsCount: number;
      webPushCount: number;
      emailCount: number;
      estimatedCostEur: number;
    };
  }>(`/api/school/notification-logs${queryStr ? `?${queryStr}` : ''}`);
};

export const apiSendRideDelayNotice = (
  lessonId: string,
  payload: { delayMinutes?: number; note?: string | null },
) =>
  apiRequest<DelayNoticeResponseDto>(
    `/api/rides/${encodeURIComponent(lessonId)}/delay-notice`,
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiBroadcastGapFillerOffers = (payload: {
  studentIds: string[];
  date: string;
  startTime: string;
  endTime: string;
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
  category: PlannableRideCategory;
  lessonTopic?: string | null;
  filledCancelledRideId?: string | null;
  customMessage?: string | null;
  sendEmailFallback?: boolean;
}) =>
  apiRequest<BroadcastGapOffersResponseDto>('/api/rides/gap-fillers/broadcast-offers', {
    method: 'POST',
    body: payload,
  });

export const apiGetStudentMessagingPreferences = () =>
  apiRequest<{ preferences: StudentMessagingPreferencesDto }>(
    '/api/student/messaging-preferences',
  );

export const apiUpdateStudentMessagingPreferences = (payload: {
  notificationChannelCascade?: MessagingChannel[];
  notificationCascadeFallbackMinutes?: number;
}) =>
  apiRequest<{ ok: boolean; preferences: StudentMessagingPreferencesDto }>(
    '/api/student/messaging-preferences',
    {
      method: 'PATCH',
      body: payload,
    },
  );

export const apiRequestStudentMessagingOptIn = (channel: ExternalMessagingChannel) =>
  apiRequest<{
    ok: boolean;
    channel: ExternalMessagingChannel;
    status: string;
    preferences: StudentMessagingPreferencesDto;
    error?: string | null;
  }>(`/api/student/messaging-opt-in/${encodeURIComponent(channel)}/request`, {
    method: 'POST',
    body: {},
  });

export const apiConfirmStudentMessagingOptIn = (channel: ExternalMessagingChannel) =>
  apiRequest<{ ok: boolean; preferences: StudentMessagingPreferencesDto }>(
    `/api/student/messaging-opt-in/${encodeURIComponent(channel)}/confirm`,
    {
      method: 'POST',
      body: {},
    },
  );

export const apiOptOutStudentMessaging = (channel: ExternalMessagingChannel) =>
  apiRequest<{ ok: boolean; preferences: StudentMessagingPreferencesDto }>(
    `/api/student/messaging-opt-out/${encodeURIComponent(channel)}`,
    {
      method: 'POST',
      body: {},
    },
  );

export const apiPublicConfirmMessagingOptIn = (token: string) =>
  apiRequest<{
    ok: boolean;
    channel: ExternalMessagingChannel;
    userId: string;
  }>('/api/public/messaging/confirm-opt-in', {
    method: 'POST',
    body: { token },
  });
