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
      'Zeitfenster von Fahrschülern werden aufwendig per Chat-Nachricht und Telefon abgeglichen.',
      'Leerfahrten, B197-Umschaltungen, frühe Dunkelheit und Fahrzeug-Standorte müssen Fahrlehrer im Kopf puzzeln.',
    ],
  },
  routepilot: {
    title: 'Fahrschulen RoutePilot',
    subtitle: 'Spezialist für KI-Touren- & Terminoptimierung',
    points: [
      'Berechnet im Live-Stream optimierte Anschlussketten dank zeitfenster-gebundener Abhol- und Zielorte (Schule, Arbeitsplatz, Bahnhof) – inklusive Teil-Rettung konfliktfreier Fahrten.',
      'Prüfungs-Countdown (Wochen-Tempo & Engpass-Ampel), Web-Push bei Stornos und das Spontan-Nachrücker-Radar füllen kurzfristige Absagen per Ranking & Einmal-Buchungslink.',
      'Ausbildungs- & Fuhrpark-Logik: B197-Wechsel, Motorrad+PKW-Verbund, BE mit 5 Pflicht-Sonderfahrten, Werkstatt- & E-Auto-Ladeblocker sowie Ferien-/Intensivkurs-Modus.',
      'Schnellstart im Parallelbetrieb: CSV-/Excel-Import mit KI-Spaltenmapping & Rollback, revisionssichere Abrechnungs-Abgleichliste, Modus „Nur Planung“ sowie .ics-, CSV- & JSON-Exporte.',
      'Fahrschüler pflegen ihre Zeitfenster und Abholorte am Handy selbst, erhalten automatische Wochen-Reminder sowie .ics-Terminerinnerungen und sehen geplante Themen.',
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
    title: 'Schluss mit „Termin-Tetris“, Leerfahrten & Ausfällen',
    description:
      'Schüler hinterlegen Zeitfenster inklusive individueller Abhol- und Zielorte. Die Live-KI verkettet Fahrten ohne Leerfahrten inklusive Ferien-/Intensivkurs-Modus; bei Absagen meldet ein Web-Push sofort freie Slots ans Spontan-Nachrücker-Radar.',
    highlight:
      'Weniger Leerfahrten durch KI-Kettenlogik und sofortige Lückenfüllung per Web-Push, Ranking & Einmal-Link.',
  },
  {
    id: 'training-fleet-logic',
    badge: 'Weniger Planungsfehler',
    title: 'Ausbildungs-, Prüfungs-, Werkstatt- & Lade-Logik integriert',
    description:
      'Der Prüfungs-Countdown errechnet das nötige Wochen-Tempo und warnt bei Engpässen. Dazu kennt RoutePilot B197, Motorrad+PKW-Verbund, BE (5 Pflicht-Sonderfahrten), Dunkelheit sowie Werkstatt-/HU- und E-Auto-Ladeblocker.',
    highlight:
      'Verhindert Dispositionsfehler, Doppelbelegungen und vergessene E-Auto-Ladefenster bereits vor der Terminzusage.',
  },
  {
    id: 'dispatcher-handoff',
    badge: 'Team & Vertretung',
    title: 'Zentrale Disposition für Bürokräfte & Urlaubsvertretungen',
    description:
      'Bürokräfte und Zuteiler planen über ihren eigenen Zugang für das gesamte Team mit atomarem Schutz gegen Doppelbuchungen (HTTP 409). Fällt ein Fahrlehrer aus, übergibt die Vertretungs-Funktion betroffene Schüler nahtlos an Kollegen.',
    highlight:
      'Inklusive fahrschulweitem Fahrzeugsharing, geteilten Themenvorlagen und teamweiter Belegungsprüfung.',
  },
  {
    id: 'no-lock-in',
    badge: 'Herstellerunabhängig',
    title: 'CSV-/Excel-Import & Abrechnungs-Abgleichliste ohne Systemwechsel',
    description:
      'Fahrschulen RoutePilot bleibt unabhängig von Verlagen oder Verwaltungs-Suiten. Bestehende Schülerlisten starten per CSV/XLSX-Upload (inkl. Rollback); absolvierte Stunden überträgt die revisionssichere Abrechnungs-Abgleichliste sauber ins Hauptsystem.',
    highlight:
      'Keine Wechselhürde: über CSV-/Excel-Import, Abrechnungs-Abgleichliste sowie .ics-, CSV- & JSON-Exporte ab Tag 1 parallel nutzbar.',
  },
  {
    id: 'mobile-focus',
    badge: 'Alltagstauglich',
    title: 'Smartphone-PWA, automatische Wochen-Reminder & „Nur Planung“',
    description:
      'Im Fahrschulwagen bleiben Ausbildungsthemen strikt von internen Fahrlehrer-Notizen getrennt, während der wöchentliche Zeitfenster-Reminder automatisch an fehlende Schüler-Verfügbarkeiten erinnert.',
    highlight:
      'Auch für Schüler ohne E-Mail im Modus „Nur Planung“ nutzbar – inklusive Web-Push und 1-Klick-Nachrücker-Link.',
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
    headline: 'Tages- & Wochenplanung mit Karte, Prüfungsblock & Nachrücker-Radar',
    description:
      'Sehen Sie Abholorte, Filial-Depots, Prüfungsblöcke und Fahrzeugketten auf einen Blick auf der Karte. Abgesagte Termine starten direkt das Spontan-Nachrücker-Radar; Fahrten lassen sich auf der Karte einzeln durchklicken.',
    layout: 'desktop-single',
    highlights: [
      'Eigene Fahrzeugtyp-Symbole (Schalter, Automatik, Motorrad, Anhänger, Begleitfahrzeug) inkl. Verbund-Anzeige',
      'Spontan-Nachrücker-Radar direkt bei abgesagten Fahrten inklusive Messenger- & Einmal-Link',
      'Tages-Simulation Stopp für Stopp sowie Umschaltung zwischen Mein Plan und Team & Fuhrpark',
    ],
    items: [HERO_DESKTOP_SCREENSHOT],
  },
  {
    id: 'ai-planner',
    tabLabel: 'KI-Planungs-Panel',
    headline: 'Live-KI-Planung: Prüfungs-Priorität, Reasoning-Stream & Teil-Rettung',
    description:
      'Asynchrone KI-Planung zeigt jeden Rechenschritt live inklusive pseudonymisiertem Gedankengang, priorisiert Prüfungskandidaten mit engem Countdown und rettet konfliktfreie Fahrten automatisch.',
    layout: 'desktop-single',
    highlights: [
      'Live-Phasenstatus & aufklappbarer Reasoning-Stream (ausschließlich pseudonymisiert mit S#, F#, V#, H1)',
      'Automatische Priorisierung knapper Prüfungstermine, B197-Wechsel & saisonaler Dunkelheitsfenster',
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
    headline: 'Prüfungs-Countdown, CSV-/Excel-Import & geteilter Fahrzeugpool',
    description:
      'Verfolgen Sie Prüfungs-Countdown und benötigtes Wochen-Tempo, übernehmen Sie Schülerlisten per CSV-/Excel-Import und steuern Sie PKW, Motorrad+PKW-Verbund sowie BE (flexibler Zug-PKW & 5 Pflicht-Sonderfahrten).',
    layout: 'desktop-switchable',
    highlights: [
      'Prüfungs-Countdown mit Engpass-Warnung plus CSV-/Excel-Import mit KI-Spaltenmapping & Rollback',
      'Motorrad immer im Verbund mit freiem Begleit-PKW; BE mit flexiblem Zug-PKW & 5 Sonderfahrten mit Anhänger',
      'Geteilter Fuhrpark ohne Doppelbelegungen inklusive B197-Fortschritt und Wohnort-/Depotregeln',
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
    headline: 'Im Fahrschulwagen & beim Fahrschüler immer synchron dabei',
    description:
      'Fahrlehrer sehen unterwegs Tagesliste, Einzelrouten auf der Karte und Ausbildungsthemen (getrennt von internen Notizen); Fahrschüler pflegen Zeitfenster, sehen Themen und nehmen spontane Nachrücker-Angebote direkt per Link an.',
    layout: 'mobile-dual',
    highlights: [
      'Installierbar als Web-App (PWA) auf Android & iPhone ohne App-Store-Zwang',
      'Sichtbare Fahrstundenthemen, Selbstpflege der Zeitfenster & 1-Klick-Annahme spontaner Nachrücker-Termine',
      'Automatische Terminerinnerungen per E-Mail inklusive Kalenderdatei (.ics)',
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
