import React, { useState } from 'react';
import {
  BookOpen,
  Building2,
  CalendarDays,
  CarFront,
  Download,
  Globe,
  LogOut,
  Monitor,
  RefreshCw,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { APP_VERSION_INFO } from '../../domain/version';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { getPlatformLabel, isElectronEnvironment } from '../../services/routing';
import { useAuth } from '../../store/AuthContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { ActiveInstructorTab } from '../../types/api';
import { BrandLogo } from '../common/BrandLogo';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const { user, logout } = useAuth();
  const { workspace, activeTab, setActiveTab, stagedProposal } = useInstructor();
  const { pushToast } = useToast();
  const pwa = usePwaInstall();
  const [showIosHint, setShowIosHint] = useState(false);

  const activeStudentsCount =
    workspace?.students.filter((s) => s.studentStatus === 'active' && s.isActive).length ?? 0;
  const activeBranchesCount = workspace?.branches.filter((b) => b.isActive).length ?? 0;
  const activeVehiclesCount = workspace?.vehicles.filter((v) => v.isActive).length ?? 0;
  const draftLessonsCount =
    workspace?.lessons.filter((l) => l.status === 'draft').length ?? 0;
  const stagedCount = stagedProposal?.lessons.length ?? 0;

  const navItems: Array<{
    id: ActiveInstructorTab;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
    badgeTone?: 'amber' | 'slate';
  }> = [
    {
      id: 'calendar',
      label: 'Terminkalender',
      icon: <CalendarDays className="h-4 w-4" />,
      badge: draftLessonsCount > 0 ? `${draftLessonsCount} Entw.` : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'planner',
      label: 'KI-Planer',
      icon: <Sparkles className="h-4 w-4" />,
      badge: stagedCount > 0 ? stagedCount : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'students',
      label: 'Fahrschüler',
      icon: <Users className="h-4 w-4" />,
      badge: activeStudentsCount,
      badgeTone: 'slate',
    },
    {
      id: 'branches',
      label: 'Filialen',
      icon: <Building2 className="h-4 w-4" />,
      badge: activeBranchesCount,
      badgeTone: 'slate',
    },
    {
      id: 'rules',
      label: 'Fahrzeuge & Regeln',
      icon: <CarFront className="h-4 w-4" />,
      badge: activeVehiclesCount,
      badgeTone: 'slate',
    },
    {
      id: 'settings',
      label: 'Einstellungen & Export',
      icon: <Settings className="h-4 w-4" />,
    },
    {
      id: 'help',
      label: 'Hilfe & Handbuch',
      icon: <BookOpen className="h-4 w-4" />,
    },
  ];

  const isDesktop = isElectronEnvironment();
  const canShowInstallHint = !isDesktop && !pwa.isStandalone && !pwa.isInstalled;

  const handleInstallClick = async () => {
    const outcome = await pwa.promptInstall();
    if (outcome === 'accepted') {
      pushToast('success', 'InstructorRoutePilot wird als App installiert.');
      onCloseMobile();
    }
  };

  const content = (
    <div className="flex h-full flex-col border-r border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <div className="flex items-center gap-3">
          <BrandLogo className="h-9 w-9 rounded-xl" />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold tracking-tight text-slate-900">
              InstructorRoutePilot
            </div>
            <div className="truncate text-[11px] font-medium text-slate-500">
              {user?.fullName ?? 'Fahrlehrer'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
          aria-label="Menü schließen"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                onCloseMobile();
              }}
              className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-teal-50 text-teal-800 ring-1 ring-teal-600/20'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-3">
                <span className={isActive ? 'text-teal-700' : 'text-slate-400'}>
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    item.badgeTone === 'amber'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-slate-200 p-4 text-xs">
        <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-slate-600">
          <span className="flex items-center gap-2 font-medium">
            {isDesktop ? (
              <Monitor className="h-3.5 w-3.5 text-teal-700" />
            ) : (
              <Globe className="h-3.5 w-3.5 text-teal-700" />
            )}
            <span>{getPlatformLabel()}</span>
          </span>
        </div>

        <button
          type="button"
          onClick={logout}
          className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-left font-medium text-slate-700 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
        >
          <span>Abmelden</span>
          <LogOut className="h-3.5 w-3.5" />
        </button>

        {pwa.hasUpdate ? (
          <button
            type="button"
            onClick={pwa.reloadForUpdate}
            className="flex w-full items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-left font-medium text-teal-800 transition-colors hover:bg-teal-100"
          >
            <span>Update verfügbar · Neu laden</span>
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
          </button>
        ) : (
          canShowInstallHint &&
          (pwa.canPromptInstall ? (
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="flex w-full items-center justify-between rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-left font-medium text-teal-800 transition-colors hover:bg-teal-50"
            >
              <span>Als App installieren</span>
              <Download className="h-3.5 w-3.5 shrink-0" />
            </button>
          ) : (
            pwa.isIosDevice && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setShowIosHint((prev) => !prev)}
                  className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left font-medium text-slate-700 transition-colors hover:bg-slate-100"
                >
                  <span>Auf Home-Bildschirm</span>
                  <Download className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                </button>
                {showIosHint && (
                  <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] leading-relaxed text-slate-600">
                    Tippen Sie auf <strong>Teilen</strong> und wählen Sie{' '}
                    <strong>„Zum Home-Bildschirm“</strong>.
                  </div>
                )}
              </div>
            )
          ))
        )}

        <div
          className="flex items-center justify-between px-1 pt-0.5 text-[11px] text-slate-400"
          title={APP_VERSION_INFO.tooltip}
        >
          <span>Version</span>
          <span className="select-all font-mono text-[10.5px] text-slate-500">
            {APP_VERSION_INFO.label}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="no-print hidden w-64 shrink-0 lg:block">{content}</aside>
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-[1050] flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={onCloseMobile} />
          <div className="relative z-10 h-full w-72 max-w-[85vw]">{content}</div>
        </div>
      )}
    </>
  );
};
