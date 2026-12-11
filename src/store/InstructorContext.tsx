import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { todayIso } from '../domain/dateUtils';
import { parseCalendarDeepLinkHash, parsePlannerDeepLinkHash } from '../services/webPush';
import {
  isDispatcherRole,
  isSchoolAdminRole,
  isSchoolStaffRole,
} from '../domain/roles';
import {
  ApiError,
  apiAcknowledgeAiPlanJob,
  apiAnonymizeStudent,
  apiApplyHandoff,
  apiApplyInstructorAbsence,
  apiApproveSlotRequest,
  apiArchiveStudent,
  apiBatchCreateLessons,
  apiBulkSetStudentFavorites,
  apiCancelAiPlanJob,
  apiCancelRideSeriesFuture,
  apiCheckScheduleTimeBlockConflicts,
  apiCheckVehicleBlockerConflicts,
  apiCopyPrevWeekScheduleTimeBlocks,
  apiCreateBlockedPeriod,
  apiCreateBranch,
  apiCreateExamSession,
  apiCreateInstructorStudentLocation,
  apiCreateLesson,
  apiCreateOpenBookingSlot,
  apiCreateRideBuddy,
  apiCreateRideSeries,
  apiCreateScheduleTimeBlock,
  apiCreateSpecialLocation,
  apiCreateStudent,
  apiCreateTopicTemplate,
  apiCreateVehicle,
  apiCreateVehicleBlocker,
  apiDeleteBlockedPeriod,
  apiDeleteBranch,
  apiDeleteExamSession,
  apiDeleteInstructorStudentLocation,
  apiDeleteLesson,
  apiDeleteOpenBookingSlot,
  apiDeleteRideBuddy,
  apiDeleteScheduleTimeBlock,
  apiDeleteSpecialLocation,
  apiDeleteStudent,
  apiDeleteTopicTemplate,
  apiDeleteVehicle,
  apiDeleteVehicleBlocker,
  apiExecuteAiPlanRollback,
  apiFindBestSlots,
  apiGeocodeMissingCoordinates,
  apiGetInstructorWorkspace,
  apiGetLatestAiPlanJob,
  apiGetOpenBookingSlots,
  apiGetSlotRequests,
  apiListAiPlanBatches,
  apiPatchRideDetails,
  apiPollAiPlanJob,
  apiPreviewAiPlanRollback,
  apiPreviewInstructorAbsence,
  apiPreviewRideSeries,
  apiPublishRides,
  apiQuickCreateStudent,
  apiRecordExamResult,
  apiRejectSlotRequest,
  apiReorderTopicTemplates,
  apiRequestStudentAvailability,
  apiResetRideSignature,
  apiRestoreStudent,
  apiSearchGapFillers,
  type ArchiveStudentPayload,
  type QuickCreateStudentPayload,
  apiSendShortNoticeOfferEmail,
  apiSetStudentFavorite,
  apiSetVehicleElectricProfile,
  apiSignRideInCar,
  apiStartAiPlanJob,
  apiSubmitLessonTrafficFeedback,
  apiUpdateBranch,
  apiUpdateInstructorNotificationSettings,
  apiUpdateInstructorProfile,
  apiUpdateInstructorStudentLocation,
  apiUpdateLesson,
  apiUpdateLessonStatus,
  apiUpdateRideSeriesFuture,
  apiUpdateScheduleTimeBlock,
  apiIssueB197Certificate,
  apiUpdateSchoolAutoSlotSwap,
  apiUpdateSchoolB197Guard,
  apiUpdateSchoolCancellationPolicy,
  apiUpdateSchoolCompetencyAreas,
  apiUpdateSchoolFahrlgCompliance,
  apiUpdateSchoolNightRideRules,
  apiUpdateSchoolSpecialRideChains,
  apiUpdateSchoolStudentPortalAvailability,
  apiUpdateSchoolTrafficProfile,
  apiApplyTrafficCalibration,
  apiUpdateSchoolReminderDefaults,
  apiUpdateSpecialLocation,
  apiUpdateStudent,
  apiUpdateStudentCompetencies,
  apiUpdateStudentMilestones,
  apiUpdateTopicTemplate,
  apiUpdateVehicle,
  apiUpdateVehicleAvailabilityRule,
  apiUpdateVehicleBlocker,
  apiUpdateWorkRules,
  apiApplyAlternatingVehicleWizard,
  apiCheckVehicleAvailabilityConflicts,
  apiCreateVehicleAvailabilityRule,
  apiDeleteVehicleAvailabilityRule,
  apiSetVehicleAvailabilityMode,
  setTargetInstructorHeader,
  type ApproveSlotRequestPayload,
  type CheckVehicleAvailabilityConflictsPayload,
  type CreateOpenBookingSlotPayload,
  type InstructorNotificationSettingsPayload,
  type SendShortNoticeOfferEmailPayload,
  type StudentInviteIssueResult,
  type UpsertInstructorProfilePayload,
  type UpsertLessonPayload,
  type UpsertSpecialLocationPayload,
  type UpsertStudentPayload,
  type UpsertStudentSavedLocationPayload,
  type UpsertTrafficProfilePayload,
  type VehicleBlockerUpsertPayload,
} from '../services/apiClient';
import {
  enqueuePendingSignature,
  flushPendingSignatures,
  isLikelyNetworkError,
  loadPendingSignatures,
  removePendingSignature,
  type PendingOfflineSignatureItem,
} from '../services/offlineSignatureQueue';
import {
  saveB197ProgressBatch,
  saveB197ProgressSnapshot,
} from '../services/offlineB197Cache';
import type {
  ActiveInstructorTab,
  AiPlanJobPhase,
  AiPlanJobPollResponseDto,
  AiPlanJobStatus,
  AiPlanPhaseTimings,
  AiPlanProposal,
  AiPlanRollbackPayload,
  AiPlanRollbackPreviewDto,
  AiPlanRollbackResponseDto,
  AiPlanningBatchDto,
  AiPlanningOptions,
  AlternatingVehicleWizardPayload,
  AutoSlotSwapConfigDto,
  B197ExamGuardMode,
  B197ProgressSummaryDto,
  BlockedPeriodDto,
  BranchDto,
  CancellationPolicyDto,
  FindBestSlotsRequest,
  FindBestSlotsResponse,
  NightRideRuleMode,
  OpenBookingSlotDto,
  CompetencyAreaConfigDto,
  CompetencyStatus,
  CopyPrevWeekTimeBlocksPayload,
  CopyPrevWeekTimeBlocksResponseDto,
  CreateExamSessionPayload,
  CreateExamSessionResponse,
  CreateScheduleTimeBlockPayload,
  CreateVehicleAvailabilityRulePayload,
  DrivingSchoolDto,
  ElectricSeasonProfile,
  FahrlgComplianceConfig,
  GapFillerRequestDto,
  GapFillerSearchResponseDto,
  InstructorAbsenceApplyPayload,
  InstructorAbsenceApplyResponseDto,
  InstructorAbsencePreviewPayload,
  InstructorAbsencePreviewResponseDto,
  InstructorWorkspaceDto,
  LessonStatus,
  LessonTopicTemplateDto,
  PlannedRideDto,
  PublishRidesPayload,
  PublishRidesResponseDto,
  RecordExamResultPayload,
  RecordExamResultResponse,
  RideCategory,
  RideTransmissionType,
  RideSeriesCreateResponseDto,
  RideSeriesFutureMutationResponseDto,
  RideSeriesFutureUpdatePayload,
  RideSeriesPayload,
  RideSeriesPreviewResponseDto,
  ScheduleTimeBlockConflictRideDto,
  ScheduleTimeBlockMutationResponseDto,
  SlotRequestDto,
  SpecialLocationDto,
  SpecialRideChainConfig,
  StudentDto,
  StudentRideBuddyDto,
  StudentSavedLocationDto,
  TrafficCalibrationSuggestionDto,
  TrafficProfileBundleResponseDto,
  TrafficProfileDto,
  UpdateScheduleTimeBlockPayload,
  UpdateStudentMilestonesPayload,
  UpdateVehicleAvailabilityRulePayload,
  VehicleAvailabilityConflictRideDto,
  VehicleAvailabilityMode,
  VehicleAvailabilityRuleDto,
  VehicleBlockedPeriodDto,
  VehicleBlockerConflictRideDto,
  VehicleDto,
  WorkRulesDto,
} from '../types/api';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

function targetStorageKey(userId: string): string {
  return `irp_target_instructor_${userId}`;
}

export interface AiJobUiState {
  jobId: string | null;
  status: AiPlanJobStatus;
  phase: AiPlanJobPhase;
  phaseLabel: string;
  phaseDetail?: string | null;
  attempt: number;
  maxRepairPasses: number;
  model?: string | null;
  reasoningEffort?: string | null;
  timeoutMs: number;
  studentCount: number;
  geocodingProgress?: { done: number; total: number } | null;
  detectedRidesCount: number;
  reasoningChars: number;
  reasoningText: string;
  reasoningTruncated: boolean;
  elapsedMs: number;
  attemptElapsedMs: number;
  phaseTimings: AiPlanPhaseTimings;
  error?: string | null;
  errorCode?: string | null;
  httpStatus?: number | null;
  diagnosticReportId?: string | null;
  diagnosticReportCode?: string | null;
  requestParams: {
    rangeStart: string;
    rangeEnd: string;
    selectedStudentIds?: string[];
    customInstructionLength: number;
  };
}

interface InstructorContextValue {
  workspace: InstructorWorkspaceDto | null;
  isLoading: boolean;
  loadError: string | null;
  canManageSchool: boolean;
  canSwitchInstructor: boolean;
  targetInstructorId: string | null;
  setTargetInstructorId: (id: string) => void;
  activeTab: ActiveInstructorTab;
  setActiveTab: (tab: ActiveInstructorTab) => void;
  selectedDate: string;
  setSelectedDate: (iso: string) => void;
  pendingGapFillerTarget: {
    date: string;
    rideId?: string | null;
    instructorId?: string | null;
  } | null;
  clearPendingGapFillerTarget: () => void;
  stagedProposal: AiPlanProposal | null;
  setStagedProposal: (proposal: AiPlanProposal | null) => void;
  reloadWorkspace: () => Promise<void>;
  updateInstructorProfile: (payload: UpsertInstructorProfilePayload) => Promise<void>;
  updateNotificationSettings: (
    payload: InstructorNotificationSettingsPayload,
  ) => Promise<void>;
  syncStudents: (students: StudentDto[]) => void;
  createBranch: (payload: Omit<BranchDto, 'id' | 'instructorId'>) => Promise<void>;
  updateBranch: (id: string, payload: Omit<BranchDto, 'id' | 'instructorId'>) => Promise<void>;
  deleteBranch: (id: string) => Promise<void>;
  createStudentLocation: (
    studentId: string,
    payload: UpsertStudentSavedLocationPayload,
  ) => Promise<{ location: StudentSavedLocationDto | null; geocodingWarning: string | null }>;
  updateStudentLocation: (
    studentId: string,
    locationId: string,
    payload: UpsertStudentSavedLocationPayload,
  ) => Promise<{ location: StudentSavedLocationDto | null; geocodingWarning: string | null }>;
  deleteStudentLocation: (studentId: string, locationId: string) => Promise<void>;
  createSpecialLocation: (
    payload: UpsertSpecialLocationPayload,
  ) => Promise<{ specialLocation: SpecialLocationDto | null; geocodingWarning: string | null }>;
  updateSpecialLocation: (
    id: string,
    payload: UpsertSpecialLocationPayload,
  ) => Promise<{ specialLocation: SpecialLocationDto | null; geocodingWarning: string | null }>;
  deleteSpecialLocation: (id: string) => Promise<void>;
  createVehicle: (payload: Omit<VehicleDto, 'id' | 'instructorId'>) => Promise<void>;
  updateVehicle: (id: string, payload: Omit<VehicleDto, 'id' | 'instructorId'>) => Promise<void>;
  deleteVehicle: (id: string) => Promise<void>;
  setVehicleElectricProfile: (
    id: string,
    profile: ElectricSeasonProfile,
  ) => Promise<void>;
  checkVehicleBlockerConflicts: (payload: {
    vehicleId: string;
    startAt: string;
    endAt: string;
    excludeBlockerId?: string;
  }) => Promise<VehicleBlockerConflictRideDto[]>;
  createVehicleBlocker: (
    payload: VehicleBlockerUpsertPayload,
  ) => Promise<{
    blocker: VehicleBlockedPeriodDto | null;
    resolvedCount: number;
    conflicts: VehicleBlockerConflictRideDto[];
  }>;
  updateVehicleBlocker: (
    id: string,
    payload: VehicleBlockerUpsertPayload,
  ) => Promise<{
    blocker: VehicleBlockedPeriodDto | null;
    resolvedCount: number;
    conflicts: VehicleBlockerConflictRideDto[];
  }>;
  deleteVehicleBlocker: (id: string) => Promise<void>;
  setVehicleAvailabilityMode: (
    vehicleId: string,
    availabilityMode: VehicleAvailabilityMode,
  ) => Promise<{
    availabilityMode: VehicleAvailabilityMode;
    rules: VehicleAvailabilityRuleDto[];
    conflictingRides: VehicleAvailabilityConflictRideDto[];
  }>;
  checkVehicleAvailabilityConflicts: (
    payload: CheckVehicleAvailabilityConflictsPayload,
  ) => Promise<VehicleAvailabilityConflictRideDto[]>;
  createVehicleAvailabilityRule: (
    payload: CreateVehicleAvailabilityRulePayload,
  ) => Promise<{
    rule: VehicleAvailabilityRuleDto | null;
    availabilityMode: VehicleAvailabilityMode;
    rules: VehicleAvailabilityRuleDto[];
    conflictingRides: VehicleAvailabilityConflictRideDto[];
  }>;
  applyAlternatingVehicleWizard: (
    payload: AlternatingVehicleWizardPayload,
  ) => Promise<{
    availabilityMode: VehicleAvailabilityMode;
    rules: VehicleAvailabilityRuleDto[];
    conflictingRides: VehicleAvailabilityConflictRideDto[];
    previewWeeksA: number[];
    previewWeeksB: number[];
  }>;
  updateVehicleAvailabilityRule: (
    id: string,
    payload: UpdateVehicleAvailabilityRulePayload,
  ) => Promise<{
    rule: VehicleAvailabilityRuleDto | null;
    rules: VehicleAvailabilityRuleDto[];
    conflictingRides: VehicleAvailabilityConflictRideDto[];
  }>;
  deleteVehicleAvailabilityRule: (
    id: string,
  ) => Promise<{
    rules: VehicleAvailabilityRuleDto[];
    conflictingRides: VehicleAvailabilityConflictRideDto[];
  }>;
  setOpenBillingSyncCount: (count: number) => void;
  updateWorkRules: (payload: Omit<WorkRulesDto, 'instructorId'>) => Promise<void>;
  updateSchoolFahrlgCompliance: (
    payload: FahrlgComplianceConfig,
  ) => Promise<DrivingSchoolDto | null>;
  updateSchoolAutoSlotSwap: (
    payload: AutoSlotSwapConfigDto,
  ) => Promise<DrivingSchoolDto | null>;
  updateSchoolCancellationPolicy: (
    payload: CancellationPolicyDto,
  ) => Promise<DrivingSchoolDto | null>;
  openBookingSlots: OpenBookingSlotDto[];
  slotRequests: SlotRequestDto[];
  pendingSlotRequestsCount: number;
  reloadSlotRequests: () => Promise<void>;
  createOpenBookingSlot: (
    payload: CreateOpenBookingSlotPayload,
  ) => Promise<OpenBookingSlotDto>;
  deleteOpenBookingSlot: (slotId: string) => Promise<void>;
  approveSlotRequest: (
    requestId: string,
    payload?: ApproveSlotRequestPayload,
  ) => Promise<{ slotRequest: SlotRequestDto; rideId: string; warnings: string[] }>;
  rejectSlotRequest: (
    requestId: string,
    decisionNote?: string | null,
  ) => Promise<SlotRequestDto>;
  updateSchoolNightRideRules: (payload: {
    nightRideRuleMode: NightRideRuleMode;
    nightRideOffsetMinutes: number;
  }) => Promise<DrivingSchoolDto | null>;
  updateSchoolSpecialRideChains: (
    payload: SpecialRideChainConfig,
  ) => Promise<DrivingSchoolDto | null>;
  updateSchoolB197Guard: (payload: {
    b197ExamGuardMode: B197ExamGuardMode;
    b197RequiredManualMinutes: number;
  }) => Promise<DrivingSchoolDto | null>;
  updateSchoolStudentPortalAvailability: (payload: {
    allowStudentPreferredSlots: boolean;
  }) => Promise<DrivingSchoolDto | null>;
  issueB197Certificate: (studentId: string) => Promise<{
    certificateIssuedAt: string;
    certificateNumber: string;
    progress: B197ProgressSummaryDto;
  }>;
  updateTrafficProfile: (
    payload: UpsertTrafficProfilePayload,
    schoolIdOverride?: string,
  ) => Promise<TrafficProfileBundleResponseDto>;
  applyTrafficCalibration: (
    payload: {
      windowId: string | null;
      windowLabel: string;
      weekday: number;
      departureHour: number;
      dominantSegment: 'urban' | 'rural' | 'highway';
      suggestedFactor: number;
    },
    schoolIdOverride?: string,
  ) => Promise<{
    profile: TrafficProfileDto;
    calibrationSuggestions: TrafficCalibrationSuggestionDto[];
  }>;
  submitLessonTrafficFeedback: (
    lessonId: string,
    payload: {
      reportedExtraMin: number;
      dominantSegment?: 'urban' | 'rural' | 'highway';
      plannedTransferMin?: number;
      windowLabel?: string | null;
      note?: string | null;
    },
  ) => Promise<{ ok: boolean; feedbackId: string; reportedExtraMin: number }>;
  updateSchoolReminderDefaults: (payload: {
    reminder24hDefaultEnabled: boolean;
    reminder2hDefaultEnabled: boolean;
    applyToExistingStudents?: boolean;
  }) => Promise<DrivingSchoolDto | null>;
  findBestSlots: (payload: FindBestSlotsRequest) => Promise<FindBestSlotsResponse>;
  updateSchoolCompetencyAreas: (payload: {
    resetToDefault?: boolean;
    areas?: Array<{ key?: string; label: string; description?: string }>;
  }) => Promise<CompetencyAreaConfigDto[]>;
  updateStudentCompetencies: (
    studentId: string,
    updates: Array<{ competencyKey: string; status: CompetencyStatus }>,
  ) => Promise<StudentDto | null>;
  createBlockedPeriod: (payload: Omit<BlockedPeriodDto, 'id' | 'instructorId'>) => Promise<void>;
  deleteBlockedPeriod: (id: string) => Promise<void>;
  toggleStudentFavorite: (studentId: string, isFavorite: boolean) => Promise<void>;
  bulkSetStudentFavorites: (studentIds: string[], isFavorite: boolean) => Promise<void>;
  applyHandoff: (substituteInstructorId: string, studentIds: string[]) => Promise<number>;
  createStudent: (payload: UpsertStudentPayload) => Promise<StudentInviteIssueResult | null>;
  quickCreateStudent: (payload: QuickCreateStudentPayload) => Promise<StudentDto | null>;
  updateStudent: (
    id: string,
    payload: UpsertStudentPayload,
  ) => Promise<StudentInviteIssueResult | null>;
  archiveStudent: (
    id: string,
    payload: ArchiveStudentPayload,
  ) => Promise<{ cancelledRidesCount: number }>;
  restoreStudent: (id: string, resetExamStatus?: boolean) => Promise<void>;
  requestStudentAvailability: (
    studentId: string,
    customMessage?: string,
  ) => Promise<{ ok: boolean; sentTo: string; sentAt: string }>;
  anonymizeStudent: (id: string) => Promise<void>;
  deleteStudent: (id: string) => Promise<void>;
  geocodeMissingCoordinates: () => Promise<{
    updatedBranches: number;
    updatedStudents: number;
  }>;
  createLesson: (payload: UpsertLessonPayload) => Promise<{ notificationsQueued: number }>;
  updateLesson: (id: string, payload: UpsertLessonPayload) => Promise<void>;
  patchLessonDetails: (
    id: string,
    payload: { lessonTopic?: string | null; internalNotes?: string | null },
  ) => Promise<void>;
  updateLessonStatus: (
    id: string,
    status: LessonStatus,
    note?: string | null,
    confirmFahrlgOverride?: boolean,
  ) => Promise<void>;
  signLessonInCar: (
    rideId: string,
    payload: {
      signatureData: string;
      lessonTopic?: string | null;
      studentId?: string;
      instructorId?: string;
      transmissionUsed?: RideTransmissionType | null;
      manualMinutes?: number | null;
      isB197TestDrive?: boolean;
      b197TestDriveDurationMin?: number | null;
      b197TestDriveUrbanRuralConfirmed?: boolean;
      b197TestDrivePassed?: boolean;
      competencyUpdates?: Array<{ competencyKey: string; status: CompetencyStatus }>;
    },
  ) => Promise<{ queuedOffline: boolean }>;
  resetLessonSignature: (rideId: string, reason: string) => Promise<void>;
  syncOfflineSignatures: (silent?: boolean) => Promise<{
    syncedCount: number;
    failedCount: number;
  }>;
  pendingOfflineSignatures: PendingOfflineSignatureItem[];
  deleteLesson: (id: string) => Promise<void>;
  createExamSession: (payload: CreateExamSessionPayload) => Promise<CreateExamSessionResponse>;
  deleteExamSession: (sessionId: string) => Promise<void>;
  recordExamResult: (
    rideId: string,
    payload: RecordExamResultPayload,
    sessionId?: string | null,
  ) => Promise<RecordExamResultResponse>;
  checkScheduleTimeBlockConflicts: (payload: {
    instructorId?: string | null;
    blockDate: string;
    startTime: string;
    endTime: string;
    bufferBeforeMin?: number;
    bufferAfterMin?: number;
  }) => Promise<ScheduleTimeBlockConflictRideDto[]>;
  createScheduleTimeBlock: (
    payload: CreateScheduleTimeBlockPayload,
  ) => Promise<ScheduleTimeBlockMutationResponseDto>;
  updateScheduleTimeBlock: (
    id: string,
    payload: UpdateScheduleTimeBlockPayload,
  ) => Promise<ScheduleTimeBlockMutationResponseDto>;
  deleteScheduleTimeBlock: (id: string) => Promise<void>;
  copyPrevWeekScheduleTimeBlocks: (
    payload: CopyPrevWeekTimeBlocksPayload,
  ) => Promise<CopyPrevWeekTimeBlocksResponseDto>;
  createTopicTemplate: (payload: {
    category: RideCategory;
    title: string;
    sortOrder?: number;
  }) => Promise<LessonTopicTemplateDto[]>;
  updateTopicTemplate: (
    id: string,
    payload: { category?: RideCategory; title?: string; sortOrder?: number },
  ) => Promise<LessonTopicTemplateDto[]>;
  reorderTopicTemplates: (payload: {
    category: RideCategory;
    orderedIds: string[];
  }) => Promise<LessonTopicTemplateDto[]>;
  deleteTopicTemplate: (id: string) => Promise<LessonTopicTemplateDto[]>;
  searchGapFillers: (payload: GapFillerRequestDto) => Promise<GapFillerSearchResponseDto>;
  sendShortNoticeOfferEmail: (
    payload: SendShortNoticeOfferEmailPayload,
  ) => Promise<{ ok: boolean; queued: boolean; sentTo: string }>;
  generateAiPlan: (payload: {
    rangeStart: string;
    rangeEnd: string;
    selectedStudentIds?: string[];
    customInstruction?: string;
    planningOptions?: AiPlanningOptions;
  }) => Promise<AiPlanProposal>;
  aiJobState: AiJobUiState | null;
  cancelAiPlanJob: () => Promise<void>;
  clearAiJobState: () => void;
  acceptStagedProposal: (
    mode: 'draft' | 'confirmed',
    lessonsSubset?: PlannedRideDto[],
    options?: { sendCreationEmail?: boolean; isPublished?: boolean },
  ) => Promise<{ notificationsQueued: number; planBatch?: AiPlanningBatchDto | null }>;
  publishRides: (payload: PublishRidesPayload) => Promise<PublishRidesResponseDto>;
  createRideBuddy: (payload: {
    studentAId: string;
    studentBId: string;
    notes?: string | null;
  }) => Promise<StudentRideBuddyDto[]>;
  deleteRideBuddy: (id: string) => Promise<StudentRideBuddyDto[]>;
  updateStudentMilestones: (
    studentId: string,
    payload: UpdateStudentMilestonesPayload,
  ) => Promise<StudentDto | null>;
  lastAcceptedPlanBatch: AiPlanningBatchDto | null;
  dismissLastAcceptedPlanBatch: () => void;
  listAiPlanBatches: (days?: number) => Promise<AiPlanningBatchDto[]>;
  previewAiPlanRollback: (batchId: string) => Promise<AiPlanRollbackPreviewDto>;
  executeAiPlanRollback: (
    batchId: string,
    payload?: AiPlanRollbackPayload,
  ) => Promise<AiPlanRollbackResponseDto>;
  previewInstructorAbsence: (
    instructorId: string,
    payload: InstructorAbsencePreviewPayload,
  ) => Promise<InstructorAbsencePreviewResponseDto>;
  applyInstructorAbsence: (
    instructorId: string,
    payload: InstructorAbsenceApplyPayload,
  ) => Promise<InstructorAbsenceApplyResponseDto>;
  previewRideSeries: (
    payload: RideSeriesPayload,
  ) => Promise<RideSeriesPreviewResponseDto>;
  createRideSeries: (
    payload: RideSeriesPayload,
  ) => Promise<RideSeriesCreateResponseDto>;
  updateRideSeriesFuture: (
    seriesId: string,
    payload: RideSeriesFutureUpdatePayload,
  ) => Promise<RideSeriesFutureMutationResponseDto>;
  cancelRideSeriesFuture: (
    seriesId: string,
    payload: Parameters<typeof apiCancelRideSeriesFuture>[1],
  ) => Promise<RideSeriesFutureMutationResponseDto>;
}

const InstructorContext = createContext<InstructorContextValue | null>(null);

interface StoredActiveAiJobMeta {
  jobId: string;
  instructorId: string;
  rangeStart: string;
  rangeEnd: string;
  selectedStudentIds?: string[];
  customInstructionLength: number;
  startedAt: number;
}

function activeAiJobStorageKey(userId: string): string {
  return `irp_active_ai_job_${userId}`;
}

function loadStoredAiJobMeta(userId: string): StoredActiveAiJobMeta | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(activeAiJobStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredActiveAiJobMeta>;
    if (!parsed || typeof parsed.jobId !== 'string' || !parsed.jobId.trim()) return null;
    return {
      jobId: parsed.jobId.trim(),
      instructorId: typeof parsed.instructorId === 'string' ? parsed.instructorId : '',
      rangeStart: typeof parsed.rangeStart === 'string' ? parsed.rangeStart : '',
      rangeEnd: typeof parsed.rangeEnd === 'string' ? parsed.rangeEnd : '',
      selectedStudentIds: Array.isArray(parsed.selectedStudentIds) ? parsed.selectedStudentIds : undefined,
      customInstructionLength: Number(parsed.customInstructionLength ?? 0),
      startedAt: Number(parsed.startedAt ?? Date.now()),
    };
  } catch {
    return null;
  }
}

function saveStoredAiJobMeta(userId: string, meta: StoredActiveAiJobMeta): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(activeAiJobStorageKey(userId), JSON.stringify(meta));
  } catch {
    // Ignore private-mode storage errors
  }
}

function clearStoredAiJobMeta(userId: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(activeAiJobStorageKey(userId));
  } catch {
    // Ignore storage errors
  }
}

function waitUntilWakeOrDelay(
  delayMs: number,
  isStale: () => boolean,
  registerWake: (wakeFn: (() => void) | null) => void,
): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      const t = setTimeout(resolve, delayMs);
      registerWake(() => {
        clearTimeout(t);
        resolve();
      });
      return;
    }

    let timerId: number | null = null;
    let settled = false;

    const cleanup = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      document.removeEventListener('visibilitychange', onForeground);
      window.removeEventListener('pageshow', onForeground);
      window.removeEventListener('online', onForeground);
      window.removeEventListener('focus', onForeground);
      registerWake(null);
    };

    const done = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const onForeground = () => {
      if (document.visibilityState !== 'hidden') {
        done();
      }
    };

    registerWake(done);
    document.addEventListener('visibilitychange', onForeground);
    window.addEventListener('pageshow', onForeground);
    window.addEventListener('online', onForeground);
    window.addEventListener('focus', onForeground);

    if (isStale()) {
      done();
      return;
    }
    if (document.visibilityState !== 'hidden') {
      timerId = window.setTimeout(done, delayMs);
    }
  });
}

export const InstructorProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [workspace, setWorkspace] = useState<InstructorWorkspaceDto | null>(null);
  const workspaceRef = useRef<InstructorWorkspaceDto | null>(null);
  workspaceRef.current = workspace;
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [targetInstructorId, setTargetInstructorIdState] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveInstructorTab>(() => {
    if (typeof window !== 'undefined' && parsePlannerDeepLinkHash(window.location.hash).isPlanner) {
      return 'planner';
    }
    return 'calendar';
  });
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    if (typeof window === 'undefined') return todayIso();
    return parseCalendarDeepLinkHash(window.location.hash).date ?? todayIso();
  });
  const [pendingGapFillerTarget, setPendingGapFillerTarget] = useState<{
    date: string;
    rideId?: string | null;
    instructorId?: string | null;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const parsed = parseCalendarDeepLinkHash(window.location.hash);
    if (parsed.date && (parsed.openGapFiller || parsed.rideId)) {
      return {
        date: parsed.date,
        rideId: parsed.rideId,
        instructorId: parsed.instructorId,
      };
    }
    return null;
  });
  const clearPendingGapFillerTarget = useCallback(() => {
    setPendingGapFillerTarget(null);
  }, []);
  const [stagedProposal, setStagedProposalState] = useState<AiPlanProposal | null>(null);
  const [aiJobState, setAiJobState] = useState<AiJobUiState | null>(null);
  const [openBookingSlots, setOpenBookingSlots] = useState<OpenBookingSlotDto[]>([]);
  const [slotRequests, setSlotRequests] = useState<SlotRequestDto[]>([]);
  const [lastAcceptedPlanBatch, setLastAcceptedPlanBatch] =
    useState<AiPlanningBatchDto | null>(null);
  const [pendingOfflineSignatures, setPendingOfflineSignatures] = useState<
    PendingOfflineSignatureItem[]
  >(() => loadPendingSignatures());
  const pollRunIdRef = useRef(0);
  const activeJobIdRef = useRef<string | null>(null);
  const stagedProposalJobIdRef = useRef<string | null>(null);
  const wakePollRef = useRef<(() => void) | null>(null);
  const syncLatestInFlightRef = useRef(false);
  const lastSyncedTargetRef = useRef<string | null>(null);
  const pendingPlannerJobIdRef = useRef<string | null>(
    typeof window !== 'undefined' ? parsePlannerDeepLinkHash(window.location.hash).jobId : null,
  );
  const syncInFlightRef = useRef(false);

  const setStagedProposal = useCallback(
    (proposal: AiPlanProposal | null) => {
      if (!proposal) {
        const prevJobId = stagedProposalJobIdRef.current;
        stagedProposalJobIdRef.current = null;
        if (user?.id) clearStoredAiJobMeta(user.id);
        if (prevJobId) {
          void apiAcknowledgeAiPlanJob(prevJobId).catch(() => undefined);
        }
      }
      setStagedProposalState(proposal);
    },
    [user?.id],
  );

  useEffect(() => {
    return () => {
      pollRunIdRef.current += 1;
    };
  }, []);

  const canManageSchool = isSchoolAdminRole(user?.role);
  const canSwitchInstructor =
    isSchoolAdminRole(user?.role) || isDispatcherRole(user?.role);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const syncFromHash = () => {
      const plannerLink = parsePlannerDeepLinkHash(window.location.hash);
      if (plannerLink.isPlanner) {
        setActiveTab('planner');
        if (plannerLink.instructorId && canSwitchInstructor) {
          if (plannerLink.jobId) {
            pendingPlannerJobIdRef.current = plannerLink.jobId;
          }
          setTargetInstructorHeader(plannerLink.instructorId);
          setTargetInstructorIdState(plannerLink.instructorId);
          if (user?.id) {
            window.sessionStorage.setItem(targetStorageKey(user.id), plannerLink.instructorId);
          }
          void reloadWorkspace(plannerLink.instructorId);
        } else {
          void syncLatestAiPlanJobRef.current(plannerLink.jobId);
        }
        return;
      }
      const parsed = parseCalendarDeepLinkHash(window.location.hash);
      if (parsed.date) {
        setSelectedDate(parsed.date);
        setActiveTab('calendar');
        if (parsed.openGapFiller || parsed.rideId) {
          setPendingGapFillerTarget({
            date: parsed.date,
            rideId: parsed.rideId,
            instructorId: parsed.instructorId,
          });
        }
      }
    };
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const reloadWorkspace = useCallback(
    async (explicitTargetId?: string | null) => {
      if (!user || !isSchoolStaffRole(user.role)) return;
      const canSwitch =
        isSchoolAdminRole(user.role) || isDispatcherRole(user.role);
      const effectiveTarget = canSwitch
        ? explicitTargetId !== undefined
          ? explicitTargetId
          : targetInstructorId
        : user.id;
      setTargetInstructorHeader(canSwitch ? effectiveTarget : null);

      setIsLoading(true);
      setLoadError(null);
      try {
        let ws: InstructorWorkspaceDto;
        try {
          ws = await apiGetInstructorWorkspace();
        } catch (firstErr) {
          if (canSwitch && effectiveTarget !== null) {
            if (typeof window !== 'undefined') {
              window.sessionStorage.removeItem(targetStorageKey(user.id));
            }
            setTargetInstructorHeader(null);
            ws = await apiGetInstructorWorkspace();
          } else {
            throw firstErr;
          }
        }
        setWorkspace(ws);
        const resolvedTarget = ws.targetInstructorId ?? ws.instructorProfile.id;
        setTargetInstructorIdState(resolvedTarget);
        if (canSwitch) {
          setTargetInstructorHeader(resolvedTarget);
          if (typeof window !== 'undefined') {
            window.sessionStorage.setItem(targetStorageKey(user.id), resolvedTarget);
          }
        }
        const [slotsRes, reqRes] = await Promise.all([
          apiGetOpenBookingSlots().catch(() => ({ slots: [] as OpenBookingSlotDto[] })),
          apiGetSlotRequests('all').catch(() => ({ requests: [] as SlotRequestDto[] })),
        ]);
        setOpenBookingSlots(slotsRes.slots ?? []);
        setSlotRequests(reqRes.requests ?? []);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Arbeitsbereich konnte nicht geladen werden.';
        setLoadError(msg);
        pushToast('error', msg);
      } finally {
        setIsLoading(false);
      }
    },
    [user, targetInstructorId, pushToast],
  );

  const setTargetInstructorId = useCallback(
    (id: string) => {
      if (!user || !canSwitchInstructor) return;
      const next = id.trim();
      if (!next) return;
      setTargetInstructorHeader(next);
      setTargetInstructorIdState(next);
      pollRunIdRef.current += 1;
      activeJobIdRef.current = null;
      stagedProposalJobIdRef.current = null;
      lastSyncedTargetRef.current = null;
      wakePollRef.current?.();
      setAiJobState(null);
      setStagedProposalState(null);
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(targetStorageKey(user.id), next);
      }
      void reloadWorkspace(next);
    },
    [user, canSwitchInstructor, reloadWorkspace],
  );

  useEffect(() => {
    if (user && isSchoolStaffRole(user.role)) {
      const canSwitch =
        isSchoolAdminRole(user.role) || isDispatcherRole(user.role);
      let initialTarget: string | null = isDispatcherRole(user.role) ? null : user.id;
      if (canSwitch && typeof window !== 'undefined') {
        const deepLinkInstructor =
          parseCalendarDeepLinkHash(window.location.hash).instructorId ??
          parsePlannerDeepLinkHash(window.location.hash).instructorId;
        const stored = window.sessionStorage.getItem(targetStorageKey(user.id));
        if (deepLinkInstructor) {
          initialTarget = deepLinkInstructor;
        } else if (isDispatcherRole(user.role) && stored === user.id) {
          window.sessionStorage.removeItem(targetStorageKey(user.id));
          initialTarget = null;
        } else if (stored) {
          initialTarget = stored;
        }
      }
      setTargetInstructorIdState(initialTarget);
      setTargetInstructorHeader(canSwitch ? initialTarget : null);
      void reloadWorkspace(initialTarget);
    } else {
      pollRunIdRef.current += 1;
      activeJobIdRef.current = null;
      stagedProposalJobIdRef.current = null;
      lastSyncedTargetRef.current = null;
      setAiJobState(null);
      setStagedProposalState(null);
      setTargetInstructorHeader(null);
      setTargetInstructorIdState(null);
      setWorkspace(null);
      setOpenBookingSlots([]);
      setSlotRequests([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !user ||
      !isSchoolStaffRole(user.role)
    ) {
      return undefined;
    }

    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data as
        | {
            type?: string;
            targetHash?: string;
            data?: {
              type?: string;
              job_id?: string;
              date?: string;
              ride_id?: string;
              open_gap_filler?: boolean;
              instructor_id?: string;
            };
          }
        | undefined;
      if (!msg || msg.type !== 'PUSH_NOTIFICATION_CLICK') return;

      const parsedPlannerFromHash = msg.targetHash
        ? parsePlannerDeepLinkHash(msg.targetHash)
        : { isPlanner: false, jobId: null, instructorId: null };
      if (
        msg.data?.type === 'ai_plan_completed' ||
        msg.data?.type === 'ai_plan_failed' ||
        parsedPlannerFromHash.isPlanner
      ) {
        const jobIdFromPush = parsedPlannerFromHash.jobId ?? msg.data?.job_id ?? null;
        const instrFromPush =
          parsedPlannerFromHash.instructorId ?? msg.data?.instructor_id ?? null;
        setActiveTab('planner');
        if (instrFromPush && canSwitchInstructor && instrFromPush !== targetInstructorId) {
          if (jobIdFromPush) {
            pendingPlannerJobIdRef.current = jobIdFromPush;
          }
          setTargetInstructorHeader(instrFromPush);
          setTargetInstructorIdState(instrFromPush);
          window.sessionStorage.setItem(targetStorageKey(user.id), instrFromPush);
          void reloadWorkspace(instrFromPush);
        } else {
          void syncLatestAiPlanJobRef.current(jobIdFromPush);
        }
        return;
      }

      const parsedFromHash = msg.targetHash
        ? parseCalendarDeepLinkHash(msg.targetHash)
        : { date: null, rideId: null, openGapFiller: false, instructorId: null };
      const targetDate = parsedFromHash.date ?? msg.data?.date ?? null;
      const targetRideId = parsedFromHash.rideId ?? msg.data?.ride_id ?? null;
      const targetInstructor =
        parsedFromHash.instructorId ?? msg.data?.instructor_id ?? null;
      const openRadar =
        parsedFromHash.openGapFiller || Boolean(msg.data?.open_gap_filler);

      if (!targetDate) return;
      setSelectedDate(targetDate);
      setActiveTab('calendar');
      if (openRadar || targetRideId) {
        setPendingGapFillerTarget({
          date: targetDate,
          rideId: targetRideId,
          instructorId: targetInstructor,
        });
      }
      if (targetInstructor && canSwitchInstructor) {
        setTargetInstructorHeader(targetInstructor);
        setTargetInstructorIdState(targetInstructor);
        window.sessionStorage.setItem(targetStorageKey(user.id), targetInstructor);
        void reloadWorkspace(targetInstructor);
      } else {
        void reloadWorkspace();
      }
    };

    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [user, canSwitchInstructor, reloadWorkspace]);

  const createBranch = useCallback(async (payload: Omit<BranchDto, 'id' | 'instructorId'>) => {
    const res = await apiCreateBranch(payload);
    setWorkspace((prev) => (prev ? { ...prev, branches: res.branches } : prev));
  }, []);

  const updateBranch = useCallback(
    async (id: string, payload: Omit<BranchDto, 'id' | 'instructorId'>) => {
      const res = await apiUpdateBranch(id, payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              branches: res.branches,
              lessons: res.lessons ?? prev.lessons,
            }
          : prev,
      );
    },
    [],
  );

  const deleteBranch = useCallback(async (id: string) => {
    const res = await apiDeleteBranch(id);
    setWorkspace((prev) => (prev ? { ...prev, branches: res.branches } : prev));
  }, []);

  const createStudentLocation = useCallback(
    async (studentId: string, payload: UpsertStudentSavedLocationPayload) => {
      const res = await apiCreateInstructorStudentLocation(studentId, payload);
      setWorkspace((prev) => (prev ? { ...prev, students: res.students } : prev));
      return {
        location: res.location,
        geocodingWarning: res.geocodingWarning ?? null,
      };
    },
    [],
  );

  const updateStudentLocation = useCallback(
    async (
      studentId: string,
      locationId: string,
      payload: UpsertStudentSavedLocationPayload,
    ) => {
      const res = await apiUpdateInstructorStudentLocation(studentId, locationId, payload);
      setWorkspace((prev) => (prev ? { ...prev, students: res.students } : prev));
      return {
        location: res.location,
        geocodingWarning: res.geocodingWarning ?? null,
      };
    },
    [],
  );

  const deleteStudentLocation = useCallback(
    async (studentId: string, locationId: string) => {
      const res = await apiDeleteInstructorStudentLocation(studentId, locationId);
      setWorkspace((prev) => (prev ? { ...prev, students: res.students } : prev));
    },
    [],
  );

  const createSpecialLocation = useCallback(
    async (payload: UpsertSpecialLocationPayload) => {
      const res = await apiCreateSpecialLocation(payload);
      setWorkspace((prev) =>
        prev ? { ...prev, specialLocations: res.specialLocations } : prev,
      );
      return {
        specialLocation: res.specialLocation,
        geocodingWarning: res.geocodingWarning ?? null,
      };
    },
    [],
  );

  const updateSpecialLocation = useCallback(
    async (id: string, payload: UpsertSpecialLocationPayload) => {
      const res = await apiUpdateSpecialLocation(id, payload);
      setWorkspace((prev) =>
        prev ? { ...prev, specialLocations: res.specialLocations } : prev,
      );
      return {
        specialLocation: res.specialLocation,
        geocodingWarning: res.geocodingWarning ?? null,
      };
    },
    [],
  );

  const deleteSpecialLocation = useCallback(async (id: string) => {
    const res = await apiDeleteSpecialLocation(id);
    setWorkspace((prev) =>
      prev ? { ...prev, specialLocations: res.specialLocations } : prev,
    );
  }, []);

  const createVehicle = useCallback(async (payload: Omit<VehicleDto, 'id' | 'instructorId'>) => {
    const res = await apiCreateVehicle(payload);
    setWorkspace((prev) => (prev ? { ...prev, vehicles: res.vehicles } : prev));
  }, []);

  const updateVehicle = useCallback(
    async (id: string, payload: Omit<VehicleDto, 'id' | 'instructorId'>) => {
      const res = await apiUpdateVehicle(id, payload);
      setWorkspace((prev) => (prev ? { ...prev, vehicles: res.vehicles } : prev));
    },
    [],
  );

  const deleteVehicle = useCallback(async (id: string) => {
    const res = await apiDeleteVehicle(id);
    setWorkspace((prev) => (prev ? { ...prev, vehicles: res.vehicles } : prev));
  }, []);

  const setVehicleElectricProfile = useCallback(
    async (id: string, profile: ElectricSeasonProfile) => {
      const res = await apiSetVehicleElectricProfile(id, profile);
      setWorkspace((prev) => (prev ? { ...prev, vehicles: res.vehicles } : prev));
    },
    [],
  );

  const checkVehicleBlockerConflicts = useCallback(
    async (payload: {
      vehicleId: string;
      startAt: string;
      endAt: string;
      excludeBlockerId?: string;
    }) => {
      const res = await apiCheckVehicleBlockerConflicts(payload);
      return res.conflicts;
    },
    [],
  );

  const createVehicleBlocker = useCallback(
    async (payload: VehicleBlockerUpsertPayload) => {
      const res = await apiCreateVehicleBlocker(payload);
      setWorkspace((prev) =>
        prev ? { ...prev, vehicleBlockedPeriods: res.blockers } : prev,
      );
      if (res.resolvedCount > 0) {
        await reloadWorkspace();
      }
      return {
        blocker: res.blocker,
        resolvedCount: res.resolvedCount,
        conflicts: res.conflicts,
      };
    },
    [reloadWorkspace],
  );

  const updateVehicleBlocker = useCallback(
    async (id: string, payload: VehicleBlockerUpsertPayload) => {
      const res = await apiUpdateVehicleBlocker(id, payload);
      setWorkspace((prev) =>
        prev ? { ...prev, vehicleBlockedPeriods: res.blockers } : prev,
      );
      if (res.resolvedCount > 0) {
        await reloadWorkspace();
      }
      return {
        blocker: res.blocker,
        resolvedCount: res.resolvedCount,
        conflicts: res.conflicts,
      };
    },
    [reloadWorkspace],
  );

  const deleteVehicleBlocker = useCallback(async (id: string) => {
    const res = await apiDeleteVehicleBlocker(id);
    setWorkspace((prev) =>
      prev ? { ...prev, vehicleBlockedPeriods: res.blockers } : prev,
    );
  }, []);

  const setVehicleAvailabilityMode = useCallback(
    async (vehicleId: string, availabilityMode: VehicleAvailabilityMode) => {
      const res = await apiSetVehicleAvailabilityMode(vehicleId, availabilityMode);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              vehicleAvailabilityRules: res.rules,
              vehicles: prev.vehicles.map((v) =>
                v.id === vehicleId ? { ...v, availabilityMode: res.availabilityMode } : v,
              ),
            }
          : prev,
      );
      return {
        availabilityMode: res.availabilityMode,
        rules: res.rules,
        conflictingRides: res.conflictingRides,
      };
    },
    [],
  );

  const checkVehicleAvailabilityConflicts = useCallback(
    async (payload: CheckVehicleAvailabilityConflictsPayload) => {
      const res = await apiCheckVehicleAvailabilityConflicts(payload);
      return res.conflictingRides;
    },
    [],
  );

  const createVehicleAvailabilityRule = useCallback(
    async (payload: CreateVehicleAvailabilityRulePayload) => {
      const res = await apiCreateVehicleAvailabilityRule(payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              vehicleAvailabilityRules: res.rules,
              vehicles: prev.vehicles.map((v) =>
                v.id === payload.vehicleId ? { ...v, availabilityMode: res.availabilityMode } : v,
              ),
            }
          : prev,
      );
      return {
        rule: res.rule,
        availabilityMode: res.availabilityMode,
        rules: res.rules,
        conflictingRides: res.conflictingRides,
      };
    },
    [],
  );

  const applyAlternatingVehicleWizard = useCallback(
    async (payload: AlternatingVehicleWizardPayload) => {
      const res = await apiApplyAlternatingVehicleWizard(payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              vehicleAvailabilityRules: res.rules,
              vehicles: prev.vehicles.map((v) =>
                v.id === payload.vehicleId ? { ...v, availabilityMode: res.availabilityMode } : v,
              ),
            }
          : prev,
      );
      return {
        availabilityMode: res.availabilityMode,
        rules: res.rules,
        conflictingRides: res.conflictingRides,
        previewWeeksA: res.previewWeeksA,
        previewWeeksB: res.previewWeeksB,
      };
    },
    [],
  );

  const updateVehicleAvailabilityRule = useCallback(
    async (id: string, payload: UpdateVehicleAvailabilityRulePayload) => {
      const res = await apiUpdateVehicleAvailabilityRule(id, payload);
      setWorkspace((prev) =>
        prev ? { ...prev, vehicleAvailabilityRules: res.rules } : prev,
      );
      return {
        rule: res.rule,
        rules: res.rules,
        conflictingRides: res.conflictingRides,
      };
    },
    [],
  );

  const deleteVehicleAvailabilityRule = useCallback(async (id: string) => {
    const res = await apiDeleteVehicleAvailabilityRule(id);
    setWorkspace((prev) =>
      prev ? { ...prev, vehicleAvailabilityRules: res.rules } : prev,
    );
    return {
      rules: res.rules,
      conflictingRides: res.conflictingRides,
    };
  }, []);

  const setOpenBillingSyncCount = useCallback((count: number) => {
    setWorkspace((prev) =>
      prev ? { ...prev, openBillingSyncCount: count } : prev,
    );
  }, []);

  const updateWorkRules = useCallback(async (payload: Omit<WorkRulesDto, 'instructorId'>) => {
    const res = await apiUpdateWorkRules(payload);
    setWorkspace((prev) =>
      prev ? { ...prev, workRules: res.workRules, students: res.students } : prev,
    );
  }, []);

  const updateSchoolFahrlgCompliance = useCallback(async (payload: FahrlgComplianceConfig) => {
    const res = await apiUpdateSchoolFahrlgCompliance(payload);
    setWorkspace((prev) => (prev ? { ...prev, school: res.school ?? prev.school } : prev));
    return res.school;
  }, []);

  const updateSchoolAutoSlotSwap = useCallback(async (payload: AutoSlotSwapConfigDto) => {
    const res = await apiUpdateSchoolAutoSlotSwap(payload);
    setWorkspace((prev) => (prev ? { ...prev, school: res.school ?? prev.school } : prev));
    return res.school;
  }, []);

  const updateSchoolCancellationPolicy = useCallback(
    async (payload: CancellationPolicyDto) => {
      const res = await apiUpdateSchoolCancellationPolicy(payload);
      setWorkspace((prev) =>
        prev ? { ...prev, school: res.school ?? prev.school } : prev,
      );
      return res.school;
    },
    [],
  );

  const reloadSlotRequests = useCallback(async () => {
    const [slotsRes, reqRes] = await Promise.all([
      apiGetOpenBookingSlots().catch(() => ({ slots: [] as OpenBookingSlotDto[] })),
      apiGetSlotRequests('all').catch(() => ({ requests: [] as SlotRequestDto[] })),
    ]);
    setOpenBookingSlots(slotsRes.slots ?? []);
    setSlotRequests(reqRes.requests ?? []);
  }, []);

  const createOpenBookingSlot = useCallback(
    async (payload: CreateOpenBookingSlotPayload) => {
      const res = await apiCreateOpenBookingSlot(payload);
      setOpenBookingSlots((prev) =>
        [...prev, res.slot].sort((a, b) =>
          `${a.slotDate}T${a.startTime}`.localeCompare(`${b.slotDate}T${b.startTime}`),
        ),
      );
      return res.slot;
    },
    [],
  );

  const deleteOpenBookingSlot = useCallback(async (slotId: string) => {
    await apiDeleteOpenBookingSlot(slotId);
    setOpenBookingSlots((prev) => prev.filter((s) => s.id !== slotId));
  }, []);

  const approveSlotRequest = useCallback(
    async (requestId: string, payload?: ApproveSlotRequestPayload) => {
      const res = await apiApproveSlotRequest(requestId, payload);
      await reloadWorkspace();
      return res;
    },
    [reloadWorkspace],
  );

  const rejectSlotRequest = useCallback(
    async (requestId: string, decisionNote?: string | null) => {
      const res = await apiRejectSlotRequest(requestId, decisionNote);
      setSlotRequests((prev) =>
        prev.map((item) => (item.id === requestId ? res.slotRequest : item)),
      );
      return res.slotRequest;
    },
    [],
  );

  const pendingSlotRequestsCount = slotRequests.filter((r) => r.status === 'pending').length;

  const updateSchoolNightRideRules = useCallback(
    async (payload: {
      nightRideRuleMode: NightRideRuleMode;
      nightRideOffsetMinutes: number;
    }) => {
      const res = await apiUpdateSchoolNightRideRules(payload);
      setWorkspace((prev) => (prev ? { ...prev, school: res.school ?? prev.school } : prev));
      return res.school;
    },
    [],
  );

  const updateSchoolSpecialRideChains = useCallback(
    async (payload: SpecialRideChainConfig) => {
      const res = await apiUpdateSchoolSpecialRideChains(payload);
      setWorkspace((prev) => (prev ? { ...prev, school: res.school ?? prev.school } : prev));
      return res.school;
    },
    [],
  );

  const updateSchoolB197Guard = useCallback(
    async (payload: {
      b197ExamGuardMode: B197ExamGuardMode;
      b197RequiredManualMinutes: number;
    }) => {
      const res = await apiUpdateSchoolB197Guard(payload);
      setWorkspace((prev) => (prev ? { ...prev, school: res.school ?? prev.school } : prev));
      return res.school;
    },
    [],
  );

  const updateSchoolStudentPortalAvailability = useCallback(
    async (payload: { allowStudentPreferredSlots: boolean }) => {
      const res = await apiUpdateSchoolStudentPortalAvailability(payload);
      setWorkspace((prev) => (prev ? { ...prev, school: res.school ?? prev.school } : prev));
      return res.school;
    },
    [],
  );

  const issueB197Certificate = useCallback(async (studentId: string) => {
    const res = await apiIssueB197Certificate(studentId);
    void saveB197ProgressSnapshot(studentId, res.progress);
    setWorkspace((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        students: prev.students.map((stu) =>
          stu.id === studentId
            ? {
                ...stu,
                b197CertificateIssuedAt: res.certificateIssuedAt,
                b197CertificateNumber: res.certificateNumber,
                b197Progress: res.progress,
              }
            : stu,
        ),
      };
    });
    return {
      certificateIssuedAt: res.certificateIssuedAt,
      certificateNumber: res.certificateNumber,
      progress: res.progress,
    };
  }, []);

  useEffect(() => {
    const studentsList = workspace?.students;
    if (!studentsList || studentsList.length === 0) return;
    const entries = studentsList
      .filter((s): s is StudentDto & { b197Progress: B197ProgressSummaryDto } =>
        Boolean(s.licenseClass === 'B197' && s.b197Progress),
      )
      .map((s) => ({ studentId: s.id, progress: s.b197Progress }));
    if (entries.length > 0) {
      void saveB197ProgressBatch(entries);
    }
  }, [workspace?.students]);

  const updateTrafficProfile = useCallback(
    async (payload: UpsertTrafficProfilePayload, schoolIdOverride?: string) => {
      const cur = workspaceRef.current;
      const schoolId =
        schoolIdOverride ?? cur?.school?.id ?? cur?.instructorProfile?.schoolId;
      if (!schoolId) {
        throw new Error('Keine Fahrschul-ID zum Speichern des Verkehrsprofils gefunden.');
      }
      const res = await apiUpdateSchoolTrafficProfile(schoolId, payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              trafficProfile: res.profile,
              schoolHolidays: res.holidayPeriods ?? prev.schoolHolidays,
            }
          : prev,
      );
      return res;
    },
    [],
  );

  const applyTrafficCalibration = useCallback(
    async (
      payload: {
        windowId: string | null;
        windowLabel: string;
        weekday: number;
        departureHour: number;
        dominantSegment: 'urban' | 'rural' | 'highway';
        suggestedFactor: number;
      },
      schoolIdOverride?: string,
    ) => {
      const cur = workspaceRef.current;
      const schoolId =
        schoolIdOverride ?? cur?.school?.id ?? cur?.instructorProfile?.schoolId;
      if (!schoolId) {
        throw new Error('Keine Fahrschul-ID gefunden.');
      }
      const res = await apiApplyTrafficCalibration(schoolId, payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              trafficProfile: res.profile,
            }
          : prev,
      );
      return res;
    },
    [],
  );

  const submitLessonTrafficFeedback = useCallback(
    async (
      lessonId: string,
      payload: {
        reportedExtraMin: number;
        dominantSegment?: 'urban' | 'rural' | 'highway';
        plannedTransferMin?: number;
        windowLabel?: string | null;
        note?: string | null;
      },
    ) => apiSubmitLessonTrafficFeedback(lessonId, payload),
    [],
  );

  const updateSchoolReminderDefaults = useCallback(
    async (payload: {
      reminder24hDefaultEnabled: boolean;
      reminder2hDefaultEnabled: boolean;
      applyToExistingStudents?: boolean;
    }) => {
      const res = await apiUpdateSchoolReminderDefaults(payload);
      setWorkspace((prev) => (prev ? { ...prev, school: res.school ?? prev.school } : prev));
      return res.school;
    },
    [],
  );

  const findBestSlots = useCallback(
    async (payload: FindBestSlotsRequest) => apiFindBestSlots(payload),
    [],
  );

  const updateSchoolCompetencyAreas = useCallback(
    async (payload: {
      resetToDefault?: boolean;
      areas?: Array<{ key?: string; label: string; description?: string }>;
    }) => {
      const res = await apiUpdateSchoolCompetencyAreas(payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              school: res.school ?? prev.school,
            }
          : prev,
      );
      return res.competencyAreas;
    },
    [],
  );

  const updateStudentCompetencies = useCallback(
    async (
      studentId: string,
      updates: Array<{ competencyKey: string; status: CompetencyStatus }>,
    ) => {
      const res = await apiUpdateStudentCompetencies(studentId, updates);
      setWorkspace((prev) => (prev ? { ...prev, students: res.students } : prev));
      return res.student;
    },
    [],
  );

  const createBlockedPeriod = useCallback(
    async (payload: Omit<BlockedPeriodDto, 'id' | 'instructorId'>) => {
      const res = await apiCreateBlockedPeriod(payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              blockedPeriods: res.blockedPeriods,
              schoolInstructors: res.schoolInstructors ?? prev.schoolInstructors,
            }
          : prev,
      );
    },
    [],
  );

  const deleteBlockedPeriod = useCallback(async (id: string) => {
    const res = await apiDeleteBlockedPeriod(id);
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            blockedPeriods: res.blockedPeriods,
            schoolInstructors: res.schoolInstructors ?? prev.schoolInstructors,
          }
        : prev,
    );
  }, []);

  const toggleStudentFavorite = useCallback(
    async (studentId: string, isFavorite: boolean) => {
      const res = await apiSetStudentFavorite(studentId, isFavorite);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              favoriteStudentIds: res.favoriteStudentIds,
              students: res.students,
              schoolInstructors: res.schoolInstructors ?? prev.schoolInstructors,
            }
          : prev,
      );
    },
    [],
  );

  const bulkSetStudentFavorites = useCallback(
    async (studentIds: string[], isFavorite: boolean) => {
      const res = await apiBulkSetStudentFavorites(studentIds, isFavorite);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              favoriteStudentIds: res.favoriteStudentIds,
              students: res.students,
              schoolInstructors: res.schoolInstructors ?? prev.schoolInstructors,
            }
          : prev,
      );
    },
    [],
  );

  const applyHandoff = useCallback(
    async (substituteInstructorId: string, studentIds: string[]) => {
      const res = await apiApplyHandoff({ substituteInstructorId, studentIds });
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              schoolInstructors: res.schoolInstructors,
              favoriteStudentIds: res.favoriteStudentIds,
              students: res.students,
            }
          : prev,
      );
      return res.addedCount;
    },
    [],
  );

  const createStudent = useCallback(async (payload: UpsertStudentPayload) => {
    const res = await apiCreateStudent(payload);
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            students: res.students,
            lessons: res.lessons ?? prev.lessons,
            schoolLessons: res.schoolLessons ?? prev.schoolLessons,
            favoriteStudentIds: res.favoriteStudentIds ?? prev.favoriteStudentIds,
            schoolInstructors: res.schoolInstructors ?? prev.schoolInstructors,
          }
        : prev,
    );
    if (res.geocodingWarning) {
      pushToast('info', res.geocodingWarning);
    }
    return res.inviteResult ?? null;
  }, [pushToast]);

  const quickCreateStudent = useCallback(async (payload: QuickCreateStudentPayload) => {
    const res = await apiQuickCreateStudent(payload);
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            students: res.students,
            favoriteStudentIds: res.favoriteStudentIds ?? prev.favoriteStudentIds,
          }
        : prev,
    );
    return res.student;
  }, []);

  const archiveStudent = useCallback(async (id: string, payload: ArchiveStudentPayload) => {
    const res = await apiArchiveStudent(id, payload);
    setWorkspace((prev) => {
      if (!prev) return prev;
      const scopeRides =
        prev.currentUserRole === 'instructor'
          ? res.lessons
          : res.schoolLessons ?? res.lessons;
      const openBillingSyncCount = scopeRides.filter(
        (r) =>
          (r.status === 'completed' || r.status === 'cancelled_billable') &&
          (r.billingSyncStatus ?? 'pending') !== 'synced' &&
          (r.billingSyncStatus ?? 'pending') !== 'ignored',
      ).length;
      return {
        ...prev,
        students: res.students,
        lessons: res.lessons,
        schoolLessons: res.schoolLessons ?? prev.schoolLessons,
        openBillingSyncCount,
      };
    });
    return { cancelledRidesCount: res.cancelledRidesCount };
  }, []);

  const restoreStudent = useCallback(async (id: string, resetExamStatus = false) => {
    const res = await apiRestoreStudent(id, { resetExamStatus });
    setWorkspace((prev) => (prev ? { ...prev, students: res.students } : prev));
  }, []);

  const syncStudents = useCallback((students: StudentDto[]) => {
    setWorkspace((prev) => (prev ? { ...prev, students } : prev));
  }, []);

  const updateStudent = useCallback(async (id: string, payload: UpsertStudentPayload) => {
    const res = await apiUpdateStudent(id, payload);
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            students: res.students,
            lessons: res.lessons ?? prev.lessons,
            schoolLessons: res.schoolLessons ?? prev.schoolLessons,
          }
        : prev,
    );
    if (res.geocodingWarning) {
      pushToast('info', res.geocodingWarning);
    }
    return res.inviteResult ?? null;
  }, [pushToast]);

  const requestStudentAvailability = useCallback(
    async (studentId: string, customMessage?: string) => {
      return apiRequestStudentAvailability(studentId, customMessage ? { customMessage } : undefined);
    },
    [],
  );

  const updateInstructorProfile = useCallback(
    async (payload: UpsertInstructorProfilePayload) => {
      const res = await apiUpdateInstructorProfile(payload);
      setWorkspace((prev) =>
        prev ? { ...prev, instructorProfile: res.instructorProfile } : prev,
      );
    },
    [],
  );

  const updateNotificationSettings = useCallback(
    async (payload: InstructorNotificationSettingsPayload) => {
      const res = await apiUpdateInstructorNotificationSettings(payload);
      setWorkspace((prev) =>
        prev ? { ...prev, instructorProfile: res.instructorProfile } : prev,
      );
    },
    [],
  );

  const geocodeMissingCoordinates = useCallback(async () => {
    const res = await apiGeocodeMissingCoordinates();
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            instructorProfile: res.instructorProfile ?? prev.instructorProfile,
            branches: res.branches,
            students: res.students,
            lessons: res.lessons,
          }
        : prev,
    );
    return {
      updatedBranches: res.updatedBranches,
      updatedStudents: res.updatedStudents,
    };
  }, []);

  const anonymizeStudent = useCallback(async (id: string) => {
    const res = await apiAnonymizeStudent(id);
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            students: res.students,
            lessons: res.lessons,
            schoolLessons: res.schoolLessons ?? prev.schoolLessons,
          }
        : prev,
    );
  }, []);

  const deleteStudent = useCallback(async (id: string) => {
    const res = await apiDeleteStudent(id);
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            students: res.students,
            lessons: res.lessons,
            schoolLessons: res.schoolLessons ?? prev.schoolLessons,
          }
        : prev,
    );
  }, []);

  const applyRideMutationToWorkspace = useCallback(
    (
      prev: InstructorWorkspaceDto | null,
      res: {
        lessons: PlannedRideDto[];
        schoolLessons?: PlannedRideDto[];
        students?: StudentDto[];
      },
    ): InstructorWorkspaceDto | null => {
      if (!prev) return prev;
      const scopeRides =
        prev.currentUserRole === 'instructor'
          ? res.lessons
          : res.schoolLessons ?? res.lessons;
      const openBillingSyncCount = scopeRides.filter(
        (r) =>
          (r.status === 'completed' || r.status === 'cancelled_billable') &&
          (r.billingSyncStatus ?? 'pending') !== 'synced' &&
          (r.billingSyncStatus ?? 'pending') !== 'ignored',
      ).length;
      return {
        ...prev,
        lessons: res.lessons,
        schoolLessons: res.schoolLessons ?? prev.schoolLessons,
        students: res.students ?? prev.students,
        openBillingSyncCount,
      };
    },
    [],
  );

  const createLesson = useCallback(
    async (payload: UpsertLessonPayload) => {
      const res = await apiCreateLesson(payload);
      setWorkspace((prev) => {
        if (!prev) return prev;
        const activeTarget = targetInstructorId ?? prev.targetInstructorId ?? prev.instructorProfile.id;
        const isCrossInstructorBooking =
          Boolean(payload.targetInstructorId) &&
          Boolean(activeTarget) &&
          payload.targetInstructorId !== activeTarget;
        return {
          ...prev,
          lessons: isCrossInstructorBooking ? prev.lessons : res.lessons,
          schoolLessons: res.schoolLessons ?? prev.schoolLessons,
          students: isCrossInstructorBooking ? prev.students : res.students ?? prev.students,
        };
      });
      if (res.complianceWarnings?.length) {
        pushToast('warning', res.complianceWarnings[0]);
      }
      return { notificationsQueued: res.notificationsQueued ?? 0 };
    },
    [pushToast, targetInstructorId],
  );

  const updateLesson = useCallback(
    async (id: string, payload: UpsertLessonPayload) => {
      const res = await apiUpdateLesson(id, payload);
      setWorkspace((prev) => applyRideMutationToWorkspace(prev, res));
      if (res.complianceWarnings?.length) {
        pushToast('warning', res.complianceWarnings[0]);
      }
    },
    [applyRideMutationToWorkspace, pushToast],
  );

  const patchLessonDetails = useCallback(
    async (
      id: string,
      payload: { lessonTopic?: string | null; internalNotes?: string | null },
    ) => {
      const res = await apiPatchRideDetails(id, payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              lessons: res.lessons,
              schoolLessons: res.schoolLessons ?? prev.schoolLessons,
            }
          : prev,
      );
    },
    [],
  );

  const createTopicTemplate = useCallback(
    async (payload: { category: RideCategory; title: string; sortOrder?: number }) => {
      const res = await apiCreateTopicTemplate(payload);
      setWorkspace((prev) => (prev ? { ...prev, topicTemplates: res.topicTemplates } : prev));
      return res.topicTemplates;
    },
    [],
  );

  const updateTopicTemplate = useCallback(
    async (
      id: string,
      payload: { category?: RideCategory; title?: string; sortOrder?: number },
    ) => {
      const res = await apiUpdateTopicTemplate(id, payload);
      setWorkspace((prev) => (prev ? { ...prev, topicTemplates: res.topicTemplates } : prev));
      return res.topicTemplates;
    },
    [],
  );

  const reorderTopicTemplates = useCallback(
    async (payload: { category: RideCategory; orderedIds: string[] }) => {
      const res = await apiReorderTopicTemplates(payload);
      setWorkspace((prev) => (prev ? { ...prev, topicTemplates: res.topicTemplates } : prev));
      return res.topicTemplates;
    },
    [],
  );

  const deleteTopicTemplate = useCallback(async (id: string) => {
    const res = await apiDeleteTopicTemplate(id);
    setWorkspace((prev) => (prev ? { ...prev, topicTemplates: res.topicTemplates } : prev));
    return res.topicTemplates;
  }, []);

  const searchGapFillers = useCallback(
    async (payload: GapFillerRequestDto) => apiSearchGapFillers(payload),
    [],
  );

  const sendShortNoticeOfferEmail = useCallback(
    async (payload: SendShortNoticeOfferEmailPayload) => apiSendShortNoticeOfferEmail(payload),
    [],
  );

  const updateLessonStatus = useCallback(
    async (
      id: string,
      status: LessonStatus,
      note?: string | null,
      confirmFahrlgOverride?: boolean,
    ) => {
      const res = await apiUpdateLessonStatus(id, status, note, confirmFahrlgOverride);
      setWorkspace((prev) => applyRideMutationToWorkspace(prev, res));
      if (res.complianceWarnings?.length) {
        pushToast('warning', res.complianceWarnings[0]);
      }
    },
    [applyRideMutationToWorkspace, pushToast],
  );

  const syncOfflineSignatures = useCallback(
    async (silent = false): Promise<{ syncedCount: number; failedCount: number }> => {
      if (syncInFlightRef.current) {
        return { syncedCount: 0, failedCount: 0 };
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (!silent) {
          pushToast('warning', 'Aktuell keine Internetverbindung – gepufferte Unterschriften bleiben gespeichert.');
        }
        return { syncedCount: 0, failedCount: loadPendingSignatures().length };
      }
      if (loadPendingSignatures().length === 0) {
        setPendingOfflineSignatures([]);
        return { syncedCount: 0, failedCount: 0 };
      }

      syncInFlightRef.current = true;
      try {
        const result = await flushPendingSignatures((item) =>
          apiSignRideInCar(item.rideId, {
            signatureData: item.signatureData,
            lessonTopic: item.lessonTopic,
            signedAt: item.signedAt,
            ...(item.transmissionUsed !== undefined
              ? { transmissionUsed: item.transmissionUsed }
              : {}),
            ...(item.manualMinutes !== undefined ? { manualMinutes: item.manualMinutes } : {}),
            ...(item.isB197TestDrive !== undefined
              ? { isB197TestDrive: item.isB197TestDrive }
              : {}),
            ...(item.b197TestDriveDurationMin !== undefined
              ? { b197TestDriveDurationMin: item.b197TestDriveDurationMin }
              : {}),
            ...(item.b197TestDriveUrbanRuralConfirmed !== undefined
              ? { b197TestDriveUrbanRuralConfirmed: item.b197TestDriveUrbanRuralConfirmed }
              : {}),
            ...(item.b197TestDrivePassed !== undefined
              ? { b197TestDrivePassed: item.b197TestDrivePassed }
              : {}),
          }),
        );
        setPendingOfflineSignatures(result.remaining);
        if (result.syncedCount > 0 || result.droppedCount > 0) {
          await reloadWorkspace();
        }
        if (result.syncedCount > 0) {
          pushToast(
            'success',
            `${result.syncedCount} offline gepufferte Quittung${result.syncedCount === 1 ? '' : 'en'} erfolgreich synchronisiert.`,
          );
        } else if (!silent && result.failedCount > 0) {
          pushToast(
            'warning',
            `${result.failedCount} gepufferte Unterschrift${result.failedCount === 1 ? '' : 'en'} konnte(n) noch nicht übertragen werden.`,
          );
        }
        return { syncedCount: result.syncedCount, failedCount: result.failedCount };
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [pushToast, reloadWorkspace],
  );

  useEffect(() => {
    if (!user || !isSchoolStaffRole(user.role)) return;
    if (loadPendingSignatures().length > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
      void syncOfflineSignatures(true);
    }
    const handleOnline = () => {
      if (loadPendingSignatures().length > 0) {
        void syncOfflineSignatures(false);
      }
    };
    const handleVisible = () => {
      if (
        document.visibilityState === 'visible' &&
        loadPendingSignatures().length > 0 &&
        (typeof navigator === 'undefined' || navigator.onLine)
      ) {
        void syncOfflineSignatures(true);
      }
    };
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [user, syncOfflineSignatures]);

  const signLessonInCar = useCallback(
    async (
      rideId: string,
      payload: {
        signatureData: string;
        lessonTopic?: string | null;
        studentId?: string;
        instructorId?: string;
        transmissionUsed?: RideTransmissionType | null;
        manualMinutes?: number | null;
        isB197TestDrive?: boolean;
        b197TestDriveDurationMin?: number | null;
        b197TestDriveUrbanRuralConfirmed?: boolean;
        b197TestDrivePassed?: boolean;
        competencyUpdates?: Array<{ competencyKey: string; status: CompetencyStatus }>;
      },
    ): Promise<{ queuedOffline: boolean }> => {
      const signedAt = new Date().toISOString();
      try {
        const res = await apiSignRideInCar(rideId, {
          signatureData: payload.signatureData,
          lessonTopic: payload.lessonTopic,
          signedAt,
          ...(payload.transmissionUsed !== undefined
            ? { transmissionUsed: payload.transmissionUsed }
            : {}),
          ...(payload.manualMinutes !== undefined ? { manualMinutes: payload.manualMinutes } : {}),
          ...(payload.isB197TestDrive !== undefined
            ? { isB197TestDrive: payload.isB197TestDrive }
            : {}),
          ...(payload.b197TestDriveDurationMin !== undefined
            ? { b197TestDriveDurationMin: payload.b197TestDriveDurationMin }
            : {}),
          ...(payload.b197TestDriveUrbanRuralConfirmed !== undefined
            ? { b197TestDriveUrbanRuralConfirmed: payload.b197TestDriveUrbanRuralConfirmed }
            : {}),
          ...(payload.b197TestDrivePassed !== undefined
            ? { b197TestDrivePassed: payload.b197TestDrivePassed }
            : {}),
          ...(payload.competencyUpdates?.length
            ? { competencyUpdates: payload.competencyUpdates }
            : {}),
        });
        const remaining = removePendingSignature(rideId);
        setPendingOfflineSignatures(remaining);
        setWorkspace((prev) => applyRideMutationToWorkspace(prev, res));
        return { queuedOffline: false };
      } catch (err) {
        if (isLikelyNetworkError(err)) {
          const updated = enqueuePendingSignature({
            rideId,
            studentId: payload.studentId,
            instructorId: payload.instructorId,
            signatureData: payload.signatureData,
            lessonTopic: payload.lessonTopic,
            signedAt,
            ...(payload.transmissionUsed !== undefined
              ? { transmissionUsed: payload.transmissionUsed }
              : {}),
            ...(payload.manualMinutes !== undefined ? { manualMinutes: payload.manualMinutes } : {}),
            ...(payload.isB197TestDrive !== undefined
              ? { isB197TestDrive: payload.isB197TestDrive }
              : {}),
            ...(payload.b197TestDriveDurationMin !== undefined
              ? { b197TestDriveDurationMin: payload.b197TestDriveDurationMin }
              : {}),
            ...(payload.b197TestDriveUrbanRuralConfirmed !== undefined
              ? { b197TestDriveUrbanRuralConfirmed: payload.b197TestDriveUrbanRuralConfirmed }
              : {}),
            ...(payload.b197TestDrivePassed !== undefined
              ? { b197TestDrivePassed: payload.b197TestDrivePassed }
              : {}),
          });
          setPendingOfflineSignatures(updated);
          return { queuedOffline: true };
        }
        throw err;
      }
    },
    [applyRideMutationToWorkspace],
  );

  const resetLessonSignature = useCallback(
    async (rideId: string, reason: string): Promise<void> => {
      const res = await apiResetRideSignature(rideId, reason);
      const remaining = removePendingSignature(rideId);
      setPendingOfflineSignatures(remaining);
      setWorkspace((prev) => applyRideMutationToWorkspace(prev, res));
    },
    [applyRideMutationToWorkspace],
  );

  const deleteLesson = useCallback(async (id: string) => {
    const res = await apiDeleteLesson(id);
    setWorkspace((prev) =>
      prev
        ? {
            ...prev,
            lessons: res.lessons,
            schoolLessons: res.schoolLessons ?? prev.schoolLessons,
            students: res.students ?? prev.students,
          }
        : prev,
    );
  }, []);

  const createExamSession = useCallback(
    async (payload: CreateExamSessionPayload): Promise<CreateExamSessionResponse> => {
      const res = await apiCreateExamSession(payload);
      await reloadWorkspace();
      if (res.complianceWarnings?.length) {
        pushToast('warning', res.complianceWarnings[0]);
      }
      return res;
    },
    [reloadWorkspace, pushToast],
  );

  const deleteExamSession = useCallback(
    async (sessionId: string): Promise<void> => {
      await apiDeleteExamSession(sessionId);
      await reloadWorkspace();
    },
    [reloadWorkspace],
  );

  const recordExamResult = useCallback(
    async (
      rideId: string,
      payload: RecordExamResultPayload,
      sessionId?: string | null,
    ): Promise<RecordExamResultResponse> => {
      const res = await apiRecordExamResult(rideId, payload, sessionId);
      await reloadWorkspace();
      return res;
    },
    [reloadWorkspace],
  );

  const checkScheduleTimeBlockConflicts = useCallback(
    async (payload: {
      instructorId?: string | null;
      blockDate: string;
      startTime: string;
      endTime: string;
      bufferBeforeMin?: number;
      bufferAfterMin?: number;
    }): Promise<ScheduleTimeBlockConflictRideDto[]> => {
      const res = await apiCheckScheduleTimeBlockConflicts(payload);
      return res.conflictingRides;
    },
    [],
  );

  const createScheduleTimeBlock = useCallback(
    async (
      payload: CreateScheduleTimeBlockPayload,
    ): Promise<ScheduleTimeBlockMutationResponseDto> => {
      const res = await apiCreateScheduleTimeBlock(payload);
      setWorkspace((prev) =>
        prev ? { ...prev, scheduleTimeBlocks: res.blocks } : prev,
      );
      return res;
    },
    [],
  );

  const updateScheduleTimeBlock = useCallback(
    async (
      id: string,
      payload: UpdateScheduleTimeBlockPayload,
    ): Promise<ScheduleTimeBlockMutationResponseDto> => {
      const res = await apiUpdateScheduleTimeBlock(id, payload);
      setWorkspace((prev) =>
        prev ? { ...prev, scheduleTimeBlocks: res.blocks } : prev,
      );
      return res;
    },
    [],
  );

  const deleteScheduleTimeBlock = useCallback(async (id: string): Promise<void> => {
    const res = await apiDeleteScheduleTimeBlock(id);
    setWorkspace((prev) =>
      prev ? { ...prev, scheduleTimeBlocks: res.blocks } : prev,
    );
  }, []);

  const copyPrevWeekScheduleTimeBlocks = useCallback(
    async (
      payload: CopyPrevWeekTimeBlocksPayload,
    ): Promise<CopyPrevWeekTimeBlocksResponseDto> => {
      const res = await apiCopyPrevWeekScheduleTimeBlocks(payload);
      if (res.blocks) {
        setWorkspace((prev) =>
          prev ? { ...prev, scheduleTimeBlocks: res.blocks } : prev,
        );
      }
      return res;
    },
    [],
  );

  const syncLatestAiPlanJobRef = useRef<(explicitJobId?: string | null) => Promise<void>>(
    async () => undefined,
  );

  const clearAiJobState = useCallback(() => {
    const prevJobId = activeJobIdRef.current ?? aiJobState?.jobId ?? null;
    pollRunIdRef.current += 1;
    activeJobIdRef.current = null;
    wakePollRef.current?.();
    if (user?.id) clearStoredAiJobMeta(user.id);
    if (prevJobId) {
      void apiAcknowledgeAiPlanJob(prevJobId).catch(() => undefined);
    }
    setAiJobState(null);
  }, [aiJobState?.jobId, user?.id]);

  const cancelAiPlanJob = useCallback(async () => {
    const jobId = activeJobIdRef.current ?? aiJobState?.jobId ?? null;
    pollRunIdRef.current += 1;
    activeJobIdRef.current = null;
    wakePollRef.current?.();
    if (user?.id) clearStoredAiJobMeta(user.id);
    setAiJobState((prev) =>
      prev
        ? {
            ...prev,
            status: 'cancelled',
            phase: 'cancelled',
            phaseLabel: 'KI-Planung abgebrochen',
            phaseDetail: null,
            errorCode: 'CANCELLED',
            error: 'KI-Planung wurde abgebrochen.',
          }
        : null,
    );
    if (jobId) {
      await apiCancelAiPlanJob(jobId).catch(() => undefined);
    }
  }, [aiJobState?.jobId, user?.id]);

  const runPollLoopForJob = useCallback(
    async (params: {
      jobId: string;
      instructorId: string;
      initialReasoningOffset: number;
      initialElapsedMs: number;
      initialAttempt?: number;
      initialAttemptElapsedMs?: number;
      initialTimeoutMs: number;
      requestParams: AiJobUiState['requestParams'];
      myRunId: number;
      fromBackgroundResume: boolean;
    }): Promise<AiPlanProposal> => {
      const { jobId, myRunId } = params;
      const clientStartAt = Date.now() - Math.max(0, params.initialElapsedMs);
      let currentAttempt = params.initialAttempt ?? 1;
      let clientAttemptStartAt =
        Date.now() - Math.max(0, params.initialAttemptElapsedMs ?? params.initialElapsedMs);
      let reasoningOffset = Math.max(0, Math.floor(params.initialReasoningOffset));
      let transientErrorCount = 0;
      let visibleOutageStartedAt: number | null = null;
      let currentTimeoutMs = params.initialTimeoutMs || 300_000;

      const clockTimer = window.setInterval(() => {
        if (pollRunIdRef.current !== myRunId) return;
        const now = Date.now();
        setAiJobState((prev) =>
          prev && prev.status === 'running'
            ? {
                ...prev,
                elapsedMs: now - clientStartAt,
                attemptElapsedMs: now - clientAttemptStartAt,
              }
            : prev,
        );
      }, 1_000);

      try {
        while (pollRunIdRef.current === myRunId) {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            await waitUntilWakeOrDelay(
              1_050,
              () => pollRunIdRef.current !== myRunId,
              (fn) => {
                wakePollRef.current = fn;
              },
            );
            continue;
          }

          let poll: AiPlanJobPollResponseDto;
          try {
            poll = await apiPollAiPlanJob(jobId, reasoningOffset);
            transientErrorCount = 0;
            visibleOutageStartedAt = null;
          } catch (err) {
            if (pollRunIdRef.current !== myRunId) {
              throw new Error('KI-Planung wurde abgebrochen.');
            }
            const status = err instanceof ApiError ? err.status : 0;
            const isPermanent = status === 401 || status === 403 || status === 404;
            if (!isPermanent) {
              transientErrorCount += 1;
              if (visibleOutageStartedAt === null) {
                visibleOutageStartedAt = Date.now();
              }
              const outageMs = Date.now() - visibleOutageStartedAt;
              const maxOutageMs = Math.max(120_000, currentTimeoutMs + 90_000);
              if (outageMs < maxOutageMs) {
                setAiJobState((prev) =>
                  prev && prev.status === 'running'
                    ? {
                        ...prev,
                        phaseDetail:
                          'Verbindung wird nach App-Wechsel wiederhergestellt…',
                        elapsedMs: Date.now() - clientStartAt,
                        attemptElapsedMs: Date.now() - clientAttemptStartAt,
                      }
                    : prev,
                );
                const retryDelay =
                  transientErrorCount <= 1 ? 1_500 : transientErrorCount === 2 ? 3_000 : 5_000;
                await waitUntilWakeOrDelay(
                  retryDelay,
                  () => pollRunIdRef.current !== myRunId,
                  (fn) => {
                    wakePollRef.current = fn;
                  },
                );
                continue;
              }
            }

            const errMsg =
              err instanceof Error
                ? err.message
                : 'Verbindung beim Abrufen des Planungsstatus verloren.';
            activeJobIdRef.current = null;
            if (user?.id && isPermanent) clearStoredAiJobMeta(user.id);
            setAiJobState((prev) =>
              prev
                ? {
                    ...prev,
                    status: 'failed',
                    phase: 'failed',
                    phaseLabel: 'Statusabfrage fehlgeschlagen',
                    error: errMsg,
                    errorCode:
                      err instanceof ApiError && err.code
                        ? err.code
                        : status === 0
                          ? 'POLL_NETWORK_ERROR'
                          : `HTTP_${status}`,
                    httpStatus: status || null,
                    elapsedMs: Date.now() - clientStartAt,
                    attemptElapsedMs: Date.now() - clientAttemptStartAt,
                  }
                : prev,
            );
            throw err;
          }

          if (pollRunIdRef.current !== myRunId) {
            throw new Error('KI-Planung wurde abgebrochen.');
          }

          currentTimeoutMs = poll.timeoutMs || currentTimeoutMs;
          reasoningOffset = poll.reasoningOffset;
          const now = Date.now();
          const pollAttemptElapsedMs =
            typeof poll.attemptElapsedMs === 'number'
              ? Math.max(0, poll.attemptElapsedMs)
              : poll.elapsedMs;
          if (poll.attempt !== currentAttempt) {
            currentAttempt = poll.attempt;
            clientAttemptStartAt = now - pollAttemptElapsedMs;
          } else if (pollAttemptElapsedMs > now - clientAttemptStartAt + 2_000) {
            clientAttemptStartAt = now - pollAttemptElapsedMs;
          }
          const resolvedRequestParams: AiJobUiState['requestParams'] = {
            rangeStart: params.requestParams.rangeStart || poll.rangeStart || '',
            rangeEnd: params.requestParams.rangeEnd || poll.rangeEnd || '',
            selectedStudentIds: params.requestParams.selectedStudentIds,
            customInstructionLength: params.requestParams.customInstructionLength,
          };

          setAiJobState((prev) => {
            const baseText = prev?.reasoningText ?? '';
            const appendedText = poll.reasoningDelta
              ? (baseText + poll.reasoningDelta).slice(0, 64_000)
              : baseText;
            return {
              jobId: poll.jobId,
              status: poll.status,
              phase: poll.phase,
              phaseLabel: poll.phaseLabel,
              phaseDetail: poll.phaseDetail ?? null,
              attempt: poll.attempt,
              maxRepairPasses: poll.maxRepairPasses ?? prev?.maxRepairPasses ?? 5,
              model: poll.model ?? null,
              reasoningEffort: poll.reasoningEffort ?? null,
              timeoutMs: poll.timeoutMs,
              studentCount: poll.studentCount,
              geocodingProgress: poll.geocodingProgress ?? null,
              detectedRidesCount: poll.detectedRidesCount,
              reasoningChars: poll.reasoningChars,
              reasoningText: appendedText,
              reasoningTruncated: poll.reasoningTruncated,
              elapsedMs: Math.max(poll.elapsedMs, now - clientStartAt),
              attemptElapsedMs: Math.max(pollAttemptElapsedMs, now - clientAttemptStartAt),
              phaseTimings: poll.phaseTimings,
              error: poll.error ?? null,
              errorCode: poll.errorCode ?? null,
              httpStatus: null,
              diagnosticReportId: poll.diagnosticReportId ?? null,
              diagnosticReportCode: poll.diagnosticReportCode ?? null,
              requestParams: resolvedRequestParams,
            };
          });

          if (poll.status === 'completed' && poll.proposal) {
            activeJobIdRef.current = null;
            stagedProposalJobIdRef.current = poll.jobId;
            if (user?.id) clearStoredAiJobMeta(user.id);
            setStagedProposalState(poll.proposal);
            setAiJobState(null);
            void apiGetInstructorWorkspace()
              .then((ws) => setWorkspace(ws))
              .catch(() => {});
            if (params.fromBackgroundResume) {
              pushToast(
                poll.proposal.usedFallback ? 'warning' : 'success',
                poll.proposal.usedFallback
                  ? 'Hintergrund-Planung mit lokalem Optimierungs-Fallback fertiggestellt.'
                  : `KI-Planung fertig (${poll.proposal.lessons.length} Fahrstunden vorgeschlagen).`,
              );
            }
            return poll.proposal;
          }

          if (poll.status === 'cancelled') {
            activeJobIdRef.current = null;
            if (user?.id) clearStoredAiJobMeta(user.id);
            throw new Error('KI-Planung wurde abgebrochen.');
          }

          if (poll.status === 'failed') {
            activeJobIdRef.current = null;
            if (user?.id) clearStoredAiJobMeta(user.id);
            const failMsg = poll.error || 'KI-Planung fehlgeschlagen.';
            if (params.fromBackgroundResume) {
              pushToast('error', failMsg);
            }
            throw new Error(failMsg);
          }

          await waitUntilWakeOrDelay(
            1_050,
            () => pollRunIdRef.current !== myRunId,
            (fn) => {
              wakePollRef.current = fn;
            },
          );
        }

        throw new Error('KI-Planung wurde abgebrochen.');
      } finally {
        wakePollRef.current = null;
        window.clearInterval(clockTimer);
      }
    },
    [pushToast, user?.id],
  );

  const generateAiPlan = useCallback(
    async (payload: {
      rangeStart: string;
      rangeEnd: string;
      selectedStudentIds?: string[];
      customInstruction?: string;
      planningOptions?: AiPlanningOptions;
    }) => {
      const myRunId = pollRunIdRef.current + 1;
      pollRunIdRef.current = myRunId;
      activeJobIdRef.current = null;
      stagedProposalJobIdRef.current = null;
      const clientStartAt = Date.now();
      const requestParams = {
        rangeStart: payload.rangeStart,
        rangeEnd: payload.rangeEnd,
        selectedStudentIds: payload.selectedStudentIds,
        customInstructionLength: payload.customInstruction?.trim().length ?? 0,
      };

      setAiJobState({
        jobId: null,
        status: 'running',
        phase: 'queued',
        phaseLabel: 'KI-Planung wird gestartet',
        phaseDetail: null,
        attempt: 1,
        maxRepairPasses: 5,
        model: null,
        reasoningEffort: null,
        timeoutMs: 300_000,
        studentCount: payload.selectedStudentIds?.length ?? 0,
        geocodingProgress: null,
        detectedRidesCount: 0,
        reasoningChars: 0,
        reasoningText: '',
        reasoningTruncated: false,
        elapsedMs: 0,
        attemptElapsedMs: 0,
        phaseTimings: {},
        error: null,
        errorCode: null,
        httpStatus: null,
        diagnosticReportId: null,
        diagnosticReportCode: null,
        requestParams,
      });

      try {
        const started = await apiStartAiPlanJob(payload);
        if (pollRunIdRef.current !== myRunId) {
          throw new Error('KI-Planung wurde abgebrochen.');
        }

        const effectiveInstrId =
          workspace?.targetInstructorId ?? workspace?.instructorProfile.id ?? user?.id ?? '';
        activeJobIdRef.current = started.jobId;
        if (user?.id) {
          saveStoredAiJobMeta(user.id, {
            jobId: started.jobId,
            instructorId: effectiveInstrId,
            rangeStart: payload.rangeStart,
            rangeEnd: payload.rangeEnd,
            selectedStudentIds: payload.selectedStudentIds,
            customInstructionLength: requestParams.customInstructionLength,
            startedAt: clientStartAt,
          });
        }

        setAiJobState((prev) =>
          prev
            ? {
                ...prev,
                jobId: started.jobId,
                status: started.status,
                phase: started.phase,
                phaseLabel: started.phaseLabel,
                studentCount: started.studentCount,
                timeoutMs: started.timeoutMs,
              }
            : prev,
        );

        return await runPollLoopForJob({
          jobId: started.jobId,
          instructorId: effectiveInstrId,
          initialReasoningOffset: 0,
          initialElapsedMs: Date.now() - clientStartAt,
          initialAttempt: 1,
          initialAttemptElapsedMs: Date.now() - clientStartAt,
          initialTimeoutMs: started.timeoutMs,
          requestParams,
          myRunId,
          fromBackgroundResume: false,
        });
      } catch (err) {
        activeJobIdRef.current = null;
        if (pollRunIdRef.current === myRunId) {
          const msg = err instanceof Error ? err.message : 'KI-Planung fehlgeschlagen.';
          const status = err instanceof ApiError ? err.status : null;
          setAiJobState((prev) =>
            prev && prev.status === 'running'
              ? {
                  ...prev,
                  status: 'failed',
                  phase: 'failed',
                  phaseLabel: 'KI-Planung fehlgeschlagen',
                  error: msg,
                  errorCode:
                    err instanceof ApiError && err.code
                      ? err.code
                      : status === 0
                        ? 'NETWORK_TIMEOUT'
                        : 'CLIENT_REQUEST_ERROR',
                  httpStatus: status,
                  elapsedMs: Date.now() - clientStartAt,
                  attemptElapsedMs: Date.now() - clientStartAt,
                }
              : prev,
          );
        }
        throw err;
      }
    },
    [
      runPollLoopForJob,
      user?.id,
      workspace?.instructorProfile.id,
      workspace?.targetInstructorId,
    ],
  );

  const syncLatestAiPlanJob = useCallback(
    async (explicitJobId?: string | null) => {
      if (!user || !isSchoolStaffRole(user.role)) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      const currentActiveId = activeJobIdRef.current;
      if (currentActiveId && (!explicitJobId || explicitJobId === currentActiveId)) {
        wakePollRef.current?.();
        return;
      }
      if (syncLatestInFlightRef.current) return;

      syncLatestInFlightRef.current = true;
      try {
        const effectiveInstrId =
          workspace?.targetInstructorId ?? workspace?.instructorProfile.id ?? targetInstructorId ?? user.id;
        const stored = loadStoredAiJobMeta(user.id);
        const storedMatchesInstr =
          stored && (!stored.instructorId || stored.instructorId === effectiveInstrId)
            ? stored
            : null;
        const requestedId = explicitJobId ?? storedMatchesInstr?.jobId ?? null;

        let poll: AiPlanJobPollResponseDto | null = null;
        if (requestedId) {
          try {
            poll = await apiPollAiPlanJob(requestedId, 0);
          } catch (err) {
            if (!(err instanceof ApiError && err.status === 404)) {
              return;
            }
          }
        }
        if (!poll) {
          const latestRes = await apiGetLatestAiPlanJob(0);
          poll = latestRes.job;
        }
        if (!poll) {
          if (storedMatchesInstr && !activeJobIdRef.current) {
            clearStoredAiJobMeta(user.id);
          }
          return;
        }
        if (poll.acknowledgedAt || poll.status === 'cancelled') {
          if (storedMatchesInstr?.jobId === poll.jobId) {
            clearStoredAiJobMeta(user.id);
          }
          return;
        }

        const requestParams: AiJobUiState['requestParams'] = {
          rangeStart: poll.rangeStart || storedMatchesInstr?.rangeStart || '',
          rangeEnd: poll.rangeEnd || storedMatchesInstr?.rangeEnd || '',
          selectedStudentIds: storedMatchesInstr?.selectedStudentIds,
          customInstructionLength: storedMatchesInstr?.customInstructionLength ?? 0,
        };

        if (poll.status === 'completed' && poll.proposal) {
          if (stagedProposalJobIdRef.current === poll.jobId) return;
          activeJobIdRef.current = null;
          stagedProposalJobIdRef.current = poll.jobId;
          clearStoredAiJobMeta(user.id);
          setAiJobState(null);
          setStagedProposalState(poll.proposal);
          pushToast(
            poll.proposal.usedFallback ? 'warning' : 'success',
            poll.proposal.usedFallback
              ? 'Hintergrund-Planung mit lokalem Optimierungs-Fallback fertiggestellt.'
              : `KI-Planung fertig (${poll.proposal.lessons.length} Fahrstunden vorgeschlagen).`,
          );
          void apiGetInstructorWorkspace()
            .then((ws) => setWorkspace(ws))
            .catch(() => {});
          return;
        }

        if (poll.status === 'failed') {
          activeJobIdRef.current = null;
          clearStoredAiJobMeta(user.id);
          setAiJobState((prev) =>
            prev?.jobId === poll.jobId && prev.status === 'failed'
              ? prev
              : {
                  jobId: poll.jobId,
                  status: 'failed',
                  phase: poll.phase,
                  phaseLabel: poll.phaseLabel,
                  phaseDetail: poll.phaseDetail ?? null,
                  attempt: poll.attempt,
                  maxRepairPasses: poll.maxRepairPasses ?? 5,
                  model: poll.model ?? null,
                  reasoningEffort: poll.reasoningEffort ?? null,
                  timeoutMs: poll.timeoutMs,
                  studentCount: poll.studentCount,
                  geocodingProgress: poll.geocodingProgress ?? null,
                  detectedRidesCount: poll.detectedRidesCount,
                  reasoningChars: poll.reasoningChars,
                  reasoningText: poll.reasoningDelta ?? '',
                  reasoningTruncated: poll.reasoningTruncated,
                  elapsedMs: poll.elapsedMs,
                  attemptElapsedMs: poll.attemptElapsedMs ?? poll.elapsedMs,
                  phaseTimings: poll.phaseTimings,
                  error: poll.error ?? 'KI-Planung fehlgeschlagen.',
                  errorCode: poll.errorCode ?? null,
                  httpStatus: null,
                  diagnosticReportId: poll.diagnosticReportId ?? null,
                  diagnosticReportCode: poll.diagnosticReportCode ?? null,
                  requestParams,
                },
          );
          return;
        }

        if (poll.status === 'running') {
          if (activeJobIdRef.current === poll.jobId) {
            wakePollRef.current?.();
            return;
          }
          const myRunId = pollRunIdRef.current + 1;
          pollRunIdRef.current = myRunId;
          activeJobIdRef.current = poll.jobId;
          saveStoredAiJobMeta(user.id, {
            jobId: poll.jobId,
            instructorId: effectiveInstrId,
            rangeStart: requestParams.rangeStart,
            rangeEnd: requestParams.rangeEnd,
            selectedStudentIds: requestParams.selectedStudentIds,
            customInstructionLength: requestParams.customInstructionLength,
            startedAt: Date.now() - poll.elapsedMs,
          });
          setAiJobState({
            jobId: poll.jobId,
            status: 'running',
            phase: poll.phase,
            phaseLabel: poll.phaseLabel,
            phaseDetail: poll.phaseDetail ?? null,
            attempt: poll.attempt,
            maxRepairPasses: poll.maxRepairPasses ?? 5,
            model: poll.model ?? null,
            reasoningEffort: poll.reasoningEffort ?? null,
            timeoutMs: poll.timeoutMs,
            studentCount: poll.studentCount,
            geocodingProgress: poll.geocodingProgress ?? null,
            detectedRidesCount: poll.detectedRidesCount,
            reasoningChars: poll.reasoningChars,
            reasoningText: poll.reasoningDelta ?? '',
            reasoningTruncated: poll.reasoningTruncated,
            elapsedMs: poll.elapsedMs,
            attemptElapsedMs: poll.attemptElapsedMs ?? poll.elapsedMs,
            phaseTimings: poll.phaseTimings,
            error: null,
            errorCode: null,
            httpStatus: null,
            diagnosticReportId: poll.diagnosticReportId ?? null,
            diagnosticReportCode: poll.diagnosticReportCode ?? null,
            requestParams,
          });
          void runPollLoopForJob({
            jobId: poll.jobId,
            instructorId: effectiveInstrId,
            initialReasoningOffset: poll.reasoningOffset,
            initialElapsedMs: poll.elapsedMs,
            initialAttempt: poll.attempt,
            initialAttemptElapsedMs: poll.attemptElapsedMs ?? poll.elapsedMs,
            initialTimeoutMs: poll.timeoutMs,
            requestParams,
            myRunId,
            fromBackgroundResume: true,
          }).catch(() => undefined);
        }
      } catch {
        // Ignore transient sync errors when returning to app
      } finally {
        syncLatestInFlightRef.current = false;
      }
    },
    [
      pushToast,
      runPollLoopForJob,
      targetInstructorId,
      user,
      workspace?.instructorProfile.id,
      workspace?.targetInstructorId,
    ],
  );

  syncLatestAiPlanJobRef.current = syncLatestAiPlanJob;

  const loadedInstructorForJobSync =
    workspace?.targetInstructorId ?? workspace?.instructorProfile.id ?? null;

  useEffect(() => {
    if (!user || !isSchoolStaffRole(user.role) || !loadedInstructorForJobSync) return;
    if (lastSyncedTargetRef.current === loadedInstructorForJobSync) return;
    lastSyncedTargetRef.current = loadedInstructorForJobSync;
    const explicitJobId = pendingPlannerJobIdRef.current;
    pendingPlannerJobIdRef.current = null;
    void syncLatestAiPlanJob(explicitJobId);
  }, [user, loadedInstructorForJobSync, syncLatestAiPlanJob]);

  useEffect(() => {
    if (typeof window === 'undefined' || !user || !isSchoolStaffRole(user.role)) return undefined;
    const handleForeground = () => {
      if (document.visibilityState === 'hidden') return;
      void syncLatestAiPlanJob();
    };
    document.addEventListener('visibilitychange', handleForeground);
    window.addEventListener('pageshow', handleForeground);
    window.addEventListener('online', handleForeground);
    return () => {
      document.removeEventListener('visibilitychange', handleForeground);
      window.removeEventListener('pageshow', handleForeground);
      window.removeEventListener('online', handleForeground);
    };
  }, [user, syncLatestAiPlanJob]);

  const acceptStagedProposal = useCallback(
    async (
      mode: 'draft' | 'confirmed',
      lessonsSubset?: PlannedRideDto[],
      options?: { sendCreationEmail?: boolean; isPublished?: boolean },
    ): Promise<{ notificationsQueued: number; planBatch?: AiPlanningBatchDto | null }> => {
      const sourceLessons = lessonsSubset ?? stagedProposal?.lessons ?? [];
      if (sourceLessons.length === 0) return { notificationsQueued: 0 };

      const effectiveIsPublished = options?.isPublished ?? mode !== 'draft';
      const batchPayload: UpsertLessonPayload[] = sourceLessons.map((l) => ({
        studentId: l.studentId,
        branchId: l.branchId,
        vehicleId: l.vehicleId,
        secondaryVehicleId: l.secondaryVehicleId,
        transmission: l.transmission,
        category: l.category,
        date: l.date,
        startTime: l.startTime,
        endTime: l.endTime,
        pickupType: l.pickupType,
        pickupLabel: l.pickupLabel,
        pickupAddress: l.pickupAddress,
        pickupLat: l.pickupLat,
        pickupLng: l.pickupLng,
        dropoffType: l.dropoffType,
        dropoffLabel: l.dropoffLabel,
        dropoffAddress: l.dropoffAddress,
        dropoffLat: l.dropoffLat,
        dropoffLng: l.dropoffLng,
        estimatedDeadheadMin: l.estimatedDeadheadMin,
        estimatedDeadheadKm: l.estimatedDeadheadKm,
        status: mode,
        isPublished: effectiveIsPublished,
        buddyHandoverRideId: l.buddyHandoverRideId ?? null,
        lessonTopic: l.lessonTopic ?? null,
        aiNote: l.aiNote,
        source: 'ai',
      }));

      const dates = sourceLessons.map((l) => l.date).sort();
      const res = await apiBatchCreateLessons({
        lessons: batchPayload,
        status: mode,
        isPublished: effectiveIsPublished,
        sendCreationEmail:
          effectiveIsPublished && mode === 'confirmed' ? options?.sendCreationEmail : false,
        batchMeta: {
          periodStart: stagedProposal?.periodStart ?? dates[0],
          periodEnd: stagedProposal?.periodEnd ?? dates[dates.length - 1],
          promptVersionNumber: stagedProposal?.promptVersionNumber ?? null,
          usedModel: stagedProposal?.usedModel ?? null,
        },
      });
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              lessons: res.lessons,
              schoolLessons: res.schoolLessons ?? prev.schoolLessons,
              students: res.students ?? prev.students,
              recentPlanBatches: res.recentPlanBatches ?? prev.recentPlanBatches,
            }
          : prev,
      );
      setLastAcceptedPlanBatch(res.planBatch ?? null);
      setStagedProposal(null);
      setActiveTab('calendar');
      return {
        notificationsQueued: res.notificationsQueued ?? 0,
        planBatch: res.planBatch ?? null,
      };
    },
    [stagedProposal, setStagedProposal],
  );

  const publishRides = useCallback(
    async (payload: PublishRidesPayload): Promise<PublishRidesResponseDto> => {
      const res = await apiPublishRides(payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              lessons: res.lessons,
              schoolLessons: res.schoolLessons ?? prev.schoolLessons,
            }
          : prev,
      );
      return res;
    },
    [],
  );

  const createRideBuddy = useCallback(
    async (payload: {
      studentAId: string;
      studentBId: string;
      notes?: string | null;
    }): Promise<StudentRideBuddyDto[]> => {
      const res = await apiCreateRideBuddy(payload);
      setWorkspace((prev) => (prev ? { ...prev, rideBuddies: res.rideBuddies } : prev));
      return res.rideBuddies;
    },
    [],
  );

  const deleteRideBuddy = useCallback(async (id: string): Promise<StudentRideBuddyDto[]> => {
    const res = await apiDeleteRideBuddy(id);
    setWorkspace((prev) => (prev ? { ...prev, rideBuddies: res.rideBuddies } : prev));
    return res.rideBuddies;
  }, []);

  const updateStudentMilestones = useCallback(
    async (
      studentId: string,
      payload: UpdateStudentMilestonesPayload,
    ): Promise<StudentDto | null> => {
      const res = await apiUpdateStudentMilestones(studentId, payload);
      setWorkspace((prev) => (prev ? { ...prev, students: res.students } : prev));
      return res.student;
    },
    [],
  );

  const dismissLastAcceptedPlanBatch = useCallback(() => {
    setLastAcceptedPlanBatch(null);
  }, []);

  const listAiPlanBatches = useCallback(async (days = 7): Promise<AiPlanningBatchDto[]> => {
    const res = await apiListAiPlanBatches({ days });
    setWorkspace((prev) =>
      prev ? { ...prev, recentPlanBatches: res.batches } : prev,
    );
    return res.batches;
  }, []);

  const previewAiPlanRollback = useCallback(
    async (batchId: string): Promise<AiPlanRollbackPreviewDto> => {
      return apiPreviewAiPlanRollback(batchId);
    },
    [],
  );

  const executeAiPlanRollback = useCallback(
    async (
      batchId: string,
      payload?: AiPlanRollbackPayload,
    ): Promise<AiPlanRollbackResponseDto> => {
      const res = await apiExecuteAiPlanRollback(batchId, payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              lessons: res.lessons,
              schoolLessons: res.schoolLessons ?? prev.schoolLessons,
              students: res.students ?? prev.students,
              recentPlanBatches: res.batches,
            }
          : prev,
      );
      setLastAcceptedPlanBatch((prev) => {
        if (!prev || prev.id !== batchId) return prev;
        if (!res.batch || res.batch.status === 'reverted' || res.batch.remainingRidesCount === 0) {
          return null;
        }
        return res.batch;
      });
      return res;
    },
    [],
  );

  const previewInstructorAbsence = useCallback(
    async (
      instructorId: string,
      payload: InstructorAbsencePreviewPayload,
    ): Promise<InstructorAbsencePreviewResponseDto> =>
      apiPreviewInstructorAbsence(instructorId, payload),
    [],
  );

  const applyInstructorAbsence = useCallback(
    async (
      instructorId: string,
      payload: InstructorAbsenceApplyPayload,
    ): Promise<InstructorAbsenceApplyResponseDto> => {
      const res = await apiApplyInstructorAbsence(instructorId, payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              lessons: res.lessons,
              schoolLessons: res.schoolLessons ?? prev.schoolLessons,
              scheduleTimeBlocks: res.scheduleTimeBlocks ?? prev.scheduleTimeBlocks,
            }
          : prev,
      );
      return res;
    },
    [],
  );

  const previewRideSeries = useCallback(
    async (payload: RideSeriesPayload): Promise<RideSeriesPreviewResponseDto> =>
      apiPreviewRideSeries(payload),
    [],
  );

  const createRideSeries = useCallback(
    async (payload: RideSeriesPayload): Promise<RideSeriesCreateResponseDto> => {
      const res = await apiCreateRideSeries(payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              lessons: res.lessons,
              schoolLessons: res.schoolLessons ?? prev.schoolLessons,
              students: res.students ?? prev.students,
            }
          : prev,
      );
      return res;
    },
    [],
  );

  const updateRideSeriesFuture = useCallback(
    async (
      seriesId: string,
      payload: RideSeriesFutureUpdatePayload,
    ): Promise<RideSeriesFutureMutationResponseDto> => {
      const res = await apiUpdateRideSeriesFuture(seriesId, payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              lessons: res.lessons,
              schoolLessons: res.schoolLessons ?? prev.schoolLessons,
              students: res.students ?? prev.students,
            }
          : prev,
      );
      return res;
    },
    [],
  );

  const cancelRideSeriesFuture = useCallback(
    async (
      seriesId: string,
      payload: Parameters<typeof apiCancelRideSeriesFuture>[1],
    ): Promise<RideSeriesFutureMutationResponseDto> => {
      const res = await apiCancelRideSeriesFuture(seriesId, payload);
      setWorkspace((prev) =>
        prev
          ? {
              ...prev,
              lessons: res.lessons,
              schoolLessons: res.schoolLessons ?? prev.schoolLessons,
              students: res.students ?? prev.students,
            }
          : prev,
      );
      return res;
    },
    [],
  );

  return (
    <InstructorContext.Provider
      value={{
        workspace,
        isLoading,
        loadError,
        canManageSchool,
        canSwitchInstructor,
        targetInstructorId,
        setTargetInstructorId,
        activeTab,
        setActiveTab,
        selectedDate,
        setSelectedDate,
        pendingGapFillerTarget,
        clearPendingGapFillerTarget,
        stagedProposal,
        setStagedProposal,
        reloadWorkspace,
        updateInstructorProfile,
        updateNotificationSettings,
        syncStudents,
        createBranch,
        updateBranch,
        deleteBranch,
        createStudentLocation,
        updateStudentLocation,
        deleteStudentLocation,
        createSpecialLocation,
        updateSpecialLocation,
        deleteSpecialLocation,
        createVehicle,
        updateVehicle,
        deleteVehicle,
        setVehicleElectricProfile,
        checkVehicleBlockerConflicts,
        createVehicleBlocker,
        updateVehicleBlocker,
        deleteVehicleBlocker,
        setVehicleAvailabilityMode,
        checkVehicleAvailabilityConflicts,
        createVehicleAvailabilityRule,
        applyAlternatingVehicleWizard,
        updateVehicleAvailabilityRule,
        deleteVehicleAvailabilityRule,
        setOpenBillingSyncCount,
        updateWorkRules,
        updateSchoolFahrlgCompliance,
        updateSchoolAutoSlotSwap,
        updateSchoolCancellationPolicy,
        openBookingSlots,
        slotRequests,
        pendingSlotRequestsCount,
        reloadSlotRequests,
        createOpenBookingSlot,
        deleteOpenBookingSlot,
        approveSlotRequest,
        rejectSlotRequest,
        updateSchoolNightRideRules,
        updateSchoolSpecialRideChains,
        updateSchoolB197Guard,
        updateSchoolStudentPortalAvailability,
        issueB197Certificate,
        updateTrafficProfile,
        applyTrafficCalibration,
        submitLessonTrafficFeedback,
        updateSchoolReminderDefaults,
        findBestSlots,
        updateSchoolCompetencyAreas,
        updateStudentCompetencies,
        createBlockedPeriod,
        deleteBlockedPeriod,
        toggleStudentFavorite,
        bulkSetStudentFavorites,
        applyHandoff,
        createStudent,
        quickCreateStudent,
        updateStudent,
        archiveStudent,
        restoreStudent,
        requestStudentAvailability,
        anonymizeStudent,
        deleteStudent,
        geocodeMissingCoordinates,
        createLesson,
        updateLesson,
        patchLessonDetails,
        updateLessonStatus,
        signLessonInCar,
        resetLessonSignature,
        syncOfflineSignatures,
        pendingOfflineSignatures,
        deleteLesson,
        createExamSession,
        deleteExamSession,
        recordExamResult,
        checkScheduleTimeBlockConflicts,
        createScheduleTimeBlock,
        updateScheduleTimeBlock,
        deleteScheduleTimeBlock,
        copyPrevWeekScheduleTimeBlocks,
        createTopicTemplate,
        updateTopicTemplate,
        reorderTopicTemplates,
        deleteTopicTemplate,
        searchGapFillers,
        sendShortNoticeOfferEmail,
        generateAiPlan,
        aiJobState,
        cancelAiPlanJob,
        clearAiJobState,
        acceptStagedProposal,
        publishRides,
        createRideBuddy,
        deleteRideBuddy,
        updateStudentMilestones,
        lastAcceptedPlanBatch,
        dismissLastAcceptedPlanBatch,
        listAiPlanBatches,
        previewAiPlanRollback,
        executeAiPlanRollback,
        previewInstructorAbsence,
        applyInstructorAbsence,
        previewRideSeries,
        createRideSeries,
        updateRideSeriesFuture,
        cancelRideSeriesFuture,
      }}
    >
      {children}
    </InstructorContext.Provider>
  );
};

export function useInstructor(): InstructorContextValue {
  const ctx = useContext(InstructorContext);
  if (!ctx) throw new Error('useInstructor must be used within InstructorProvider');
  return ctx;
}
