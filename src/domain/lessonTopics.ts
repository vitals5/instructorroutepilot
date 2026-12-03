import type {
  LessonTopicTemplateDto,
  LicenseClass,
  RideCategory,
} from '../types/api';

export const BUILT_IN_LESSON_TOPICS: Record<RideCategory, readonly string[]> = {
  regular: [
    'Grundfahraufgaben (Einparken / Umkehren)',
    'Abbiegen & Vorfahrt',
    'Kreisverkehr & Einordnen',
    'Prüfungsvorbereitung / Simulation',
  ],
  overland: [
    'Überland – Kurventechnik & Geschwindigkeit',
    'Überland – Überholen & Landstraße',
  ],
  highway: [
    'Autobahn – Einfädeln, Richtgeschwindigkeit & Spurwechsel',
    'Autobahn – Abfahren & Baustellenbereich',
  ],
  night: [
    'Dunkelheitsfahrt – Fernlicht, Blendung & Sichtfahrgebot',
    'Beleuchtungsfahrt – außerorts & innerorts',
  ],
  special_class: [
    'BE – Ankuppeln & Rückwärtsfahren um die Ecke',
    'Klasse A – Grundfahraufgaben, Ausweichen & Bremsen',
  ],
  practical_exam: [
    'Praktische Prüfung (TÜV/DEKRA)',
    'Prüfungsfahrt inkl. An- & Abfahrt',
  ],
};

export const GDPR_ART9_NOTE_HINT =
  'Datenschutz-Hinweis (Art. 9 DSGVO): Bitte keine Gesundheitsdaten (z. B. Diagnosen, Medikamente oder Krankheitsdetails) in Themen- oder Notizfelder eintragen.';

export function getDefaultLessonTopicForCategory(
  category: RideCategory,
  licenseClass?: LicenseClass | null,
): string | null {
  switch (category) {
    case 'overland':
      return 'Überlandfahrt';
    case 'highway':
      return 'Autobahnfahrt';
    case 'night':
      return 'Beleuchtungs-/Nachtfahrt';
    case 'special_class':
      if (licenseClass === 'BE') return 'BE – Anhänger-Sonderfahrt';
      if (licenseClass && ['A', 'A2', 'A1', 'AM'].includes(licenseClass)) {
        return 'Zweirad-Sonderfahrt';
      }
      return 'Klassen-Sonderfahrt';
    case 'practical_exam':
      return 'Praktische Prüfung (TÜV/DEKRA)';
    default:
      return null;
  }
}

export interface SuggestedLessonTopicChip {
  title: string;
  isCustom: boolean;
  templateId?: string;
}

/**
 * Merges school-specific custom topic templates (ordered by sortOrder) with built-in chips
 * for the selected ride category and optional license class, removing case-insensitive duplicates.
 */
export function getSuggestedLessonTopics(
  category: RideCategory,
  licenseClass?: LicenseClass | null,
  customTemplates: LessonTopicTemplateDto[] = [],
): SuggestedLessonTopicChip[] {
  const seen = new Set<string>();
  const result: SuggestedLessonTopicChip[] = [];

  const sortedCustom = customTemplates
    .filter((t) => t.category === category && t.title.trim().length > 0)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);

  for (const tmpl of sortedCustom) {
    const clean = tmpl.title.trim();
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ title: clean, isCustom: true, templateId: tmpl.id });
  }

  let builtIn = [...(BUILT_IN_LESSON_TOPICS[category] ?? [])];
  if (
    category === 'special_class' &&
    licenseClass &&
    ['A', 'A2', 'A1', 'AM'].includes(licenseClass)
  ) {
    builtIn = builtIn.slice().reverse();
  }

  for (const title of builtIn) {
    const key = title.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ title, isCustom: false });
  }

  return result;
}

/**
 * Applies a quick-select topic chip to an input string (replaces empty value or appends with separator).
 */
export function applyLessonTopicChip(
  currentValue: string,
  suggestion: string,
  maxLength = 250,
): string {
  const cleanSuggestion = suggestion.trim();
  if (!cleanSuggestion) return currentValue;
  const cleanCurrent = currentValue.trim();
  if (!cleanCurrent) return cleanSuggestion.slice(0, maxLength);
  if (cleanCurrent.toLowerCase().includes(cleanSuggestion.toLowerCase())) {
    return cleanCurrent;
  }
  const combined = `${cleanCurrent} · ${cleanSuggestion}`;
  return combined.slice(0, maxLength);
}
