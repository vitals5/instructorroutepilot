import type { ManualEntry } from '../help/manualTypes';
import type {
  ActiveInstructorTab,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
} from '../types/api';
import { addDays, timeToMinutes } from './dateUtils';

export type UnifiedSettingsSectionId =
  | 'profile_hours'
  | 'planning_rules'
  | 'messaging'
  | 'school_team'
  | 'export_gdpr';

export interface SettingsSearchItem {
  id: string;
  section: UnifiedSettingsSectionId;
  label: string;
  description: string;
  keywords: string[];
  adminOnly?: boolean;
}

export const SETTINGS_SEARCH_INDEX: SettingsSearchItem[] = [
  {
    id: 'profile_hours_weekly',
    section: 'profile_hours',
    label: 'Arbeitszeiten & Wochen-Zeitblöcke',
    description: 'Tägliche Unterrichtszeiten, Pausen, Theorieunterricht und private Zeitblöcke',
    keywords: ['arbeitszeit', 'wochenplan', 'zeitblock', 'theorie', 'pause', 'kalender', 'stunden'],
  },
  {
    id: 'profile_hours_eod_anchor',
    section: 'profile_hours',
    label: 'Tagesend-Zielort-Anker (Feierabend-Routing)',
    description: 'Wohnort, Filiale oder Fahrzeug-Stellplatz für die letzte Fahrt des Tages festlegen',
    keywords: ['feierabend', 'tagesende', 'anker', 'home', 'wohnort', 'end_of_day', 'heimfahrt'],
  },
  {
    id: 'profile_hours_language_briefing',
    section: 'profile_hours',
    label: 'Profil, Sprache & Wochenbriefing',
    description: 'Sprache wählen und optionales Sonntagabend-Wochenbriefing per E-Mail aktivieren',
    keywords: ['sprache', 'briefing', 'sonntag', 'email', 'profil', 'adresse'],
  },
  {
    id: 'planning_rules_fahrlg',
    section: 'planning_rules',
    label: 'FahrlG 495-Minuten-Limit & Puffer',
    description: 'Gesetzliches Tagesmaximum, Blockgrößen (B197 / Sonderfahrten) und Schutzregeln',
    keywords: ['fahrlg', '495', 'limit', 'minuten', 'gesetz', 'b197', 'schaltwagen', 'block'],
  },
  {
    id: 'planning_rules_darkness',
    section: 'planning_rules',
    label: 'Dunkelheits-Automatik für Nachtfahrten',
    description: 'Sonnenuntergang oder bürgerliche Dämmerung plus Puffer in Minuten',
    keywords: ['nacht', 'dunkelheit', 'sonnenuntergang', 'daemmerung', 'sunset', 'dusk'],
  },
  {
    id: 'planning_rules_special_chains',
    section: 'planning_rules',
    label: 'Sonderfahrten-Ketten (Überland, Autobahn, Nacht)',
    description: 'Bevorzugte Blockgrößen pro Kategorie und Bündelungsmodus (locker/strikt)',
    keywords: ['sonderfahrt', 'ueberland', 'autobahn', 'nacht', 'kette', 'blockung'],
  },
  {
    id: 'planning_rules_cancel_swap',
    section: 'planning_rules',
    label: 'Stornofrist, Ausfallgebühr & Auto-Slot-Tausch',
    description: 'Kostenlose Stornofrist (z. B. 48h) und optionaler selbstständiger Nachrücker-Tausch',
    keywords: ['storno', 'absage', 'gebuehr', 'ausfall', 'tausch', 'swap', 'nachruecker'],
    adminOnly: true,
  },
  {
    id: 'planning_rules_topics_traffic',
    section: 'planning_rules',
    label: 'Unterrichtsthemen & Verkehrsprofile',
    description: 'Themen-Vorlagen pro Kategorie sowie Rush-Hour- und Fahrzeit-Profile',
    keywords: ['thema', 'vorlage', 'verkehr', 'stau', 'rush hour', 'topics'],
  },
  {
    id: 'planning_rules_holidays',
    section: 'planning_rules',
    label: 'Schulferien & globale Sperrzeiten',
    description: 'Bundesland-Ferienkalender, Intensivphasen und Betriebsschließungen',
    keywords: ['ferien', 'urlaub', 'feiertag', 'sperrzeit', 'bundesland'],
  },
  {
    id: 'messaging_push_reminders',
    section: 'messaging',
    label: 'Termin-Erinnerungen (24h & 2h) & Web Push',
    description: 'Automatische Schüler-Erinnerungen, Browser-Push und wöchentlicher Zeitfenster-Ping',
    keywords: ['push', 'erinnerung', '24h', '2h', 'benachrichtigung', 'smtp', 'email'],
  },
  {
    id: 'messaging_templates',
    section: 'messaging',
    label: 'WhatsApp-, Threema-, Signal- & iCal-Templates',
    description: 'Nachrichtenvorlagen für Schüler-Kontakte sowie WebCal-/iCal-Feed-Einstellungen',
    keywords: ['whatsapp', 'threema', 'signal', 'ical', 'webcal', 'kalender', 'abo', 'vorlage'],
  },
  {
    id: 'school_team_members',
    section: 'school_team',
    label: 'Team, Fahrlehrer & Zuteiler verwalten',
    description: 'Kollegen einladen, Rollen vergeben (Zuteiler, Fahrlehrer, Admin) & Rechte steuern',
    keywords: ['team', 'fahrlehrer', 'zuteiler', 'buero', 'admin', 'einladen', 'kollege', 'rechte'],
    adminOnly: true,
  },
  {
    id: 'export_gdpr_data',
    section: 'export_gdpr',
    label: 'DSGVO-Export, Datensicherung & Onboarding',
    description: 'JSON-Backup laden, Daten löschen lassen oder Start-Einrichtung neu starten',
    keywords: ['dsgvo', 'gdpr', 'export', 'backup', 'loeschen', 'onboarding', 'start'],
  },
];

export type InboxActionType =
  | 'slot_requests'
  | 'unpublished_drafts'
  | 'standby_radar'
  | 'offline_signatures'
  | 'ai_proposal'
  | 'ai_error'
  | 'onboarding';

export interface InboxActionItem {
  id: string;
  type: InboxActionType;
  title: string;
  titleTemplate?: string;
  titleParams?: Record<string, string | number>;
  subtitle: string;
  count: number;
  tone: 'indigo' | 'amber' | 'rose' | 'emerald';
}

export interface InboxSummaryInput {
  pendingSlotRequestsCount: number;
  unpublishedRidesCount: number;
  openCancelledStandbyCount: number;
  pendingOfflineSignaturesCount: number;
  hasStagedProposal: boolean;
  stagedProposalCount?: number;
  aiJobFailed?: boolean;
  aiJobErrorLabel?: string | null;
  onboardingPending?: boolean;
}

/**
 * Builds an ordered list of pending workflow items for the header Action Inbox popover.
 */
export function computeInboxSummary(input: InboxSummaryInput): InboxActionItem[] {
  const items: InboxActionItem[] = [];

  if (input.pendingSlotRequestsCount > 0) {
    items.push({
      id: 'inbox-slot-requests',
      type: 'slot_requests',
      title: `${input.pendingSlotRequestsCount} offene${input.pendingSlotRequestsCount === 1 ? 'r' : ''} Terminwunsch`,
      titleTemplate:
        input.pendingSlotRequestsCount === 1
          ? '1 offener Terminwunsch'
          : '{{count}} offene Terminwünsche',
      titleParams: { count: input.pendingSlotRequestsCount },
      subtitle: 'Schüler-Anfragen direkt bestätigen oder ablehnen',
      count: input.pendingSlotRequestsCount,
      tone: 'amber',
    });
  }

  if (input.pendingOfflineSignaturesCount > 0) {
    items.push({
      id: 'inbox-offline-signatures',
      type: 'offline_signatures',
      title: `${input.pendingOfflineSignaturesCount} Offline-Quittung${input.pendingOfflineSignaturesCount === 1 ? '' : 'en'}`,
      titleTemplate:
        input.pendingOfflineSignaturesCount === 1
          ? '1 Offline-Quittung'
          : '{{count}} Offline-Quittungen',
      titleParams: { count: input.pendingOfflineSignaturesCount },
      subtitle: 'Digital im Fahrzeug unterschrieben – jetzt synchronisieren',
      count: input.pendingOfflineSignaturesCount,
      tone: 'amber',
    });
  }

  if (input.hasStagedProposal) {
    const count = Math.max(1, input.stagedProposalCount ?? 0);
    items.push({
      id: 'inbox-ai-proposal',
      type: 'ai_proposal',
      title: `KI-Planvorschlag bereit (${count} Fahrstunde${count === 1 ? '' : 'n'})`,
      titleTemplate:
        count === 1
          ? 'KI-Planvorschlag bereit (1 Fahrstunde)'
          : 'KI-Planvorschlag bereit ({{count}} Fahrstunden)',
      titleParams: { count },
      subtitle: 'Im KI-Planer prüfen und in den Kalender übernehmen',
      count: 1,
      tone: 'emerald',
    });
  }

  if (input.aiJobFailed) {
    items.push({
      id: 'inbox-ai-error',
      type: 'ai_error',
      title: 'KI-Planung fehlgeschlagen',
      subtitle: input.aiJobErrorLabel || 'Details im KI-Planer prüfen',
      count: 1,
      tone: 'rose',
    });
  }

  if (input.unpublishedRidesCount > 0) {
    items.push({
      id: 'inbox-unpublished-drafts',
      type: 'unpublished_drafts',
      title: `${input.unpublishedRidesCount} Entwurfs-Termin${input.unpublishedRidesCount === 1 ? '' : 'e'} noch intern`,
      titleTemplate:
        input.unpublishedRidesCount === 1
          ? '1 Entwurfs-Termin noch intern'
          : '{{count}} Entwurfs-Termine noch intern',
      titleParams: { count: input.unpublishedRidesCount },
      subtitle: 'Freigeben, damit Schüler Benachrichtigung & WebCal sehen',
      count: input.unpublishedRidesCount,
      tone: 'indigo',
    });
  }

  if (input.openCancelledStandbyCount > 0) {
    items.push({
      id: 'inbox-standby-radar',
      type: 'standby_radar',
      title: `${input.openCancelledStandbyCount} Lücke${input.openCancelledStandbyCount === 1 ? '' : 'n'} im Nachrücker-Radar`,
      titleTemplate:
        input.openCancelledStandbyCount === 1
          ? '1 Lücke im Nachrücker-Radar'
          : '{{count}} Lücken im Nachrücker-Radar',
      titleParams: { count: input.openCancelledStandbyCount },
      subtitle: 'Stornierte Termine kurzfristig mit Nachrückern besetzen',
      count: input.openCancelledStandbyCount,
      tone: 'amber',
    });
  }

  if (input.onboardingPending) {
    items.push({
      id: 'inbox-onboarding',
      type: 'onboarding',
      title: 'Start-Einrichtung noch offen',
      subtitle: 'Basisdaten, Fahrzeuge & Arbeitszeiten in 3 Schritten abschließen',
      count: 1,
      tone: 'indigo',
    });
  }

  return items;
}

export interface CarModeRideInfo {
  ride: PlannedRideDto;
  student: StudentDto | null;
  state: 'active' | 'next' | 'finished';
  unsignedNeedsSignature: boolean;
}

/**
 * Picks the single most relevant ride for the instructor on today's day view ("Car Mode"):
 * 1) currently running non-cancelled/non-completed ride,
 * 2) earliest upcoming ride today,
 * 3) latest unsigned or finished ride today for quick post-lesson sign-off.
 */
export function selectNextRideForCarMode(
  lessons: PlannedRideDto[],
  students: StudentDto[],
  todayDateIso: string,
  nowMinutes: number,
): CarModeRideInfo | null {
  const todaysRides = lessons
    .filter(
      (ride) =>
        ride.date === todayDateIso &&
        !ride.status.startsWith('cancelled') &&
        ride.status !== 'no_show',
    )
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

  if (todaysRides.length === 0) {
    return null;
  }

  const studentById = new Map(students.map((s) => [s.id, s]));

  const activeRide = todaysRides.find((ride) => {
    if (ride.status === 'completed') return false;
    const startMin = timeToMinutes(ride.startTime);
    const endMin = timeToMinutes(ride.endTime);
    return startMin <= nowMinutes && nowMinutes < endMin;
  });

  if (activeRide) {
    return {
      ride: activeRide,
      student: studentById.get(activeRide.studentId) ?? null,
      state: 'active',
      unsignedNeedsSignature: (activeRide.signatureStatus ?? 'unsigned') === 'unsigned',
    };
  }

  const nextRide = todaysRides.find((ride) => {
    if (ride.status === 'completed') return false;
    const endMin = timeToMinutes(ride.endTime);
    return endMin > nowMinutes;
  });

  if (nextRide) {
    return {
      ride: nextRide,
      student: studentById.get(nextRide.studentId) ?? null,
      state: 'next',
      unsignedNeedsSignature: (nextRide.signatureStatus ?? 'unsigned') === 'unsigned',
    };
  }

  const unsignedRides = todaysRides.filter(
    (ride) => (ride.signatureStatus ?? 'unsigned') === 'unsigned',
  );
  const finishedRide =
    unsignedRides.length > 0
      ? unsignedRides[unsignedRides.length - 1]
      : todaysRides[todaysRides.length - 1];

  return {
    ride: finishedRide,
    student: studentById.get(finishedRide.studentId) ?? null,
    state: 'finished',
    unsignedNeedsSignature: (finishedRide.signatureStatus ?? 'unsigned') === 'unsigned',
  };
}

export type StudentQuickFilterId =
  | 'all'
  | 'favorites'
  | 'exam_soon'
  | 'missing_availability'
  | 'b197_open';

export function isStudentExamSoon(
  student: StudentDto,
  referenceDateIso: string,
  windowDays = 21,
): boolean {
  if (!student.practicalExamDate || student.practicalExamStatus === 'passed') {
    return false;
  }
  const minDate = addDays(referenceDateIso, -1);
  const maxDate = addDays(referenceDateIso, windowDays);
  return student.practicalExamDate >= minDate && student.practicalExamDate <= maxDate;
}

export function isStudentB197Open(student: StudentDto): boolean {
  if (student.licenseClass !== 'B197') {
    return false;
  }
  if (student.b197Progress) {
    return !student.b197Progress.readyForPracticalExam;
  }
  const completed = student.b197ManualUnitsCompleted ?? 0;
  const target = student.b197ManualUnitsTarget ?? 10;
  return completed < target;
}

export function isStudentMissingAvailability(student: StudentDto): boolean {
  const status = student.trainingStatus ?? 'active';
  if (status !== 'active') {
    return false;
  }
  return !student.availabilities || student.availabilities.length === 0;
}

/**
 * Applies the 1-click quick filter pills on the instructor's student list.
 */
export function filterQuickStudents(
  students: StudentDto[],
  filter: StudentQuickFilterId,
  favoriteIds: string[] | undefined,
  referenceDateIso: string,
): StudentDto[] {
  if (filter === 'all') {
    return students;
  }
  const favSet = new Set(favoriteIds ?? []);
  return students.filter((student) => {
    switch (filter) {
      case 'favorites':
        return Boolean(student.isFavorite) || favSet.has(student.id);
      case 'exam_soon':
        return isStudentExamSoon(student, referenceDateIso);
      case 'missing_availability':
        return isStudentMissingAvailability(student);
      case 'b197_open':
        return isStudentB197Open(student);
      default:
        return true;
    }
  });
}

export type CommandPaletteCategory =
  | 'action'
  | 'student'
  | 'vehicle'
  | 'setting'
  | 'manual';

export interface CommandPaletteActionSpec {
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  tab?: ActiveInstructorTab;
  actionKey:
    | 'new_lesson'
    | 'slot_finder'
    | 'new_student'
    | 'vehicle_locations'
    | 'ical_feed'
    | 'absence_assistant'
    | 'goto_tab';
}

export interface CommandPaletteItem {
  id: string;
  category: CommandPaletteCategory;
  title: string;
  subtitle: string;
  badge?: string;
  score: number;
  actionSpec?: CommandPaletteActionSpec;
  studentId?: string;
  vehicleId?: string;
  settingsSection?: UnifiedSettingsSectionId;
  manualEntryId?: string;
}

function foldGerman(input: string): string {
  return input
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function scoreCandidate(tokens: string[], primary: string, secondary: string): number {
  if (tokens.length === 0) return 1;
  const p = foldGerman(primary);
  const s = foldGerman(secondary);
  const combined = `${p} ${s}`;

  for (const token of tokens) {
    if (!combined.includes(token)) {
      return 0;
    }
  }

  let score = 10;
  const fullQuery = tokens.join(' ');
  if (p === fullQuery) score += 80;
  else if (p.startsWith(fullQuery)) score += 50;
  else if (p.includes(fullQuery)) score += 30;
  for (const token of tokens) {
    if (p.startsWith(token)) score += 16;
    else if (p.includes(token)) score += 10;
    else if (s.includes(token)) score += 4;
  }
  return score;
}

export interface SearchCommandPaletteParams {
  query: string;
  actions: CommandPaletteActionSpec[];
  students: StudentDto[];
  vehicles: VehicleDto[];
  settings: SettingsSearchItem[];
  manualEntries: ManualEntry[];
  limit?: number;
}

/**
 * Unified local search across quick actions, students, vehicles, settings, and manual entries
 * for the global Strg+K Command Palette.
 */
export function searchCommandPalette(
  params: SearchCommandPaletteParams,
): CommandPaletteItem[] {
  const {
    query,
    actions,
    students,
    vehicles,
    settings,
    manualEntries,
    limit = 14,
  } = params;

  const trimmed = foldGerman(query);
  if (!trimmed) {
    const initial: CommandPaletteItem[] = actions.slice(0, 6).map((act, idx) => ({
      id: `act-${act.id}`,
      category: 'action',
      title: act.title,
      subtitle: act.subtitle,
      badge: 'Aktion',
      score: 100 - idx,
      actionSpec: act,
    }));
    const activeStudents = students
      .filter((s) => (s.trainingStatus ?? 'active') === 'active')
      .slice(0, 4);
    for (const student of activeStudents) {
      initial.push({
        id: `stu-${student.id}`,
        category: 'student',
        title: student.fullName,
        subtitle: `Kl. ${student.licenseClass} · ${student.homeCity || 'Adresse prüfen'}`,
        badge: student.shortCode || 'Schüler',
        score: 40,
        studentId: student.id,
      });
    }
    return initial.slice(0, limit);
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const results: CommandPaletteItem[] = [];

  for (const act of actions) {
    const score = scoreCandidate(tokens, act.title, `${act.subtitle} ${act.keywords}`);
    if (score > 0) {
      results.push({
        id: `act-${act.id}`,
        category: 'action',
        title: act.title,
        subtitle: act.subtitle,
        badge: 'Aktion',
        score: score + 18,
        actionSpec: act,
      });
    }
  }

  for (const student of students) {
    const secondary = [
      student.shortCode ?? '',
      student.licenseClass,
      student.homeCity,
      student.homeStreet,
      student.phone ?? '',
      student.email ?? '',
    ].join(' ');
    const score = scoreCandidate(tokens, student.fullName, secondary);
    if (score > 0) {
      const archived =
        student.trainingStatus === 'archived' || student.trainingStatus === 'passed';
      results.push({
        id: `stu-${student.id}`,
        category: 'student',
        title: student.fullName,
        subtitle: `Kl. ${student.licenseClass} · ${student.homeCity || 'Ohne Ort'}${archived ? ' (Archiv)' : ''}`,
        badge: student.shortCode || 'Schüler',
        score: archived ? score - 6 : score + 12,
        studentId: student.id,
      });
    }
  }

  for (const vehicle of vehicles) {
    const title = `${vehicle.code} – ${vehicle.label}`;
    const secondary = `${vehicle.transmission} ${vehicle.vehicleType} ${vehicle.compatibleClasses.join(' ')} ${vehicle.homeLocation}`;
    const score = scoreCandidate(tokens, title, secondary);
    if (score > 0) {
      results.push({
        id: `veh-${vehicle.id}`,
        category: 'vehicle',
        title,
        subtitle: `${vehicle.transmission === 'manual' ? 'Schalter' : vehicle.transmission === 'automatic' ? 'Automatik' : 'Anhänger/Sonst.'} · ${vehicle.compatibleClasses.join(', ')}`,
        badge: 'Fahrzeug',
        score: score + 4,
        vehicleId: vehicle.id,
      });
    }
  }

  for (const setting of settings) {
    const score = scoreCandidate(
      tokens,
      setting.label,
      `${setting.description} ${setting.keywords.join(' ')}`,
    );
    if (score > 0) {
      results.push({
        id: `set-${setting.id}`,
        category: 'setting',
        title: setting.label,
        subtitle: setting.description,
        badge: 'Einstellung',
        score: score + 8,
        settingsSection: setting.section,
      });
    }
  }

  for (const entry of manualEntries) {
    const score = scoreCandidate(
      tokens,
      entry.title,
      `${entry.summary} ${entry.keywords.join(' ')}`,
    );
    if (score > 0) {
      results.push({
        id: `man-${entry.id}`,
        category: 'manual',
        title: entry.title,
        subtitle: entry.summary,
        badge: 'Handbuch',
        score,
        manualEntryId: entry.id,
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'de'));
  return results.slice(0, limit);
}
