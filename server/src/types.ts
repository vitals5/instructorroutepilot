export type UserRole =
  | 'admin'
  | 'platform_admin'
  | 'school_admin'
  | 'instructor'
  | 'dispatcher'
  | 'student';
export type LicenseClass = 'B' | 'B197' | 'B78' | 'BE' | 'A' | 'A2' | 'A1' | 'AM';
export type TransmissionType = 'manual' | 'automatic' | 'none';
export type RideTransmissionType = 'manual' | 'automatic' | 'mixed' | 'none';
export type VehicleType =
  | 'car_manual'
  | 'car_automatic'
  | 'motorcycle'
  | 'trailer'
  | 'support_vehicle';
export type RideCategory = 'regular' | 'overland' | 'highway' | 'night' | 'special_class';
export type StudentStatus = 'active' | 'paused' | 'completed';
export type AccountStatus = 'pending_activation' | 'active' | 'disabled';
export type InviteDeliveryStatus = 'not_sent' | 'sent' | 'failed';
export type InstructorLiveStatus = 'active' | 'vacation' | 'sick' | 'holiday' | 'other';
export type LessonStatus =
  | 'draft'
  | 'confirmed'
  | 'locked'
  | 'completed'
  | 'cancelled'
  | 'cancelled_by_student'
  | 'no_show';
export type LessonLocationType =
  | 'home'
  | 'branch'
  | 'meeting_point'
  | 'custom'
  | 'handoff';
export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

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
  schoolId?: string | null;
  schoolName?: string | null;
  instructorId: string | null;
  licenseClass: LicenseClass;
  isActive: boolean;
}

export interface DrivingSchoolDto {
  id: string;
  name: string;
  address: string;
  dpaAcceptedAt: string | null;
  dpaVersion: string | null;
  createdAt: string;
}

export interface SchoolInstructorSummaryDto {
  id: string;
  fullName: string;
  email: string | null;
  role: 'school_admin' | 'instructor';
  isActive: boolean;
  currentStatus: InstructorLiveStatus;
  currentBlockLabel: string | null;
  favoriteStudentsCount: number;
}

export interface SchoolStaffMemberDto {
  id: string;
  email: string | null;
  fullName: string;
  role: 'school_admin' | 'instructor' | 'dispatcher';
  isActive: boolean;
  emailVerified: boolean;
  createdAt: string;
}

export interface StaffInviteDto {
  id: string;
  schoolId: string;
  email: string;
  fullName: string;
  role: 'school_admin' | 'instructor' | 'dispatcher';
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
  activeInviteToken?: string | null;
}

export interface BranchDto {
  id: string;
  schoolId?: string;
  instructorId: string | null;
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
  schoolId?: string;
  instructorId: string | null;
  defaultInstructorId?: string | null;
  defaultInstructorName?: string | null;
  code: string;
  label: string;
  vehicleType: VehicleType;
  transmission: TransmissionType;
  compatibleClasses: LicenseClass[];
  homeLocation: string;
  homeBranchId: string | null;
  usedPrivately: boolean;
  isDefaultForTransmission: boolean;
  isActive: boolean;
  color: string;
}

export interface InstructorProfileDto {
  id: string;
  fullName: string;
  email?: string | null;
  role?: 'school_admin' | 'instructor';
  schoolId?: string | null;
  homeStreet: string;
  homePostalCode: string;
  homeCity: string;
  homeLat: number | null;
  homeLng: number | null;
  remindersMasterEnabled?: boolean;
  reminderOffsetHours?: number;
  notifyOnStudentCancel?: boolean;
  minCancelNoticeHours?: number;
  notifyStudentOnLessonCreated?: boolean;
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
  inactiveStudentRetentionMonths?: number | null;
  autoDeleteInactiveStudents?: boolean;
}

export interface BlockedPeriodDto {
  id: string;
  schoolId?: string;
  instructorId: string;
  startDate: string;
  endDate: string;
  reason: 'vacation' | 'sick' | 'holiday' | 'other';
  label: string;
}

export interface AvailabilitySlotDto {
  id: string;
  studentId: string;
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

export interface SpecialRideCounts {
  regular: number;
  overland: number;
  highway: number;
  night: number;
  specialClass: number;
}

export interface SpecialRideTargets {
  overland: number;
  highway: number;
  night: number;
  specialClass: number;
}

export type MaxBlockUnits = 1 | 2 | 3 | 4;

export interface AiPlanningOptions {
  enabledCategories: RideCategory[];
  preferSpecialBlocks: boolean;
  maxBlockUnits?: MaxBlockUnits;
}

export interface DarknessWindowDto {
  date: string;
  weekday: string;
  sunrise: string;
  sunset: string;
  morningDarkUntil: string;
  eveningDarkFrom: string;
  nightWindows: Array<{ startTime: string; endTime: string }>;
}

export interface ResolvedVehicleInfo {
  transmission: RideTransmissionType;
  vehicleId: string | null;
  vehicleCode: string;
  vehicleLabel: string;
  secondaryVehicleId?: string | null;
  secondaryVehicleCode?: string | null;
  secondaryVehicleLabel?: string | null;
  reason: string;
  source: 'lesson_override' | 'student_override' | 'class_rule';
}

export interface StudentDto {
  id: string;
  schoolId?: string;
  instructorId: string | null;
  primaryInstructorId?: string | null;
  primaryInstructorName?: string | null;
  isFavorite?: boolean;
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
  completedRegularUnits: number;
  completedOverlandUnits: number;
  completedHighwayUnits: number;
  completedNightUnits: number;
  completedSpecialUnits: number;
  b197SwitchAtLesson: number | null;
  vehicleOverrideId: string | null;
  secondaryVehicleOverrideId: string | null;
  transmissionOverride: TransmissionType | null;
  desiredLessonsPerWeek: number;
  lessonDurationMin: number;
  studentStatus: StudentStatus;
  accountStatus?: AccountStatus;
  activatedAt?: string | null;
  inviteDeliveryStatus?: InviteDeliveryStatus | null;
  inviteDeliveryError?: string | null;
  inviteLastSentAt?: string | null;
  activeInviteToken?: string | null;
  activeInviteExpiresAt?: string | null;
  reminderEmailsEnabled?: boolean;
  notes: string | null;
  isActive: boolean;
  availabilities: AvailabilitySlotDto[];
  nextLessonVehicle: ResolvedVehicleInfo;
  requiredSpecialUnits: SpecialRideTargets;
}

export interface LessonTopicTemplateDto {
  id: string;
  schoolId: string;
  category: RideCategory;
  title: string;
  sortOrder: number;
  createdAt?: string;
}

export interface PlannedRideDto {
  id: string;
  schoolId?: string;
  instructorId: string;
  instructorName?: string | null;
  createdByUserId?: string | null;
  createdByUserName?: string | null;
  studentId: string;
  branchId: string | null;
  vehicleId: string | null;
  secondaryVehicleId: string | null;
  transmission: RideTransmissionType;
  vehicleCode: string;
  vehicleLabel: string;
  secondaryVehicleCode: string | null;
  secondaryVehicleLabel: string | null;
  category: RideCategory;
  lessonTopic?: string | null;
  internalNotes?: string | null;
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
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  aiNote: string | null;
  source: 'manual' | 'ai';
}

export interface ExternalVehicleBusySlot {
  rideId: string;
  schoolId: string;
  instructorId: string;
  instructorName: string;
  vehicleId: string;
  secondaryVehicleId?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  pickupBranchId: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  pickupPostalCode?: string;
  dropoffBranchId: string | null;
  dropoffLat: number | null;
  dropoffLng: number | null;
  dropoffPostalCode?: string;
  lastKnownLocationLabel: string;
}

export interface ExternalStudentBusySlot {
  rideId: string;
  schoolId: string;
  instructorId: string;
  instructorName: string;
  studentId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  unitsCount: number;
  category: RideCategory;
}

export interface HandoffAffectedStudentDto {
  id: string;
  fullName: string;
  licenseClass: LicenseClass;
  desiredLessonsPerWeek: number;
  primaryInstructorName: string | null;
  alreadyFavoriteForSubstitute: boolean;
  isFavoriteOfAbsent?: boolean;
  hasPlannedRideInRange?: boolean;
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
  category?: RideCategory;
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
  darknessWindows?: DarknessWindowDto[];
  planningOptions?: AiPlanningOptions;
  routingSource: 'osrm' | 'heuristic';
  routingWarning?: string;
}

export interface InstructorWorkspaceDto {
  school?: DrivingSchoolDto | null;
  currentUserRole?: UserRole;
  targetInstructorId?: string | null;
  schoolInstructors?: SchoolInstructorSummaryDto[];
  favoriteStudentIds?: string[];
  instructorProfile: InstructorProfileDto;
  branches: BranchDto[];
  vehicles: VehicleDto[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  students: StudentDto[];
  lessons: PlannedRideDto[];
  schoolLessons?: PlannedRideDto[];
  topicTemplates?: LessonTopicTemplateDto[];
}
