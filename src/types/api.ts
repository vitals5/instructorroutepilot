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
export type PairedVehicleCategory =
  | 'car'
  | 'car_manual'
  | 'car_automatic'
  | 'motorcycle_chase'
  | 'support_vehicle'
  | 'trailer';
export type EndOfDayAnchorType =
  | 'instructor_home'
  | 'branch'
  | 'vehicle_home'
  | 'custom'
  | 'none';
export type EndOfDayWeight = 'low' | 'medium' | 'high';
export type NightRideRuleMode = 'after_sunset' | 'after_civil_dusk';
export type SpecialRideChainMode = 'prefer_bundled' | 'strict_bundled';
export type BundledSpecialRideCategory = 'overland' | 'highway' | 'night';

export interface SpecialRideChainConfig {
  overlandPreferredUnits: number;
  highwayPreferredUnits: number;
  nightPreferredUnits: number;
  specialRideChainMode: SpecialRideChainMode;
}
export type PlannableRideCategory =
  | 'regular'
  | 'overland'
  | 'highway'
  | 'night'
  | 'special_class';
export type RideCategory = PlannableRideCategory | 'practical_exam';
export type PracticalExamStatus = 'none' | 'scheduled' | 'passed' | 'failed';
export type ExamReadinessStatus = 'on_track' | 'tight' | 'critical_bottleneck';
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
  | 'cancelled_by_school'
  | 'cancelled_billable'
  | 'cancelled_free'
  | 'no_show';
export type BillingSyncStatus = 'pending' | 'exported' | 'synced' | 'ignored';
export type VehicleBlockType =
  | 'maintenance'
  | 'inspection'
  | 'tire_change'
  | 'repair'
  | 'charging'
  | 'other';
export type ElectricSeasonProfile = 'summer' | 'winter';
export type LessonLocationType =
  | 'home'
  | 'branch'
  | 'meeting_point'
  | 'custom'
  | 'handoff';
export type StudentLocationCategory =
  | 'home'
  | 'school'
  | 'work'
  | 'transit_hub'
  | 'custom';
export type SpecialLocationCategory =
  | 'meeting_point'
  | 'transit_hub'
  | 'exam_center'
  | 'practice_area'
  | 'custom';
export type AvailabilityPickupLocationType =
  | 'student_location'
  | 'branch'
  | 'special_location'
  | 'custom_adhoc';
export type AvailabilityDropoffLocationType =
  | 'same_as_pickup'
  | 'student_location'
  | 'branch'
  | 'special_location'
  | 'custom_adhoc'
  | 'flexible';
export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type ActiveInstructorTab =
  | 'calendar'
  | 'planner'
  | 'billing'
  | 'reports'
  | 'students'
  | 'branches'
  | 'rules'
  | 'team'
  | 'settings'
  | 'help';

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

export type SupportedLanguage = 'de' | 'en' | 'tr' | 'ar' | 'ru' | 'uk';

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
  onboardingCompletedAt?: string | null;
  preferredLanguage?: SupportedLanguage;
  messagingPreferences?: StudentMessagingPreferencesDto;
}

export type FahrlgEnforcementMode = 'strict_block' | 'warn_only';
export type TrainingStatus = 'active' | 'paused' | 'passed' | 'archived';
export type CsvImportMode = 'partial_add' | 'full_sync';

export interface FahrlgComplianceConfig {
  enforceFahrlgLimit: boolean;
  maxDailyPracticalMinutes: number;
  fahrlgEnforcementMode: FahrlgEnforcementMode;
  countPracticalExamsIn495Limit: boolean;
  mandatoryBreakAfterMinutes: number;
  mandatoryBreakDurationMinutes: number;
  mandatoryBreakLongAfterMinutes: number;
  mandatoryBreakLongDurationMinutes: number;
}

export type FahrlgTrafficLight = 'normal' | 'warning' | 'critical';

export interface FahrlgDailyStatusDto {
  date: string;
  instructorId: string;
  practicalMinutes: number;
  practicalUnits: number;
  examMinutes: number;
  warmUpMinutes: number;
  rideCount: number;
  maxDailyPracticalMinutes: number;
  remainingMinutes: number;
  exceededByMinutes: number;
  limitExceeded: boolean;
  requiredBreakMinutes: number;
  qualifyingBreakMinutes: number;
  longestBreakMinutes: number;
  maxConsecutiveMinutes: number;
  breakViolation: boolean;
  breakMissingMinutes: number;
  trafficLight: FahrlgTrafficLight;
  warnings: string[];
}

export interface FahrlgProtocolDayRowDto {
  date: string;
  instructorId: string;
  instructorName: string;
  practicalMinutes: number;
  practicalUnits: number;
  examMinutes: number;
  warmUpMinutes: number;
  rideCount: number;
  firstStartTime: string | null;
  lastEndTime: string | null;
  qualifyingBreakMinutes: number;
  longestBreakMinutes: number;
  requiredBreakMinutes: number;
  maxConsecutiveMinutes: number;
  limitExceeded: boolean;
  breakViolation: boolean;
  trafficLight: FahrlgTrafficLight;
  notes: string[];
}

export interface FahrlgProtocolInstructorDto {
  instructorId: string;
  instructorName: string;
  activeDaysCount: number;
  totalPracticalMinutes: number;
  totalPracticalUnits: number;
  totalExamMinutes: number;
  limitViolationDaysCount: number;
  breakViolationDaysCount: number;
  maxDailyMinutesObserved: number;
}

export interface FahrlgProtocolReportDto {
  schoolId: string;
  schoolName: string;
  generatedAt: string;
  filters: {
    month: string;
    startDate: string;
    endDate: string;
    instructorId: string | null;
  };
  complianceConfig: FahrlgComplianceConfig;
  summary: {
    activeDaysCount: number;
    totalPracticalMinutes: number;
    totalPracticalUnits: number;
    limitViolationDaysCount: number;
    breakViolationDaysCount: number;
    maxDailyMinutesObserved: number;
    compliantDaysCount: number;
  };
  instructors: FahrlgProtocolInstructorDto[];
  days: FahrlgProtocolDayRowDto[];
}

export interface DrivingSchoolDto {
  id: string;
  name: string;
  address: string;
  dpaAcceptedAt: string | null;
  dpaVersion: string | null;
  createdAt: string;
  avgUnitRevenueEur?: number | null;
  weeklyReminderEnabled?: boolean;
  weeklyReminderWeekday?: number;
  weeklyReminderTime?: string;
  weeklyReminderHorizonDays?: number;
  weeklyReminderMinSlots?: number;
  enforceFahrlgLimit?: boolean;
  maxDailyPracticalMinutes?: number;
  fahrlgEnforcementMode?: FahrlgEnforcementMode;
  countPracticalExamsIn495Limit?: boolean;
  mandatoryBreakAfterMinutes?: number;
  mandatoryBreakDurationMinutes?: number;
  mandatoryBreakLongAfterMinutes?: number;
  mandatoryBreakLongDurationMinutes?: number;
  autoSlotSwapEnabled?: boolean;
  autoSlotSwapMaxCandidates?: number;
  autoSlotSwapCutoffMinutes?: number;
  autoSlotSwapWaiveFeeOnFill?: boolean;
  competencyAreas?: CompetencyAreaConfigDto[];
  nightRideRuleMode?: NightRideRuleMode;
  nightRideOffsetMinutes?: number;
  reminder24hDefaultEnabled?: boolean;
  reminder2hDefaultEnabled?: boolean;
  overlandPreferredUnits?: number;
  highwayPreferredUnits?: number;
  nightPreferredUnits?: number;
  specialRideChainMode?: SpecialRideChainMode;
  b197ExamGuardMode?: B197ExamGuardMode;
  b197RequiredManualMinutes?: number;
  allowStudentPreferredSlots?: boolean;
  cancellationPolicy?: CancellationPolicyDto;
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
  teachingLicenseClasses?: LicenseClass[] | null;
}

export interface SchoolStaffMemberDto {
  id: string;
  email: string | null;
  fullName: string;
  role: 'school_admin' | 'instructor' | 'dispatcher';
  isActive: boolean;
  emailVerified: boolean;
  createdAt: string;
  teachingLicenseClasses?: LicenseClass[] | null;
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

export interface BranchDto {
  id: string;
  schoolId?: string | null;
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
  schoolId?: string | null;
  instructorId: string;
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
  isElectric?: boolean;
  maxConsecutiveDriveMinutes?: number | null;
  requiredChargeDurationMinutes?: number | null;
  preferredChargingLocation?: string | null;
  electricSeasonProfile?: ElectricSeasonProfile;
  nextInspectionDueDate?: string | null;
  availabilityMode?: VehicleAvailabilityMode;
  requiresPairedVehicle?: boolean;
  pairedVehicleCategory?: PairedVehicleCategory | null;
  pairedVehicleId?: string | null;
  pairedVehicleCode?: string | null;
  pairedVehicleLabel?: string | null;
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
  weeklyBriefingEnabled?: boolean;
  weeklyBriefingWeekday?: 1 | 7;
  weeklyBriefingTime?: string;
  lastWeeklyBriefingWeek?: string | null;
  endOfDayAnchorEnabled?: boolean;
  endOfDayAnchorType?: EndOfDayAnchorType;
  endOfDayAnchorBranchId?: string | null;
  endOfDayAnchorAddress?: string | null;
  endOfDayAnchorLat?: number | null;
  endOfDayAnchorLng?: number | null;
  endOfDayWeight?: EndOfDayWeight;
  preferredLanguage?: SupportedLanguage;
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
  schoolId?: string | null;
  instructorId: string;
  startDate: string;
  endDate: string;
  reason: 'vacation' | 'sick' | 'holiday' | 'other';
  label: string;
}

export interface StudentSavedLocationDto {
  id: string;
  studentId: string;
  label: string;
  locationCategory: StudentLocationCategory;
  street: string;
  postalCode: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  isDefaultHome: boolean;
  createdAt?: string;
}

export interface SpecialLocationDto {
  id: string;
  schoolId: string;
  label: string;
  locationCategory: SpecialLocationCategory;
  street: string;
  postalCode: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  notes?: string | null;
  isActive: boolean;
  createdAt?: string;
}

export type AvailabilityPriority = 'preferred' | 'available' | 'blocked';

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
  pickupLocationType?: AvailabilityPickupLocationType;
  pickupLocationId?: string | null;
  pickupAdhocAddress?: string | null;
  pickupAdhocLat?: number | null;
  pickupAdhocLng?: number | null;
  dropoffLocationType?: AvailabilityDropoffLocationType;
  dropoffLocationId?: string | null;
  dropoffAdhocAddress?: string | null;
  dropoffAdhocLat?: number | null;
  dropoffAdhocLng?: number | null;
  isExclusion: boolean;
  priority?: AvailabilityPriority;
  validFrom?: string | null;
  validUntil?: string | null;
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
  specialRideChainMode?: SpecialRideChainMode;
  specialRidePreferredUnits?: {
    overland?: number;
    highway?: number;
    night?: number;
  };
}

export interface DarknessWindowDto {
  date: string;
  weekday: string;
  sunrise: string;
  sunset: string;
  civilDawn?: string;
  civilDusk?: string;
  morningDarkUntil: string;
  eveningDarkFrom: string;
  ruleMode?: NightRideRuleMode;
  offsetMinutes?: number;
  nightWindows: Array<{ startTime: string; endTime: string }>;
}

export interface ResolvedVehicleInfo {
  transmission: RideTransmissionType;
  vehicleId: string | null;
  vehicleCode: string;
  vehicleLabel: string;
  vehicleType?: VehicleType | null;
  secondaryVehicleId?: string | null;
  secondaryVehicleCode?: string | null;
  secondaryVehicleLabel?: string | null;
  secondaryVehicleType?: VehicleType | null;
  reason: string;
  source: 'lesson_override' | 'student_override' | 'class_rule';
  warning?: string | null;
}

export interface ExamCountdownSummaryDto {
  examDateIso: string | null;
  examTime: string | null;
  examStatus: PracticalExamStatus;
  daysUntilExam: number | null;
  bufferDays: number;
  effectiveCutoffDateIso: string | null;
  effectiveTrainingDays: number;
  remainingWeeks: number;
  openSpecialUnits: {
    overland: number;
    highway: number;
    night: number;
    specialClass: number;
    total: number;
  };
  estimatedRemainingRegularUnits: number;
  futurePlannedUnits: number;
  totalRemainingUnits: number;
  requiredUnitsPerWeek: number;
  desiredLessonsPerWeek: number;
  effectiveWeeklyTarget: number;
  recommendedWeeklyTarget: number;
  paceExceedsDesired: boolean;
  hasAvailabilitySlots: boolean;
  availableCapacityUnitsUntilExam: number | null;
  availabilityCoverageRatio: number | null;
  openNightUnits: number;
  possibleNightEveningsUntilExam: number | null;
  nightDriveWarning: string | null;
  readinessStatus: ExamReadinessStatus;
  reasons: string[];
  failedRetakeEarliestDateIso: string | null;
  failedRetakeRemainingDays: number | null;
  examCalendarRideId: string | null;
}

export type StudentGeocodingStatus = 'pending' | 'resolved' | 'failed' | 'skipped';

export interface StudentDto {
  id: string;
  schoolId?: string | null;
  instructorId: string;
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
  geocodingStatus?: StudentGeocodingStatus;
  importBatchId?: string | null;
  maxBlockUnits?: MaxBlockUnits | null;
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
  lessonDurationMin: 45 | 90 | 135;
  studentStatus: StudentStatus;
  trainingStatus?: TrainingStatus;
  archivedAt?: string | null;
  createdViaQuickAdd?: boolean;
  accountStatus?: AccountStatus;
  activatedAt?: string | null;
  inviteDeliveryStatus?: InviteDeliveryStatus | null;
  inviteDeliveryError?: string | null;
  inviteLastSentAt?: string | null;
  activeInviteToken?: string | null;
  activeInviteExpiresAt?: string | null;
  reminderEmailsEnabled?: boolean;
  reminder24hEnabled?: boolean;
  reminder2hEnabled?: boolean;
  reminderPushEnabled?: boolean;
  notes: string | null;
  isActive: boolean;
  savedLocations?: StudentSavedLocationDto[];
  availabilities: AvailabilitySlotDto[];
  nextLessonVehicle: ResolvedVehicleInfo;
  requiredSpecialUnits: SpecialRideTargets;
  practicalExamDate?: string | null;
  practicalExamTime?: string | null;
  practicalExamHasTime?: boolean;
  practicalExamDurationMin?: number;
  practicalExamStatus?: PracticalExamStatus;
  practicalExamVisibleToStudent?: boolean;
  estimatedRemainingRegularUnits?: number;
  examCountdownBufferDays?: number;
  examAutoAdjustWeeklyTarget?: boolean;
  practicalExamFailedAt?: string | null;
  examCountdown?: ExamCountdownSummaryDto | null;
  openForShortNotice?: boolean;
  allowSpontaneousSlotOffers?: boolean;
  availabilityReminderOptIn?: boolean;
  lastAvailabilityReminderWeek?: string | null;
  intensivePeriods?: StudentIntensivePeriodDto[];
  allowRideBuddy?: boolean;
  theoryExamPassed?: boolean;
  theoryExamPassedDate?: string | null;
  basicTrainingCompleted?: boolean;
  examReadinessApproved?: boolean;
  b197ManualUnitsCompleted?: number;
  b197ManualUnitsTarget?: number;
  b197CertificateIssuedAt?: string | null;
  b197CertificateNumber?: string | null;
  b197Progress?: B197ProgressSummaryDto | null;
  competencyChecks?: StudentCompetencyCheckDto[];
  onboardingCompletedAt?: string | null;
  customFreeCancellationHours?: number | null;
  preferredLanguage?: SupportedLanguage;
  messagingPreferences?: StudentMessagingPreferencesDto;
}

export interface LessonTopicTemplateDto {
  id: string;
  schoolId: string;
  category: RideCategory;
  title: string;
  i18nKey?: string | null;
  sortOrder: number;
  createdAt?: string;
}

export type SignatureStatus = 'unsigned' | 'signed_in_car' | 'confirmed_via_portal';

export interface PlannedRideDto {
  id: string;
  schoolId?: string | null;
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
  vehicleType?: VehicleType | null;
  secondaryVehicleCode: string | null;
  secondaryVehicleLabel: string | null;
  secondaryVehicleType?: VehicleType | null;
  category: RideCategory;
  lessonTopic?: string | null;
  lessonTopicI18nKey?: string | null;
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
  billingSyncStatus?: BillingSyncStatus;
  billingSyncedAt?: string | null;
  billingSyncedByUserId?: string | null;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  aiNote: string | null;
  source: 'manual' | 'ai';
  filledCancelledRideId?: string | null;
  signatureStatus?: SignatureStatus;
  signedAt?: string | null;
  hasSignatureData?: boolean;
  examSessionId?: string | null;
  isWarmUp?: boolean;
  billableExamFee?: boolean;
  planBatchId?: string | null;
  wasManuallyModified?: boolean;
  isPublished?: boolean;
  publishedAt?: string | null;
  buddyHandoverRideId?: string | null;
  buddyHandoverFirstName?: string | null;
  seriesId?: string | null;
  originalInstructorId?: string | null;
  originalInstructorName?: string | null;
  transmissionUsed?: RideTransmissionType | null;
  manualMinutes?: number | null;
  isB197TestDrive?: boolean;
  b197TestDriveDurationMin?: number | null;
  b197TestDriveUrbanRuralConfirmed?: boolean;
  b197TestDrivePassed?: boolean;
  cancellationActor?: CancellationActor | null;
  billableReason?: string | null;
  cancellationFeeAcknowledged?: boolean;
  standbyRadarCandidates?: StandbyRadarCandidateSummaryDto[] | null;
  standbyRadarComputedAt?: string | null;
}

export interface VehicleBlockedPeriodDto {
  id: string;
  schoolId: string;
  vehicleId: string;
  vehicleCode?: string;
  vehicleLabel?: string;
  vehicleType?: VehicleType;
  vehicleColor?: string;
  blockType: VehicleBlockType;
  startAt: string;
  endAt: string;
  locationBranchId: string | null;
  locationBranchName?: string | null;
  locationLabel: string | null;
  notes: string | null;
  createdByUserId: string | null;
  createdByName?: string | null;
  createdAt: string;
}

export interface VehicleBlockerConflictRideDto {
  rideId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  status: LessonStatus;
  category: RideCategory;
  instructorId: string;
  instructorName: string;
  studentId: string;
  studentName: string;
  licenseClass: LicenseClass;
  vehicleId: string | null;
  secondaryVehicleId: string | null;
  isSecondaryVehicleBlocked: boolean;
  compatibleReplacementVehicles: Array<{
    id: string;
    code: string;
    label: string;
    vehicleType: VehicleType;
    transmission: TransmissionType;
  }>;
}

export interface BillingSyncRideDto {
  id: string;
  schoolId: string;
  instructorId: string;
  instructorName: string;
  studentId: string;
  studentName: string;
  studentShortCode: string | null;
  licenseClass: LicenseClass;
  branchId: string | null;
  branchName: string | null;
  vehicleId: string | null;
  vehicleCode: string;
  vehicleLabel: string;
  vehicleType: VehicleType | null;
  secondaryVehicleId: string | null;
  secondaryVehicleCode: string | null;
  secondaryVehicleLabel: string | null;
  secondaryVehicleType: VehicleType | null;
  category: RideCategory;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  unitsCount: number;
  lessonTopic: string | null;
  internalNotes: string | null;
  status: 'completed' | 'cancelled_billable';
  cancellationReason: string | null;
  billingSyncStatus: BillingSyncStatus;
  billingSyncedAt: string | null;
  billingSyncedByUserId: string | null;
  billingSyncedByName: string | null;
  aiNote: string | null;
  transmission?: RideTransmissionType;
  signatureStatus?: SignatureStatus;
  signedAt?: string | null;
  studentSignatureData?: string | null;
  examSessionId?: string | null;
  isWarmUp?: boolean;
  billableExamFee?: boolean;
  planBatchId?: string | null;
  wasManuallyModified?: boolean;
  isPublished?: boolean;
  publishedAt?: string | null;
  buddyHandoverRideId?: string | null;
  buddyHandoverFirstName?: string | null;
  seriesId?: string | null;
  originalInstructorId?: string | null;
  originalInstructorName?: string | null;
  transmissionUsed?: RideTransmissionType | null;
  manualMinutes?: number | null;
  isB197TestDrive?: boolean;
  b197TestDriveDurationMin?: number | null;
  b197TestDriveUrbanRuralConfirmed?: boolean;
  b197TestDrivePassed?: boolean;
}

export interface BillingSyncCategoryBreakdownDto {
  regular: { count: number; units: number };
  overland: { count: number; units: number };
  highway: { count: number; units: number };
  night: { count: number; units: number };
  specialClass: { count: number; units: number };
  practicalExam: { count: number; units: number };
  cancelledBillable: { count: number; units: number };
}

export interface BillingSyncStudentGroupDto {
  studentId: string;
  studentName: string;
  studentShortCode: string | null;
  licenseClass: LicenseClass;
  defaultBranchId: string | null;
  defaultBranchName: string | null;
  totalRides: number;
  totalUnits: number;
  openRidesCount: number;
  openUnitsCount: number;
  breakdown: BillingSyncCategoryBreakdownDto;
  rides: BillingSyncRideDto[];
  signedRidesCount?: number;
  unsignedCompletedRidesCount?: number;
}

export interface BillingSyncResponseDto {
  summary: {
    totalRides: number;
    totalUnits: number;
    openRidesCount: number;
    openUnitsCount: number;
    exportedRidesCount: number;
    syncedRidesCount: number;
    ignoredRidesCount: number;
    billableCancelCount: number;
    studentCount: number;
  };
  groups: BillingSyncStudentGroupDto[];
  availableInstructors: Array<{ id: string; fullName: string }>;
  availableBranches: Array<{ id: string; name: string }>;
  availableStudents: Array<{ id: string; fullName: string; licenseClass: LicenseClass }>;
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

export interface AiPlanPhaseTimings {
  geocodingMs?: number;
  routingMs?: number;
  firstTokenMs?: number;
  reasoningMs?: number;
  generationMs?: number;
  validationMs?: number;
  repairMs?: number;
  totalMs?: number;
}

export interface AiPlanDebugInfo {
  rawResponse: string;
  repairedFromRawResponse?: string;
  reasoningText?: string;
  reasoningChars?: number;
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  tokensEstimated?: boolean;
  costUsd?: number;
  costIsEstimated?: boolean;
  durationMs: number;
  attempts: number;
  finishReason?: string;
  fallbackReason?: string;
  validationErrors?: string[];
  phaseTimings?: AiPlanPhaseTimings;
  diagnosticReportId?: string;
  diagnosticReportCode?: string;
  errorCode?: string;
  timeoutMs?: number;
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
  promptVersionNumber?: number | null;
  periodStart?: string;
  periodEnd?: string;
}

export interface InstructorWorkspaceDto {
  school?: DrivingSchoolDto | null;
  currentUserRole?: UserRole;
  targetInstructorId?: string;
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
  specialLocations?: SpecialLocationDto[];
  vehicleBlockedPeriods?: VehicleBlockedPeriodDto[];
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  openBillingSyncCount?: number;
  examSessions?: ExamSessionDto[];
  scheduleTimeBlocks?: ScheduleTimeBlockDto[];
  recentPlanBatches?: AiPlanningBatchDto[];
  aiLimits?: AiPlanningLimitsDto;
  rideBuddies?: StudentRideBuddyDto[];
  trafficProfile?: TrafficProfileDto | null;
  schoolHolidays?: SchoolHolidayPeriodDto[];
}

export type ExamVehicleWarningCode =
  | 'B_ON_AUTOMATIC'
  | 'B197_MANUAL_UNITS_INSUFFICIENT'
  | 'B197_TEST_DRIVE_MISSING'
  | 'BE_TRAILER_MISSING'
  | 'MOTORCYCLE_MISSING'
  | 'RETAKE_COOLDOWN_VIOLATION'
  | 'THEORY_EXAM_NOT_PASSED'
  | 'EXAM_READINESS_NOT_APPROVED';

export interface ExamVehicleWarningDto {
  studentId: string;
  studentName: string;
  code: ExamVehicleWarningCode;
  severity: 'warning' | 'error';
  message: string;
}

export type WarmUpPickupType =
  | 'home'
  | 'student_location'
  | 'branch'
  | 'special_location'
  | 'exam_location'
  | 'custom';

export type PostExamDropoffType = 'exam_location' | 'branch' | 'home' | 'custom';

export interface ExamSessionSlotRideDto {
  examRideId: string;
  warmUpRideId: string | null;
  studentId: string;
  studentName: string;
  licenseClass: LicenseClass;
  practicalExamStatus: PracticalExamStatus;
  practicalExamFailedAt: string | null;
  examStartTime: string;
  examEndTime: string;
  examDurationMin: number;
  examStatus: LessonStatus;
  billableExamFee: boolean;
  postExamDropoffLabel: string;
  postExamDropoffAddress: string;
  warmUpStartTime: string | null;
  warmUpEndTime: string | null;
  warmUpDurationMin: number | null;
  warmUpPickupLabel: string | null;
  warmUpPickupAddress: string | null;
  warmUpStatus: LessonStatus | null;
}

export interface ExamSessionDto {
  id: string;
  schoolId: string;
  instructorId: string;
  instructorName: string | null;
  vehicleId: string;
  vehicleCode: string;
  vehicleLabel: string;
  vehicleType: VehicleType | null;
  vehicleTransmission: TransmissionType;
  secondaryVehicleId: string | null;
  secondaryVehicleCode: string | null;
  secondaryVehicleLabel: string | null;
  secondaryVehicleType: VehicleType | null;
  examDate: string;
  examLocationLabel: string;
  examLocationAddress: string;
  examLocationLat: number | null;
  examLocationLng: number | null;
  notes: string | null;
  createdAt: string;
  slots: ExamSessionSlotRideDto[];
}

export interface CreateExamSessionSlotInput {
  studentId: string;
  examStartTime: string;
  examEndTime?: string;
  examDurationMin?: number;
  billableExamFee?: boolean;
  includeWarmUp: boolean;
  warmUpStartTime?: string;
  warmUpDurationMin?: 30 | 45 | 60 | number;
  warmUpBufferMin?: number;
  warmUpPickupType?: WarmUpPickupType;
  warmUpPickupLocationId?: string | null;
  warmUpPickupLabel?: string;
  warmUpPickupAddress?: string;
  warmUpPickupLat?: number | null;
  warmUpPickupLng?: number | null;
  postExamDropoffType?: PostExamDropoffType;
  postExamDropoffLocationId?: string | null;
  postExamDropoffLabel?: string;
  postExamDropoffAddress?: string;
  postExamDropoffLat?: number | null;
  postExamDropoffLng?: number | null;
}

export interface CreateExamSessionPayload {
  instructorId?: string;
  vehicleId: string;
  secondaryVehicleId?: string | null;
  examDate: string;
  examLocationSpecialId?: string | null;
  examLocationLabel: string;
  examLocationAddress: string;
  examLocationLat?: number | null;
  examLocationLng?: number | null;
  notes?: string | null;
  sendExamReminders?: boolean;
  confirmFahrlgOverride?: boolean;
  confirmB197Override?: boolean;
  b197OverrideReason?: string | null;
  slots: CreateExamSessionSlotInput[];
}

export interface CreateExamSessionResponse {
  session: ExamSessionDto;
  rides: PlannedRideDto[];
  warnings: ExamVehicleWarningDto[];
  complianceWarnings?: string[];
  remindersQueued: number;
}

export interface RecordExamResultPayload {
  outcome: 'passed' | 'failed';
  notes?: string | null;
}

export interface RecordExamResultFutureRideWarningDto {
  rideId: string;
  date: string;
  startTime: string;
  endTime: string;
  category: RideCategory;
  status: LessonStatus;
}

export interface RecordExamResultResponse {
  outcome: 'passed' | 'failed';
  studentId: string;
  studentName: string;
  rideId: string;
  examDate: string;
  retakeEarliestDateIso: string | null;
  cooldownDays: number | null;
  futureRidesWarning: RecordExamResultFutureRideWarningDto[];
}

export type AiUsageFeature = 'schedule_plan' | 'csv_import_mapping' | 'admin_test';

export interface AiPlanningLimitsDto {
  maxStudentsPerPlan: number;
  maxPlanningDays: number;
  maxRunsPerInstructorPerDay: number;
  monthlyTokenBudgetPerSchool: number;
  allowAutoRepair: boolean;
  timeoutSeconds: number;
  todayRunsUsed?: number;
  monthTokensUsedSchool?: number;
}

export type OpenRouterReasoningEffort =
  | 'default'
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh';

export interface AdminSettingsDto {
  openrouterModel: string;
  openrouterTemperature: number;
  openrouterReasoningEffort: OpenRouterReasoningEffort;
  openrouterTimeoutSeconds: number;
  aiMaxStudentsPerPlan: number;
  aiMaxPlanningDays: number;
  aiMaxRunsPerInstructorPerDay: number;
  aiMonthlyTokenBudgetPerSchool: number;
  aiAllowAutoRepair: boolean;
  aiUsdToEurRate: number;
  aiSystemPrompt: string;
  defaultAiSystemPrompt: string;
  isCustomSystemPrompt: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string;
  updatedAt: string | null;
}

export type SmtpSecureMode = 'starttls' | 'tls' | 'none';

export interface AdminSmtpSettingsDto {
  source: 'database' | 'env' | 'none';
  configured: boolean;
  host: string;
  port: number;
  secure: SmtpSecureMode;
  user: string;
  hasPassword: boolean;
  passwordMasked: string;
  fromName: string;
  fromEmail: string;
  verificationTtlMinutes: number;
  blockDisposableEmails: boolean;
  allowedEmailDomains: string;
  requireAdminApproval: boolean;
  updatedAt: string | null;
}

export interface UpdateAdminSmtpPayload {
  host?: string;
  port?: number;
  secure?: SmtpSecureMode;
  user?: string;
  password?: string;
  clearPassword?: boolean;
  fromName?: string;
  fromEmail?: string;
  verificationTtlMinutes?: number;
  blockDisposableEmails?: boolean;
  allowedEmailDomains?: string;
  requireAdminApproval?: boolean;
}

export interface AdminSmtpTestResultDto {
  ok: boolean;
  errorCode?: string;
  message: string;
}

export interface RegisterInstructorResponseDto {
  ok: boolean;
  requiresVerification: boolean;
  message: string;
}

export interface VerifyEmailResponseDto {
  ok: boolean;
  verified: boolean;
  email: string;
  requiresAdminApproval?: boolean;
  message: string;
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
  schoolId?: string | null;
  schoolName?: string | null;
  instructorId: string | null;
  instructorName: string | null;
  licenseClass: LicenseClass;
  studentStatus: string;
  isActive: boolean;
  emailVerified?: boolean;
  emailVerifiedAt?: string | null;
  adminApproved?: boolean;
  ridesCount: number;
  studentsCount: number;
  createdAt: string;
}

export interface AdminStatsDto {
  totalAdmins: number;
  totalSchools?: number;
  totalInstructors: number;
  totalDispatchers?: number;
  totalStudents: number;
  totalLessons: number;
  totalAiRuns: number;
  aiSuccessRuns: number;
  aiFallbackRuns: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  openAiDiagnosticReports?: number;
}

export interface StudentPortalProfile {
  id: string;
  email: string | null;
  fullName: string;
  phone: string | null;
  schoolName?: string | null;
  instructorName: string;
  homeAddress: {
    street: string;
    postalCode: string;
    city: string;
    lat?: number | null;
    lng?: number | null;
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
  completedCounts: SpecialRideCounts;
  requiredSpecialUnits: SpecialRideTargets;
  b197SwitchAtLesson: number;
  desiredLessonsPerWeek: number;
  lessonDurationMin: number;
  studentStatus: string;
  accountStatus: AccountStatus;
  reminderEmailsEnabled: boolean;
  reminder24hEnabled?: boolean;
  reminder2hEnabled?: boolean;
  reminderPushEnabled?: boolean;
  schoolReminder24hDefaultEnabled?: boolean;
  schoolReminder2hDefaultEnabled?: boolean;
  instructorRemindersEnabled: boolean;
  minCancelNoticeHours: number;
  nextLessonVehicle: ResolvedVehicleInfo;
  b197Rule: {
    manualFromLesson: number;
    manualLessonCount: number | null;
  };
  practicalExamStatus?: PracticalExamStatus;
  examCountdown?: ExamCountdownSummaryDto | null;
  openForShortNotice?: boolean;
  allowSpontaneousSlotOffers?: boolean;
  schoolAutoSlotSwapEnabled?: boolean;
  schoolAutoSlotSwapWaiveFeeOnFill?: boolean;
  schoolSpecialRideChains?: SpecialRideChainConfig;
  availabilityReminderOptIn?: boolean;
  intensivePeriods?: StudentIntensivePeriodDto[];
  savedLocations?: StudentSavedLocationDto[];
  schoolBranches?: Array<{
    id: string;
    name: string;
    street: string;
    postalCode: string;
    city: string;
    lat: number | null;
    lng: number | null;
  }>;
  schoolSpecialLocations?: SpecialLocationDto[];
  allowRideBuddy?: boolean;
  theoryExamPassed?: boolean;
  theoryExamPassedDate?: string | null;
  basicTrainingCompleted?: boolean;
  examReadinessApproved?: boolean;
  estimatedRemainingRegularUnits?: number;
  b197ManualUnitsCompleted?: number;
  b197ManualUnitsTarget?: number;
  b197CertificateIssuedAt?: string | null;
  b197CertificateNumber?: string | null;
  b197Progress?: B197ProgressSummaryDto | null;
  allowStudentPreferredSlots?: boolean;
  cancellationPolicy?: CancellationPolicyDto;
  customFreeCancellationHours?: number | null;
  competencyAreas?: CompetencyAreaConfigDto[];
  competencyChecks?: StudentCompetencyCheckDto[];
  onboardingCompletedAt?: string | null;
  preferredLanguage?: SupportedLanguage;
  messagingPreferences?: StudentMessagingPreferencesDto;
}

export interface StudentPortalLesson {
  id: string;
  instructorName?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category: RideCategory;
  lessonTopic?: string | null;
  lessonTopicI18nKey?: string | null;
  transmission: RideTransmissionType;
  vehicleCode: string;
  vehicleLabel: string;
  vehicleType?: VehicleType | null;
  secondaryVehicleCode: string | null;
  secondaryVehicleType?: VehicleType | null;
  branchName: string | null;
  pickupLabel: string;
  pickupAddress: string;
  dropoffLabel: string;
  dropoffAddress: string;
  status: LessonStatus;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  signatureStatus?: SignatureStatus;
  signedAt?: string | null;
  studentSignatureData?: string | null;
  isWarmUp?: boolean;
  isPublished?: boolean;
  buddyHandoverRideId?: string | null;
  buddyHandoverFirstName?: string | null;
  seriesId?: string | null;
  originalInstructorId?: string | null;
  originalInstructorName?: string | null;
  transmissionUsed?: RideTransmissionType | null;
  manualMinutes?: number | null;
  isB197TestDrive?: boolean;
  b197TestDriveDurationMin?: number | null;
  b197TestDriveUrbanRuralConfirmed?: boolean;
  b197TestDrivePassed?: boolean;
  billableReason?: string | null;
  cancellationFeeAcknowledged?: boolean;
}

export type BackupTrigger = 'manual' | 'scheduled' | 'pre_restore' | 'upload' | 'cli';
export type BackupFormat = 'pg_custom' | 'sql' | 'sql_gz';
export type SchemaCompatibilityStatus =
  | 'compatible'
  | 'older_will_migrate'
  | 'newer_incompatible'
  | 'unknown';

export interface BackupSchemaCompatibility {
  status: SchemaCompatibilityStatus;
  pendingMigrations: string[];
  unknownMigrations: string[];
}

export interface BackupItemDto {
  id: string;
  filename: string;
  createdAt: string;
  trigger: BackupTrigger;
  format: BackupFormat;
  appVersion: string;
  schemaMigrations: string[];
  latestMigration: string | null;
  sizeBytes: number;
  sha256: string;
  note: string | null;
  lastVerifiedAt: string | null;
  lastVerifiedOk: boolean | null;
  lastVerifiedSummary: string | null;
  schemaCompatibility: BackupSchemaCompatibility;
}

export interface BackupConfigDto {
  enabled: boolean;
  intervalHours: number;
  retentionCount: number;
  lastScheduledBackupAt: string | null;
  lastScheduledError: string | null;
  nextScheduledBackupAt: string | null;
}

export interface DiskSpaceInfoDto {
  path: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  usedPercent: number;
  backupsTotalBytes: number;
  backupsCount: number;
  warningLevel: 'ok' | 'warning' | 'critical';
  warningMessage: string | null;
}

export interface MaintenanceStateDto {
  active: boolean;
  operation: 'restore' | 'test_restore' | null;
  reason: string;
  startedAt: string | null;
}

export interface AdminBackupsOverviewDto {
  config: BackupConfigDto;
  backups: BackupItemDto[];
  disk: DiskSpaceInfoDto;
  maintenance: MaintenanceStateDto;
  currentAppVersion: string;
  currentMigrations: string[];
  currentLatestMigration: string | null;
}

export interface BackupVerifyResultDto {
  ok: boolean;
  sha256Valid: boolean;
  tocEntries: number | null;
  testRestoreOk: boolean;
  summary: string;
  verifiedAt: string;
  backup: BackupItemDto;
}

export interface BackupRestoreResultDto {
  ok: boolean;
  restoredBackupId: string;
  preRestoreSnapshot: Omit<BackupItemDto, 'schemaCompatibility'>;
  appliedMigrations: string[];
  message: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  text: string;
}

export type LegalDocType = 'imprint' | 'privacy' | 'terms' | 'dpa_avv';
export type ConsentType = 'terms' | 'privacy' | 'dpa_avv' | 'student_notice';

export interface LegalOperatorConfigDto {
  name: string;
  company: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  vatId: string;
  responsiblePerson: string;
  supervisoryAuthority: string;
  updatedAt: string | null;
}

export interface LegalDocumentDto {
  docType: LegalDocType;
  title: string;
  version: string;
  contentMarkdown: string;
  templateMarkdown?: string;
  updatedAt: string | null;
  isCustomized: boolean;
}

export interface AdminLegalOverviewDto {
  operator: LegalOperatorConfigDto;
  documents: LegalDocumentDto[];
}

export interface UserConsentDto {
  id: string;
  userId: string;
  consentType: ConsentType;
  documentVersion: string;
  acceptedAt: string;
  ipHash: string | null;
}

export interface PendingConsentItem {
  consentType: ConsentType;
  docType: LegalDocType;
  title: string;
  requiredVersion: string;
  acceptedVersion: string | null;
}

export interface MyConsentsResponseDto {
  consents: UserConsentDto[];
  currentVersions: Record<LegalDocType, string>;
  pendingConsents: PendingConsentItem[];
  personalizedDpa: string | null;
}

export interface InactiveStudentRetentionItem {
  id: string;
  fullName: string;
  studentStatus: 'paused' | 'completed';
  updatedAt: string;
  eligibleForDeletion: boolean;
}

export interface InactiveStudentRetentionOverview {
  retentionMonths: number | null;
  autoDeleteInactiveStudents: boolean;
  cutoffEstimateIso: string | null;
  inactiveStudents: InactiveStudentRetentionItem[];
}

export type ImportTargetField =
  | 'ignore'
  | 'full_name'
  | 'first_name'
  | 'last_name'
  | 'email'
  | 'phone'
  | 'street'
  | 'postal_code'
  | 'city'
  | 'postal_city'
  | 'full_address'
  | 'license_class'
  | 'branch_name'
  | 'primary_instructor'
  | 'completed_regular_units'
  | 'completed_overland_units'
  | 'completed_highway_units'
  | 'completed_night_units'
  | 'completed_special_units'
  | 'desired_lessons_per_week'
  | 'max_block_units'
  | 'training_status'
  | 'practical_exam_date'
  | 'notes';

export type CsvUnitMode = 'units_45' | 'minutes';
export type CsvDuplicateStrategy = 'skip' | 'update_existing' | 'create_new';

export interface CsvColumnMappingRule {
  sourceColumnIndex: number;
  sourceHeader: string;
  targetField: ImportTargetField;
  confidence?: number;
  syntheticPattern?: string;
}

export interface CsvMappingConfig {
  rules: CsvColumnMappingRule[];
  unitMode: CsvUnitMode;
  defaultLicenseClass: LicenseClass;
  defaultBranchId?: string | null;
  defaultDesiredLessonsPerWeek?: number;
  defaultMaxBlockUnits?: MaxBlockUnits | null;
  headerRowIndex?: number;
}

export interface CsvMappingTemplateDto {
  id: string;
  schoolId: string;
  name: string;
  mappingConfig: CsvMappingConfig;
  createdByUserId: string | null;
  createdAt: string;
}

export interface CsvSyntheticColumnProfile {
  columnIndex: number;
  sanitizedHeader: string;
  syntheticPatterns: string[];
  nonEmptyCount: number;
  totalRows: number;
  numericSummary?: { min: number; max: number; median: number } | null;
}

export interface CsvUploadSessionResponseDto {
  sessionId: string;
  fileName: string;
  fileFormat: 'csv' | 'xlsx';
  detectedEncoding: string;
  detectedDelimiter: ';' | ',' | '\t' | null;
  sheetNames: string[];
  selectedSheetName: string | null;
  detectedHeaderRowIndex: number;
  rawRowCount: number;
  headers: string[];
  dataRowCount: number;
  sampleRows: Array<{ rowNumber: number; cells: string[] }>;
  syntheticProfiles: CsvSyntheticColumnProfile[];
  templates: CsvMappingTemplateDto[];
}

export interface CsvAiPrivacyPreviewDto {
  model: string;
  usedAi: boolean;
  fallbackReason?: string | null;
  systemPrompt: string;
  userPrompt: string;
  guaranteedNoPii: boolean;
}

export interface CsvSuggestMappingResponseDto {
  mappingConfig: CsvMappingConfig;
  privacyPreview: CsvAiPrivacyPreviewDto;
  syntheticProfiles: CsvSyntheticColumnProfile[];
}

export interface CsvImportNormalizedStudentPreview {
  fullName: string;
  email: string | null;
  phone: string | null;
  homeStreet: string;
  homePostalCode: string;
  homeCity: string;
  licenseClass: LicenseClass;
  defaultBranchId: string | null;
  defaultBranchName: string | null;
  primaryInstructorId: string | null;
  primaryInstructorName: string | null;
  completedRegularUnits: number;
  completedOverlandUnits: number;
  completedHighwayUnits: number;
  completedNightUnits: number;
  completedSpecialUnits: number;
  desiredLessonsPerWeek: number;
  maxBlockUnits: MaxBlockUnits | null;
  notes: string | null;
  trainingStatus?: TrainingStatus | null;
  rawTrainingStatus?: string | null;
  practicalExamDate?: string | null;
  b197ManualActive: boolean;
  resolvedNextVehicleLabel: string;
}

export interface CsvImportPreviewRowDto {
  rowNumber: number;
  status: 'ready' | 'duplicate' | 'error';
  duplicateReason?: string | null;
  existingStudentId?: string | null;
  existingStudentName?: string | null;
  matchedViaQuickAdd?: boolean;
  csvAction?: 'create' | 'update' | 'archive_from_csv' | 'skip';
  errors: string[];
  warnings: string[];
  normalized: CsvImportNormalizedStudentPreview | null;
}

export interface CsvImportArchiveCandidateDto {
  studentId: string;
  fullName: string;
  email: string | null;
  licenseClass: LicenseClass;
  currentTrainingStatus: TrainingStatus;
  suggestedTrainingStatus: 'passed' | 'archived';
  reason: 'csv_status' | 'missing_from_full_export';
  reasonLabel: string;
  rawCsvStatus: string | null;
  createdViaQuickAdd: boolean;
  futureRidesCount: number;
  futureRideDates: string[];
  futureRideIds: string[];
  defaultSelected: boolean;
}

export interface CsvImportArchiveDecisionDto {
  studentId: string;
  targetStatus: 'passed' | 'archived';
  cancelFutureRides: boolean;
}

export interface CsvImportPreviewResponseDto {
  importMode?: CsvImportMode;
  suggestArchiveMissing?: boolean;
  summary: {
    totalRows: number;
    readyCount: number;
    duplicateCount: number;
    errorCount: number;
    archiveCandidateCount?: number;
    archiveWithFutureRidesCount?: number;
    quickAddMatchedCount?: number;
  };
  rows: CsvImportPreviewRowDto[];
  archiveCandidates?: CsvImportArchiveCandidateDto[];
}

export interface CsvImportBatchSummaryDto {
  importBatchId: string;
  createdAt: string;
  studentCount: number;
  geocodingPending: number;
  geocodingResolved: number;
  geocodingFailed: number;
  geocodingSkipped: number;
  hasPlannedRides: boolean;
}

export interface CsvImportExecuteResultDto {
  importBatchId: string;
  summary: {
    createdCount: number;
    updatedCount: number;
    skippedCount: number;
    errorCount: number;
    invitesQueuedOrSent: number;
    geocodingQueuedCount: number;
    archivedCount?: number;
    cancelledFutureRidesCount?: number;
  };
  templateSaved?: CsvMappingTemplateDto | null;
  errorCsv: string | null;
  batches: CsvImportBatchSummaryDto[];
  students: StudentDto[];
  favoriteStudentIds: string[];
  schoolInstructors: SchoolInstructorSummaryDto[];
}

export interface CsvGeocodingStatusDto {
  pendingCount: number;
  resolvedCount: number;
  failedCount: number;
  skippedCount: number;
}

export type AiPlanJobPhase =
  | 'queued'
  | 'geocoding'
  | 'routing'
  | 'prompt'
  | 'ai_waiting'
  | 'ai_reasoning'
  | 'ai_generating'
  | 'validating'
  | 'ai_repairing'
  | 'fallback'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AiPlanJobStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface AiPlanJobStartResponseDto {
  jobId: string;
  status: AiPlanJobStatus;
  phase: AiPlanJobPhase;
  phaseLabel: string;
  studentCount: number;
  timeoutMs: number;
  startedAt: string;
}

export interface AiPlanJobPollResponseDto {
  jobId: string;
  status: AiPlanJobStatus;
  phase: AiPlanJobPhase;
  phaseLabel: string;
  phaseDetail?: string | null;
  attempt: number;
  maxRepairPasses?: number;
  model?: string | null;
  reasoningEffort?: string | null;
  timeoutMs: number;
  studentCount: number;
  geocodingProgress?: { done: number; total: number } | null;
  detectedRidesCount: number;
  reasoningChars: number;
  reasoningDelta: string;
  reasoningOffset: number;
  reasoningTruncated: boolean;
  elapsedMs: number;
  attemptElapsedMs?: number;
  attemptStartedAt?: string;
  phaseTimings: AiPlanPhaseTimings;
  proposal?: AiPlanProposal | null;
  error?: string | null;
  errorCode?: string | null;
  diagnosticReportId?: string | null;
  diagnosticReportCode?: string | null;
  rangeStart?: string;
  rangeEnd?: string;
  startedAt?: string;
  finishedAt?: string | null;
  acknowledgedAt?: string | null;
}

export interface AiPlanJobLatestResponseDto {
  job: AiPlanJobPollResponseDto | null;
}

export type AiDiagnosticOutcome =
  | 'success'
  | 'fallback'
  | 'error'
  | 'timeout'
  | 'cancelled'
  | 'client_error';

export type AiDiagnosticStatus = 'open' | 'acknowledged' | 'resolved';

export interface ReportAiDiagnosticPayload {
  diagnosticReportId?: string;
  jobId?: string;
  outcome?: AiDiagnosticOutcome;
  model?: string;
  reasoningEffort?: string;
  periodStart?: string;
  periodEnd?: string;
  studentCount?: number;
  failedPhase?: string;
  errorCode?: string;
  errorMessage?: string;
  durationMs?: number;
  userNote?: string;
  clientContext?: {
    appVersion?: string;
    httpStatus?: number;
    userAgent?: string;
    clientElapsedMs?: number;
    customInstructionLength?: number;
  };
}

export interface ReportAiDiagnosticResponseDto {
  reportId: string;
  reportCode: string;
  emailSent: boolean;
  emailWarning?: string | null;
}

export interface AdminAiDiagnosticSummaryDto {
  id: string;
  reportCode: string;
  planningLogId: string | null;
  schoolId: string | null;
  schoolName: string | null;
  instructorId: string | null;
  reportedByRole: string | null;
  source: 'server_auto' | 'user_report';
  status: AiDiagnosticStatus;
  outcome: AiDiagnosticOutcome;
  userReported: boolean;
  userReportedAt: string | null;
  userNote: string | null;
  adminNote: string | null;
  model: string | null;
  reasoningEffort: string | null;
  temperature: number | null;
  timeoutMs: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  studentCount: number;
  lessonsProposed: number;
  routingSource: string | null;
  failedPhase: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  durationMs: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  reasoningChars: number;
  finishReason: string | null;
  attempts: number;
  adminEmailSent: boolean;
  adminEmailError: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAiDiagnosticDetailDto extends AdminAiDiagnosticSummaryDto {
  phaseTimings: AiPlanPhaseTimings;
  clientContext: Record<string, unknown>;
  validationErrors: string[];
  reasoningExcerpt: string | null;
  rawResponseExcerpt: string | null;
  userPromptExcerpt: string | null;
}

export interface AdminAiDiagnosticsListResponseDto {
  reports: AdminAiDiagnosticSummaryDto[];
  counts: {
    total: number;
    openReported: number;
    unresolvedIssues: number;
  };
}

export interface AdminAiUsageInstructorRowDto {
  instructorId: string | null;
  instructorName: string;
  runsCount: number;
  successRuns: number;
  fallbackRuns: number;
  estimatedRuns: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  costUsd: number;
  costEur: number;
  lastRunAt: string | null;
}

export interface AdminAiUsageSchoolRowDto {
  schoolId: string | null;
  schoolName: string;
  runsCount: number;
  successRuns: number;
  fallbackRuns: number;
  estimatedRuns: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  costUsd: number;
  costEur: number;
  lastRunAt: string | null;
  instructors: AdminAiUsageInstructorRowDto[];
}

export interface AdminAiUsageModelRowDto {
  model: string;
  runsCount: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  costUsd: number;
  costEur: number;
}

export interface AdminAiUsageReportDto {
  range: 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';
  fromDate: string | null;
  toDate: string | null;
  featureFilter: 'all' | AiUsageFeature;
  usdToEurRate: number;
  totals: {
    runsCount: number;
    successRuns: number;
    fallbackRuns: number;
    estimatedRuns: number;
    promptTokens: number;
    completionTokens: number;
    reasoningTokens: number;
    totalTokens: number;
    costUsd: number;
    costEur: number;
    avgTokensPerRun: number;
    avgCostEurPerRun: number;
  };
  bySchool: AdminAiUsageSchoolRowDto[];
  byModel: AdminAiUsageModelRowDto[];
}

export interface GapFillerAnchorLocation {
  label: string;
  addressText: string;
  postalCode?: string;
  city?: string;
  street?: string;
  lat: number | null;
  lng: number | null;
}

export interface GapFillerRequestDto {
  cancelledRideId?: string | null;
  date: string;
  startTime: string;
  endTime: string;
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
  allowVehicleSwitch?: boolean;
  maxDetourMinutes?: number;
  includeWithoutAvailability?: boolean;
  includeOptedOut?: boolean;
  excludedStudentId?: string | null;
  anchorBefore?: GapFillerAnchorLocation | null;
  anchorAfter?: GapFillerAnchorLocation | null;
}

export interface GapFillerCandidateDto {
  studentId: string;
  fullName: string;
  shortCode: string | null;
  licenseClass: LicenseClass;
  email: string | null;
  phone: string | null;
  whatsappPhone: string | null;
  hasLogin: boolean;
  accountStatus: AccountStatus;
  openForShortNotice: boolean;
  isFavorite: boolean;
  isPrimaryInstructor: boolean;
  primaryInstructorName: string | null;
  desiredLessonsPerWeek: number;
  plannedUnitsThisWeek: number;
  weeklyDeficitUnits: number;
  remainingUnitsSummary: {
    openSpecialTotal: number;
    openOverland: number;
    openHighway: number;
    openNight: number;
    openSpecialClass: number;
    estimatedRemainingRegular: number;
    hasRemainingNeed: boolean;
  };
  examCountdown: {
    daysUntilExam: number | null;
    examDateIso: string | null;
    readinessStatus: ExamReadinessStatus;
    requiredUnitsPerWeek: number;
    totalRemainingUnits: number;
  } | null;
  vehicleMatch: {
    vehicleId: string | null;
    secondaryVehicleId: string | null;
    vehicleCode: string;
    vehicleLabel: string;
    vehicleType?: VehicleType | null;
    secondaryVehicleCode: string | null;
    secondaryVehicleType?: VehicleType | null;
    transmission: RideTransmissionType;
    requiresVehicleSwitch: boolean;
    reason: string;
  };
  pickupType: LessonLocationType;
  pickupLabel: string;
  pickupAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  availabilityMatch: 'exact_slot' | 'no_slot_fallback';
  detourBeforeMin: number;
  detourAfterMin: number;
  baseDetourBeforeMin?: number;
  baseDetourAfterMin?: number;
  trafficDelayBeforeMin?: number;
  trafficDelayAfterMin?: number;
  trafficWindowLabel?: string | null;
  trafficRegime?: TrafficRegime;
  totalDetourMin: number;
  detourMaxMin: number;
  detourSummaryLabel: string;
  suggestedCategory: RideCategory;
  suggestedTopic: string | null;
  messengerText: string;
  score: number;
  scoreBreakdown: {
    examBoost: number;
    favoriteOrOwnBoost: number;
    proximityBoost: number;
    weeklyDeficitBoost: number;
    nightDarknessBoost: number;
    penalties: number;
  };
  matchReasons: string[];
  isIntensiveActive?: boolean;
  intensivePeriodTitle?: string | null;
  intensiveUnitsPerWeek?: number | null;
}

export interface GapFillerSlotContextDto {
  cancelledRideId: string | null;
  cancelledStudentId: string | null;
  cancelledStudentName: string | null;
  instructorId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  vehicleId: string | null;
  secondaryVehicleId: string | null;
  vehicleCode: string | null;
  vehicleLabel: string | null;
  transmission: RideTransmissionType | null;
  allowVehicleSwitch: boolean;
  maxDetourMinutes: number;
  includeWithoutAvailability: boolean;
  isDarknessSlot: boolean;
  darknessWindowLabel: string | null;
  slotAlreadyOccupied: boolean;
  anchorBefore: GapFillerAnchorLocation;
  anchorAfter: GapFillerAnchorLocation;
  availableMinutesBefore: number | null;
  availableMinutesAfter: number | null;
  prevLessonEndTime: string | null;
  nextLessonStartTime: string | null;
}

export interface GapFillerSearchResponseDto {
  slot: GapFillerSlotContextDto;
  candidates: GapFillerCandidateDto[];
  fartherCandidates: GapFillerCandidateDto[];
  excludedCountByReason: {
    excludedStudent: number;
    inactiveOrCompleted: number;
    optedOut: number;
    studentBusyConflict: number;
    availabilityOrExclusion: number;
    vehicleOrB197Incompatible: number;
    bufferOrSlotOverflow: number;
    detourTooFar: number;
  };
  fahrlgStatus?: {
    currentPracticalMinutes: number;
    projectedPracticalMinutes: number;
    maxDailyPracticalMinutes: number;
    remainingMinutesBeforeSlot: number;
    exceedsDailyLimit: boolean;
    exceededByMinutes: number;
    breakViolationAfterSlot: boolean;
    breakWarning: string | null;
    enforcementMode: FahrlgEnforcementMode;
    label: string;
  };
  timeBlockConflict?: {
    blockId: string;
    title: string;
    blockCategory: ScheduleTimeBlockCategory;
    startTime: string;
    endTime: string;
    effectiveStartTime: string;
    effectiveEndTime: string;
  } | null;
  computedInMs: number;
}

export interface ShortNoticeOfferStatusDto {
  valid: boolean;
  alreadyTaken: boolean;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  instructorName: string | null;
  studentFirstName: string | null;
  pickupAddress: string | null;
  message: string;
}

export interface ShortNoticeOfferClaimResponseDto {
  ok: boolean;
  alreadyTaken: boolean;
  lessonId?: string | null;
  message: string;
}

// --- System-Prompt-Verwaltung & Versionierung ---
export type SystemPromptKey = 'ride_planner_system';

export interface SystemPromptPlaceholderMeta {
  token: string;
  key: string;
  description: string;
}

export interface SystemPromptValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  requiredPlaceholders: string[];
  foundPlaceholders: string[];
  missingPlaceholders: string[];
  corruptedPlaceholders: string[];
  missingJsonContractFields: string[];
  section1Changed: boolean;
  section4Changed: boolean;
  charCount: number;
  maxLength: number;
}

export interface SystemPromptDiffStatsDto {
  addedLines: number;
  removedLines: number;
  unchangedLines: number;
  hasChanges: boolean;
}

export interface SystemPromptVersionDto {
  id: string;
  promptKey: string;
  versionNumber: number;
  promptText: string;
  changeInstruction: string;
  createdByUserId: string | null;
  createdByName: string | null;
  isActive: boolean;
  isFactoryDefault: boolean;
  charCount: number;
  createdAt: string;
}

export interface SystemPromptSnapshotMeta {
  available: boolean;
  source: 'last_planning_run' | 'diagnostic_report' | 'builtin_demo';
  capturedAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  studentCount: number;
  vehicleCount: number;
  branchCount: number;
  truncated: boolean;
}

export interface SystemPromptOverviewDto {
  promptKey: SystemPromptKey;
  activeVersion: SystemPromptVersionDto;
  versions: SystemPromptVersionDto[];
  totalVersionsCount: number;
  limit: number;
  offset: number;
  search: string;
  usingFallbackDefault: boolean;
  metaPromptModel: string;
  effectiveMetaPromptModel: string;
  hasApiKey: boolean;
  factoryDefaultPrompt: string;
  maxLength: number;
  requiredPlaceholders: SystemPromptPlaceholderMeta[];
  latestSnapshot: SystemPromptSnapshotMeta;
}

export interface SystemPromptProposeEditResponseDto {
  basePromptText: string;
  draftPromptText: string;
  changeInstruction: string;
  model: string;
  durationMs: number;
  validation: SystemPromptValidationResult;
  diffStats: SystemPromptDiffStatsDto;
  promptTokens?: number;
  completionTokens?: number;
  costUsd?: number | null;
}

export interface SystemPromptRepairDraftResponseDto {
  repairedPromptText: string;
  repairMethod: 'deterministic' | 'ai' | 'ai_plus_fallback' | 'deterministic_fallback';
  validation: SystemPromptValidationResult;
  diffStats: SystemPromptDiffStatsDto;
}

export interface SystemPromptSandboxRidePreview {
  studentId: string;
  date: string;
  startTime: string;
  endTime: string;
  vehicleId: string;
  secondaryVehicleId: string | null;
  category: string;
  unitsCount: number;
  isCombinedBlock: boolean;
  estimatedEmptyDriveMin: number | null;
  routeChainReason: string;
}

export interface SystemPromptSandboxUnscheduledPreview {
  studentId: string;
  category: string | null;
  missingLessons: number;
  reason: string;
}

export interface SystemPromptSandboxResultDto {
  ok: boolean;
  model: string;
  durationMs: number;
  snapshotSource: SystemPromptSnapshotMeta['source'];
  snapshotMeta: SystemPromptSnapshotMeta;
  jsonValid: boolean;
  schemaValid: boolean;
  schemaErrors: string[];
  ridesCount: number;
  unscheduledCount: number;
  estimatedTotalEmptyDriveMin: number;
  vehicleSwitchesCount: number;
  combinedBlocksCount: number;
  vehicleBlocksNote: string;
  notes: string;
  ridesPreview: SystemPromptSandboxRidePreview[];
  unscheduledPreview: SystemPromptSandboxUnscheduledPreview[];
  rawResponsePreview: string;
  promptTokens?: number;
  completionTokens?: number;
  reasoningTokens?: number;
  costUsd?: number | null;
}

export interface SystemPromptExportBundleDto {
  schemaVersion: 1;
  exportedAt: string;
  promptKey: SystemPromptKey;
  activeVersionNumber: number;
  versions: Array<{
    versionNumber: number;
    changeInstruction: string;
    promptText: string;
    isActive: boolean;
    createdAt: string;
  }>;
}

export interface SystemPromptImportResultDto {
  importedVersions: SystemPromptVersionDto[];
  activatedVersion: SystemPromptVersionDto;
}

export interface PushSubscriptionDto {
  id: string;
  endpoint: string;
  deviceLabel: string;
  isActive: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface PushOverviewDto {
  configured: boolean;
  publicKey: string | null;
  pushOnStudentCancel: boolean;
  subscriptions: PushSubscriptionDto[];
}

export interface PushTestResultDto {
  ok: boolean;
  sentCount: number;
  expiredCleanedCount: number;
  failedCount: number;
  subscriptions: PushSubscriptionDto[];
  message: string;
}

export interface IntensiveWeekdayWindow {
  startTime: string;
  endTime: string;
}

export type IntensiveDropoffLocationType = 'same_as_pickup' | 'student_location' | 'flexible';

export interface StudentIntensivePeriodDto {
  id: string;
  studentId: string;
  schoolId: string;
  title: string;
  startDate: string;
  endDate: string;
  dailyStartTime: string;
  dailyEndTime: string;
  activeWeekdays: number[];
  weekdaySchedules: Partial<Record<string, IntensiveWeekdayWindow>> | null;
  intensiveUnitsPerWeek: number;
  intensiveMaxBlockUnits: 1 | 2 | 3 | 4;
  focusGoal: string | null;
  defaultPickupLocationId: string | null;
  defaultDropoffLocationType: IntensiveDropoffLocationType;
  defaultDropoffLocationId: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface WeeklyAvailabilityReminderSettingsDto {
  scope: 'school' | 'instructor';
  enabled: boolean;
  weekday: number;
  time: string;
  horizonDays: number;
  minSlots: number;
  nextTargetWeekKey: string;
  nextTargetRangeStart: string;
  nextTargetRangeEnd: string;
  canEditSchoolDefaults: boolean;
}

export interface StudentAvailabilityCoverageItemDto {
  studentId: string;
  fullName: string;
  email: string | null;
  accountStatus: AccountStatus;
  availabilityReminderOptIn: boolean;
  lastAvailabilityReminderWeek: string | null;
  alreadyRemindedThisWeek: boolean;
  matchingSlotCount: number;
  bookedUnits: number;
  targetUnits: number;
  canSendManualReminder: boolean;
  skipReason: string | null;
}

export interface AvailabilityReminderCoverageResponseDto {
  rangeStart: string;
  rangeEnd: string;
  weekKey: string;
  totalSelected: number;
  coveredCount: number;
  missingCount: number;
  remindableCount: number;
  alreadyRemindedCount: number;
  noPortalOrNoEmailCount: number;
  optedOutCount: number;
  missingStudents: StudentAvailabilityCoverageItemDto[];
}

// --- Wirtschaftlichkeits-, Leerfahrten- & Auslastungs-Report ---
export interface EfficiencyReportCategoryMetricDto {
  ridesCount: number;
  durationMin: number;
  units: number;
  completedMin: number;
  plannedMin: number;
}

export interface EfficiencyReportCategoryBreakdownDto {
  regular: EfficiencyReportCategoryMetricDto;
  overland: EfficiencyReportCategoryMetricDto;
  highway: EfficiencyReportCategoryMetricDto;
  night: EfficiencyReportCategoryMetricDto;
  specialClass: EfficiencyReportCategoryMetricDto;
  practicalExam: EfficiencyReportCategoryMetricDto;
}

export interface EfficiencyReportCancellationsDto {
  totalCancelledCount: number;
  cancelledByStudentCount: number;
  cancelledFreeCount: number;
  cancelledBillableCount: number;
  noShowCount: number;
  totalCancelledMin: number;
  totalCancelledUnits: number;
  billableCancelledUnits: number;
  rescuedRidesCount: number;
  rescuedMin: number;
  rescuedUnits: number;
  rescueRatePercent: number | null;
}

export interface EfficiencyReportRoiDto {
  avgUnitRevenueEur: number;
  estimatedProductiveRevenueEur: number;
  estimatedCompletedRevenueEur: number;
  estimatedPlannedRevenueEur: number;
  estimatedRescuedRevenueEur: number;
  estimatedDeadheadCostEquivalentEur: number;
  estimatedSavedDeadheadEur: number;
}

export interface EfficiencyReportSummaryDto {
  totalProductiveRides: number;
  completedRides: number;
  plannedRides: number;
  hasMixedActualAndPlanned: boolean;
  productiveMin: number;
  productiveUnits: number;
  completedMin: number;
  completedUnits: number;
  plannedMin: number;
  plannedUnits: number;
  deadheadMin: number;
  deadheadKm: number;
  completedDeadheadMin: number;
  plannedDeadheadMin: number;
  totalRoadMin: number;
  efficiencyPercent: number | null;
  deadheadSharePercent: number | null;
  fleetUtilizationPercent: number | null;
  totalBlockedMin: number;
  workshopBlockedMin: number;
  chargingBlockedMin: number;
  categoryBreakdown: EfficiencyReportCategoryBreakdownDto;
  cancellations: EfficiencyReportCancellationsDto;
  roi: EfficiencyReportRoiDto | null;
}

export interface EfficiencyReportTrendsDto {
  previousStartDate: string;
  previousEndDate: string;
  previousProductiveMin: number;
  previousProductiveUnits: number;
  previousDeadheadMin: number;
  previousDeadheadKm: number;
  previousEfficiencyPercent: number | null;
  previousDeadheadSharePercent: number | null;
  previousFleetUtilizationPercent: number | null;
  previousCancelledCount: number;
  previousRescuedRidesCount: number;
  productiveMinDeltaPct: number | null;
  deadheadMinDeltaPct: number | null;
  efficiencyDeltaPp: number | null;
  deadheadShareDeltaPp: number | null;
  fleetUtilizationDeltaPp: number | null;
  cancelledRidesDelta: number;
  rescuedRidesDelta: number;
}

export interface EfficiencyReportTimelineBucketDto {
  bucketKey: string;
  label: string;
  startDate: string;
  endDate: string;
  productiveMin: number;
  completedMin: number;
  plannedMin: number;
  deadheadMin: number;
  efficiencyPercent: number | null;
  cancelledCount: number;
  rescuedCount: number;
}

export interface EfficiencyReportInstructorRowDto {
  instructorId: string;
  instructorName: string;
  isActive: boolean;
  ridesCount: number;
  completedRides: number;
  plannedRides: number;
  productiveMin: number;
  productiveUnits: number;
  completedMin: number;
  plannedMin: number;
  deadheadMin: number;
  deadheadKm: number;
  efficiencyPercent: number | null;
  deadheadSharePercent: number | null;
  cancelledCount: number;
  rescuedCount: number;
  rescuedUnits: number;
  estimatedRevenueEur: number | null;
  estimatedRescuedRevenueEur: number | null;
}

export interface EfficiencyReportVehicleRowDto {
  vehicleId: string;
  code: string;
  label: string;
  vehicleType: VehicleType;
  transmission: TransmissionType;
  isElectric: boolean;
  isActive: boolean;
  ridesCount: number;
  productiveMin: number;
  productiveUnits: number;
  deadheadMin: number;
  deadheadKm: number;
  workshopBlockedMin: number;
  chargingBlockedMin: number;
  totalBlockedMin: number;
  availableCapacityMin: number;
  utilizationPercent: number;
  effectiveUtilizationPercent: number;
}

export interface EfficiencyReportCapacityForecastDto {
  horizonDays: number;
  horizonStart: string;
  horizonEnd: string;
  activeStudentsCount: number;
  totalOpenOverlandUnits: number;
  totalOpenHighwayUnits: number;
  totalOpenNightUnits: number;
  totalOpenSpecialClassUnits: number;
  totalOpenSpecialUnits: number;
  unscheduledSpecialUnits: number;
  b197StudentsNeedingManualCount: number;
  totalOpenB197ManualUnits: number;
  unscheduledB197ManualUnits: number;
  urgentExamStudentsCount: number;
  urgentOpenSpecialUnits: number;
  urgentOpenB197ManualUnits: number;
}

export interface EfficiencyReportResponseDto {
  schoolId: string;
  schoolName: string;
  generatedAt: string;
  filters: {
    startDate: string;
    endDate: string;
    daysCount: number;
    instructorId: string | null;
    vehicleId: string | null;
    branchId: string | null;
    licenseClass?: LicenseClass | null;
  };
  roleScope: {
    role: UserRole;
    canViewAllInstructors: boolean;
    canEditRevenueRate: boolean;
    restrictedToInstructorId: string | null;
  };
  avgUnitRevenueEur: number | null;
  summary: EfficiencyReportSummaryDto;
  trends: EfficiencyReportTrendsDto;
  timelineGranularity: 'day' | 'week';
  timeline: EfficiencyReportTimelineBucketDto[];
  instructors: EfficiencyReportInstructorRowDto[];
  vehicles: EfficiencyReportVehicleRowDto[];
  capacityForecast8Weeks: EfficiencyReportCapacityForecastDto;
  financialControlling?: FinancialControllingReportDto | null;
}

export interface StudentTrainingProofRideDto {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  unitsCount: number;
  category: RideCategory;
  transmission: RideTransmissionType;
  transmissionUsed?: RideTransmissionType | null;
  manualMinutes?: number | null;
  isB197TestDrive?: boolean;
  b197TestDriveDurationMin?: number | null;
  b197TestDriveUrbanRuralConfirmed?: boolean;
  b197TestDrivePassed?: boolean;
  vehicleCode: string;
  vehicleLabel: string;
  secondaryVehicleCode: string | null;
  instructorName: string;
  lessonTopic: string | null;
  lessonTopicI18nKey?: string | null;
  signatureStatus: SignatureStatus;
  signedAt: string | null;
  studentSignatureData: string | null;
}

export interface StudentTrainingProofCategorySummaryDto {
  ridesCount: number;
  completedUnits: number;
  requiredUnits: number | null;
  openUnits: number | null;
}

export type B197ExamGuardMode = 'warn_only' | 'warn_confirm' | 'strict_block';

export interface B197ProgressSummaryDto {
  applicable: boolean;
  requiredMinutes: number;
  requiredUnits: number;
  completedManualMinutes: number;
  completedManualUnits: number;
  signedManualMinutes: number;
  signedManualUnits: number;
  missingManualMinutes: number;
  missingManualUnits: number;
  manualRequirementFulfilled: boolean;
  testDriveStatus: 'open' | 'passed';
  testDrivePassedAt: string | null;
  testDriveRideId: string | null;
  testDriveDurationMin: number | null;
  testDriveUrbanRuralConfirmed: boolean;
  testDriveInstructorName: string | null;
  testDriveVehicleCode: string | null;
  testDriveSigned: boolean;
  certificateStatus: 'not_ready' | 'ready_to_print' | 'issued';
  certificateIssuedAt: string | null;
  certificateNumber: string | null;
  readyForPracticalExam: boolean;
}

export interface StudentTrainingProofB197Dto {
  applicable: boolean;
  requiredUnits: number;
  requiredMinutes?: number;
  completedManualUnits: number;
  completedManualMinutes?: number;
  signedManualUnits: number;
  signedManualMinutes?: number;
  openManualUnits: number;
  missingManualMinutes?: number;
  fulfilled: boolean;
  testDriveStatus?: 'open' | 'passed';
  testDrivePassedAt?: string | null;
  testDriveRideId?: string | null;
  testDriveDurationMin?: number | null;
  testDriveUrbanRuralConfirmed?: boolean;
  testDriveInstructorName?: string | null;
  testDriveVehicleCode?: string | null;
  testDriveSigned?: boolean;
  certificateStatus?: 'not_ready' | 'ready_to_print' | 'issued';
  certificateIssuedAt?: string | null;
  certificateNumber?: string | null;
  readyForPracticalExam?: boolean;
}

export interface StudentTrainingProofDto {
  school: {
    id: string;
    name: string;
    address: string;
  };
  student: {
    id: string;
    fullName: string;
    shortCode: string | null;
    birthDate?: string | null;
    licenseClass: LicenseClass;
    primaryInstructorName: string | null;
    defaultBranchName: string | null;
    preferredLanguage?: SupportedLanguage;
  };
  filters: {
    startDate: string | null;
    endDate: string | null;
    onlySpecialRides: boolean;
  };
  generatedAt: string;
  summary: {
    totalRides: number;
    totalUnits: number;
    totalMinutes: number;
    signedRidesCount: number;
    unsignedRidesCount: number;
    categories: {
      regular: StudentTrainingProofCategorySummaryDto;
      overland: StudentTrainingProofCategorySummaryDto;
      highway: StudentTrainingProofCategorySummaryDto;
      night: StudentTrainingProofCategorySummaryDto;
      specialClass: StudentTrainingProofCategorySummaryDto;
      practicalExam: StudentTrainingProofCategorySummaryDto;
    };
  };
  b197ManualProof: StudentTrainingProofB197Dto;
  rides: StudentTrainingProofRideDto[];
}

export type ScheduleTimeBlockCategory =
  | 'theory_class'
  | 'team_meeting'
  | 'admin_office'
  | 'absence_sick'
  | 'other';

export interface ScheduleTimeBlockDto {
  id: string;
  schoolId: string;
  instructorId: string | null;
  instructorName?: string | null;
  branchId: string | null;
  branchName?: string | null;
  branchAddress?: string | null;
  branchLat?: number | null;
  branchLng?: number | null;
  blockCategory: ScheduleTimeBlockCategory;
  title: string;
  blockDate: string;
  startTime: string;
  endTime: string;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  effectiveStartTime: string;
  effectiveEndTime: string;
  durationMin: number;
  createdByUserId?: string | null;
  createdByName?: string | null;
  createdAt: string;
}

export interface ScheduleTimeBlockConflictRideDto {
  rideId: string;
  date: string;
  startTime: string;
  endTime: string;
  studentId: string;
  studentName: string;
  instructorId: string;
  instructorName: string;
  vehicleCode: string;
  category: RideCategory;
  status: LessonStatus;
  overlapType: 'core' | 'buffer';
}

export interface CreateScheduleTimeBlockPayload {
  instructorId?: string | null;
  branchId?: string | null;
  blockCategory: ScheduleTimeBlockCategory;
  title: string;
  blockDate: string;
  startTime: string;
  endTime: string;
  bufferBeforeMin?: number;
  bufferAfterMin?: number;
}

export type UpdateScheduleTimeBlockPayload = Partial<CreateScheduleTimeBlockPayload>;

export interface ScheduleTimeBlockMutationResponseDto {
  block: ScheduleTimeBlockDto;
  blocks: ScheduleTimeBlockDto[];
  conflictingRides: ScheduleTimeBlockConflictRideDto[];
}

export interface CopyPrevWeekTimeBlocksPayload {
  targetRangeStart: string;
  targetRangeEnd: string;
  instructorId?: string | null;
  includeSchoolWide?: boolean;
  mode?: 'preview' | 'apply';
  sourceBlockIds?: string[];
}

export interface CopyPrevWeekTimeBlocksDraftDto {
  sourceBlockId: string;
  sourceDate: string;
  targetDate: string;
  instructorId: string | null;
  instructorName: string | null;
  branchId: string | null;
  branchName: string | null;
  blockCategory: ScheduleTimeBlockCategory;
  title: string;
  startTime: string;
  endTime: string;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  effectiveStartTime: string;
  effectiveEndTime: string;
  duplicateInTargetRange: boolean;
}

export interface CopyPrevWeekTimeBlocksResponseDto {
  sourceRangeStart: string;
  sourceRangeEnd: string;
  targetRangeStart: string;
  targetRangeEnd: string;
  draftBlocks: CopyPrevWeekTimeBlocksDraftDto[];
  createdBlocks: ScheduleTimeBlockDto[];
  blocks?: ScheduleTimeBlockDto[];
  skippedDuplicates: number;
  conflictingRides: ScheduleTimeBlockConflictRideDto[];
}

export type AiPlanningBatchStatus = 'active' | 'partially_reverted' | 'reverted';

export interface AiPlanningBatchDto {
  id: string;
  schoolId: string;
  targetInstructorId: string;
  targetInstructorName: string | null;
  createdByUserId: string | null;
  createdByName: string | null;
  periodStart: string;
  periodEnd: string;
  generatedRidesCount: number;
  revertedRidesCount: number;
  remainingRidesCount: number;
  removableDefaultCount: number;
  protectedCount: number;
  promptVersionNumber: number | null;
  usedModel: string | null;
  status: AiPlanningBatchStatus;
  revertedAt: string | null;
  revertedByUserId: string | null;
  revertedByName: string | null;
  createdAt: string;
}

export type AiPlanRollbackRideBucket =
  | 'removable'
  | 'modified_or_locked'
  | 'hard_protected';

export interface AiPlanRollbackRideItemDto {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  studentId: string;
  studentName: string;
  vehicleCode: string;
  category: RideCategory;
  status: LessonStatus;
  wasManuallyModified: boolean;
  signatureStatus: SignatureStatus;
  bucket: AiPlanRollbackRideBucket;
  protectionReasons: string[];
  pendingNotificationsCount: number;
  alreadyNotified: boolean;
}

export interface AiPlanRollbackPreviewDto {
  batch: AiPlanningBatchDto;
  todayIso: string;
  counts: {
    totalRemaining: number;
    removableDefaultCount: number;
    softProtectedCount: number;
    hardProtectedCount: number;
    totalProtectedDefaultCount: number;
    pendingNotificationsDefaultCount: number;
    pendingNotificationsWithOverrideCount: number;
    alreadyNotifiedDefaultCount: number;
    alreadyNotifiedWithOverrideCount: number;
  };
  removableDefaultRides: AiPlanRollbackRideItemDto[];
  softProtectedRides: AiPlanRollbackRideItemDto[];
  hardProtectedRides: AiPlanRollbackRideItemDto[];
}

export interface AiPlanRollbackPayload {
  includeModifiedAndLocked?: boolean;
  sendCancellationEmails?: boolean;
}

export interface AiPlanRollbackResponseDto {
  ok: true;
  batch: AiPlanningBatchDto;
  batches: AiPlanningBatchDto[];
  removedCount: number;
  keptCount: number;
  cancelledPendingNotifications: number;
  cancellationEmailsQueued: number;
  lessons: PlannedRideDto[];
  schoolLessons?: PlannedRideDto[];
  students?: StudentDto[];
}

export type VehicleAvailabilityMode = 'unrestricted' | 'scheduled_windows';

export type VehicleAvailabilityRuleKind =
  | 'recurring_pattern'
  | 'date_override_allow'
  | 'date_override_deny';

export interface VehicleAvailabilityRuleDto {
  id: string;
  schoolId: string;
  vehicleId: string;
  vehicleCode?: string;
  vehicleLabel?: string;
  vehicleType?: VehicleType;
  vehicleColor?: string;
  instructorId: string | null;
  instructorName?: string | null;
  ruleKind: VehicleAvailabilityRuleKind;
  recurrenceIntervalWeeks: number;
  anchorDate: string | null;
  weekdays: number[];
  specificDate: string | null;
  startTime: string;
  endTime: string;
  handoverBranchId: string | null;
  handoverBranchName?: string | null;
  handoverSpecialLocationId: string | null;
  handoverSpecialLocationName?: string | null;
  handoverLocationLabel: string | null;
  notes: string | null;
  createdByUserId: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VehicleAvailabilityConflictRideDto {
  rideId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  status: LessonStatus;
  category: RideCategory;
  instructorId: string;
  instructorName: string;
  studentId: string;
  studentName: string;
  licenseClass: LicenseClass;
  vehicleId: string | null;
  secondaryVehicleId: string | null;
  conflictReason: 'unassigned_window' | 'explicit_deny' | 'assigned_to_colleague';
}

export interface CreateVehicleAvailabilityRulePayload {
  vehicleId: string;
  instructorId?: string | null;
  ruleKind: VehicleAvailabilityRuleKind;
  recurrenceIntervalWeeks?: number;
  anchorDate?: string | null;
  weekdays?: number[];
  specificDate?: string | null;
  startTime: string;
  endTime: string;
  handoverBranchId?: string | null;
  handoverSpecialLocationId?: string | null;
  handoverLocationLabel?: string | null;
  notes?: string | null;
  swapWithInstructorId?: string | null;
}

export type UpdateVehicleAvailabilityRulePayload = Partial<
  Omit<CreateVehicleAvailabilityRulePayload, 'vehicleId' | 'swapWithInstructorId'>
>;

export interface AlternatingVehicleWizardPayload {
  vehicleId: string;
  instructorAId: string;
  instructorBId: string;
  anchorDate: string;
  weekdays?: number[];
  startTime?: string;
  endTime?: string;
  intervalWeeks?: number;
  handoverBranchId?: string | null;
  handoverSpecialLocationId?: string | null;
  handoverLocationLabel?: string | null;
  notes?: string | null;
  replaceExistingRecurring?: boolean;
}

export type IcalPrivacyMode = 'full' | 'anonymized';
export type IcalFeedScope = 'own' | 'school' | 'instructor' | 'branch';

export interface CalendarFeedSettingsDto {
  enabled: boolean;
  httpsUrl: string | null;
  webcalUrl: string | null;
  privacyMode: IcalPrivacyMode;
  scope: IcalFeedScope;
  filterInstructorId: string | null;
  filterBranchId: string | null;
  lastAccessedAt: string | null;
  role: UserRole;
  canConfigurePrivacyMode: boolean;
  canConfigureOfficeScope: boolean;
  availableInstructors: Array<{ id: string; fullName: string }>;
  availableBranches: Array<{ id: string; name: string }>;
  windowDaysPast: number;
  windowDaysFuture: number;
  cancelledGraceHours: number;
  archivedStudentWarning: boolean;
}

export interface UpdateCalendarFeedSettingsPayload {
  enabled?: boolean;
  privacyMode?: IcalPrivacyMode;
  scope?: IcalFeedScope;
  filterInstructorId?: string | null;
  filterBranchId?: string | null;
}

export interface StudentRideBuddyDto {
  id: string;
  schoolId: string;
  studentAId: string;
  studentAName: string;
  studentAFirstName: string;
  studentAAllowRideBuddy: boolean;
  studentBId: string;
  studentBName: string;
  studentBFirstName: string;
  studentBAllowRideBuddy: boolean;
  effectiveActive: boolean;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
}

export interface PublishRidesPayload {
  rideIds?: string[];
  planBatchId?: string;
  periodStart?: string;
  periodEnd?: string;
  instructorId?: string;
  sendNotifications?: boolean;
}

export interface PublishRidesResponseDto {
  publishedCount: number;
  publishedRideIds: string[];
  bundledEmailsQueued: number;
  singleEmailsQueued: number;
  notificationsQueued: number;
  lessons: PlannedRideDto[];
  schoolLessons?: PlannedRideDto[];
}

export interface UpdateStudentMilestonesPayload {
  theoryExamPassed?: boolean;
  theoryExamPassedDate?: string | null;
  basicTrainingCompleted?: boolean;
  examReadinessApproved?: boolean;
  estimatedRemainingRegularUnits?: number;
  allowRideBuddy?: boolean;
}

export interface AbsenceCandidateVehicleDto {
  vehicleId: string;
  vehicleCode: string;
  vehicleLabel: string;
  vehicleType: VehicleType;
  transmission: TransmissionType;
  isOriginalRideVehicle: boolean;
  isInstructorDefaultVehicle: boolean;
  secondaryVehicleId: string | null;
  secondaryVehicleCode: string | null;
  secondaryVehicleLabel: string | null;
}

export interface AbsenceCandidateInstructorDto {
  instructorId: string;
  instructorName: string;
  role: 'school_admin' | 'instructor';
  eligible: boolean;
  ineligibleReasons: string[];
  timeAvailable: boolean;
  licenseClassCompatible: boolean;
  teachingLicenseClasses: LicenseClass[] | null;
  vehicleCompatible: boolean;
  fahrlgOk: boolean;
  dailyMinutesBefore: number;
  dailyMinutesAfter: number;
  maxDailyPracticalMinutes: number;
  fahrlgLimitExceeded: boolean;
  fahrlgBreakViolation: boolean;
  fahrlgWarnings: string[];
  isPrimaryOrFavorite: boolean;
  compatibleVehicles: AbsenceCandidateVehicleDto[];
  recommendedVehicleId: string | null;
  recommendedSecondaryVehicleId: string | null;
}

export interface AbsenceAffectedRidePreviewDto {
  rideId: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category: RideCategory;
  status: LessonStatus;
  isPublished: boolean;
  studentId: string;
  studentName: string;
  licenseClass: LicenseClass;
  vehicleId: string | null;
  secondaryVehicleId: string | null;
  vehicleCode: string;
  vehicleLabel: string;
  transmission: RideTransmissionType;
  pickupLabel: string;
  pickupAddress: string;
  dropoffLabel: string;
  dropoffAddress: string;
  candidates: AbsenceCandidateInstructorDto[];
  recommendedSubstituteId: string | null;
  recommendedVehicleId: string | null;
  recommendedSecondaryVehicleId: string | null;
}

export interface InstructorAbsencePreviewPayload {
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  startDatetime?: string;
  endDatetime?: string;
}

export interface InstructorAbsencePreviewResponseDto {
  absentInstructorId: string;
  absentInstructorName: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  affectedRides: AbsenceAffectedRidePreviewDto[];
  summary: {
    totalAffectedCount: number;
    reassignableCount: number;
    withoutCandidateCount: number;
  };
}

export interface AbsenceApplyDecisionItem {
  rideId: string;
  action: 'reassign' | 'cancel_by_school' | 'keep';
  substituteInstructorId?: string | null;
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
}

export interface InstructorAbsenceApplyPayload {
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  startDatetime?: string;
  endDatetime?: string;
  studentNote?: string | null;
  blockTitle?: string | null;
  createAbsenceBlock?: boolean;
  notifyStudents?: boolean;
  confirmFahrlgOverride?: boolean;
  decisions: AbsenceApplyDecisionItem[];
}

export interface InstructorAbsenceApplyResponseDto {
  ok: true;
  reassignedCount: number;
  cancelledCount: number;
  keptCount: number;
  createdAbsenceBlocksCount: number;
  notificationsQueued: number;
  warnings: string[];
  lessons: PlannedRideDto[];
  schoolLessons: PlannedRideDto[];
  scheduleTimeBlocks: ScheduleTimeBlockDto[];
}

export interface RideSeriesOccurrenceOverride {
  originalDate: string;
  date: string;
  startTime: string;
  endTime: string;
}

export interface RideSeriesDto {
  id: string;
  schoolId: string;
  instructorId: string;
  studentId: string;
  vehicleId: string | null;
  recurrenceIntervalWeeks: 1 | 2;
  weekday: number;
  weekdays?: number[] | null;
  occurrencesCount?: number | null;
  untilDate?: string | null;
  startTime: string;
  durationMin: number;
  createdByUserId: string | null;
  createdAt: string;
}

export interface RideSeriesPayload {
  studentId: string;
  branchId?: string | null;
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
  transmission?: RideTransmissionType;
  category: RideCategory;
  startDate: string;
  startTime: string;
  endTime: string;
  recurrenceIntervalWeeks: 1 | 2;
  weekdays?: number[];
  occurrencesCount?: number;
  untilDate?: string | null;
  selectedDates?: string[];
  occurrenceOverrides?: RideSeriesOccurrenceOverride[];
  pickupType: LessonLocationType;
  pickupLabel?: string;
  pickupAddress?: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffType: LessonLocationType;
  dropoffLabel?: string;
  dropoffAddress?: string;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
  lessonTopic?: string | null;
  internalNotes?: string | null;
  aiNote?: string | null;
  isLocked?: boolean;
  status?: LessonStatus;
  isPublished?: boolean;
  sendCreationEmail?: boolean;
  confirmFahrlgOverride?: boolean;
}

export interface RideSeriesPreviewOccurrenceDto {
  date: string;
  originalDate?: string;
  isAdjusted?: boolean;
  startTime: string;
  endTime: string;
  hasConflict: boolean;
  conflicts: string[];
  warnings: string[];
  holidayName?: string | null;
  preferenceMatch?: 'preferred' | 'available' | 'blocked' | 'unspecified';
  fahrlgStatus?: FahrlgDailyStatusDto;
}

export interface RideSeriesPreviewResponseDto {
  recurrenceIntervalWeeks: 1 | 2;
  weekday: number;
  weekdays?: number[];
  startTime: string;
  endTime: string;
  durationMin: number;
  occurrences: RideSeriesPreviewOccurrenceDto[];
  conflictFreeCount: number;
  totalCount: number;
  summaryText: string;
}

export interface RideSeriesCreateResponseDto {
  series: RideSeriesDto;
  createdCount: number;
  createdRideIds: string[];
  notificationsQueued: number;
  warnings: string[];
  lessons: PlannedRideDto[];
  schoolLessons: PlannedRideDto[];
  students: StudentDto[];
}

export interface RideSeriesFutureUpdatePayload {
  anchorRideId: string;
  studentId: string;
  branchId?: string | null;
  vehicleId?: string | null;
  secondaryVehicleId?: string | null;
  transmission?: RideTransmissionType;
  category: RideCategory;
  date: string;
  startTime: string;
  endTime: string;
  pickupType: LessonLocationType;
  pickupLabel?: string;
  pickupAddress?: string;
  pickupLat?: number | null;
  pickupLng?: number | null;
  dropoffType: LessonLocationType;
  dropoffLabel?: string;
  dropoffAddress?: string;
  dropoffLat?: number | null;
  dropoffLng?: number | null;
  lessonTopic?: string | null;
  internalNotes?: string | null;
  aiNote?: string | null;
  status: LessonStatus;
  confirmFahrlgOverride?: boolean;
}

export interface RideSeriesFutureMutationResponseDto {
  seriesId: string;
  updatedCount?: number;
  cancelledCount?: number;
  deletedCount?: number;
  skippedSignedCount?: number;
  notificationsQueued: number;
  warnings: string[];
  lessons: PlannedRideDto[];
  schoolLessons: PlannedRideDto[];
  students: StudentDto[];
}

// --- Prüfungsreife-Checkliste / Kompetenz-Ampel ---
export type CompetencyStatus = 'red' | 'yellow' | 'green';

export interface CompetencyAreaConfigDto {
  key: string;
  label: string;
  description?: string;
}

export interface StudentCompetencyCheckDto {
  id?: string;
  schoolId: string;
  studentId: string;
  competencyKey: string;
  status: CompetencyStatus;
  updatedByInstructorId?: string | null;
  updatedAt?: string | null;
}

export interface StudentCompetencySummaryDto {
  greenCount: number;
  yellowCount: number;
  redCount: number;
  totalCount: number;
  allCompetenciesGreen: boolean;
  specialRidesComplete: boolean;
  b197ManualComplete: boolean;
  suggestExamReadinessApproval: boolean;
  missingRequirements: string[];
}

// --- Selbstständiger Schüler-Slot-Tausch (Opt-In) ---
export type SlotSwapOfferStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export interface AutoSlotSwapConfigDto {
  enabled: boolean;
  maxCandidates: number;
  cutoffMinutes: number;
  waiveFeeOnFill: boolean;
}

export interface SlotSwapOfferDto {
  id: string;
  schoolId: string;
  cancelledRideId: string;
  candidateStudentId: string;
  candidateStudentName?: string;
  offerToken?: string;
  status: SlotSwapOfferStatus;
  expiresAt: string;
  respondedAt: string | null;
  date?: string;
  startTime?: string;
  endTime?: string;
  durationMin?: number;
  instructorName?: string | null;
  pickupAddress?: string | null;
  vehicleLabel?: string | null;
  createdAt: string;
}

export interface SlotSwapPublicStatusDto {
  valid: boolean;
  offerStatus?: SlotSwapOfferStatus;
  alreadyTaken: boolean;
  expired: boolean;
  date?: string;
  startTime?: string;
  endTime?: string;
  durationMin?: number;
  instructorName?: string;
  schoolName?: string;
  studentFirstName?: string;
  pickupAddress?: string | null;
  vehicleLabel?: string | null;
  expiresAt?: string;
  message: string;
}

// --- Optionales Fahrlehrer-Wochenbriefing ---
export interface WeeklyBriefingSettingsDto {
  enabled: boolean;
  weekday: 1 | 7;
  time: string;
  lastSentWeek: string | null;
  nextTargetWeekKey: string;
  nextTargetRangeStart: string;
  nextTargetRangeEnd: string;
}

export interface WeeklyBriefingDayDto {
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

export interface WeeklyBriefingExamDto {
  id: string;
  examDate: string;
  startTime: string;
  endTime: string;
  locationLabel: string;
  studentNames: string[];
}

export interface WeeklyBriefingTimeBlockDto {
  id: string;
  blockDate: string;
  startTime: string;
  endTime: string;
  blockCategory: ScheduleTimeBlockCategory;
  categoryLabel: string;
  title: string;
}

export interface WeeklyBriefingSummaryDto {
  instructorId: string;
  instructorName: string;
  schoolName: string | null;
  weekKey: string;
  weekStart: string;
  weekEnd: string;
  publishedLessonsCount: number;
  publishedPracticalMinutes: number;
  unpublishedDraftCount: number;
  days: WeeklyBriefingDayDto[];
  exams: WeeklyBriefingExamDto[];
  timeBlocks: WeeklyBriefingTimeBlockDto[];
  highLoadDays: Array<{
    date: string;
    weekdayLabel: string;
    practicalMinutes: number;
    maxDailyPracticalMinutes: number;
    limitExceeded: boolean;
  }>;
  hasAnyManualWeekVehicle: boolean;
  mondayCalendarUrl: string;
  icalFeedEnabled: boolean;
}

export type VehicleLiveLocationStatus = 'in_ride' | 'parked' | 'blocked';

export interface VehicleLiveLocationDto {
  vehicleId: string;
  code: string;
  label: string;
  vehicleType: VehicleType;
  transmission: TransmissionType;
  color: string;
  requiresPairedVehicle: boolean;
  pairedVehicleCode: string | null;
  status: VehicleLiveLocationStatus;
  parkingReason?: 'depot' | 'between_rides' | 'shift_end' | 'handover' | 'blocker' | null;
  statusLabel: string;
  currentInstructorId: string | null;
  currentInstructorName: string | null;
  currentStudentName: string | null;
  currentRideId: string | null;
  currentRideStartTime: string | null;
  currentRideEndTime: string | null;
  isSecondaryRole: boolean;
  freeAt: string | null;
  locationLabel: string;
  locationAddress: string | null;
  lat: number | null;
  lng: number | null;
  navigationUrl: string | null;
  blockerType: VehicleBlockType | null;
  blockerNotes: string | null;
  nextRideStartTime: string | null;
  nextInstructorName: string | null;
  nextPickupLabel: string | null;
  endOfDayLocation: {
    label: string;
    address: string | null;
    lat: number | null;
    lng: number | null;
    expectedAt: string | null;
    instructorName: string | null;
    navigationUrl: string | null;
    locationType?: 'branch' | 'instructor_home';
  };
}

export interface VehicleLiveLocationsResponse {
  date: string;
  atTime: string;
  vehicles: VehicleLiveLocationDto[];
}

export interface FindBestSlotsRequest {
  studentId: string;
  dateFrom: string;
  dateTo: string;
  weekdays?: number[];
  durationMin: number;
  category?: PlannableRideCategory;
  instructorId?: string | null;
  pickupLocation?: {
    type?: PlannedRideDto['pickupType'] | 'special' | 'saved_location';
    label?: string;
    address?: string;
    lat?: number | null;
    lng?: number | null;
    branchId?: string | null;
    specialLocationId?: string | null;
    savedLocationId?: string | null;
  } | null;
  includeWithoutAvailability?: boolean;
  maxResults?: number;
}

export interface BestSlotCandidateDto {
  slotKey: string;
  instructorId: string;
  instructorName: string;
  date: string;
  weekdayLabel: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category: PlannableRideCategory;
  vehicleId: string;
  vehicleCode: string;
  vehicleLabel: string;
  secondaryVehicleId: string | null;
  secondaryVehicleCode: string | null;
  secondaryVehicleLabel: string | null;
  transmission: RideTransmissionType;
  pickupType: PlannedRideDto['pickupType'];
  pickupLabel: string;
  pickupAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  dropoffType: PlannedRideDto['dropoffType'];
  dropoffLabel: string;
  dropoffAddress: string;
  dropoffLat: number | null;
  dropoffLng: number | null;
  detourMinutes: number;
  detourKm: number;
  availabilityMatch: 'exact_slot' | 'flexible_without_slot';
  reason: string;
  fahrlgRemainingMinutesAfter: number;
  score: number;
}

export interface FindBestSlotsResponse {
  studentId: string;
  studentName: string;
  dateFrom: string;
  dateTo: string;
  durationMin: number;
  category: PlannableRideCategory;
  candidates: BestSlotCandidateDto[];
  excludedSummary: {
    daysChecked: number;
    instructorsChecked: number;
    noAvailabilityCount: number;
    timeBlockConflicts: number;
    vehicleUnavailableCount: number;
    pairedVehicleConflicts: number;
    darknessConflicts: number;
    fahrlgLimitConflicts: number;
  };
}

export type TrafficPresetKey = 'neutral' | 'rural' | 'mid_city' | 'metro' | 'custom';

export type TrafficRegime =
  | 'PEAK_SCHOOL'
  | 'PEAK_COMMUTE'
  | 'OFF_PEAK'
  | 'HOLIDAY_REDUCED'
  | 'WEEKEND'
  | 'NEUTRAL';

export type TrafficEstimateContextType =
  | 'transfer'
  | 'exam'
  | 'highway'
  | 'overland'
  | 'night';

export interface TrafficSegmentBreakdown {
  urbanSec: number;
  ruralSec: number;
  highwaySec: number;
  urbanPct: number;
  ruralPct: number;
  highwayPct: number;
}

export interface TrafficTimeWindowDto {
  id: string;
  label: string;
  weekdays: number[];
  startTime: string;
  endTime: string;
  urbanFactor: number;
  ruralFactor: number;
  highwayFactor: number;
  fixedBufferMin: number;
  isSchoolTraffic: boolean;
  applyDuringSchoolHolidays: boolean;
  holidayFallbackFactor: number | null;
  sortOrder: number;
}

export interface TrafficProfileDto {
  id: string;
  schoolId: string;
  branchId?: string | null;
  name: string;
  presetKey: TrafficPresetKey;
  isActive: boolean;
  federalState: string | null;
  handoverBufferMin: number;
  vehicleSwitchBufferMin: number;
  examSafetyFactor: number;
  examMinExtraMin: number;
  windows: TrafficTimeWindowDto[];
  updatedAt?: string;
}

export interface SchoolHolidayPeriodDto {
  federalState: string;
  year: number;
  name: string;
  startDate: string;
  endDate: string;
}

export interface TrafficEstimateResponseDto {
  distanceM: number;
  km: number;
  baseMin: number;
  driveWithTrafficMin: number;
  trafficDelayMin: number;
  fixedBufferMin: number;
  handoverBufferMin: number;
  vehicleSwitchBufferMin: number;
  examSafetyMin: number;
  bufferMin: number;
  realTotalMin: number;
  appliedWindowLabel: string;
  trafficRegime: TrafficRegime;
  segmentBreakdown: TrafficSegmentBreakdown;
  holidayStatus: {
    isPublicHoliday: boolean;
    isSchoolHoliday: boolean;
    label: string | null;
  };
  specialRideWarning: string | null;
  routingSource: 'osrm_cached' | 'osrm_live' | 'heuristic';
}

export interface TrafficCalibrationSuggestionDto {
  id: string;
  windowId: string | null;
  windowLabel: string;
  weekday: number;
  departureHour: number;
  dominantSegment: 'urban' | 'rural' | 'highway';
  sampleCount: number;
  avgExtraMin: number;
  currentFactor: number;
  suggestedFactor: number;
  reason: string;
}

export interface TrafficProfileBundleResponseDto {
  profile: TrafficProfileDto;
  branchProfiles?: TrafficProfileDto[];
  holidayPeriods: SchoolHolidayPeriodDto[];
  currentHolidayStatus: {
    date: string;
    isPublicHoliday: boolean;
    isSchoolHoliday: boolean;
    label: string | null;
  };
  calibrationSuggestions: TrafficCalibrationSuggestionDto[];
}

export interface CancellationPolicyDto {
  freeCancellationHours: number;
  weekendFreeCancellationHours: number | null;
  cancellationClassOverrides: Partial<Record<LicenseClass, number>>;
  billableOnLateCancel: boolean;
  autoTriggerStandbyRadar: boolean;
  standbyRadarTriggerHours: number;
  cancellationFeeNotice: string | null;
  allowStudentSlotRequests: boolean;
}

export type CancellationActor =
  | 'student'
  | 'instructor'
  | 'dispatcher'
  | 'school_admin'
  | 'system';

export interface StandbyRadarCandidateSummaryDto {
  studentId: string;
  studentName: string;
  licenseClass: LicenseClass;
  score: number;
  detourBeforeMin: number | null;
  detourAfterMin: number | null;
  totalDetourMin: number | null;
  trafficDelayMin?: number | null;
  examUrgency?: string | null;
  matchReasons: string[];
}

export type OpenBookingSlotStatus = 'open' | 'booked' | 'cancelled' | 'expired';

export interface OpenBookingSlotDto {
  id: string;
  schoolId: string;
  instructorId: string;
  instructorName?: string | null;
  branchId: string | null;
  branchName?: string | null;
  vehicleId: string | null;
  vehicleCode?: string | null;
  vehicleLabel?: string | null;
  vehicleTransmission?: RideTransmissionType | null;
  secondaryVehicleId: string | null;
  slotDate: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  category: RideCategory;
  allowedLicenseClasses: LicenseClass[] | null;
  pickupNote: string | null;
  status: OpenBookingSlotStatus;
  bookedByStudentId: string | null;
  bookedByStudentName?: string | null;
  bookedRideId: string | null;
  bookedAt: string | null;
  createdAt: string;
}

export type SlotRequestStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';

export interface SlotRequestFeasibilityDto {
  canFit: boolean;
  proposedStartTime: string | null;
  proposedEndTime: string | null;
  vehicleId: string | null;
  vehicleCode: string | null;
  travelBeforeMin: number | null;
  travelAfterMin: number | null;
  trafficDelayMin: number | null;
  trafficLabel: string | null;
  conflictSummary: string | null;
}

export interface SlotRequestDto {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  studentLicenseClass?: LicenseClass;
  instructorId: string | null;
  instructorName?: string | null;
  requestedDate: string;
  windowStart: string;
  windowEnd: string;
  preferredDurationMin: number;
  category: RideCategory;
  pickupType: 'home' | 'branch' | 'meeting_point' | 'custom';
  pickupLabel: string | null;
  pickupAddress: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  studentNote: string | null;
  status: SlotRequestStatus;
  decidedByUserId: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdRideId: string | null;
  createdAt: string;
  feasibility?: SlotRequestFeasibilityDto | null;
}

export type MessagingChannel = 'web_push' | 'whatsapp' | 'sms' | 'email';
export type ExternalMessagingChannel = 'whatsapp' | 'sms';
export type ExternalMessagingProvider =
  | 'meta_whatsapp_cloud'
  | 'seven_io'
  | 'twilio_eu'
  | 'sipgate';
export type MessagingProvider = ExternalMessagingProvider | 'smtp' | 'web_push';
export type MessagingOptInStatus =
  | 'none'
  | 'pending_confirmation'
  | 'confirmed'
  | 'opted_out';
export type NotificationLogStatus =
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'skipped_budget'
  | 'skipped_opt_out';
export type NotificationEventType =
  | 'ride_reminder_24h'
  | 'ride_reminder_2h'
  | 'short_notice_offer'
  | 'slot_swap_offer'
  | 'delay_notice'
  | 'opt_in_confirmation'
  | 'test_message';

export interface SchoolIntegrationConfigDto {
  apiVersion?: string;
  phoneNumberId?: string;
  wabaId?: string;
  senderId?: string;
  region?: string;
  templateReminder24h?: string;
  templateReminder2h?: string;
  templateShortNotice?: string;
  templateSlotSwap?: string;
  templateDelayNotice?: string;
  templateOptIn?: string;
}

export interface SchoolIntegrationSummaryDto {
  id?: string | null;
  schoolId: string;
  channel: ExternalMessagingChannel;
  provider: ExternalMessagingProvider;
  isEnabled: boolean;
  configured: boolean;
  credentialsMasked: Record<string, string>;
  config: SchoolIntegrationConfigDto;
  monthlyMessageLimit: number;
  monthlyCostLimitEur: number;
  estimatedCostPerMessageEur: number;
  monthMessagesSent: number;
  monthEstimatedCostEur: number;
  updatedAt: string | null;
}

export interface NotificationLogDto {
  id: string;
  schoolId: string;
  userId: string | null;
  userName?: string | null;
  lessonId: string | null;
  jobId: string | null;
  eventType: NotificationEventType;
  channel: MessagingChannel;
  provider: string;
  status: NotificationLogStatus;
  providerMessageId: string | null;
  recipientHash: string | null;
  language: SupportedLanguage;
  estimatedCostEur: number;
  errorMessage: string | null;
  metadata: Record<string, unknown>;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface StudentMessagingPreferencesDto {
  hasPhone: boolean;
  phoneMasked: string | null;
  whatsappOptInStatus: MessagingOptInStatus;
  whatsappOptInAt: string | null;
  whatsappOptOutAt: string | null;
  smsOptInStatus: MessagingOptInStatus;
  smsOptInAt: string | null;
  smsOptOutAt: string | null;
  notificationChannelCascade: MessagingChannel[];
  notificationCascadeFallbackMinutes: number;
  schoolWhatsappEnabled?: boolean;
  schoolSmsEnabled?: boolean;
}

export interface DelayNoticeResponseDto {
  ok: boolean;
  lessonId: string;
  delayMinutes: number;
  newExpectedStartTime: string;
  newExpectedEndTime: string;
  deliveredChannels: MessagingChannel[];
  skippedChannels: Array<{ channel: MessagingChannel; reason: string }>;
}

export interface BroadcastGapOffersResponseDto {
  ok: boolean;
  totalRequested: number;
  dispatchedCount: number;
  results: Array<{
    studentId: string;
    studentName: string;
    offerToken: string;
    deliveredChannels: MessagingChannel[];
    skippedChannels: Array<{ channel: MessagingChannel; reason: string }>;
  }>;
}

// --- LH-M06: Financial Controlling & Contribution Margin (DB I / DB II) ---

export type TariffLicenseClassKey = 'DEFAULT' | LicenseClass;

export interface SchoolTariffRateDto {
  licenseClass: TariffLicenseClassKey;
  regularUnitEur: number;
  specialOverlandUnitEur: number;
  specialHighwayUnitEur: number;
  specialNightUnitEur: number;
  specialClassUnitEur: number;
  practicalExamFeeEur: number;
  cancellationFeeUnitEur: number;
}

export interface VehicleCostProfileDto {
  vehicleId: string;
  vehicleCode?: string;
  vehicleLabel?: string;
  costPerKmEur: number;
  monthlyFixedCostEur: number;
  estimatedLessonKmPerUnit: number;
}

export interface InstructorCostProfileDto {
  instructorId: string;
  instructorName?: string;
  teachingHourlyCostEur: number;
  idleHourlyCostEur: number;
  monthlyFixedOverheadEur: number;
}

export interface SchoolFinancialSettingsDto {
  schoolId: string;
  defaultAvgUnitRevenueEur: number | null;
  tariffRates: SchoolTariffRateDto[];
  vehicleCostProfiles: VehicleCostProfileDto[];
  instructorCostProfiles: InstructorCostProfileDto[];
  updatedAt: string | null;
}

export interface FinancialControllingDimensionRowDto {
  key: string;
  label: string;
  sublabel?: string | null;
  ridesCount: number;
  productiveMin: number;
  productiveUnits: number;
  deadheadMin: number;
  deadheadKm: number;
  idleGapMin: number;
  trainingKm: number;
  utilizationPercent: number | null;
  revenueEur: number;
  lessonRevenueEur: number;
  examRevenueEur: number;
  cancellationFeeRevenueEur: number;
  variableVehicleCostEur: number;
  deadheadVehicleCostEur: number;
  teachingPersonnelCostEur: number;
  idleAndDeadheadPersonnelCostEur: number;
  deadheadTotalCostEur: number;
  contributionMargin1Eur: number;
  margin1Percent: number | null;
  fixedCostEur: number;
  contributionMargin2Eur: number;
  margin2Percent: number | null;
}

export interface FinancialHeatmapCellDto {
  weekday: number;
  weekdayLabel: string;
  slotKey: string;
  slotLabel: string;
  ridesCount: number;
  productiveMin: number;
  deadheadMin: number;
  revenueEur: number;
  deadheadCostEur: number;
  contributionMargin1Eur: number;
  db1PerHourEur: number | null;
  profitabilityTier: 'high' | 'medium' | 'low' | 'negative' | 'empty';
}

export interface FinancialAiDeadheadComparisonDto {
  aiRidesCount: number;
  manualRidesCount: number;
  aiAvgDeadheadMin: number | null;
  manualAvgDeadheadMin: number | null;
  aiAvgDeadheadKm: number | null;
  manualAvgDeadheadKm: number | null;
  aiDeadheadCostEur: number;
  manualDeadheadCostEur: number;
  estimatedDeadheadSavingsEur: number;
}

export interface FinancialTimelinePointDto {
  bucketKey: string;
  label: string;
  revenueEur: number;
  variableCostEur: number;
  deadheadCostEur: number;
  contributionMargin1Eur: number;
  contributionMargin2Eur: number;
}

export interface FinancialControllingReportDto {
  configuredProfilesCount: number;
  periodMonths: number;
  totals: {
    revenueEur: number;
    lessonRevenueEur: number;
    examRevenueEur: number;
    cancellationFeeRevenueEur: number;
    variableVehicleCostEur: number;
    trainingKm: number;
    deadheadKm: number;
    deadheadMin: number;
    idleGapMin: number;
    productiveMin: number;
    productiveTimeSharePercent: number | null;
    deadheadVehicleCostEur: number;
    teachingPersonnelCostEur: number;
    idleAndDeadheadPersonnelCostEur: number;
    deadheadTotalCostEur: number;
    contributionMargin1Eur: number;
    margin1Percent: number | null;
    fixedVehicleCostEur: number;
    fixedPersonnelCostEur: number;
    totalFixedCostEur: number;
    contributionMargin2Eur: number;
    margin2Percent: number | null;
  };
  aiVsManualDeadhead: FinancialAiDeadheadComparisonDto;
  byInstructor: FinancialControllingDimensionRowDto[];
  byVehicle: FinancialControllingDimensionRowDto[];
  byBranch: FinancialControllingDimensionRowDto[];
  byLicenseClass: FinancialControllingDimensionRowDto[];
  weekdaySlotHeatmap: FinancialHeatmapCellDto[];
  timelineFinancials: FinancialTimelinePointDto[];
}
