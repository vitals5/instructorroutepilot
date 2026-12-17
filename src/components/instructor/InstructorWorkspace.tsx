import React, { Suspense, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Sparkles, WifiOff } from 'lucide-react';
import { useAuth } from '../../store/AuthContext';
import { HelpProvider, useHelp } from '../../store/HelpContext';
import { InstructorProvider, useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { InstructorWorkspaceDto, PlannedRideDto } from '../../types/api';
import { isRideActiveStatus } from '../../domain/trainingRules';
import {
  computeInboxSummary,
  type CommandPaletteActionSpec,
  type InboxActionItem,
  type StudentQuickFilterId,
  type UnifiedSettingsSectionId,
} from '../../domain/uiNavigation';
import { Header } from '../layout/Header';
import { MobileBottomNav } from '../layout/MobileBottomNav';
import { Sidebar } from '../layout/Sidebar';
import { LegalFooter } from '../legal/LegalFooter';
import type { CalendarExternalModalKey } from './CalendarView';
import { useI18n } from '../../store/I18nContext';

function lazyComponent<TProps>(
  loader: () => Promise<React.ComponentType<TProps>>,
): React.LazyExoticComponent<React.ComponentType<TProps>> {
  return React.lazy(async () => ({ default: await loader() }));
}

const CalendarView = lazyComponent(() => import('./CalendarView').then((m) => m.CalendarView));
const AiPlannerView = lazyComponent(() => import('./AiPlannerView').then((m) => m.AiPlannerView));
const OfficeAndReportsHub = lazyComponent(() =>
  import('./OfficeAndReportsHub').then((m) => m.OfficeAndReportsHub),
);
const StudentsView = lazyComponent(() => import('./StudentsView').then((m) => m.StudentsView));
const FleetAndLocationsHub = lazyComponent(() =>
  import('./FleetAndLocationsHub').then((m) => m.FleetAndLocationsHub),
);
const UnifiedSettingsHub = lazyComponent(() =>
  import('./UnifiedSettingsHub').then((m) => m.UnifiedSettingsHub),
);
const HelpManualView = lazyComponent(() =>
  import('../help/HelpManualView').then((m) => m.HelpManualView),
);
const LessonModal = lazyComponent(() => import('./LessonModal').then((m) => m.LessonModal));
const LessonSignatureModal = lazyComponent(() =>
  import('./LessonSignatureModal').then((m) => m.LessonSignatureModal),
);
const HelpQuickDrawer = lazyComponent(() =>
  import('../help/HelpQuickDrawer').then((m) => m.HelpQuickDrawer),
);
const StaffOnboardingWizard = lazyComponent(() =>
  import('./StaffOnboardingWizard').then((m) => m.StaffOnboardingWizard),
);
const QuickSlotFinderDrawer = lazyComponent(() =>
  import('./QuickSlotFinderDrawer').then((m) => m.QuickSlotFinderDrawer),
);
const CommandPaletteModal = lazyComponent(() =>
  import('../layout/CommandPaletteModal').then((m) => m.CommandPaletteModal),
);

const COMMAND_PALETTE_ACTIONS: CommandPaletteActionSpec[] = [
  {
    id: 'new-lesson',
    title: 'Neue Fahrstunde anlegen',
    subtitle: 'Direkt im Kalender mit Konfliktprüfung buchen',
    keywords: 'fahrt termin neu anlegen buchen',
    actionKey: 'new_lesson',
  },
  {
    id: 'slot-finder',
    title: 'Büro-Terminfinder starten',
    subtitle: 'Besten freien Termin über alle Fahrlehrer & Autos finden',
    keywords: 'terminfinder telefon slot buero frei suchen',
    actionKey: 'slot_finder',
  },
  {
    id: 'quick-student',
    title: '+ Schnell-Schüler anlegen',
    subtitle: 'Neuen Fahrschüler in 15 Sekunden erfassen',
    keywords: 'schueler neu erfassen quick add',
    actionKey: 'new_student',
  },
  {
    id: 'open-planner',
    title: 'KI-Wochenplaner öffnen',
    subtitle: 'Routenoptimierte Wochenplanung erstellen',
    keywords: 'ki planer ai wochenplan optimierung',
    tab: 'planner',
    actionKey: 'goto_tab',
  },
  {
    id: 'vehicle-locations',
    title: 'Wo steht das Auto? (Live-Standort)',
    subtitle: 'Aktuellen Standort und Tagesend-Parkplatz aller Fahrzeuge prüfen',
    keywords: 'auto fahrzeug standort wo parken live',
    actionKey: 'vehicle_locations',
  },
  {
    id: 'ical-feed',
    title: 'Live-Kalender-Abo (iCal / WebCal)',
    subtitle: 'Abo-Link für Apple Kalender, Google Calendar & Outlook',
    keywords: 'ical webcal kalender abo sync handy',
    actionKey: 'ical_feed',
  },
  {
    id: 'absence-assistant',
    title: 'Ausfall- & Vertretungsassistent',
    subtitle: 'Krankheitsausfall umbuchen oder gesammelt absagen',
    keywords: 'krankheit ausfall vertretung umplanen',
    actionKey: 'absence_assistant',
  },
  {
    id: 'open-billing',
    title: 'Büro, Abrechnung & Auswertung',
    subtitle: 'Abgleich für fahren-lernen & Wirtschaftlichkeits-Report',
    keywords: 'abrechnung export bilanz report leerfahrten controlling',
    tab: 'billing',
    actionKey: 'goto_tab',
  },
];

interface CommandPaletteBridgeProps {
  isOpen: boolean;
  onClose: () => void;
  workspace: InstructorWorkspaceDto | null;
  canManageSchool: boolean;
  onExecuteAction: (spec: CommandPaletteActionSpec) => void;
  onSelectStudent: (studentId: string, openSlotFinder?: boolean) => void;
  onSelectVehicle: () => void;
  onSelectSettingsSection: (section: UnifiedSettingsSectionId) => void;
}

const CommandPaletteBridge: React.FC<CommandPaletteBridgeProps> = ({
  isOpen,
  onClose,
  workspace,
  canManageSchool,
  onExecuteAction,
  onSelectStudent,
  onSelectVehicle,
  onSelectSettingsSection,
}) => {
  const { openQuickHelp } = useHelp();
  if (!isOpen) return null;
  return (
    <Suspense fallback={null}>
      <CommandPaletteModal
        isOpen={isOpen}
        onClose={onClose}
        workspace={workspace}
        canManageSchool={canManageSchool}
        actions={COMMAND_PALETTE_ACTIONS}
        onExecuteAction={onExecuteAction}
        onSelectStudent={onSelectStudent}
        onSelectVehicle={onSelectVehicle}
        onSelectSettingsSection={onSelectSettingsSection}
        onSelectManualEntry={(entryId) => openQuickHelp({ entryId })}
      />
    </Suspense>
  );
};

const TabLoadingFallback: React.FC = () => {
  const { tr } = useI18n();
  return (
  <div className="py-12 text-center text-sm font-medium text-slate-500">{tr('Ansicht wird geladen…')}</div>
);
};

const InstructorShell: React.FC = () => {
  const { tr } = useI18n();
  const { user } = useAuth();
  const {
    workspace,
    isLoading,
    loadError,
    canManageSchool,
    canSwitchInstructor,
    setTargetInstructorId,
    reloadWorkspace,
    activeTab,
    setActiveTab,
    selectedDate,
    setSelectedDate,
    pendingOfflineSignatures,
    syncOfflineSignatures,
    aiJobState,
    stagedProposal,
    pendingSlotRequestsCount,
  } = useInstructor();
  const { pushToast } = useToast();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signatureModalRideId, setSignatureModalRideId] = useState<string | null>(null);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [slotFinderOpen, setSlotFinderOpen] = useState(false);
  const [slotFinderStudentId, setSlotFinderStudentId] = useState<string | undefined>(undefined);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [calendarModalRequest, setCalendarModalRequest] = useState<{
    modal: CalendarExternalModalKey;
    nonce: number;
  } | null>(null);
  const [studentNavRequest, setStudentNavRequest] = useState<{
    quickFilter?: StudentQuickFilterId;
    focusedStudentId?: string | null;
    quickCreateNonce?: number;
    nonce: number;
  } | null>(null);
  const [requestedSettingsSection, setRequestedSettingsSection] = useState<{
    section: UnifiedSettingsSectionId;
    nonce: number;
  } | null>(null);
  const onboardingAutoOpenedRef = useRef(false);

  const triggerCalendarModal = (modal: CalendarExternalModalKey) => {
    setActiveTab('calendar');
    setCalendarModalRequest({ modal, nonce: Date.now() + Math.random() });
  };

  useEffect(() => {
    if (
      user &&
      workspace &&
      user.onboardingCompletedAt === null &&
      !onboardingAutoOpenedRef.current
    ) {
      onboardingAutoOpenedRef.current = true;
      setOnboardingOpen(true);
    }
  }, [user, workspace]);
  const [lessonModalState, setLessonModalState] = useState<{
    isOpen: boolean;
    lesson: PlannedRideDto | null;
    prefillDate?: string;
    prefillStartTime?: string;
    prefillStudentId?: string;
  }>({
    isOpen: false,
    lesson: null,
  });

  const openLessonModal = (
    lesson: PlannedRideDto | null,
    prefill?: { date: string; startTime: string; studentId?: string },
  ) => {
    if (!lesson && (!workspace || workspace.students.length === 0)) {
      pushToast('warning', 'Bitte legen Sie zuerst mindestens einen Fahrschüler an.');
      return;
    }
    setLessonModalState({
      isOpen: true,
      lesson,
      prefillDate: prefill?.date ?? selectedDate,
      prefillStartTime: prefill?.startTime ?? '09:00',
      prefillStudentId: prefill?.studentId,
    });
  };

  if (isLoading && !workspace) {
    return (
      <div className="irp-shell-bg flex h-screen items-center justify-center text-sm font-medium text-slate-500">
        {tr('Lade Cloud-Arbeitsbereich…')}</div>
    );
  }

  if (loadError && !workspace) {
    return (
      <div className="irp-shell-bg flex h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm font-semibold text-rose-700">{loadError}</p>
        <button
          type="button"
          onClick={() => void reloadWorkspace()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
        >
          <RefreshCw className="h-4 w-4" />
          <span>{tr('Erneut versuchen')}</span>
        </button>
      </div>
    );
  }

  const unpublishedRidesCount = workspace
    ? workspace.lessons.filter(
        (l) => l.isPublished === false && isRideActiveStatus(l.status),
      ).length
    : 0;
  const openCancelledStandbyCount = workspace
    ? workspace.lessons.filter(
        (l) =>
          !l.filledCancelledRideId &&
          (l.status === 'cancelled_by_student' ||
            l.status === 'cancelled_billable' ||
            l.status === 'cancelled'),
      ).length
    : 0;
  const inboxItems = computeInboxSummary({
    pendingSlotRequestsCount,
    unpublishedRidesCount,
    openCancelledStandbyCount,
    pendingOfflineSignaturesCount: pendingOfflineSignatures.length,
    hasStagedProposal: aiJobState?.status !== 'running' && stagedProposal !== null,
    stagedProposalCount: stagedProposal?.lessons.length ?? 0,
    aiJobFailed: aiJobState?.status === 'failed',
    aiJobErrorLabel: aiJobState?.error || aiJobState?.phaseLabel || null,
    onboardingPending: user?.onboardingCompletedAt === null,
  });

  const handleInboxAction = (item: InboxActionItem) => {
    switch (item.type) {
      case 'slot_requests':
        triggerCalendarModal('slot_inbox');
        break;
      case 'offline_signatures':
        setSyncingOffline(true);
        void syncOfflineSignatures(false).finally(() => setSyncingOffline(false));
        break;
      case 'ai_proposal':
      case 'ai_error':
        setActiveTab('planner');
        break;
      case 'unpublished_drafts':
        setActiveTab('calendar');
        break;
      case 'standby_radar':
        triggerCalendarModal('gap_filler');
        break;
      case 'onboarding':
        setOnboardingOpen(true);
        break;
      default:
        break;
    }
  };

  return (
    <HelpProvider
      currentRole="instructor"
      onNavigate={(deepLink) => {
        if (deepLink.role === 'instructor') {
          if (deepLink.tab === 'team' && !canManageSchool) {
            setActiveTab('calendar');
            return;
          }
          setActiveTab(deepLink.tab);
        }
      }}
      onOpenFullManual={() => setActiveTab('help')}
      onSearchShortcut={() => setCommandPaletteOpen(true)}
    >
      <div className="print-overflow-visible irp-shell-bg flex h-screen overflow-hidden">
        <Sidebar
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="print-overflow-visible flex min-w-0 flex-1 flex-col overflow-hidden">
          <Header
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onQuickNewLesson={() =>
              openLessonModal(null, { date: selectedDate, startTime: '09:00' })
            }
            onOpenSlotFinder={() => {
              setSlotFinderStudentId(undefined);
              setSlotFinderOpen(true);
            }}
            onOpenOnboarding={() => setOnboardingOpen(true)}
            onboardingPending={user?.onboardingCompletedAt === null}
            onOpenCommandPalette={() => setCommandPaletteOpen(true)}
            inboxItems={inboxItems}
            onInboxAction={handleInboxAction}
          />

          <main className="print-overflow-visible flex-1 overflow-y-auto p-4 pb-24 sm:p-6 lg:pb-6">
            <div className="mx-auto max-w-7xl">
              {pendingOfflineSignatures.length > 0 && (
                <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      <strong>
                        {pendingOfflineSignatures.length} {tr('digital quittierte Fahrstunde')}{' '}{pendingOfflineSignatures.length === 1 ? '' : 'n'}
                      </strong>{' '}
                      {tr('offline im Browser gepuffert und wartet auf Synchronisation.')}</span>
                  </div>
                  <button
                    type="button"
                    disabled={syncingOffline}
                    onClick={() => {
                      setSyncingOffline(true);
                      void syncOfflineSignatures(false).finally(() => setSyncingOffline(false));
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingOffline ? 'animate-spin' : ''}`} />
                    <span>{tr('Jetzt synchronisieren')}</span>
                  </button>
                </div>
              )}
              {activeTab !== 'planner' && aiJobState?.status === 'running' && (
                <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/95 px-4 py-2.5 text-xs text-indigo-950 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 shrink-0 animate-pulse text-indigo-700" />
                    <span>
                      <strong>{tr('KI-Planung läuft im Hintergrund:')}</strong> {aiJobState.phaseLabel}
                      {aiJobState.phaseDetail ? ` (${aiJobState.phaseDetail})` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('planner')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"
                  >
                    <span>{tr('Zum KI-Planer')}</span>
                  </button>
                </div>
              )}
              {activeTab !== 'planner' &&
                aiJobState?.status !== 'running' &&
                stagedProposal !== null && (
                  <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-300 bg-emerald-50/95 px-4 py-2.5 text-xs text-emerald-950 shadow-2xs">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                      <span>
                        <strong>{tr('KI-Planung fertig:')}</strong> {stagedProposal.lessons.length}{' '}
                        {tr('Fahrstunde')}{stagedProposal.lessons.length === 1 ? '' : 'n'} vorgeschlagen.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('planner')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <span>{tr('Vorschlag prüfen')}</span>
                    </button>
                  </div>
                )}
              {activeTab !== 'planner' && aiJobState?.status === 'failed' && (
                <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-300 bg-rose-50/95 px-4 py-2.5 text-xs text-rose-950 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" />
                    <span>
                      <strong>{tr('KI-Planung im Hintergrund fehlgeschlagen:')}</strong>{' '}
                      {aiJobState.error || aiJobState.phaseLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('planner')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
                  >
                    <span>{tr('Details ansehen')}</span>
                  </button>
                </div>
              )}
              <Suspense fallback={<TabLoadingFallback />}>
                {activeTab === 'calendar' && (
                  <CalendarView
                    onOpenLessonModal={openLessonModal}
                    onOpenSignatureModal={(lesson) => setSignatureModalRideId(lesson.id)}
                    externalOpenModal={calendarModalRequest}
                  />
                )}
                {activeTab === 'planner' && <AiPlannerView />}
                {(activeTab === 'billing' || activeTab === 'reports') && (
                  <OfficeAndReportsHub
                    initialSubTab={activeTab === 'reports' ? 'reports' : 'billing'}
                  />
                )}
                {activeTab === 'students' && (
                  <StudentsView
                    initialQuickFilter={studentNavRequest?.quickFilter}
                    initialQuickCreateNonce={studentNavRequest?.quickCreateNonce}
                    initialFocusedStudentId={studentNavRequest?.focusedStudentId}
                    onOpenSlotFinderForStudent={(stuId) => {
                      setSlotFinderStudentId(stuId);
                      setSlotFinderOpen(true);
                    }}
                    onNewLessonForStudent={(stuId) =>
                      openLessonModal(null, {
                        date: selectedDate,
                        startTime: '09:00',
                        studentId: stuId,
                      })
                    }
                  />
                )}
                {(activeTab === 'branches' || activeTab === 'rules') && (
                  <FleetAndLocationsHub
                    initialSubTab={activeTab === 'branches' ? 'branches' : 'fleet'}
                  />
                )}
                {(activeTab === 'team' || activeTab === 'settings') && (
                  <UnifiedSettingsHub
                    initialSection={
                      activeTab === 'team' && canManageSchool
                        ? 'school_team'
                        : requestedSettingsSection?.section ?? 'profile_hours'
                    }
                    sectionNonce={requestedSettingsSection?.nonce}
                    onOpenOnboarding={() => setOnboardingOpen(true)}
                  />
                )}
                {activeTab === 'help' && <HelpManualView />}
              </Suspense>
              <div className="mt-8">
                <LegalFooter compact />
              </div>
            </div>
          </main>
        </div>

        {lessonModalState.isOpen && (
          <Suspense fallback={null}>
            <LessonModal
              isOpen={lessonModalState.isOpen}
              initialLesson={lessonModalState.lesson}
              prefillDate={lessonModalState.prefillDate}
              prefillStartTime={lessonModalState.prefillStartTime}
              prefillStudentId={lessonModalState.prefillStudentId}
              onOpenSignatureModal={(lesson) => {
                setLessonModalState((prev) => ({ ...prev, isOpen: false }));
                setSignatureModalRideId(lesson.id);
              }}
              onClose={() =>
                setLessonModalState((prev) => ({ ...prev, isOpen: false }))
              }
            />
          </Suspense>
        )}

        {signatureModalRideId && (
          <Suspense fallback={null}>
            <LessonSignatureModal
              isOpen={Boolean(signatureModalRideId)}
              lesson={
                (workspace?.schoolLessons ?? workspace?.lessons ?? []).find(
                  (l) => l.id === signatureModalRideId,
                ) ?? null
              }
              onClose={() => setSignatureModalRideId(null)}
            />
          </Suspense>
        )}

        <Suspense fallback={null}>
          <HelpQuickDrawer />
        </Suspense>

        {onboardingOpen && (
          <Suspense fallback={null}>
            <StaffOnboardingWizard
              isOpen={onboardingOpen}
              onClose={() => setOnboardingOpen(false)}
              onJumpToTab={(nextTab) => {
                setActiveTab(nextTab);
                setOnboardingOpen(false);
              }}
            />
          </Suspense>
        )}

        {slotFinderOpen && (
          <Suspense fallback={null}>
            <QuickSlotFinderDrawer
              isOpen={slotFinderOpen}
              onClose={() => {
                setSlotFinderOpen(false);
                setSlotFinderStudentId(undefined);
              }}
              initialDate={selectedDate}
              initialStudentId={slotFinderStudentId}
              onBooked={(cand) => {
                setSelectedDate(cand.date);
                setActiveTab('calendar');
                if (
                  canSwitchInstructor &&
                  workspace &&
                  cand.instructorId !== workspace.instructorProfile.id
                ) {
                  setTargetInstructorId(cand.instructorId);
                }
              }}
            />
          </Suspense>
        )}

        <MobileBottomNav
          activeTab={activeTab}
          onSelectTab={(next) => setActiveTab(next)}
          onOpenMoreMenu={() => setMobileMenuOpen(true)}
          onNewLesson={() =>
            openLessonModal(null, { date: selectedDate, startTime: '09:00' })
          }
          onOpenSlotFinder={() => {
            setSlotFinderStudentId(undefined);
            setSlotFinderOpen(true);
          }}
          onQuickCreateStudent={() => {
            setActiveTab('students');
            setStudentNavRequest({
              quickCreateNonce: Date.now() + Math.random(),
              nonce: Date.now() + Math.random(),
            });
          }}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        />

        <CommandPaletteBridge
          isOpen={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          workspace={workspace}
          canManageSchool={canManageSchool}
          onExecuteAction={(spec) => {
            switch (spec.actionKey) {
              case 'new_lesson':
                openLessonModal(null, { date: selectedDate, startTime: '09:00' });
                break;
              case 'slot_finder':
                setSlotFinderStudentId(undefined);
                setSlotFinderOpen(true);
                break;
              case 'new_student':
                setActiveTab('students');
                setStudentNavRequest({
                  quickCreateNonce: Date.now() + Math.random(),
                  nonce: Date.now() + Math.random(),
                });
                break;
              case 'vehicle_locations':
                triggerCalendarModal('vehicle_locations');
                break;
              case 'ical_feed':
                triggerCalendarModal('ical_feed');
                break;
              case 'absence_assistant':
                triggerCalendarModal('absence');
                break;
              case 'goto_tab':
                if (spec.tab) setActiveTab(spec.tab);
                break;
              default:
                break;
            }
          }}
          onSelectStudent={(stuId, openSlotFinder) => {
            if (openSlotFinder) {
              setSlotFinderStudentId(stuId);
              setSlotFinderOpen(true);
            } else {
              setActiveTab('students');
              setStudentNavRequest({
                focusedStudentId: stuId,
                nonce: Date.now() + Math.random(),
              });
            }
          }}
          onSelectVehicle={() => {
            setActiveTab('rules');
          }}
          onSelectSettingsSection={(sec) => {
            setRequestedSettingsSection({
              section: sec,
              nonce: Date.now() + Math.random(),
            });
            setActiveTab('settings');
          }}
        />
      </div>
    </HelpProvider>
  );
};

/**
 * Lazy-loaded workspace container for instructors, school admins, and dispatchers.
 */
export const InstructorWorkspace: React.FC = () => (
  <InstructorProvider>
    <InstructorShell />
  </InstructorProvider>
);

export default InstructorWorkspace;
