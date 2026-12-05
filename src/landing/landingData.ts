import { LANDING_FAQ_ITEMS, SEO_TOPIC_PAGES, type FaqEntry } from '../seo/seoPages';

export { SEO_TOPIC_PAGES, type FaqEntry };

export const APP_LOGIN_URL = './index.html#login';
export const APP_REGISTER_URL = './index.html#register';
export const DESKTOP_RELEASES_URL =
  'https://github.com/vitals5/instructorroutepilot/releases';
export const TECH_API_URL = 'https://instructorroutepilot-api.vs-net.uk';

export function screenshotAssetUrl(filename: string): string {
  const base = (import.meta.env?.BASE_URL ?? './').trim() || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}screenshots/${filename}`;
}

export interface LandingNavItem {
  label: string;
  href: string;
}

export const LANDING_NAV_ITEMS: ReadonlyArray<LandingNavItem> = [
  { label: 'Vorteile', href: '#vorteile' },
  { label: 'Parallelbetrieb', href: '#parallelbetrieb' },
  { label: 'KI-Planer & Map', href: '#einblicke' },
  { label: 'Ratgeber', href: '#ratgeber' },
  { label: 'PC & Smartphone', href: '#geraete' },
  { label: 'Testphase (0 €)', href: '#testphase' },
  { label: 'FAQ', href: '#faq' },
];

export interface ParallelComparisonColumn {
  title: string;
  subtitle: string;
  points: string[];
}

export const PARALLEL_COMPARISON: {
  classic: ParallelComparisonColumn;
  routepilot: ParallelComparisonColumn;
} = {
  classic: {
    title: 'Klassische Fahrschulverwaltung & Theorie-Portal',
    subtitle: 'Stark in der Büro-Verwaltung',
    points: [
      'Gebaut für Abrechnungen, Rechnungen, Theorie-Lernstände und behördliche Ausbildungsnachweise.',
      'Der Kalender bleibt meist ein passiver Terminzettel: Jede einzelne Fahrstunde muss manuell zusammengeklickt werden.',
      'Gesetzliche 495-Min.-Tageslimits (§ 28 FahrlG), ArbZG-Pausen, Prüfungsblöcke mit Aufwärmstunden und Leerfahrten fallen im Alltag kaum rechtzeitig auf.',
      'Zeitfenster von Fahrschülern, Unterschriften auf Papierzetteln und Re-Importe abgegangener Schüler kosten jede Woche unnötig Bürozeit.',
    ],
  },
  routepilot: {
    title: 'Fahrschulen RoutePilot (v2.9.0)',
    subtitle: 'Spezialist für KI-Tourenplanung, Nachweis & FahrlG-Schutz',
    points: [
      'Live-KI-Tourenplanung auf der Karte mit flexiblen Abhol-/Zielorten (Schule, Arbeit, Bahnhof), Prüfungs-Countdown, Teil-Rettung und Spontan-Nachrücker-Radar (Web-Push & 1-Klick-Link).',
      'Gesetzlicher § 28 FahrlG-Tageslimit-Wächter (495 Min. / 11 EH) & ArbZG-Pausenprüfung in Echtzeit plus monatliches Behörden-Tagesprotokoll (CSV & A4-Druck).',
      'Digitaler Ausbildungsnachweis direkt per Touch-Unterschrift im Fahrzeug (inkl. Offline-Puffer, B197-Getriebe & Popup-freiem A4-Sammeldruck auf dem Handy) sowie TÜV/DEKRA-Prüfungstag-Bündelung mit Aufwärmstunde.',
      'Leerfahrten-, Auslastungs- & Wirtschaftlichkeits-Report (ROI im Vorperioden-Vergleich), B197, Motorrad+PKW-Verbund, BE, Werkstatt- & E-Auto-Ladeblocker sowie Ferien-/Intensivkurs-Modus.',
      'Schnellstart im Parallelbetrieb: CSV-/Excel-Import mit Delta-Abgleich (Teil- oder Gesamt-Bestandsabgleich mit Archivierungs-Vorschlägen), 30-Sek.-Schnell-Schüler, Abrechnungs-Abgleichliste, „Nur Planung“ & offene .ics-/CSV-/JSON-Exporte.',
    ],
  },
};

export interface ParallelArgumentItem {
  id: 'sunday-tetris' | 'training-fleet-logic' | 'dispatcher-handoff' | 'no-lock-in' | 'mobile-focus';
  badge: string;
  title: string;
  description: string;
  highlight: string;
}

export const PARALLEL_ARGUMENTS: ReadonlyArray<ParallelArgumentItem> = [
  {
    id: 'sunday-tetris',
    badge: 'Zeit- & Kostenersparnis',
    title: 'Schluss mit Leerfahrten – messbar im Wirtschaftlichkeits-Report',
    description:
      'Schüler hinterlegen Zeitfenster inklusive individueller Abhol- und Zielorte. Die Live-KI verkettet Fahrten ohne Leerfahrten; bei Absagen füllt das Spontan-Nachrücker-Radar Lücken per Web-Push. Der Leerfahrten-, Auslastungs- & Wirtschaftlichkeits-Report zeigt eingesparte Leerfahrtminuten und Fahrzeugauslastung sofort im Periodenvergleich.',
    highlight:
      'Messbarer ROI: Produktivstunden vs. unbezahlte Leerfahrten, Fahrzeugauslastung und Ausfallquote pro Fahrlehrer & Filiale.',
  },
  {
    id: 'training-fleet-logic',
    badge: 'FahrlG-Schutz & Prüfungen',
    title: '§ 28 FahrlG (495 Min.), TÜV/DEKRA-Prüfungstage & Fuhrpark-Logik',
    description:
      'Der FahrlG-Tageslimit-Wächter schützt in Echtzeit vor Überschreitungen von 495 Min./Tag (11 EH) und fehlenden ArbZG-Pausen. Dazu bündelt der Prüfungs-Assistent komplette TÜV/DEKRA-Blöcke inklusive Aufwärm-Fahrstunden, prüft B197, Motorrad+PKW, BE sowie Werkstatt-/E-Auto-Ladeblocker.',
    highlight:
      'Inklusive wählbarem „Strikt blockieren“-Modus und fertigem Behörden-Tagesprotokoll (CSV & A4) per 1-Klick.',
  },
  {
    id: 'dispatcher-handoff',
    badge: 'Team, Büro & Protokolle',
    title: 'Zentrale Disposition, Vertretungen & lückenlose Kontrollen',
    description:
      'Bürokräfte und Zuteiler planen über ihren eigenen Zugang für das gesamte Team mit atomarem Schutz gegen Doppelbuchungen (HTTP 409), überwachen das tägliche FahrlG-Budget jedes Fahrlehrers und übergeben bei Krankheit oder Urlaub betroffene Schüler nahtlos per Vertretungs-Funktion.',
    highlight:
      'Inklusive fahrschulweitem Fahrzeugsharing, geteilten Themenvorlagen und teamweitem Behörden- & Fuhrpark-Überblick.',
  },
  {
    id: 'no-lock-in',
    badge: 'Parallelbetrieb & Delta-Sync',
    title: 'CSV-Re-Import-Delta-Abgleich, 30-Sek.-Schnell-Schüler & Abgleichliste',
    description:
      'RoutePilot bleibt herstellerunabhängig. Bestehende Schülerlisten starten per CSV/XLSX-Upload (inkl. Rollback); spätere Re-Imports gleichen nur Deltas ab, schlagen bestandene Schüler zur Archivierung vor und bewahren lokale Abholorte. Im Auto erfasst der 30-Sek.-Schnell-Schüler Neuzugänge sofort.',
    highlight:
      'Dazu überträgt die Abrechnungs-Abgleichliste absolvierte Fahrstunden sauber ins Hauptsystem – inklusive .ics-, CSV- & JSON-Exporten.',
  },
  {
    id: 'mobile-focus',
    badge: 'Unterwegs im Fahrschulwagen',
    title: 'Touch-Ausbildungsnachweis im Auto, A4-Druck & Wochen-Reminder',
    description:
      'Direkt am Fahrtende quittiert der Schüler Stunde, Thema und B197-Getriebe per Touch-Unterschrift am Handy (auch offline mit Sync-Puffer). Der Sammel-Ausbildungsnachweis druckt Popup-frei auf Android & iOS in A4, während automatische Wochen-Reminder Zeitfenster aktuell halten.',
    highlight:
      'Auch ohne Schüler-E-Mail im Modus „Nur Planung“ nutzbar – inklusive Web-Push, .ics-Erinnerungen und 1-Klick-Nachrücker-Link.',
  },
];

export interface ScreenshotMediaItem {
  id: string;
  title: string;
  caption: string;
  badge: string;
  device: 'desktop' | 'mobile';
  webp: string;
  png: string;
  width: number;
  height: number;
  alt: string;
}

export interface GalleryTabConfig {
  id: 'calendar-map' | 'ai-planner' | 'fleet-counters' | 'mobile';
  tabLabel: string;
  headline: string;
  description: string;
  layout: 'desktop-single' | 'desktop-switchable' | 'mobile-dual';
  highlights: string[];
  items: ScreenshotMediaItem[];
}

export const HERO_DESKTOP_SCREENSHOT: ScreenshotMediaItem = {
  id: 'hero-calendar-map',
  title: 'Terminkalender & OpenStreetMap-Routenkette',
  caption:
    'Tagesplanung inklusive räumlicher Darstellung von Abholorten, Filialen (Filiale Nord / Filiale Zentrum) und Fahrzeugzuordnung.',
  badge: 'Kalender & Map',
  device: 'desktop',
  webp: screenshotAssetUrl('calendar-map-desktop.webp'),
  png: screenshotAssetUrl('calendar-map-desktop.png'),
  width: 1440,
  height: 900,
  alt: 'Fahrschulen RoutePilot Desktop-Ansicht mit Terminkalender und OpenStreetMap-Kartenroute',
};

export const HERO_MOBILE_SCREENSHOT: ScreenshotMediaItem = {
  id: 'hero-mobile-instructor',
  title: 'Smartphone-Tagesliste für unterwegs',
  caption:
    'Alle Fahrstunden, Abholorte, Fahrzeugwechsel und KI-Hinweise kompakt im Fahrschulwagen griffbereit.',
  badge: 'Smartphone-Ansicht',
  device: 'mobile',
  webp: screenshotAssetUrl('mobile-instructor.webp'),
  png: screenshotAssetUrl('mobile-instructor.png'),
  width: 600,
  height: 1298,
  alt: 'Fahrschulen RoutePilot Smartphone-Ansicht der Tageskette für Fahrlehrer unterwegs',
};

export const GALLERY_TABS: ReadonlyArray<GalleryTabConfig> = [
  {
    id: 'calendar-map',
    tabLabel: 'Terminkalender & Karte (Map)',
    headline: 'Tagesplanung mit Karte, 495-Min.-Wächter, Prüfungsblock & Quittung',
    description:
      'Sehen Sie Abholorte, Filial-Depots, TÜV/DEKRA-Prüfungsblöcke, FahrlG-Tagesbudget (max. 495 Min.) und Fahrzeugketten auf einen Blick auf der Karte. Abgesagte Termine starten das Nachrücker-Radar; abgeschlossene Fahrten werden direkt quittiert.',
    layout: 'desktop-single',
    highlights: [
      'FahrlG-Tageslimit-Ampel (495 Min. / 11 EH & ArbZG-Pausen) und TÜV/DEKRA-Prüfungsblock inkl. Aufwärm-Fahrstunde',
      '1-Klick-Touch-Unterschrift für den digitalen Ausbildungsnachweis & Spontan-Nachrücker-Radar bei Absagen',
      'Eigene Fahrzeugtyp-Symbole, Tages-Simulation Stopp für Stopp sowie Team- & Fuhrpark-Umschaltung',
    ],
    items: [HERO_DESKTOP_SCREENSHOT],
  },
  {
    id: 'ai-planner',
    tabLabel: 'KI-Planungs-Panel',
    headline: 'Live-KI-Planung: § 28 FahrlG-Check, Reasoning-Stream & Teil-Rettung',
    description:
      'Asynchrone KI-Planung zeigt jeden Rechenschritt live inklusive pseudonymisiertem Gedankengang, hält automatisch 495 Min./Tag (§ 28 FahrlG) sowie ArbZG-Pausen ein, dockt an TÜV/DEKRA-Prüfungsorte an und rettet konfliktfreie Fahrten.',
    layout: 'desktop-single',
    highlights: [
      'Live-Phasenstatus & aufklappbarer Reasoning-Stream (ausschließlich pseudonymisiert mit S#, F#, V#, H1)',
      'Automatische Einhaltung von § 28 FahrlG (495 Min.), ArbZG-Pausen, Prüfungscountdown & TÜV-Ankerpunkten',
      'Wählbare Blockgröße (1–4 Std.) und automatische Teil-Rettung bei vereinzelten Regelkonflikten',
    ],
    items: [
      {
        id: 'gallery-ai-planner',
        title: 'KI-Routen- & Fahrtenplaner mit Blockgröße & Favoriten',
        caption:
          'Auswahl von Zeitraum, maximaler Blockgröße (1–4 Std.), Fahrten-Kategorien und als Favorit markierten Fahrschülern.',
        badge: 'KI-Planer',
        device: 'desktop',
        webp: screenshotAssetUrl('ai-planner-desktop.webp'),
        png: screenshotAssetUrl('ai-planner-desktop.png'),
        width: 1440,
        height: 900,
        alt: 'KI-Routen- und Fahrtenplaner in Fahrschulen RoutePilot mit Zeitraum, Blockgröße und Schülerauswahl',
      },
    ],
  },
  {
    id: 'fleet-counters',
    tabLabel: 'Fuhrpark, Klassen & Zähler',
    headline: 'CSV-Delta-Abgleich, Schnell-Schüler, ROI-Report & Fuhrparkpool',
    description:
      'Übernehmen Sie Bestände per CSV-Delta-Abgleich, legen Sie Spontan-Kandidaten in 30 Sekunden an, prüfen Sie Leerfahrten & Auslastung im Report und steuern Sie PKW, Motorrad+PKW sowie BE (5 Pflicht-Sonderfahrten) im geteilten Fuhrpark.',
    layout: 'desktop-switchable',
    highlights: [
      'CSV-/Excel-Import mit Delta-Abgleich & Archivierungs-Vorschlägen plus 30-Sek.-Schnell-Schüler',
      'Leerfahrten-, Auslastungs- & Wirtschaftlichkeits-Report sowie Behörden-Tagesprotokoll (CSV & A4)',
      'Motorrad+PKW-Verbund, BE mit Anhänger, B197-Wechsel & Werkstatt-/E-Auto-Ladeblocker ohne Doppelbuchung',
    ],
    items: [
      {
        id: 'gallery-students-counters',
        title: 'Schülerverwaltung mit Klassen- & Sonderfahrten-Zählern',
        caption:
          'Fortschrittsbalken für Überland-, Autobahn- und Nachtfahrten sowie automatische B197-Fahrzeugzuordnung (z. B. Max M., Lisa K., Jonas W.).',
        badge: 'Klassen & Zähler',
        device: 'desktop',
        webp: screenshotAssetUrl('students-counters-desktop.webp'),
        png: screenshotAssetUrl('students-counters-desktop.png'),
        width: 1440,
        height: 900,
        alt: 'Schülerverwaltung mit B197-Fortschritt und Sonderfahrten-Zählern in Fahrschulen RoutePilot',
      },
      {
        id: 'gallery-fleet-pool',
        title: 'Fuhrpark-Pool, Arbeitszeiten & Wohnort-Regeln',
        caption:
          'Zentrale Verwaltung von Automatik-, Schalt-, BE-Anhänger- und Motorradfahrzeugen inklusive Stamm-Fahrlehrer und Start-Filiale.',
        badge: 'Fuhrpark & Regeln',
        device: 'desktop',
        webp: screenshotAssetUrl('fleet-branches-desktop.webp'),
        png: screenshotAssetUrl('fleet-branches-desktop.png'),
        width: 1440,
        height: 900,
        alt: 'Fuhrparkverwaltung mit Fahrzeugpool, B197-Wechselschwelle und Depotregeln in Fahrschulen RoutePilot',
      },
    ],
  },
  {
    id: 'mobile',
    tabLabel: 'Smartphone (Fahrlehrer & Schüler)',
    headline: 'Im Fahrschulwagen quittieren, A4 drucken & im Schüler-Portal abstimmen',
    description:
      'Fahrlehrer erfassen im Wagen direkt Touch-Unterschriften für den digitalen Ausbildungsnachweis (offlinefähig, A4-Sammeldruck Popup-frei) und sehen Routen sowie Themen; Schüler pflegen Zeitfenster und nehmen Nachrücker-Termine an.',
    layout: 'mobile-dual',
    highlights: [
      'Touch-Unterschrift im Fahrzeug (mit Offline-Warteschlange) & Popup-freier A4-Sammeldruck auf Android & iOS',
      'Installierbar als Web-App (PWA), sichtbare Fahrstundenthemen & 1-Klick-Annahme spontaner Nachrücker-Termine',
      'Automatische Terminerinnerungen per E-Mail inklusive Kalenderdatei (.ics) und optionaler Portal-Quittung',
    ],
    items: [
      HERO_MOBILE_SCREENSHOT,
      {
        id: 'gallery-mobile-student',
        title: 'Fahrschüler-Portal am Smartphone',
        caption:
          'Max M. sieht seine nächste Fahrzeugzuordnung (B197), absolvierte Einheiten und trägt verfügbare Zeitfenster direkt ein.',
        badge: 'Schüler-Portal',
        device: 'mobile',
        webp: screenshotAssetUrl('mobile-student.webp'),
        png: screenshotAssetUrl('mobile-student.png'),
        width: 600,
        height: 1298,
        alt: 'Mobiles Fahrschüler-Portal mit Sonderfahrten-Übersicht und Zeitfenster-Auswahl',
      },
    ],
  },
];

export const FAQ_ITEMS: ReadonlyArray<FaqEntry> = LANDING_FAQ_ITEMS;
