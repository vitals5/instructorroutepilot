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
    title: 'Fahrschulen RoutePilot (v2.12.0)',
    subtitle: 'Spezialist für KI-Tourenplanung, Nachweis & FahrlG-Schutz',
    points: [
      'Live-KI-Tourenplanung mit flexiblen Abhol-/Zielorten, Wochen-Zeitblöcken für Theorieunterricht (ohne 495-Min.-Anrechnung), 1-Klick-KI-Plan-Rollback (mit Schutz bearbeiteter Termine) sowie Spontan-Nachrücker-Radar.',
      'Gesetzlicher § 28 FahrlG-Tageslimit-Wächter (495 Min. / 11 EH) & ArbZG-Pausenprüfung in Echtzeit plus monatliches Behörden-Tagesprotokoll (CSV & A4-Druck).',
      'Digitaler Ausbildungsnachweis direkt per Touch-Unterschrift im Fahrzeug (inkl. Offline-Puffer, B197-Getriebe & Popup-freiem A4-Sammeldruck auf dem Handy) sowie TÜV/DEKRA-Prüfungstag-Bündelung mit Aufwärmstunde.',
      'Fahrzeug-Verfügbarkeitsfenster mit 2-Wochen-Wechsel-Assistent, Kollegentausch & B197-Schaltwagen-Hinweis plus Leerfahrten-/Wirtschaftlichkeits-Report (ROI), Motorrad+PKW, BE & E-Auto-Ladeblocker.',
      'Schnellstart im Parallelbetrieb: CSV-/Excel-Import mit Delta-Abgleich (Archivierungs-Vorschläge), 30-Sek.-Schnell-Schüler, Abrechnungs-Abgleichliste, „Nur Planung“ & offene .ics-/CSV-/JSON-Exporte.',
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
    badge: 'Team, Fahrzeug-Sharing & Protokolle',
    title: '2-Wochen-Wechsel, zentrale Disposition & Vertretung',
    description:
      'Geteilte Fahrzeuge (z. B. ein gemeinsamer Schaltwagen) lassen sich per 2-Wochen-Wechsel-Assistent, Übergabeort und spontanem Kollegentausch mit Live-Konfliktprüfung aufteilen – inklusive zentraler Zuteiler-Planung, Vertretungs-Übergabe und doppelbuchungssicherem Schutz (HTTP 409).',
    highlight:
      'Klare schraffierte Anzeige fremd zugewiesener Zeiten im Kalender sowie geteilte Themenvorlagen & FahrlG-Überblick für die Leitung.',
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
    headline: 'Tagesplanung mit Karte, 495-Min.-Wächter, Prüfungsblock & Sharing',
    description:
      'Sehen Sie Abholorte, Filial-Depots, TÜV/DEKRA-Prüfungsblöcke, FahrlG-Tagesbudget (max. 495 Min.), Theorie-Blöcke und schraffierte Fahrzeug-Zuweisungsfenster auf einen Blick auf der Karte. Abgesagte Termine starten das Nachrücker-Radar; abgeschlossene Fahrten werden direkt quittiert.',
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
    headline: 'Live-KI-Planung: Theorie-Blöcke, Rollback & Teil-Rettung',
    description:
      'Vor der Planung prüft ein Vor-Schritt flexible Theorie-Zeitblöcke (inkl. Vorwochen-Kopie ohne 495-Min.-Anrechnung) und Schaltwagen-Zuweisungen. Danach streamt die KI den Plan samt § 28 FahrlG-Check; per 1-Klick-Rollback lassen sich komplette Läufe unter Schutz bearbeiteter Termine sauber rückgängig machen.',
    layout: 'desktop-single',
    highlights: [
      'Pre-Planning-Step für flexible Wochen-Blocker (Theorieunterricht, Vorwoche übernehmen) & B197-Schaltwagen-Hinweis',
      'Live-Phasenstatus & pseudonymisierter Reasoning-Stream (S#, F#, V#, H1) unter Einhaltung von § 28 FahrlG & ArbZG',
      '1-Klick-KI-Plan-Rollback mit Konfliktvorschau (schützt manuell verschobene/fixierte Termine) & sauberer E-Mail-Bereinigung',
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
      'Fahrzeug-Verfügbarkeitsfenster (2-Wochen-Wechsel & Kollegentausch), B197, Motorrad+PKW, BE & Werkstatt-/E-Auto-Ladeblocker',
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
