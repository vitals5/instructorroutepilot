import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { todayIso } from '../domain/dateUtils';
import {
  isDispatcherRole,
  isSchoolAdminRole,
  isSchoolStaffRole,
} from '../domain/roles';
import {
  apiAnonymizeStudent,
  apiApplyHandoff,
  apiBatchCreateLessons,
  apiBulkSetStudentFavorites,
  apiCreateBlockedPeriod,
  apiCreateBranch,
  apiCreateLesson,
  apiCreateStudent,
  apiCreateTopicTemplate,
  apiCreateVehicle,
  apiDeleteBlockedPeriod,
  apiDeleteBranch,
  apiDeleteLesson,
  apiDeleteStudent,
  apiDeleteTopicTemplate,
  apiDeleteVehicle,
  apiGenerateAiPlan,
  apiGeocodeMissingCoordinates,
  apiGetInstructorWorkspace,
  apiPatchRideDetails,
  apiReorderTopicTemplates,
  apiSetStudentFavorite,
  apiUpdateBranch,
  apiUpdateInstructorNotificationSettings,
  apiUpdateInstructorProfile,
  apiUpdateLesson,
  apiUpdateLessonStatus,
  apiUpdateStudent,
  apiUpdateTopicTemplate,
  apiUpdateVehicle,
  apiUpdateWorkRules,
  setTargetInstructorHeader,
  type InstructorNotificationSettingsPayload,
  type StudentInviteIssueResult,
  type UpsertInstructorProfilePayload,
  type UpsertLessonPayload,
  type UpsertStudentPayload,
} from '../services/apiClient';
import type {
  ActiveInstructorTab,
  AiPlanProposal,
  AiPlanningOptions,
  BlockedPeriodDto,
  BranchDto,
  InstructorWorkspaceDto,
  LessonStatus,
  LessonTopicTemplateDto,
  PlannedRideDto,
  RideCategory,
  StudentDto,
  VehicleDto,
  WorkRulesDto,
} from '../types/api';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

function targetStorageKey(userId: string): string {
  return `irp_target_instructor_${userId}`;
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
  createVehicle: (payload: Omit<VehicleDto, 'id' | 'instructorId'>) => Promise<void>;
  updateVehicle: (id: string, payload: Omit<VehicleDto, 'id' | 'instructorId'>) => Promise<void>;
  deleteVehicle: (id: string) => Promise<void>;
  updateWorkRules: (payload: Omit<WorkRulesDto, 'instructorId'>) => Promise<void>;
  createBlockedPeriod: (payload: Omit<BlockedPeriodDto, 'id' | 'instructorId'>) => Promise<void>;
  deleteBlockedPeriod: (id: string) => Promise<void>;
  toggleStudentFavorite: (studentId: string, isFavorite: boolean) => Promise<void>;
  bulkSetStudentFavorites: (studentIds: string[], isFavorite: boolean) => Promise<void>;
  applyHandoff: (substituteInstructorId: string, studentIds: string[]) => Promise<number>;
  createStudent: (payload: UpsertStudentPayload) => Promise<StudentInviteIssueResult | null>;
  updateStudent: (
    id: string,
    payload: UpsertStudentPayload,
  ) => Promise<StudentInviteIssueResult | null>;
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
  ) => Promise<void>;
  deleteLesson: (id: string) => Promise<void>;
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
  generateAiPlan: (payload: {
    rangeStart: string;
    rangeEnd: string;
    selectedStudentIds?: string[];
    customInstruction?: string;
    planningOptions?: AiPlanningOptions;
  }) => Promise<AiPlanProposal>;
  acceptStagedProposal: (
    mode: 'draft' | 'confirmed',
    lessonsSubset?: PlannedRideDto[],
    options?: { sendCreationEmail?: boolean },
  ) => Promise<{ notificationsQueued: number }>;
}

const InstructorContext = createContext<InstructorContextValue | null>(null);

function extractCalendarDateFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  if (!hash.includes('/calendar')) return null;
  const qIdx = hash.indexOf('?');
  if (qIdx < 0) return null;
  const dateParam = new URLSearchParams(hash.slice(qIdx + 1)).get('date')?.trim() ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : null;
}

export const InstructorProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [workspace, setWorkspace] = useState<InstructorWorkspaceDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [targetInstructorId, setTargetInstructorIdState] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveInstructorTab>('calendar');
  const [selectedDate, setSelectedDate] = useState<string>(
    () => extractCalendarDateFromHash() ?? todayIso(),
  );
  const [stagedProposal, setStagedProposal] = useState<AiPlanProposal | null>(null);

  const canManageSchool = isSchoolAdminRole(user?.role);
  const canSwitchInstructor =
    isSchoolAdminRole(user?.role) || isDispatcherRole(user?.role);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const syncFromHash = () => {
      const target = extractCalendarDateFromHash();
      if (target) {
        setSelectedDate(target);
        setActiveTab('calendar');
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
      setStagedProposal(null);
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
        const stored = window.sessionStorage.getItem(targetStorageKey(user.id));
        if (isDispatcherRole(user.role) && stored === user.id) {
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
      setTargetInstructorHeader(null);
      setTargetInstructorIdState(null);
      setWorkspace(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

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

  const updateWorkRules = useCallback(async (payload: Omit<WorkRulesDto, 'instructorId'>) => {
    const res = await apiUpdateWorkRules(payload);
    setWorkspace((prev) =>
      prev ? { ...prev, workRules: res.workRules, students: res.students } : prev,
    );
  }, []);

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
            favoriteStudentIds: res.favoriteStudentIds ?? prev.favoriteStudentIds,
            schoolInstructors: res.schoolInstructors ?? prev.schoolInstructors,
          }
        : prev,
    );
    return res.inviteResult ?? null;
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
    return res.inviteResult ?? null;
  }, []);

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

  const createLesson = useCallback(async (payload: UpsertLessonPayload) => {
    const res = await apiCreateLesson(payload);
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
    return { notificationsQueued: res.notificationsQueued ?? 0 };
  }, []);

  const updateLesson = useCallback(async (id: string, payload: UpsertLessonPayload) => {
    const res = await apiUpdateLesson(id, payload);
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

  const updateLessonStatus = useCallback(
    async (id: string, status: LessonStatus, note?: string | null) => {
      const res = await apiUpdateLessonStatus(id, status, note);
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
    },
    [],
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

  const generateAiPlan = useCallback(
    async (payload: {
      rangeStart: string;
      rangeEnd: string;
      selectedStudentIds?: string[];
      customInstruction?: string;
      planningOptions?: AiPlanningOptions;
    }) => {
      const proposal = await apiGenerateAiPlan(payload);
      setStagedProposal(proposal);
      // Sync any server-side auto-geocoded branch/student/lesson coordinates silently
      void apiGetInstructorWorkspace()
        .then((ws) => setWorkspace(ws))
        .catch(() => {});
      return proposal;
    },
    [],
  );

  const acceptStagedProposal = useCallback(
    async (
      mode: 'draft' | 'confirmed',
      lessonsSubset?: PlannedRideDto[],
      options?: { sendCreationEmail?: boolean },
    ): Promise<{ notificationsQueued: number }> => {
      const sourceLessons = lessonsSubset ?? stagedProposal?.lessons ?? [];
      if (sourceLessons.length === 0) return { notificationsQueued: 0 };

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
        lessonTopic: l.lessonTopic ?? null,
        aiNote: l.aiNote,
        source: 'ai',
      }));

      const res = await apiBatchCreateLessons({
        lessons: batchPayload,
        status: mode,
        sendCreationEmail: mode === 'confirmed' ? options?.sendCreationEmail : false,
      });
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
      setStagedProposal(null);
      setActiveTab('calendar');
      return { notificationsQueued: res.notificationsQueued ?? 0 };
    },
    [stagedProposal],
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
        stagedProposal,
        setStagedProposal,
        reloadWorkspace,
        updateInstructorProfile,
        updateNotificationSettings,
        syncStudents,
        createBranch,
        updateBranch,
        deleteBranch,
        createVehicle,
        updateVehicle,
        deleteVehicle,
        updateWorkRules,
        createBlockedPeriod,
        deleteBlockedPeriod,
        toggleStudentFavorite,
        bulkSetStudentFavorites,
        applyHandoff,
        createStudent,
        updateStudent,
        anonymizeStudent,
        deleteStudent,
        geocodeMissingCoordinates,
        createLesson,
        updateLesson,
        patchLessonDetails,
        updateLessonStatus,
        deleteLesson,
        createTopicTemplate,
        updateTopicTemplate,
        reorderTopicTemplates,
        deleteTopicTemplate,
        generateAiPlan,
        acceptStagedProposal,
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
