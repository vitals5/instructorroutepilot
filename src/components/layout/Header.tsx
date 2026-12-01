import React from 'react';
import {
  BookOpen,
  Building2,
  CalendarDays,
  CarFront,
  Download,
  HelpCircle,
  Menu,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Users,
} from 'lucide-react';
import { formatDateDe, getIsoWeekNumber } from '../../domain/dateUtils';
import { APP_VERSION_INFO } from '../../domain/version';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { isElectronEnvironment } from '../../services/routing';
import { useHelp } from '../../store/HelpContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { ActiveInstructorTab } from '../../types/api';
import { UI_TONE_STYLES, type UiTone } from '../common/UiChrome';

interface HeaderProps {
  onOpenMobileMenu: () => void;
  onQuickNewLesson: () => void;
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
}) => {
  const { activeTab, setActiveTab, selectedDate } = useInstructor();
  const { openQuickHelp } = useHelp();
  const { pushToast } = useToast();
  const pwa = usePwaInstall();
  const isDesktop = isElectronEnvironment();
  const canPromptMobileInstall =
    !isDesktop && !pwa.isStandalone && !pwa.isInstalled && pwa.canPromptInstall;
  const meta = TAB_TITLES[activeTab];
  const palette = UI_TONE_STYLES[meta.tone];

  const handleMobileInstall = async () => {
    const outcome = await pwa.promptInstall();
    if (outcome === 'accepted') {
      pushToast('success', 'InstructorRoutePilot wird als App installiert.');
    }
  };

  return (
    <header className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 py-3.5 backdrop-blur-sm sm:px-6">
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

        <button
          type="button"
          onClick={onQuickNewLesson}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-teal-800 sm:text-sm"
        >
          <Plus className="h-4 w-4" />
          <span>Fahrt anlegen</span>
        </button>
      </div>
    </header>
  );
};
