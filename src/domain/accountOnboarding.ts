import type {
  ActiveInstructorTab,
  BranchDto,
  StudentDto,
  UserRole,
  VehicleDto,
} from '../types/api';

export type OnboardingRoleKind =
  | 'school_admin'
  | 'instructor'
  | 'dispatcher'
  | 'admin'
  | 'student';

export interface OnboardingStepDefinition {
  step: number;
  id: string;
  title: string;
  shortTitle: string;
  description: string;
}

export interface OnboardingChecklistItem {
  id: string;
  label: string;
  done: boolean;
  tab?: ActiveInstructorTab;
}

export interface OnboardingChecklistSummary {
  completedCount: number;
  totalCount: number;
  items: OnboardingChecklistItem[];
}

export function resolveOnboardingRoleKind(
  role?: UserRole | null,
): OnboardingRoleKind {
  if (role === 'admin' || role === 'platform_admin') return 'admin';
  if (role === 'school_admin') return 'school_admin';
  if (role === 'dispatcher') return 'dispatcher';
  if (role === 'student') return 'student';
  return 'instructor';
}

export function getOnboardingStepsForRole(
  role?: UserRole | null,
): OnboardingStepDefinition[] {
  const kind = resolveOnboardingRoleKind(role);
  switch (kind) {
    case 'school_admin':
      return [
        {
          step: 1,
          id: 'school_branches',
          title: 'Fahrschule & Hauptfiliale',
          shortTitle: 'Fahrschule',
          description:
            'Betriebsname, Standort-Adresse und erste Filiale für Tourenstart & KI-Planung prüfen oder anlegen.',
        },
        {
          step: 2,
          id: 'fleet',
          title: 'Fuhrpark & Fahrzeuge',
          shortTitle: 'Fuhrpark',
          description:
            'Schaltwagen, Automatik, Motorrad oder Anhänger anlegen, damit Getriebe- und B197-Regeln greifen.',
        },
        {
          step: 3,
          id: 'work_rules_fahrlg',
          title: 'Arbeitszeiten, B197 & § 28 FahrlG',
          shortTitle: 'Arbeitszeit',
          description:
            'Arbeitszeiten, Feiertags-Bundesland, Standarddauer und das gesetzliche 495-Min.-Tageslimit einstellen.',
        },
        {
          step: 4,
          id: 'team_students',
          title: 'Team, Klassen & Fahrschüler',
          shortTitle: 'Team',
          description:
            'Eigene Fahrerlaubnisklassen festlegen, weitere Fahrlehrer/Zuteiler einladen und Schüler verwalten.',
        },
        {
          step: 5,
          id: 'calendar_notifications',
          title: 'Live-Kalender-Abo & E-Mails',
          shortTitle: 'Kalender',
          description:
            'Automatische Schüler-Erinnerungen sowie das Live-Kalender-Abo (WebCal / Google / Outlook) aktivieren.',
        },
      ];
    case 'instructor':
      return [
        {
          step: 1,
          id: 'profile_address',
          title: 'Profil & Startadresse',
          shortTitle: 'Adresse',
          description:
            'Persönliche Start-/Heimatadresse für optimale Leerfahrt-Routen und Überblick über Filialen & Fahrzeuge.',
        },
        {
          step: 2,
          id: 'work_rules',
          title: 'Arbeitszeiten, Bundesland & B197',
          shortTitle: 'Arbeitszeit',
          description:
            'Arbeitstage, Uhrzeiten, Puffer, Fahrstunden-Dauer und B197-Automatik/Schalt-Schwelle konfigurieren.',
        },
        {
          step: 3,
          id: 'notifications',
          title: 'Benachrichtigungen & Stornofrist',
          shortTitle: 'E-Mails',
          description:
            'Automatische Erinnerungsmails, Stornofrist für Schüler und Neuanlage-Benachrichtigungen festlegen.',
        },
        {
          step: 4,
          id: 'calendar_feed',
          title: 'Live-Kalender-Abo (WebCal)',
          shortTitle: 'Kalender',
          description:
            'Fahrstunden und Theorieblöcke direkt mit Apple Kalender, Google Calendar oder Outlook synchronisieren.',
        },
      ];
    case 'dispatcher':
      return [
        {
          step: 1,
          id: 'school_overview',
          title: 'Fahrschule & Fahrlehrer-Auswahl',
          shortTitle: 'Überblick',
          description:
            'Aktive Fahrlehrer, Filialen und Fuhrpark prüfen sowie den Start-Kalender oben auswählen.',
        },
        {
          step: 2,
          id: 'office_calendar_feed',
          title: 'Büro-Kalender-Abo (WebCal)',
          shortTitle: 'Büro-Abo',
          description:
            'Gesamt- oder Filial-Kalender per iCal/WebCal einrichten und Datenschutzmodus wählen.',
        },
        {
          step: 3,
          id: 'quickstart',
          title: 'Schnellstart & Checkliste',
          shortTitle: 'Checkliste',
          description:
            'Betriebsbereitschaft prüfen und direkt in Kalender, KI-Planung, Schülerverwaltung oder Abrechnung starten.',
        },
      ];
    case 'admin':
      return [
        {
          step: 1,
          id: 'ai_openrouter',
          title: 'KI & OpenRouter API',
          shortTitle: 'KI / API',
          description:
            'OpenRouter API-Key, KI-Modell, Temperatur und Verbindung für die Tourenplanung konfigurieren.',
        },
        {
          step: 2,
          id: 'smtp_mail',
          title: 'E-Mail-Versand (SMTP)',
          shortTitle: 'SMTP',
          description:
            'Postausgangsserver für Registrierungs-, Einladungs- und Schüler-Terminmails einrichten & testen.',
        },
        {
          step: 3,
          id: 'legal_operator',
          title: 'Betreiberangaben & Rechtliches (§ 5 DDG)',
          shortTitle: 'Impressum',
          description:
            'Anbieterdaten für Impressum, Datenschutz und AVV hinterlegen.',
        },
        {
          step: 4,
          id: 'backups_users',
          title: 'Backups, Freigaben & Abschluss',
          shortTitle: 'Backups',
          description:
            'Automatische PostgreSQL-Datensicherungen aktivieren und Systembereitschaft prüfen.',
        },
      ];
    case 'student':
    default:
      return [
        {
          step: 1,
          id: 'address',
          title: 'Wohnadresse & Abholorte',
          shortTitle: 'Adresse',
          description: 'Wohnadresse und häufige Abholorte (Schule/Arbeit) hinterlegen.',
        },
        {
          step: 2,
          id: 'availability',
          title: 'Wöchentliche Wunschzeiten',
          shortTitle: 'Wunschzeiten',
          description: 'Bevorzugte Fahrstunden-Zeiten und Sperrzeiten eintragen.',
        },
        {
          step: 3,
          id: 'calendar_prefs',
          title: 'Live-Kalender & Benachrichtigungen',
          shortTitle: 'Kalender',
          description: 'WebCal-Kalender-Abo und Terminerinnerungen einrichten.',
        },
      ];
  }
}

export function evaluateStaffSetupChecklist(params: {
  role?: UserRole | null;
  schoolAddress?: string | null;
  branches: BranchDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  homeStreet?: string | null;
  homeCity?: string | null;
  activeDaysCount?: number;
  calendarFeedEnabled?: boolean;
  schoolInstructorsCount?: number;
}): OnboardingChecklistSummary {
  const kind = resolveOnboardingRoleKind(params.role);
  const hasBranch = params.branches.some((b) => b.isActive);
  const hasVehicle = params.vehicles.some((v) => v.isActive);
  const hasStudent = params.students.some((s) => s.isActive);
  const hasHours = (params.activeDaysCount ?? 0) > 0;
  const hasHomeAddr = Boolean(params.homeStreet?.trim() || params.homeCity?.trim());

  let items: OnboardingChecklistItem[] = [];
  if (kind === 'school_admin') {
    items = [
      {
        id: 'branch',
        label: 'Mindestens eine aktive Filiale mit Adresse angelegt',
        done: hasBranch || Boolean(params.schoolAddress?.trim()),
        tab: 'branches',
      },
      {
        id: 'vehicle',
        label: 'Mindestens ein aktives Ausbildungsfahrzeug vorhanden',
        done: hasVehicle,
        tab: 'rules',
      },
      {
        id: 'hours',
        label: 'Arbeitszeiten & Arbeitstage konfiguriert',
        done: hasHours,
        tab: 'rules',
      },
      {
        id: 'students',
        label: 'Erste aktive Fahrschüler angelegt oder per CSV importiert',
        done: hasStudent,
        tab: 'students',
      },
      {
        id: 'webcal',
        label: 'Live-Kalender-Abo (WebCal) aktiviert',
        done: Boolean(params.calendarFeedEnabled),
        tab: 'settings',
      },
    ];
  } else if (kind === 'instructor') {
    items = [
      {
        id: 'address',
        label: 'Persönliche Start-/Heimatadresse hinterlegt',
        done: hasHomeAddr,
        tab: 'settings',
      },
      {
        id: 'hours',
        label: 'Eigene Arbeitstage & Zeiten definiert',
        done: hasHours,
        tab: 'rules',
      },
      {
        id: 'vehicle',
        label: 'Mindestens ein nutzbares Fahrzeug im Fuhrpark',
        done: hasVehicle,
        tab: 'rules',
      },
      {
        id: 'webcal',
        label: 'Live-Kalender-Abo (WebCal) aktiviert',
        done: Boolean(params.calendarFeedEnabled),
        tab: 'settings',
      },
    ];
  } else {
    items = [
      {
        id: 'instructors',
        label: 'Aktive Fahrlehrer in der Fahrschule vorhanden',
        done: (params.schoolInstructorsCount ?? 0) > 0,
        tab: 'calendar',
      },
      {
        id: 'branch',
        label: 'Mindestens eine aktive Filiale hinterlegt',
        done: hasBranch,
        tab: 'branches',
      },
      {
        id: 'students',
        label: 'Fahrschüler für die Tourenplanung angelegt',
        done: hasStudent,
        tab: 'students',
      },
      {
        id: 'webcal',
        label: 'Büro-Kalender-Abo (WebCal) eingerichtet',
        done: Boolean(params.calendarFeedEnabled),
        tab: 'settings',
      },
    ];
  }

  return {
    completedCount: items.filter((i) => i.done).length,
    totalCount: items.length,
    items,
  };
}

export function evaluateAdminSetupChecklist(params: {
  hasOpenRouterKey: boolean;
  openrouterModel?: string | null;
  smtpConfigured: boolean;
  operatorName?: string | null;
  operatorEmail?: string | null;
  backupEnabled: boolean;
}): OnboardingChecklistSummary {
  const items: OnboardingChecklistItem[] = [
    {
      id: 'openrouter',
      label: 'OpenRouter API-Key & KI-Modell hinterlegt',
      done: Boolean(params.hasOpenRouterKey && params.openrouterModel?.trim()),
    },
    {
      id: 'smtp',
      label: 'E-Mail-Versand (SMTP) eingerichtet',
      done: params.smtpConfigured,
    },
    {
      id: 'legal',
      label: 'Betreiberangaben (§ 5 DDG) ausgefüllt',
      done: Boolean(params.operatorName?.trim() && params.operatorEmail?.trim()),
    },
    {
      id: 'backup',
      label: 'Automatische PostgreSQL-Backups aktiviert',
      done: params.backupEnabled,
    },
  ];
  return {
    completedCount: items.filter((i) => i.done).length,
    totalCount: items.length,
    items,
  };
}
