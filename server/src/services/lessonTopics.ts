import type { LicenseClass, RideCategory } from '../types.js';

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

/**
 * Returns the default lesson_topic pre-populated by the AI planner for special rides.
 * Returns null for `regular` rides unless the instructor/AI specifies one explicitly.
 */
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
