import React, { Suspense, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  extractMessagingOptInTokenFromUrl,
  extractShortNoticeOfferTokenFromUrl,
  extractSlotSwapOfferTokenFromUrl,
  extractUnsubscribeTokenFromUrl,
} from './domain/authRoute';
import { isPlatformAdminRole, isSchoolStaffRole } from './domain/roles';
import { AuthView } from './components/auth/AuthView';
import { ToastContainer } from './components/common/ToastContainer';
import { ConsentBanner } from './components/legal/ConsentBanner';
import { useAuth } from './store/AuthContext';
import { useI18n } from './store/I18nContext';
import { LegalProvider, useLegal } from './store/LegalContext';

function lazyComponent<TProps>(
  loader: () => Promise<React.ComponentType<TProps>>,
): React.LazyExoticComponent<React.ComponentType<TProps>> {
  return React.lazy(async () => ({ default: await loader() }));
}

const AdminPortal = lazyComponent(() =>
  import('./components/admin/AdminPortal').then((m) => m.AdminPortal),
);
const StudentPortalView = lazyComponent(() =>
  import('./components/student/StudentPortalView').then((m) => m.StudentPortalView),
);
const InstructorWorkspace = lazyComponent(() =>
  import('./components/instructor/InstructorWorkspace').then((m) => m.InstructorWorkspace),
);
const ShortNoticeOfferView = lazyComponent(() =>
  import('./components/auth/ShortNoticeOfferView').then((m) => m.ShortNoticeOfferView),
);
const SlotSwapOfferView = lazyComponent(() =>
  import('./components/auth/SlotSwapOfferView').then((m) => m.SlotSwapOfferView),
);
const UnsubscribeRemindersView = lazyComponent(() =>
  import('./components/auth/UnsubscribeRemindersView').then((m) => m.UnsubscribeRemindersView),
);
const MessagingOptInConfirmView = lazyComponent(() =>
  import('./components/auth/MessagingOptInConfirmView').then((m) => m.MessagingOptInConfirmView),
);
const LegalDocumentModal = lazyComponent(() =>
  import('./components/legal/LegalDocumentModal').then((m) => m.LegalDocumentModal),
);
const ReConsentModal = lazyComponent(() =>
  import('./components/legal/ReConsentModal').then((m) => m.ReConsentModal),
);

const RouteLoadingFallback: React.FC = () => {
  const { tr } = useI18n();
  return (
    <div className="irp-shell-bg flex h-screen items-center justify-center text-sm font-medium text-slate-500">
      {tr('Ansicht wird geladen…')}
    </div>
  );
};

const AppContent: React.FC = () => {
  const { tr } = useI18n();
  const { user, isAuthReady } = useAuth();
  const { activeDoc } = useLegal();
  const [unsubscribeRouteActive, setUnsubscribeRouteActive] = useState<boolean>(() =>
    Boolean(extractUnsubscribeTokenFromUrl()),
  );
  const [shortNoticeOfferRouteActive, setShortNoticeOfferRouteActive] = useState<boolean>(() =>
    Boolean(extractShortNoticeOfferTokenFromUrl()),
  );
  const [slotSwapOfferRouteActive, setSlotSwapOfferRouteActive] = useState<boolean>(() =>
    Boolean(extractSlotSwapOfferTokenFromUrl()),
  );
  const [messagingOptInRouteActive, setMessagingOptInRouteActive] = useState<boolean>(() =>
    Boolean(extractMessagingOptInTokenFromUrl()),
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const checkRoute = () => {
      setUnsubscribeRouteActive(Boolean(extractUnsubscribeTokenFromUrl()));
      setShortNoticeOfferRouteActive(Boolean(extractShortNoticeOfferTokenFromUrl()));
      setSlotSwapOfferRouteActive(Boolean(extractSlotSwapOfferTokenFromUrl()));
      setMessagingOptInRouteActive(Boolean(extractMessagingOptInTokenFromUrl()));
    };
    window.addEventListener('hashchange', checkRoute);
    return () => window.removeEventListener('hashchange', checkRoute);
  }, []);

  const legalModalNode = activeDoc ? (
    <Suspense fallback={null}>
      <LegalDocumentModal />
    </Suspense>
  ) : null;

  if (messagingOptInRouteActive) {
    return (
      <>
        <div className="app-shell-print-hide">
          <Suspense fallback={<RouteLoadingFallback />}>
            <MessagingOptInConfirmView />
          </Suspense>
        </div>
        {legalModalNode}
        <ToastContainer />
      </>
    );
  }

  if (slotSwapOfferRouteActive) {
    return (
      <>
        <div className="app-shell-print-hide">
          <Suspense fallback={<RouteLoadingFallback />}>
            <SlotSwapOfferView />
          </Suspense>
        </div>
        {legalModalNode}
        <ToastContainer />
      </>
    );
  }

  if (shortNoticeOfferRouteActive) {
    return (
      <>
        <div className="app-shell-print-hide">
          <Suspense fallback={<RouteLoadingFallback />}>
            <ShortNoticeOfferView />
          </Suspense>
        </div>
        {legalModalNode}
        <ToastContainer />
      </>
    );
  }

  if (unsubscribeRouteActive) {
    return (
      <>
        <div className="app-shell-print-hide">
          <Suspense fallback={<RouteLoadingFallback />}>
            <UnsubscribeRemindersView />
          </Suspense>
        </div>
        {legalModalNode}
        <ToastContainer />
      </>
    );
  }

  if (!isAuthReady) {
    return (
      <div className="irp-shell-bg flex h-screen items-center justify-center text-sm font-medium text-slate-500">
        {tr('Fahrschulen RoutePilot wird geladen…')}</div>
    );
  }

  return (
    <>
      <div className="app-shell-print-hide">
        {!user && <AuthView />}
        {user && (
          <Suspense fallback={<RouteLoadingFallback />}>
            {isPlatformAdminRole(user.role) && <AdminPortal />}
            {user.role === 'student' && <StudentPortalView />}
            {isSchoolStaffRole(user.role) && <InstructorWorkspace />}
          </Suspense>
        )}
      </div>
      {user && (
        <Suspense fallback={null}>
          <ReConsentModal />
        </Suspense>
      )}
      <ConsentBanner />
      {legalModalNode}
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
