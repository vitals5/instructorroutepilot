import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { isPlatformAdminRole, isSchoolStaffRole } from './domain/roles';
import { AdminPortal } from './components/admin/AdminPortal';
import { AuthView } from './components/auth/AuthView';
import {
  extractUnsubscribeTokenFromUrl,
  UnsubscribeRemindersView,
} from './components/auth/UnsubscribeRemindersView';
import {
  extractShortNoticeOfferTokenFromUrl,
  ShortNoticeOfferView,
} from './components/auth/ShortNoticeOfferView';
import { ToastContainer } from './components/common/ToastContainer';
import { HelpManualView } from './components/help/HelpManualView';
import { HelpQuickDrawer } from './components/help/HelpQuickDrawer';
import { AiPlannerView } from './components/instructor/AiPlannerView';
import { BillingSyncView } from './components/instructor/BillingSyncView';
import { BranchesView } from './components/instructor/BranchesView';
import { CalendarView } from './components/instructor/CalendarView';
import { LessonModal } from './components/instructor/LessonModal';
import { ScheduleRulesView } from './components/instructor/ScheduleRulesView';
import { SchoolTeamView } from './components/instructor/SchoolTeamView';
import { SettingsView } from './components/instructor/SettingsView';
import { StudentsView } from './components/instructor/StudentsView';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import { StudentPortalView } from './components/student/StudentPortalView';
import { ConsentBanner } from './components/legal/ConsentBanner';
import { LegalDocumentModal } from './components/legal/LegalDocumentModal';
import { LegalFooter } from './components/legal/LegalFooter';
import { ReConsentModal } from './components/legal/ReConsentModal';
import { useAuth } from './store/AuthContext';
import { HelpProvider } from './store/HelpContext';
import { InstructorProvider, useInstructor } from './store/InstructorContext';
import { LegalProvider } from './store/LegalContext';
import { useToast } from './store/ToastContext';
import type { PlannedRideDto } from './types/api';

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
              {activeTab === 'calendar' && (
                <CalendarView onOpenLessonModal={openLessonModal} />
              )}
              {activeTab === 'planner' && <AiPlannerView />}
              {activeTab === 'billing' && <BillingSyncView />}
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
              <div className="mt-8">
                <LegalFooter compact />
              </div>
            </div>
          </main>
        </div>

        <LessonModal
          isOpen={lessonModalState.isOpen}
          initialLesson={lessonModalState.lesson}
          prefillDate={lessonModalState.prefillDate}
          prefillStartTime={lessonModalState.prefillStartTime}
          onClose={() =>
            setLessonModalState((prev) => ({ ...prev, isOpen: false }))
          }
        />

        <HelpQuickDrawer />
      </div>
    </HelpProvider>
  );
};

const AppContent: React.FC = () => {
  const { user, isAuthReady } = useAuth();
  const [unsubscribeRouteActive, setUnsubscribeRouteActive] = useState<boolean>(() =>
    Boolean(extractUnsubscribeTokenFromUrl()),
  );
  const [shortNoticeOfferRouteActive, setShortNoticeOfferRouteActive] = useState<boolean>(() =>
    Boolean(extractShortNoticeOfferTokenFromUrl()),
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const checkRoute = () => {
      setUnsubscribeRouteActive(Boolean(extractUnsubscribeTokenFromUrl()));
      setShortNoticeOfferRouteActive(Boolean(extractShortNoticeOfferTokenFromUrl()));
    };
    window.addEventListener('hashchange', checkRoute);
    return () => window.removeEventListener('hashchange', checkRoute);
  }, []);

  if (shortNoticeOfferRouteActive) {
    return (
      <>
        <div className="app-shell-print-hide">
          <ShortNoticeOfferView />
        </div>
        <LegalDocumentModal />
        <ToastContainer />
      </>
    );
  }

  if (unsubscribeRouteActive) {
    return (
      <>
        <div className="app-shell-print-hide">
          <UnsubscribeRemindersView />
        </div>
        <LegalDocumentModal />
        <ToastContainer />
      </>
    );
  }

  if (!isAuthReady) {
    return (
      <div className="irp-shell-bg flex h-screen items-center justify-center text-sm font-medium text-slate-500">
        Fahrschulen RoutePilot wird geladen…
      </div>
    );
  }

  return (
    <>
      <div className="app-shell-print-hide">
        {!user && <AuthView />}
        {user && isPlatformAdminRole(user.role) && <AdminPortal />}
        {user?.role === 'student' && <StudentPortalView />}
        {user && isSchoolStaffRole(user.role) && (
          <InstructorProvider>
            <InstructorShell />
          </InstructorProvider>
        )}
      </div>
      <ReConsentModal />
      <ConsentBanner />
      <LegalDocumentModal />
      <ToastContainer />
    </>
  );
};

interface AppErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Unbekannter Darstellungsfehler.',
    };
  }

  componentDidCatch(error: unknown): void {
    // eslint-disable-next-line no-console
    console.error('[Fahrschulen RoutePilot ErrorBoundary]', error);
  }

  private handleReloadClearCache = async () => {
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
      }
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
      }
    } catch {
      // ignore cleanup errors
    }
    window.location.reload();
  };

  private handleLogoutReload = () => {
    try {
      window.localStorage.removeItem('irp_auth_token_v1');
      window.localStorage.removeItem('irp_refresh_token_v1');
    } catch {
      // ignore storage errors
    }
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="irp-shell-bg flex min-h-screen items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-lg">
          <h1 className="text-base font-bold text-slate-900">
            Darstellung konnte nicht geladen werden
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            In Fahrschulen RoutePilot ist ein unerwarteter Oberflächenfehler aufgetreten. Laden
            Sie die Anwendung einmal neu (inkl. Cache-Bereinigung) oder melden Sie sich neu an.
          </p>
          {this.state.message && (
            <pre className="mt-3 max-h-24 overflow-auto rounded-xl bg-slate-100 p-2.5 text-[11px] text-rose-800">
              {this.state.message}
            </pre>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void this.handleReloadClearCache()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>App neu laden (Cache leeren)</span>
            </button>
            <button
              type="button"
              onClick={this.handleLogoutReload}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Abmelden &amp; neu einloggen
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default function App() {
  return (
    <LegalProvider>
      <AppErrorBoundary>
        <AppContent />
      </AppErrorBoundary>
    </LegalProvider>
  );
}
