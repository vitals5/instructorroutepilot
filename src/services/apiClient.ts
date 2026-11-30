import type {
  AdminSettingsDto,
  AdminStatsDto,
  AdminUserRow,
  AiPlanProposal,
  AiPlanningOptions,
  AuthUser,
  AvailabilitySlotDto,
  BlockedPeriodDto,
  BranchDto,
  InstructorProfileDto,
  InstructorWorkspaceDto,
  OpenRouterModelInfo,
  PlannedRideDto,
  RideCategory,
  StudentDto,
  StudentPortalLesson,
  StudentPortalProfile,
  VehicleDto,
  WorkRulesDto,
} from '../types/api';

const TOKEN_STORAGE_KEY = 'irp_auth_token_v1';

export const API_BASE_URL = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
  'https://instructorroutepilot-api.vs-net.uk'
)
  .trim()
  .replace(/\/+$/, '');

export class ApiError extends Error {
  public readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let onUnauthorizedCallback: (() => void) | null = null;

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

async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    auth?: boolean;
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
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(65_000),
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error
        ? `Server nicht erreichbar: ${err.message}`
        : 'Netzwerkfehler zur Cloud-API.',
      0,
    );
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
    if (res.status === 401 && options.auth !== false && onUnauthorizedCallback) {
      onUnauthorizedCallback();
    }
    const msg =
      typeof parsed.error === 'string'
        ? parsed.error
        : typeof parsed.message === 'string'
          ? parsed.message
          : `Anfrage fehlgeschlagen (HTTP ${res.status})`;
    throw new ApiError(msg, res.status);
  }

  return parsed as unknown as T;
}

// --- Health & Auth ---
export const apiCheckHealth = () =>
  apiRequest<{ ok: boolean; service: string; version: string; db: string }>('/health', {
    auth: false,
  });

export const apiLogin = (email: string, password: string) =>
  apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: { email, password },
  });

export const apiRegisterInstructor = (payload: {
  email: string;
  password: string;
  fullName: string;
}) =>
  apiRequest<{ token: string; user: AuthUser }>('/api/auth/register', {
    method: 'POST',
    auth: false,
    body: payload,
  });

export const apiFetchMe = () =>
  apiRequest<{ user: AuthUser }>('/api/auth/me');

export const apiChangePassword = (currentPassword: string, newPassword: string) =>
  apiRequest<{ ok: boolean; message: string }>('/api/auth/change-password', {
    method: 'POST',
    body: { currentPassword, newPassword },
  });

// --- Admin ---
export const apiGetAdminSettings = () =>
  apiRequest<AdminSettingsDto>('/api/admin/settings');

export const apiUpdateAdminSettings = (payload: {
  openrouterApiKey?: string;
  openrouterModel?: string;
}) =>
  apiRequest<AdminSettingsDto>('/api/admin/settings', {
    method: 'PUT',
    body: payload,
  });

export const apiGetAdminOpenRouterModels = () =>
  apiRequest<{ models: OpenRouterModelInfo[] }>('/api/admin/openrouter/models');

export const apiTestAdminOpenRouter = (payload: {
  apiKey?: string;
  model?: string;
} = {}) =>
  apiRequest<{ ok: boolean; model: string; message: string }>(
    '/api/admin/openrouter/test',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiGetAdminUsers = () =>
  apiRequest<{ users: AdminUserRow[] }>('/api/admin/users');

export const apiAdminCreateUser = (payload: {
  email: string;
  password: string;
  fullName: string;
  role: 'instructor' | 'admin';
}) =>
  apiRequest<{ user: AdminUserRow }>('/api/admin/users', {
    method: 'POST',
    body: payload,
  });

export const apiAdminPatchUser = (
  id: string,
  payload: { isActive?: boolean; fullName?: string; password?: string },
) =>
  apiRequest<{ ok: boolean }>(`/api/admin/users/${id}`, {
    method: 'PATCH',
    body: payload,
  });

export const apiAdminDeleteUser = (id: string) =>
  apiRequest<{ ok: boolean }>(`/api/admin/users/${id}`, {
    method: 'DELETE',
  });

export const apiGetAdminStats = () =>
  apiRequest<AdminStatsDto>('/api/admin/stats');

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
  apiRequest<{ blockedPeriods: BlockedPeriodDto[] }>(
    '/api/instructor/blocked-periods',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiDeleteBlockedPeriod = (id: string) =>
  apiRequest<{ blockedPeriods: BlockedPeriodDto[] }>(
    `/api/instructor/blocked-periods/${id}`,
    {
      method: 'DELETE',
    },
  );

export interface UpsertStudentPayload {
  fullName: string;
  shortCode?: string | null;
  phone?: string | null;
  email?: string | null;
  password?: string;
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
  availabilities?: AvailabilitySlotDto[];
}

export const apiCreateStudent = (payload: UpsertStudentPayload) =>
  apiRequest<{ students: StudentDto[] }>('/api/instructor/students', {
    method: 'POST',
    body: payload,
  });

export const apiUpdateStudent = (id: string, payload: UpsertStudentPayload) =>
  apiRequest<{ students: StudentDto[]; lessons?: PlannedRideDto[] }>(
    `/api/instructor/students/${id}`,
    {
      method: 'PUT',
      body: payload,
    },
  );

export interface UpsertInstructorProfilePayload {
  homeAddress?: string;
  homeStreet: string;
  homePostalCode: string;
  homeCity: string;
  homeLat?: number | null;
  homeLng?: number | null;
}

export const apiUpdateInstructorProfile = (payload: UpsertInstructorProfilePayload) =>
  apiRequest<{ instructorProfile: InstructorProfileDto }>('/api/instructor/profile', {
    method: 'PUT',
    body: payload,
  });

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
  apiRequest<{ students: StudentDto[]; lessons: PlannedRideDto[] }>(
    `/api/instructor/students/${id}`,
    {
      method: 'DELETE',
    },
  );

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
  aiNote?: string | null;
  source?: 'manual' | 'ai';
}

export const apiCreateLesson = (payload: UpsertLessonPayload) =>
  apiRequest<{ lessons: PlannedRideDto[]; students?: StudentDto[] }>('/api/instructor/lessons', {
    method: 'POST',
    body: payload,
  });

export const apiBatchCreateLessons = (payload: {
  lessons: UpsertLessonPayload[];
  status?: 'draft' | 'confirmed' | 'locked';
}) =>
  apiRequest<{ lessons: PlannedRideDto[]; students?: StudentDto[] }>(
    '/api/instructor/lessons/batch',
    {
      method: 'POST',
      body: payload,
    },
  );

export const apiUpdateLesson = (id: string, payload: UpsertLessonPayload) =>
  apiRequest<{ lessons: PlannedRideDto[]; students?: StudentDto[] }>(
    `/api/instructor/lessons/${id}`,
    {
      method: 'PUT',
      body: payload,
    },
  );

export const apiUpdateLessonStatus = (
  id: string,
  status: PlannedRideDto['status'],
  note?: string | null,
) =>
  apiRequest<{ lessons: PlannedRideDto[]; students?: StudentDto[] }>(
    `/api/instructor/lessons/${id}/status`,
    {
      method: 'PATCH',
      body: note !== undefined ? { status, note } : { status },
    },
  );

export const apiDeleteLesson = (id: string) =>
  apiRequest<{ lessons: PlannedRideDto[]; students?: StudentDto[] }>(
    `/api/instructor/lessons/${id}`,
    {
      method: 'DELETE',
    },
  );

export const apiGenerateAiPlan = (payload: {
  rangeStart: string;
  rangeEnd: string;
  selectedStudentIds?: string[];
  customInstruction?: string;
  planningOptions?: AiPlanningOptions;
}) =>
  apiRequest<AiPlanProposal>('/api/instructor/ai/plan', {
    method: 'POST',
    body: payload,
  });

// --- Student Portal ---
export const apiGetStudentProfile = () =>
  apiRequest<{ profile: StudentPortalProfile }>('/api/student/me');

export const apiGetStudentLessons = () =>
  apiRequest<{ lessons: StudentPortalLesson[] }>('/api/student/lessons');

export const apiUpdateStudentLessonStatus = (
  id: string,
  status: 'confirmed' | 'cancelled',
) =>
  apiRequest<{ lessons: StudentPortalLesson[] }>(
    `/api/student/lessons/${id}/status`,
    {
      method: 'PATCH',
      body: { status },
    },
  );

export const apiGetStudentAvailabilities = () =>
  apiRequest<{ availabilities: AvailabilitySlotDto[] }>('/api/student/availabilities');

export const apiSaveStudentAvailabilities = (availabilities: AvailabilitySlotDto[]) =>
  apiRequest<{ availabilities: AvailabilitySlotDto[] }>('/api/student/availabilities', {
    method: 'PUT',
    body: { availabilities },
  });
