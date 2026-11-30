export type UserRole = 'admin' | 'instructor' | 'student';
export type LicenseClass = 'B' | 'B197' | 'B78';
export type TransmissionType = 'manual' | 'automatic';
export type StudentStatus = 'active' | 'paused' | 'completed';
export type LessonStatus = 'draft' | 'confirmed' | 'locked' | 'cancelled';
export type LessonLocationType = 'home' | 'branch' | 'custom' | 'handoff';
export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type ActiveInstructorTab =
  | 'calendar'
  | 'planner'
  | 'students'
  | 'branches'
  | 'rules'
  | 'settings';

export type GermanState =
  | 'BW'
  | 'BY'
  | 'BE'
  | 'BB'
  | 'HB'
  | 'HH'
  | 'HE'
  | 'MV'
  | 'NI'
  | 'NW'
  | 'RP'
  | 'SL'
  | 'SN'
  | 'ST'
  | 'SH'
  | 'TH'
  | 'NONE';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  fullName: string;
  instructorId: string | null;
  licenseClass: LicenseClass;
  isActive: boolean;
}

export interface BranchDto {
  id: string;
  instructorId: string;
  name: string;
  street: string;
  postalCode: string;
  city: string;
  lat: number | null;
  lng: number | null;
  color: string;
  isDefaultStart: boolean;
  isDefaultEnd: boolean;
  isActive: boolean;
}

export interface VehicleDto {
  id: string;
  instructorId: string;
  code: string;
  label: string;
  transmission: TransmissionType;
  isDefaultForTransmission: boolean;
  isActive: boolean;
  color: string;
}

export interface DaySchedule {
  enabled: boolean;
  start: string;
  end: string;
}

export interface RoutingSettings {
  enableExternalRouting: boolean;
  osrmBaseUrl: string;
  geocodingMode: 'address' | 'postal_only';
}

export interface WorkRulesDto {
  instructorId: string;
  activeDays: number[];
  daySchedules: Record<WeekdayKey, DaySchedule>;
  startTime: string;
  endTime: string;
  bufferMinutes: number;
  vehicleSwitchBufferMinutes: number;
  defaultLessonDurationMin: number;
  federalState: GermanState;
  b197ManualFromLesson: number;
  b197ManualLessonCount: number | null;
  routingSettings: RoutingSettings;
}

export interface BlockedPeriodDto {
  id: string;
  instructorId: string;
  startDate: string;
  endDate: string;
  reason: 'vacation' | 'holiday' | 'other';
  label: string;
}

export interface AvailabilitySlotDto {
  id?: string;
  studentId?: string;
  dayOfWeek: number | null;
  specificDate: string | null;
  startTime: string;
  endTime: string;
  pickupOverrideAddress: string | null;
  pickupOverrideLat?: number | null;
  pickupOverrideLng?: number | null;
  isExclusion: boolean;
  note: string | null;
}

export interface ResolvedVehicleInfo {
  transmission: TransmissionType;
  vehicleId: string | null;
  vehicleCode: string;
  vehicleLabel: string;
  reason: string;
  source: 'lesson_override' | 'student_override' | 'class_rule';
}

export interface StudentDto {
  id: string;
  instructorId: string;
  email: string | null;
  hasLogin: boolean;
  fullName: string;
  shortCode: string | null;
  phone: string | null;
  homeStreet: string;
  homePostalCode: string;
  homeCity: string;
  homeLat: number | null;
  homeLng: number | null;
  defaultBranchId: string | null;
  licenseClass: LicenseClass;
  completedLessonsCount: number;
  vehicleOverrideId: string | null;
  transmissionOverride: TransmissionType | null;
  desiredLessonsPerWeek: number;
  lessonDurationMin: 45 | 90 | 135;
  studentStatus: StudentStatus;
  notes: string | null;
  isActive: boolean;
  availabilities: AvailabilitySlotDto[];
  nextLessonVehicle: ResolvedVehicleInfo;
}

export interface PlannedRideDto {
  id: string;
  instructorId: string;
  studentId: string;
  branchId: string | null;
  vehicleId: string | null;
  transmission: TransmissionType;
  vehicleCode: string;
  vehicleLabel: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  pickupType: LessonLocationType;
  pickupLabel: string;
  pickupAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  dropoffType: LessonLocationType;
  dropoffLabel: string;
  dropoffAddress: string;
  dropoffLat: number | null;
  dropoffLng: number | null;
  estimatedDeadheadMin: number;
  estimatedDeadheadKm: number;
  unitsCount?: number;
  isCombinedBlock?: boolean;
  attachedToLockedRideId?: string | null;
  lessonNumberFrom?: number;
  lessonNumberTo?: number;
  status: LessonStatus;
  aiNote: string | null;
  source: 'manual' | 'ai';
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning';
  code: string;
  lessonId?: string;
  date?: string;
  message: string;
}

export interface AiUnscheduledItem {
  studentId: string;
  studentName: string;
  requestedLessons: number;
  scheduledLessons: number;
  reason: string;
}

export interface AiPlanDebugInfo {
  rawResponse: string;
  repairedFromRawResponse?: string;
  promptTokens?: number;
  completionTokens?: number;
  durationMs: number;
  attempts: number;
  finishReason?: string;
  fallbackReason?: string;
  validationErrors?: string[];
}

export interface AiPlanProposal {
  summary: string;
  summaryDetails?: {
    totalRidesPlanned: number;
    estimatedTotalEmptyDriveMin: number;
    vehicleBlocksNote: string;
  };
  lessons: PlannedRideDto[];
  unscheduled: AiUnscheduledItem[];
  validationIssues: ValidationIssue[];
  usedModel: string;
  usedFallback: boolean;
  anonymizedPreview: {
    systemPrompt: string;
    userPrompt: string;
    studentMappings: Array<{ anonId: string; realName: string; licenseClass: LicenseClass }>;
    branchMappings: Array<{ anonId: string; realName: string }>;
    vehicleMappings: Array<{ anonId: string; code: string; transmission: TransmissionType }>;
  };
  debugInfo?: AiPlanDebugInfo;
  routingSource: 'osrm' | 'heuristic';
  routingWarning?: string;
}

export interface InstructorWorkspaceDto {
  branches: BranchDto[];
  vehicles: VehicleDto[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  students: StudentDto[];
  lessons: PlannedRideDto[];
}

export interface AdminSettingsDto {
  openrouterModel: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  updatedAt: string | null;
}

export interface OpenRouterModelInfo {
  id: string;
  name: string;
  contextLength?: number;
  promptPricePerMillion?: string;
  completionPricePerMillion?: string;
}

export interface AdminUserRow {
  id: string;
  email: string | null;
  hasLogin: boolean;
  role: UserRole;
  fullName: string;
  instructorId: string | null;
  instructorName: string | null;
  licenseClass: LicenseClass;
  studentStatus: string;
  isActive: boolean;
  ridesCount: number;
  studentsCount: number;
  createdAt: string;
}

export interface AdminStatsDto {
  totalAdmins: number;
  totalInstructors: number;
  totalStudents: number;
  totalLessons: number;
  totalAiRuns: number;
  aiSuccessRuns: number;
  aiFallbackRuns: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
}

export interface StudentPortalProfile {
  id: string;
  email: string | null;
  fullName: string;
  phone: string | null;
  instructorName: string;
  homeAddress: {
    street: string;
    postalCode: string;
    city: string;
  };
  defaultBranch: {
    id: string;
    name: string;
    street: string;
    postalCode: string;
    city: string;
  } | null;
  licenseClass: LicenseClass;
  completedLessonsCount: number;
  desiredLessonsPerWeek: number;
  lessonDurationMin: number;
  studentStatus: string;
  nextLessonVehicle: ResolvedVehicleInfo;
  b197Rule: {
    manualFromLesson: number;
    manualLessonCount: number | null;
  };
}

export interface StudentPortalLesson {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  transmission: TransmissionType;
  vehicleCode: string;
  vehicleLabel: string;
  branchName: string | null;
  pickupLabel: string;
  pickupAddress: string;
  dropoffLabel: string;
  dropoffAddress: string;
  status: LessonStatus;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  text: string;
}
