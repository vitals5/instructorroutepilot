import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  CarFront,
  Check,
  ChevronDown,
  ClipboardCheck,
  Download,
  HelpCircle,
  Menu,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { formatDateDe, getIsoWeekNumber } from '../../domain/dateUtils';
import { getRoleLabelDe } from '../../domain/roles';
import { APP_VERSION_INFO } from '../../domain/version';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { isElectronEnvironment } from '../../services/routing';
import { useAuth } from '../../store/AuthContext';
import { useHelp } from '../../store/HelpContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  ActiveInstructorTab,
  SchoolInstructorSummaryDto,
} from '../../types/api';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { UI_TONE_STYLES, type UiTone } from '../common/UiChrome';

function getInstructorStatusMeta(
  inst: Pick<SchoolInstructorSummaryDto, 'currentStatus' | 'currentBlockLabel'> | null | undefined,
): {
  absent: boolean;
  badge: string;
  pillClass: string;
  dropdownPillClass: string;
  bannerLabel: string;
  blockLabel: string | null;
} {
  const status = inst?.currentStatus ?? 'active';
  const blockLabel = inst?.currentBlockLabel ?? null;
  if (status === 'sick') {
    return {
      absent: true,
      badge: 'Krank',
      pillClass: 'bg-rose-100 text-rose-800',
      dropdownPillClass: 'bg-rose-100 text-rose-800',
      bannerLabel: 'Krank gemeldet',
      blockLabel,
    };
  }
  if (status === 'vacation') {
    return {
      absent: true,
      badge: 'Urlaub',
      pillClass: 'bg-amber-200/80 text-amber-900',
      dropdownPillClass: 'bg-amber-100 text-amber-800',
      bannerLabel: 'Im Urlaub',
      blockLabel,
    };
  }
  if (status === 'holiday' || status === 'other') {
    return {
      absent: true,
      badge: 'Abwesend',
      pillClass: 'bg-amber-200/80 text-amber-900',
      dropdownPillClass: 'bg-amber-100 text-amber-800',
      bannerLabel: 'Abwesend',
      blockLabel,
    };
  }
  return {
    absent: false,
    badge: 'Aktiv',
    pillClass: 'bg-emerald-100 text-emerald-800',
    dropdownPillClass: 'bg-emerald-50 text-emerald-700',
    bannerLabel: '',
    blockLabel,
  };
}

interface HeaderProps {
  onOpenMobileMenu: () => void;
  onQuickNewLesson: () => void;
  onOpenSlotFinder?: () => void;
  onOpenOnboarding?: () => void;
  onboardingPending?: boolean;
}

const TAB_TITLES: Record<
  ActiveInstructorTab,
  { title: string; subtitle: string; icon: React.ReactNode; tone: UiTone }
> = {
  calendar: {
    title: 'Terminkalender & Routenketten',
    subtitle: 'Fahrstunden inkl. Fahrzeug/Getriebe verwalten, fixieren und optimieren',
    icon: <CalendarDays className="h-5 w-5" />,
    tone: 'teal',
  },
  planner: {
    title: 'KI-Routen- & Fahrtenplaner',
    subtitle: 'Anonymisierte Optimierung über den EU-Server mit Fahrzeug- & B197-Logik',
    icon: <Sparkles className="h-5 w-5" />,
    tone: 'indigo',
  },
  billing: {
    title: 'Abrechnungs-Abgleichliste',
    subtitle: 'Revisionssichere Übergabe an fahren-lernen, Click & Learn & Co. inkl. A4-Nachweis',
    icon: <ClipboardCheck className="h-5 w-5" />,
    tone: 'emerald',
  },
  reports: {
    title: 'Leerfahrten-, Auslastungs- & Wirtschaftlichkeits-Report',
    subtitle: 'Produktive Ausbildungszeit, Leerfahrten-Anteil, Fuhrpark-Auslastung & gerettete Ausfallstunden',
    icon: <BarChart3 className="h-5 w-5" />,
    tone: 'sky',
  },
  students: {
    title: 'Fahrschüler & Ausbildungsklassen',
    subtitle: 'Klassen (B, B197, B78, BE, A/A2/A1/AM), Zähler, Fahrzeugvorgabe & Zeitfenster',
    icon: <Users className="h-5 w-5" />,
    tone: 'emerald',
  },
  branches: {
    title: 'Fahrschul-Filialen',
    subtitle: 'Standorte, Farben und Standard-Start-/Endpunkte verwalten',
    icon: <Building2 className="h-5 w-5" />,
    tone: 'sky',
  },
  rules: {
    title: 'Fahrzeuge, Arbeitszeit & Feiertage',
    subtitle: 'Variabler Fuhrpark, B197-Schwelle, Wechselpuffer, Urlaube & Feiertage',
    icon: <CarFront className="h-5 w-5" />,
    tone: 'amber',
  },
  team: {
    title: 'Fahrschule & Team',
    subtitle: 'Fahrschul-Stammdaten, Fahrlehrer- & Zuteiler-Konten sowie Einladungen verwalten',
    icon: <Users className="h-5 w-5" />,
    tone: 'indigo',
  },
  settings: {
    title: 'Einstellungen, Exporte & App',
    subtitle: 'Benachrichtigungen (.ics), Exporte, OSRM-Karten, AVV & Kontorechte',
    icon: <Settings className="h-5 w-5" />,
    tone: 'slate',
  },
  help: {
    title: 'Hilfe & Benutzerhandbuch',
    subtitle: 'Durchsuchbare Dokumentation, Schritt-für-Schritt-Anleitungen & PDF-Druck',
    icon: <BookOpen className="h-5 w-5" />,
    tone: 'teal',
  },
};

export const Header: React.FC<HeaderProps> = ({
  onOpenMobileMenu,
  onQuickNewLesson,
  onOpenSlotFinder,
  onOpenOnboarding,
  onboardingPending = false,
}) => {
  const { user } = useAuth();
  const {
    workspace,
    canSwitchInstructor,
    targetInstructorId,
    setTargetInstructorId,
    activeTab,
    setActiveTab,
    selectedDate,
  } = useInstructor();
  const { openQuickHelp } = useHelp();
  const { pushToast } = useToast();
  const pwa = usePwaInstall();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherSearch, setSwitcherSearch] = useState('');
  const [dropdownPos, setDropdownPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxListHeight: number;
  } | null>(null);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const computeDropdownPosition = useCallback(() => {
    if (typeof window === 'undefined' || !switcherRef.current) return null;
    const rect = switcherRef.current.getBoundingClientRect();
    const margin = 12;
    const width = Math.min(288, window.innerWidth - margin * 2);
    let left: number;
    if (rect.left + width <= window.innerWidth - margin) {
      left = Math.max(margin, rect.left);
    } else if (rect.right - width >= margin) {
      left = rect.right - width;
    } else {
      left = Math.max(margin, window.innerWidth - width - margin);
    }
    const top = Math.min(rect.bottom + 8, Math.max(margin, window.innerHeight - 160));
    const maxListHeight = Math.max(140, Math.min(260, window.innerHeight - top - 76));
    return { top, left, width, maxListHeight };
  }, []);

  useEffect(() => {
    if (!switcherOpen) return undefined;
    const syncPosition = () => {
      const next = computeDropdownPosition();
      if (next) setDropdownPos(next);
    };
    syncPosition();

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      const inTrigger = switcherRef.current?.contains(target);
      const inDropdown = dropdownRef.current?.contains(target);
      if (!inTrigger && !inDropdown) {
        setSwitcherOpen(false);
        setDropdownPos(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSwitcherOpen(false);
        setDropdownPos(null);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('resize', syncPosition);
    window.addEventListener('scroll', syncPosition, { capture: true, passive: true });
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', syncPosition);
      window.removeEventListener('scroll', syncPosition, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [switcherOpen, computeDropdownPosition]);

  const isDesktop = isElectronEnvironment();
  const canPromptMobileInstall =
    !isDesktop && !pwa.isStandalone && !pwa.isInstalled && pwa.canPromptInstall;
  const meta = TAB_TITLES[activeTab];
  const palette = UI_TONE_STYLES[meta.tone];

  const activeSchoolInstructors = (workspace?.schoolInstructors ?? []).filter((i) => i.isActive);
  const activeTarget =
    activeSchoolInstructors.find((i) => i.id === (targetInstructorId ?? workspace?.instructorProfile.id)) ??
    null;
  const filteredInstructors = activeSchoolInstructors.filter((i) => {
    const q = switcherSearch.trim().toLowerCase();
    if (!q) return true;
    return i.fullName.toLowerCase().includes(q) || (i.email ?? '').toLowerCase().includes(q);
  });

  const isActingForColleague = Boolean(
    workspace && user && workspace.instructorProfile.id !== user.id,
  );

  const handleMobileInstall = async () => {
    const outcome = await pwa.promptInstall();
    if (outcome === 'accepted') {
      pushToast('success', 'Fahrschulen RoutePilot wird als App installiert.');
    }
  };

  return (
    <header className="no-print relative z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
            aria-label="Menü öffnen"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div
            className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl sm:flex ${palette.iconBg} ${palette.iconText}`}
          >
            {meta.icon}
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
              {meta.title}
            </h1>
            <p className="text-xs text-slate-500 sm:text-sm">{meta.subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canSwitchInstructor && activeSchoolInstructors.length > 0 && (
            <div className="relative" ref={switcherRef}>
              <button
                type="button"
                aria-expanded={switcherOpen}
                aria-haspopup="listbox"
                onClick={() => {
                  if (switcherOpen) {
                    setSwitcherOpen(false);
                    setDropdownPos(null);
                  } else {
                    setDropdownPos(computeDropdownPosition());
                    setSwitcherOpen(true);
                  }
                }}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-xs transition-colors ${
                  isActingForColleague
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-indigo-200 bg-indigo-50/75 text-indigo-900 hover:bg-indigo-100/75'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-[150px] truncate">
                  {activeTarget?.fullName ?? workspace?.instructorProfile.fullName ?? 'Fahrlehrer wählen'}
                </span>
                {activeTarget && (() => {
                  const statusMeta = getInstructorStatusMeta(activeTarget);
                  return (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${statusMeta.pillClass}`}
                    >
                      {statusMeta.badge}
                    </span>
                  );
                })()}
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </button>

              {switcherOpen &&
                dropdownPos &&
                typeof document !== 'undefined' &&
                createPortal(
                  <div
                    ref={dropdownRef}
                    role="listbox"
                    className="no-print fixed z-[1040] rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xl"
                    style={{
                      top: dropdownPos.top,
                      left: dropdownPos.left,
                      width: dropdownPos.width,
                    }}
                  >
                    <div className="relative mb-2">
                      <Search className="absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={switcherSearch}
                        onChange={(e) => setSwitcherSearch(e.target.value)}
                        placeholder="Fahrlehrer suchen…"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-2.5 pl-8 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div
                      className="space-y-1 overflow-y-auto"
                      style={{ maxHeight: dropdownPos.maxListHeight }}
                    >
                      {filteredInstructors.length === 0 ? (
                        <div className="px-2.5 py-3 text-center text-xs text-slate-500">
                          Keine Fahrlehrer gefunden.
                        </div>
                      ) : (
                        filteredInstructors.map((inst) => {
                          const selected =
                            inst.id === (targetInstructorId ?? workspace?.instructorProfile.id);
                          return (
                            <button
                              key={inst.id}
                              type="button"
                              onClick={() => {
                                setTargetInstructorId(inst.id);
                                setSwitcherOpen(false);
                                setDropdownPos(null);
                                setSwitcherSearch('');
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                                selected
                                  ? 'bg-teal-50 font-semibold text-teal-900'
                                  : 'text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="truncate">{inst.fullName}</div>
                                <div className="text-[10.5px] text-slate-500">
                                  {getRoleLabelDe(inst.role)} · ★ {inst.favoriteStudentsCount ?? 0} Favoriten
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {(() => {
                                  const statusMeta = getInstructorStatusMeta(inst);
                                  return (
                                    <span
                                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${statusMeta.dropdownPillClass}`}
                                    >
                                      {statusMeta.badge}
                                    </span>
                                  );
                                })()}
                                {selected && <Check className="h-3.5 w-3.5 text-teal-700" />}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>,
                  document.body,
                )}
            </div>
          )}

          <LanguageSwitcher compact className="lg:hidden" />

          <span
            className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[10px] text-slate-500 lg:hidden"
            title={APP_VERSION_INFO.tooltip}
          >
            {APP_VERSION_INFO.label}
          </span>

          {pwa.hasUpdate && (
            <button
              type="button"
              onClick={pwa.reloadForUpdate}
              className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 lg:hidden"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Update</span>
            </button>
          )}

          {!pwa.hasUpdate && canPromptMobileInstall && (
            <button
              type="button"
              onClick={() => void handleMobileInstall()}
              className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 lg:hidden"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Installieren</span>
            </button>
          )}

          <span className="hidden rounded-xl border border-teal-200/70 bg-teal-50/65 px-3 py-1.5 text-xs font-semibold text-teal-800 md:inline-flex">
            KW {getIsoWeekNumber(selectedDate)} · {formatDateDe(selectedDate)}
          </span>

          {onOpenOnboarding && (
            <button
              type="button"
              onClick={onOpenOnboarding}
              title="Schritt-für-Schritt Start-Einrichtung öffnen"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold sm:text-sm ${
                onboardingPending
                  ? 'border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Sparkles className="h-4 w-4 text-teal-700" />
              <span>Start-Einrichtung</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openQuickHelp()}
            title="Handbuch & Schnellsuche öffnen (Strg+K)"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm"
          >
            <HelpCircle className="h-4 w-4 text-teal-700" />
            <span>Handbuch</span>
            <kbd className="hidden rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-[10px] font-medium text-slate-500 xl:inline">
              Strg+K
            </kbd>
          </button>

          {activeTab !== 'planner' && (
            <button
              type="button"
              onClick={() => setActiveTab('planner')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 sm:text-sm"
            >
              <Sparkles className="h-4 w-4" />
              <span>KI-Planung</span>
            </button>
          )}

          {onOpenSlotFinder && (
            <button
              type="button"
              onClick={onOpenSlotFinder}
              title="Büro-Terminfinder für schnelle Terminvergabe am Telefon öffnen"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 sm:text-sm"
            >
              <PhoneCall className="h-4 w-4 text-emerald-700" />
              <span>Terminfinder</span>
            </button>
          )}

          <button
            type="button"
            onClick={onQuickNewLesson}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-800 sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            <span>Fahrt anlegen</span>
          </button>
        </div>
      </div>

      {isActingForColleague && workspace && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/80 bg-gradient-to-r from-amber-50 via-amber-50/75 to-white px-4 py-2 text-xs text-amber-950 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <UserCheck className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Du planst gerade für:{' '}
              <strong>{workspace.instructorProfile.fullName}</strong> (
              {getRoleLabelDe(user?.role)}-Ansicht)
            </span>
            {(() => {
              const statusMeta = getInstructorStatusMeta(activeTarget);
              if (!statusMeta.absent) return null;
              return (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                  <AlertTriangle className="h-3 w-3" />
                  {statusMeta.bannerLabel}
                  {statusMeta.blockLabel ? ` (${statusMeta.blockLabel})` : ''}
                </span>
              );
            })()}
          </div>
          {user && user.role === 'school_admin' && (
            <button
              type="button"
              onClick={() => setTargetInstructorId(user.id)}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
            >
              Zurück zu meinem Kalender
            </button>
          )}
        </div>
      )}
    </header>
  );
};
