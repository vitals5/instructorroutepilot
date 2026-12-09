import React, { Suspense, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Sparkles, WifiOff } from 'lucide-react';
import { useAuth } from '../../store/AuthContext';
import { HelpProvider } from '../../store/HelpContext';
import { InstructorProvider, useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { PlannedRideDto } from '../../types/api';
import { Header } from '../layout/Header';
import { Sidebar } from '../layout/Sidebar';
import { LegalFooter } from '../legal/LegalFooter';

function lazyComponent<TProps>(
  loader: () => Promise<React.ComponentType<TProps>>,
): React.LazyExoticComponent<React.ComponentType<TProps>> {
  return React.lazy(async () => ({ default: await loader() }));
}

const CalendarView = lazyComponent(() => import('./CalendarView').then((m) => m.CalendarView));
const AiPlannerView = lazyComponent(() => import('./AiPlannerView').then((m) => m.AiPlannerView));
const BillingSyncView = lazyComponent(() =>
  import('./BillingSyncView').then((m) => m.BillingSyncView),
);
const EfficiencyReportView = lazyComponent(() =>
  import('./EfficiencyReportView').then((m) => m.EfficiencyReportView),
);
const StudentsView = lazyComponent(() => import('./StudentsView').then((m) => m.StudentsView));
const BranchesView = lazyComponent(() => import('./BranchesView').then((m) => m.BranchesView));
const ScheduleRulesView = lazyComponent(() =>
  import('./ScheduleRulesView').then((m) => m.ScheduleRulesView),
);
const SchoolTeamView = lazyComponent(() =>
  import('./SchoolTeamView').then((m) => m.SchoolTeamView),
);
const SettingsView = lazyComponent(() => import('./SettingsView').then((m) => m.SettingsView));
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

const TabLoadingFallback: React.FC = () => (
  <div className="py-12 text-center text-sm font-medium text-slate-500">Ansicht wird geladen…</div>
);

const InstructorShell: React.FC = () => {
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
  } = useInstructor();
  const { pushToast } = useToast();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signatureModalRideId, setSignatureModalRideId] = useState<string | null>(null);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [slotFinderOpen, setSlotFinderOpen] = useState(false);
  const onboardingAutoOpenedRef = useRef(false);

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
        Lade Cloud-Arbeitsbereich…
      </div>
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
          <span>Erneut versuchen</span>
        </button>
      </div>
    );
  }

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
            onOpenSlotFinder={() => setSlotFinderOpen(true)}
            onOpenOnboarding={() => setOnboardingOpen(true)}
            onboardingPending={user?.onboardingCompletedAt === null}
          />

          <main className="print-overflow-visible flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="mx-auto max-w-7xl">
              {pendingOfflineSignatures.length > 0 && (
                <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <WifiOff className="h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      <strong>
                        {pendingOfflineSignatures.length} digital quittierte Fahrstunde
                        {pendingOfflineSignatures.length === 1 ? '' : 'n'}
                      </strong>{' '}
                      offline im Browser gepuffert und wartet auf Synchronisation.
                    </span>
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
                    <span>Jetzt synchronisieren</span>
                  </button>
                </div>
              )}
              {activeTab !== 'planner' && aiJobState?.status === 'running' && (
                <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/95 px-4 py-2.5 text-xs text-indigo-950 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 shrink-0 animate-pulse text-indigo-700" />
                    <span>
                      <strong>KI-Planung läuft im Hintergrund:</strong> {aiJobState.phaseLabel}
                      {aiJobState.phaseDetail ? ` (${aiJobState.phaseDetail})` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('planner')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"
                  >
                    <span>Zum KI-Planer</span>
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
                        <strong>KI-Planung fertig:</strong> {stagedProposal.lessons.length}{' '}
                        Fahrstunde{stagedProposal.lessons.length === 1 ? '' : 'n'} vorgeschlagen.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('planner')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <span>Vorschlag prüfen</span>
                    </button>
                  </div>
                )}
              {activeTab !== 'planner' && aiJobState?.status === 'failed' && (
                <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-300 bg-rose-50/95 px-4 py-2.5 text-xs text-rose-950 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" />
                    <span>
                      <strong>KI-Planung im Hintergrund fehlgeschlagen:</strong>{' '}
                      {aiJobState.error || aiJobState.phaseLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('planner')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
                  >
                    <span>Details ansehen</span>
                  </button>
                </div>
              )}
              <Suspense fallback={<TabLoadingFallback />}>
                {activeTab === 'calendar' && (
                  <CalendarView
                    onOpenLessonModal={openLessonModal}
                    onOpenSignatureModal={(lesson) => setSignatureModalRideId(lesson.id)}
                  />
                )}
                {activeTab === 'planner' && <AiPlannerView />}
                {activeTab === 'billing' && <BillingSyncView />}
                {activeTab === 'reports' && <EfficiencyReportView />}
                {activeTab === 'students' && <StudentsView />}
                {activeTab === 'branches' && <BranchesView />}
                {activeTab === 'rules' && <ScheduleRulesView />}
                {activeTab === 'team' &&
                  (canManageSchool ? (
                    <SchoolTeamView />
                  ) : (
                    <CalendarView
                      onOpenLessonModal={openLessonModal}
                      onOpenSignatureModal={(lesson) => setSignatureModalRideId(lesson.id)}
                    />
                  ))}
                {activeTab === 'settings' && <SettingsView />}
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
              onClose={() => setSlotFinderOpen(false)}
              initialDate={selectedDate}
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
