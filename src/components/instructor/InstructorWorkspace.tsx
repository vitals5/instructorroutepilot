import React, { Suspense, useState } from 'react';
import { RefreshCw } from 'lucide-react';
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
const HelpQuickDrawer = lazyComponent(() =>
  import('../help/HelpQuickDrawer').then((m) => m.HelpQuickDrawer),
);

const TabLoadingFallback: React.FC = () => (
  <div className="py-12 text-center text-sm font-medium text-slate-500">Ansicht wird geladen…</div>
);

const InstructorShell: React.FC = () => {
  const {
    workspace,
    isLoading,
    loadError,
    canManageSchool,
    reloadWorkspace,
    activeTab,
    setActiveTab,
    selectedDate,
  } = useInstructor();
  const { pushToast } = useToast();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lessonModalState, setLessonModalState] = useState<{
    isOpen: boolean;
    lesson: PlannedRideDto | null;
    prefillDate?: string;
    prefillStartTime?: string;
  }>({
    isOpen: false,
    lesson: null,
  });

  const openLessonModal = (
    lesson: PlannedRideDto | null,
    prefill?: { date: string; startTime: string },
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
          />

          <main className="print-overflow-visible flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="mx-auto max-w-7xl">
              <Suspense fallback={<TabLoadingFallback />}>
                {activeTab === 'calendar' && (
                  <CalendarView onOpenLessonModal={openLessonModal} />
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
                    <CalendarView onOpenLessonModal={openLessonModal} />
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
              onClose={() =>
                setLessonModalState((prev) => ({ ...prev, isOpen: false }))
              }
            />
          </Suspense>
        )}

        <Suspense fallback={null}>
          <HelpQuickDrawer />
        </Suspense>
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
