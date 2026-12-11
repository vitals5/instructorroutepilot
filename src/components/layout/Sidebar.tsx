import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  CarFront,
  ClipboardCheck,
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
import { getRoleBadgeClass, getRoleLabelDe } from '../../domain/roles';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { getPlatformLabel, isElectronEnvironment } from '../../services/routing';
import { useAuth } from '../../store/AuthContext';
import { useI18n } from '../../store/I18nContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { ActiveInstructorTab } from '../../types/api';
import { BrandLogo } from '../common/BrandLogo';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { UI_TONE_STYLES, type UiTone } from '../common/UiChrome';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavGroupItem {
  id: ActiveInstructorTab;
  label: string;
  icon: React.ReactNode;
  tone: UiTone;
  badge?: string | number;
  badgeTone?: 'amber' | 'slate';
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const { user, logout } = useAuth();
  const { t } = useI18n();
  const {
    workspace,
    canManageSchool,
    activeTab,
    setActiveTab,
    stagedProposal,
    pendingSlotRequestsCount,
  } = useInstructor();
  const { pushToast } = useToast();
  const pwa = usePwaInstall();
  const [showIosHint, setShowIosHint] = useState(false);

  const activeStudentsCount =
    workspace?.students.filter((s) => s.studentStatus === 'active' && s.isActive).length ?? 0;
  const activeBranchesCount = workspace?.branches.filter((b) => b.isActive).length ?? 0;
  const activeVehiclesCount = workspace?.vehicles.filter((v) => v.isActive).length ?? 0;
  const schoolInstructorsCount = workspace?.schoolInstructors?.filter((i) => i.isActive).length ?? 0;
  const draftLessonsCount =
    workspace?.lessons.filter((l) => l.status === 'draft').length ?? 0;
  const openBillingCount = workspace?.openBillingSyncCount ?? 0;
  const activeVehicleBlockersCount = workspace?.vehicleBlockedPeriods?.length ?? 0;
  const stagedCount = stagedProposal?.lessons.length ?? 0;

  const navGroups: Array<{ groupLabel: string; items: NavGroupItem[] }> = [
    {
      groupLabel: 'Tagesgeschäft',
      items: [
        {
          id: 'calendar',
          label: t('nav.calendar'),
          icon: <CalendarDays className="h-4 w-4" />,
          tone: 'teal',
          badge:
            draftLessonsCount > 0 && pendingSlotRequestsCount > 0
              ? `${draftLessonsCount} Entw. · ${pendingSlotRequestsCount} Anfr.`
              : pendingSlotRequestsCount > 0
                ? `${pendingSlotRequestsCount} Anfr.`
                : draftLessonsCount > 0
                  ? `${draftLessonsCount} Entw.`
                  : undefined,
          badgeTone: 'amber',
        },
        {
          id: 'planner',
          label: t('nav.planner'),
          icon: <Sparkles className="h-4 w-4" />,
          tone: 'indigo',
          badge: stagedCount > 0 ? stagedCount : undefined,
          badgeTone: 'amber',
        },
        {
          id: 'billing',
          label: 'Abrechnungs-Abgleich',
          icon: <ClipboardCheck className="h-4 w-4" />,
          tone: 'emerald',
          badge: openBillingCount > 0 ? `${openBillingCount} offen` : undefined,
          badgeTone: 'amber',
        },
        {
          id: 'reports',
          label: t('nav.economy'),
          icon: <BarChart3 className="h-4 w-4" />,
          tone: 'sky',
        },
      ],
    },
    {
      groupLabel: 'Stammdaten & Betrieb',
      items: [
        {
          id: 'students',
          label: t('nav.students'),
          icon: <Users className="h-4 w-4" />,
          tone: 'emerald',
          badge: activeStudentsCount,
          badgeTone: 'slate',
        },
        {
          id: 'branches',
          label: t('nav.locations'),
          icon: <Building2 className="h-4 w-4" />,
          tone: 'sky',
          badge: activeBranchesCount,
          badgeTone: 'slate',
        },
        {
          id: 'rules',
          label: t('nav.fleet'),
          icon: <CarFront className="h-4 w-4" />,
          tone: 'amber',
          badge:
            activeVehicleBlockersCount > 0
              ? `${activeVehiclesCount} · ${activeVehicleBlockersCount} Bl.`
              : activeVehiclesCount,
          badgeTone: 'slate',
        },
        ...(canManageSchool
          ? [
              {
                id: 'team' as const,
                label: t('nav.schoolAdmin'),
                icon: <Users className="h-4 w-4" />,
                tone: 'indigo' as const,
                badge: schoolInstructorsCount > 0 ? schoolInstructorsCount : undefined,
                badgeTone: 'slate' as const,
              },
            ]
          : []),
      ],
    },
    {
      groupLabel: 'System & Hilfe',
      items: [
        {
          id: 'settings',
          label: t('nav.settings'),
          icon: <Settings className="h-4 w-4" />,
          tone: 'slate',
        },
        {
          id: 'help',
          label: t('nav.help'),
          icon: <BookOpen className="h-4 w-4" />,
          tone: 'teal',
        },
      ],
    },
  ];

  const isDesktop = isElectronEnvironment();
  const canShowInstallHint = !isDesktop && !pwa.isStandalone && !pwa.isInstalled;

  const handleInstallClick = async () => {
    const outcome = await pwa.promptInstall();
    if (outcome === 'accepted') {
      pushToast('success', 'Fahrschulen RoutePilot wird als App installiert.');
      onCloseMobile();
    }
  };

  const content = (
    <div className="flex h-full flex-col border-e border-slate-200/90 bg-white/95 backdrop-blur-xs">
      <div className="flex items-center justify-between border-b border-slate-200/80 bg-gradient-to-br from-[#072f53]/[0.06] via-white to-teal-50/50 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <BrandLogo className="h-9 w-9 shrink-0 rounded-xl shadow-xs" />
          <div className="min-w-0">
            <div className="truncate text-[10px] font-semibold tracking-wide text-[#2a7787] uppercase">
              Fahrschulen RoutePilot
            </div>
            <div className="truncate text-sm font-bold tracking-tight text-slate-900">
              {workspace?.school?.name || user?.schoolName || 'Fahrlehrer-Cockpit'}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <span className="truncate text-[11px] font-medium text-slate-600">
                {user?.fullName ?? 'Fahrlehrer'}
              </span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[9.5px] font-semibold ${getRoleBadgeClass(
                  user?.role,
                )}`}
              >
                {getRoleLabelDe(user?.role)}
              </span>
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

      <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => (
          <div key={group.groupLabel}>
            <div className="mb-1.5 px-3 text-[10.5px] font-bold tracking-wider text-slate-400 uppercase">
              {group.groupLabel}
            </div>
            <div className="space-y-1">
              {group.items.map((item) => {
                const isActive = activeTab === item.id;
                const palette = UI_TONE_STYLES[item.tone];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      onCloseMobile();
                    }}
                    className={`relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-start text-sm font-medium transition-all ${
                      isActive
                        ? `${palette.toggleActiveCard} text-slate-900 shadow-xs`
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className={`absolute top-2 bottom-2 start-0.5 w-1 rounded-full ${palette.topBar}`}
                      />
                    )}
                    <span className="flex items-center gap-2.5 ps-1">
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                          isActive
                            ? `${palette.iconBg} ${palette.iconText}`
                            : 'bg-slate-100/80 text-slate-400'
                        }`}
                      >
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
            </div>
          </div>
        ))}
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

        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
          <LanguageSwitcher showLabel selectClassName="border-0 bg-transparent py-0.5 pe-1 shadow-none" />
        </div>

        <button
          type="button"
          onClick={logout}
          className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-start font-medium text-slate-700 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
        >
          <span>{t('common.logout')}</span>
          <LogOut className="h-3.5 w-3.5" />
        </button>

        {pwa.hasUpdate ? (
          <button
            type="button"
            onClick={pwa.reloadForUpdate}
            className="flex w-full items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-start font-medium text-teal-800 transition-colors hover:bg-teal-100"
          >
            <span>{t('nav.updateApp')}</span>
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
          </button>
        ) : (
          canShowInstallHint &&
          (pwa.canPromptInstall ? (
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="flex w-full items-center justify-between rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-start font-medium text-teal-800 transition-colors hover:bg-teal-50"
            >
              <span>{t('nav.installApp')}</span>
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
