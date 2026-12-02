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
      'Berechnet auf Knopfdruck optimierte Tages- und Wochenketten mit minimalen Leerfahrten direkt auf der Karte.',
      'Fahrschüler tragen ihre Zeitfenster selbst am Handy ein – oder starten sofort ohne E-Mail im Modus „Nur Planung“.',
      'Berücksichtigt automatisch B197-Wechsel ab Termin 5, saisonale Dunkelheitsfenster, Fahrzeug-Standorte und Pufferzeiten.',
      'Läuft herstellerunabhängig neben jedem Verwaltungs- und Theorie-System inklusive .ics-Kalender sowie CSV-/JSON-Export.',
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
    title: 'Schluss mit dem „Termin-Tetris“ am Sonntagabend',
    description:
      'Statt abends unzählige Chat-Nachrichten abzugleichen und Lücken von Hand zu verschieben, geben Schüler ihre Zeiten selbst frei. Die KI plant auf Knopfdruck inklusive Wunsch-Blockgröße (1–4 Std.) und nahtlosem Andocken an fixierte Termine.',
    highlight:
      'Rechenbeispiel: Spart die KI pro Fahrlehrer nur 2 Leerfahrten (à 20–30 Min.) und 1 Std. Planungszeit pro Woche, entstehen bei 4 Fahrlehrern sofort mehrere zusätzliche bezahlte Fahrstunden pro Woche.',
  },
  {
    id: 'training-fleet-logic',
    badge: 'Weniger Planungsfehler',
    title: 'Ausbildungs- & Fuhrpark-Logik statt starrer Kalender',
    description:
      'Starre Terminkalender wissen nicht, dass ein B197-Schüler ab Termin 5 vom Automatik- auf den Schaltwagen wechseln muss, wann im Dezember die Dunkelheit für Nachtfahrten beginnt oder wo ein geteiltes Pool-Fahrzeug um 12:00 Uhr tatsächlich steht.',
    highlight:
      'Verhindert teure Dispositionsfehler und unmögliche Filial-Wechsel bereits vor der Terminzusage.',
  },
  {
    id: 'dispatcher-handoff',
    badge: 'Team & Vertretung',
    title: 'Zentrale Disposition für Bürokräfte & Urlaubsvertretungen',
    description:
      'Bürokräfte und Zuteiler planen über ihren eigenen Zugang für das gesamte Team. Fällt ein Fahrlehrer krankheitsbedingt oder im Urlaub aus, verteilt die KI betroffene Schüler per Favoriten- und Vertretungswahl konfliktfrei auf Kollegen.',
    highlight:
      'Inklusive fahrschulweitem Schutz vor Schüler- und Fahrzeug-Doppelbuchungen im gesamten Fuhrpark.',
  },
  {
    id: 'no-lock-in',
    badge: 'Herstellerunabhängig',
    title: 'Volle Datenhoheit ohne Bindung an ein Lernmittel-Ökosystem',
    description:
      'Etablierte Portale koppeln Kalender und Verwaltung oft fest an ein einziges Theorie-Lernmittel. Fahrschulen RoutePilot bleibt bewusst unabhängig von Verlagen oder Theorie-Apps und ergänzt genau dort, wo die Disposition Zeit kostet.',
    highlight:
      'Keine Wechselhürde: über .ics-Kalenderdateien sowie CSV- und JSON-Exporte ab Tag 1 parallel nutzbar.',
  },
  {
    id: 'mobile-focus',
    badge: 'Alltagstauglich',
    title: 'Schlankes Smartphone-Erlebnis ohne Verwaltungs-Ballast',
    description:
      'Große Verwaltungsprogramme sind für den Büro-PC gebaut und auf dem Handy oft überladen. RoutePilot reduziert unterwegs auf das Wesentliche: Schüler trägt Zeitfenster ein → Fahrlehrer sieht sofort seine optimierte Tagesroute auf der Karte.',
    highlight:
      'Selbst für Schüler ohne E-Mail sofort nutzbar – mit Modus „Nur Planung“ und 1-Klick-Termintext für Messenger.',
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
  alt: 'Fahrschulen RoutePilot Smartphone-Ansicht der Tageskette für Fahrlehrer unterwegs',
};

export const GALLERY_TABS: ReadonlyArray<GalleryTabConfig> = [
  {
    id: 'calendar-map',
    tabLabel: 'Terminkalender & Karte (Map)',
    headline: 'Tages- & Wochenplanung mit integrierter OpenStreetMap-Ansicht',
    description:
      'Sehen Sie alle Abholorte, Filial-Depots und Fahrzeugketten auf einen Blick auf der Karte. Pufferzeiten zwischen Schülern, Anfahrtskilometer und Fahrzeugwechsel werden direkt mitgeführt.',
    layout: 'desktop-single',
    highlights: [
      'Farbkodierte Fahrzeug-Routen (Automatik, Schalter & BE-Gespann)',
      'Tages-Simulation Stopp für Stopp direkt in der Karte',
      'Wechsel zwischen Mein Plan und Team & Fuhrpark',
    ],
    items: [HERO_DESKTOP_SCREENSHOT],
  },
  {
    id: 'ai-planner',
    tabLabel: 'KI-Planungs-Panel',
    headline: 'KI-Planung ab morgen: Sonderfahrten, Blockgröße & Favoriten',
    description:
      'Wählen Sie Planungszeitraum („Diese Woche“ plant automatisch ab morgen), gewünschte Blockgröße (1, 2, 3 oder 4 Std. am Stück), aktivierte Sonderfahrten und Schüler-Favoriten.',
    layout: 'desktop-single',
    highlights: [
      'DSGVO-Pseudonymisierung (S#, F#, X#) auf dem EU-Server vor jeder KI-Anfrage',
      'Berücksichtigung saisonaler Dunkelheitsfenster für Nachtfahrten',
      'Automatischer B197-Wechsel von Automatik auf Schalter ab Termin 5',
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
        alt: 'KI-Routen- und Fahrtenplaner in Fahrschulen RoutePilot mit Zeitraum, Blockgröße und Schülerauswahl',
      },
    ],
  },
  {
    id: 'fleet-counters',
    tabLabel: 'Fuhrpark, Klassen & Zähler',
    headline: 'Fahrschüler-Zähler, B197-Fortschritt & geteilter Fahrzeugpool',
    description:
      'Verwalten Sie getrennte Einheiten-Zähler für Allgemein, Überland, Autobahn und Nacht sowie Ihren gemeinsamen Fuhrpark (Schalter, Automatik, BE-Anhänger, Zweirad) mit klaren Standort-Regeln.',
    layout: 'desktop-switchable',
    highlights: [
      'B197-Schaltphase automatisch getrackt (z. B. Wechsel ab Termin 5)',
      'Geteilter Fuhrpark ohne Doppelbelegungen zwischen Fahrlehrern',
      'Fahrlehrer-Wohnort (H1) & Filial-Depotregeln für Dienst- und Privatfahrzeuge',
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
        alt: 'Fuhrparkverwaltung mit Fahrzeugpool, B197-Wechselschwelle und Depotregeln in Fahrschulen RoutePilot',
      },
    ],
  },
  {
    id: 'mobile',
    tabLabel: 'Smartphone (Fahrlehrer & Schüler)',
    headline: 'Im Fahrschulwagen & beim Fahrschüler immer synchron dabei',
    description:
      'Fahrlehrer sehen unterwegs die aktuelle Tagesliste mit Abholorten und Statuswechseln; Fahrschüler tragen am Handy ihre verfügbaren Zeitfenster ein und sehen ihren aktuellen Ausbildungsstand.',
    layout: 'mobile-dual',
    highlights: [
      'Installierbar als Web-App (PWA) auf Android & iPhone ohne App-Store-Zwang',
      'Self-Service im Fahrschüler-Portal reduziert Rückfragen per WhatsApp & Telefon',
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
        alt: 'Mobiles Fahrschüler-Portal mit Sonderfahrten-Übersicht und Zeitfenster-Auswahl',
      },
    ],
  },
];

export interface FaqEntry {
  id: string;
  question: string;
  answer: string;
}

export const FAQ_ITEMS: ReadonlyArray<FaqEntry> = [
  {
    id: 'faq-existing-system',
    question: 'Müssen wir unsere bestehende Fahrschulverwaltung oder Theorie-App ersetzen?',
    answer:
      'Nein. Fahrschulen RoutePilot ist genau dafür konzipiert, als spezialisierter KI-Dispositions- und Tourenplaner neben Ihrer bestehenden Verwaltungs- und Theorie-Software zu laufen – vollkommen unabhängig vom eingesetzten Lernmittel- oder Verwaltungsanbieter. Rechnungen, Prüfungsanmeldungen und Theorie-Bögen bleiben in Ihrem gewohnten System; RoutePilot optimiert gezielt Ihre täglichen Routen, Schüler-Zeitfenster, Sonderfahrten und den geteilten Fuhrpark und stellt offene .ics-, CSV- und JSON-Exporte bereit.',
  },
  {
    id: 'faq-cost',
    question: 'Entstehen uns in der Testphase wirklich keinerlei Kosten?',
    answer:
      'Ja. Während der aktuellen offenen Pilot- und Testphase nutzen Sie Fahrschulen RoutePilot vollständig für 0,00 € – inklusive KI-Tourenoptimierung, E-Mail-Erinnerungen und Teamfunktionen. Sie hinterlegen keine Zahlungsdaten und es findet keine automatische Umwandlung in ein kostenpflichtiges Abo statt.',
  },
  {
    id: 'faq-install',
    question:
      'Müssen wir eine Software installieren oder läuft alles im Browser und auf dem Handy?',
    answer:
      'Alles läuft direkt in jedem modernen Browser auf PC, Mac, Tablet und Smartphone – ganz ohne Installation. Zusätzlich lässt sich die Web-App als PWA direkt auf den Startbildschirm von Android/iOS legen. Für Windows-Arbeitsplätze im Büro steht optional der Windows-Desktop-Client (Electron) über GitHub Releases bereit; beide greifen synchron auf dieselben Cloud-Daten zu.',
  },
  {
    id: 'faq-team',
    question:
      'Wie funktioniert die Planung mit mehreren Fahrlehrern und geteilten Fahrzeugen?',
    answer:
      'Fahrschulen legen ihr Team unter einem gemeinsamen Fahrschul-Konto an. Fahrzeuge können einem Stamm-Fahrlehrer oder einer Filiale zugewiesen werden und bleiben dennoch teamweit sichtbar. Der KI-Planer und die Kalenderansicht prüfen automatisch alle Belegungszeiten von Kollegen und vermeiden Doppelbelegungen sowie unmögliche Fahrzeugsprünge.',
  },
  {
    id: 'faq-privacy',
    question: 'Was passiert mit unseren Fahrschülerdaten (DSGVO / AVV)?',
    answer:
      'Sämtliche Produktivdaten liegen auf einem Serverstandort in Deutschland (EU). Vor jeder KI-Routenberechnung ersetzt unser EU-Server alle Klarnamen, E-Mail-Adressen und Straßenadressen durch anonyme Platzhalter (S1, F1, V1, H1). Ein vollständiger Auftragsverarbeitungsvertrag (AVV nach Art. 28 DSGVO) ist direkt bei der Registrierung integriert und jederzeit im Account abrufbar.',
  },
  {
    id: 'faq-dispatcher',
    question: 'Kann unsere Bürokraft die Termine für alle Fahrlehrer planen?',
    answer:
      'Ja. Neben Fahrlehrern und Fahrschulleitung gibt es die eigene Rolle „Zuteiler / Bürokraft“. Zuteiler können für ausgewählte oder alle Fahrlehrer Termine anlegen, verschieben und KI-Pläne vorbereiten – Fahrlehrer sehen transparent, welcher Kollege oder Zuteiler den Termin erstellt hat.',
  },
];
