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
      'Berechnet im Live-Stream optimierte Tages- und Wochenketten mit minimalen Leerfahrten – inklusive Teil-Rettung konfliktfreier Fahrten.',
      'Prüfungs-Countdown (Wochen-Tempo & Engpass-Ampel) und Spontan-Nachrücker-Radar füllen kurzfristige Absagen per Ranking & Einmal-Buchungslink.',
      'Ausbildungs- & Fahrzeugtyp-Logik: B197-Wechsel ab Termin 5, Motorrad im Verbund mit flexiblem Begleit-PKW, flexible BE-Zugfahrzeuge mit 5 Pflicht-Sonderfahrten, Dunkelheit & klare Fahrzeugtyp-Symbole.',
      'Schnellstart im Parallelbetrieb: DSGVO-konformer CSV-/Excel-Schülerimport mit KI-Spaltenmapping & Rollback, Modus „Nur Planung“ (ohne E-Mail) sowie .ics-, CSV- & JSON-Exporte.',
      'Fahrschüler pflegen ihre Zeitfenster selbst am Handy, sehen geplante Fahrstundenthemen und erhalten automatische .ics-Terminerinnerungen.',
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
    title: 'Schluss mit dem „Termin-Tetris“ & teuren Ausfällen',
    description:
      'Schüler geben ihre Zeiten selbst frei und die Live-KI plant auf Knopfdruck inklusive Blockgröße (1–4 Std.) und Teil-Rettung. Sagt jemand kurzfristig ab, findet das Spontan-Nachrücker-Radar sofort passende Kandidaten in der Nähe.',
    highlight:
      'Doppelter Hebel: Weniger Leerfahrten durch KI-Routenketten und kaum noch verlorene Lücken durch Ranking & 1-Klick-Nachrücker-Link.',
  },
  {
    id: 'training-fleet-logic',
    badge: 'Weniger Planungsfehler',
    title: 'Ausbildungs-, Prüfungs- & Fuhrpark-Logik integriert',
    description:
      'Der Prüfungs-Countdown errechnet das nötige Wochen-Tempo und warnt bei Engpässen. Dazu kennt RoutePilot B197-Umschaltungen, den Motorrad-Verbund mit flexiblem Begleit-PKW, BE (flexibler Zug-PKW, 5 Pflicht-Sonderfahrten mit Anhänger), saisonale Dunkelheit und eigene Fahrzeugtyp-Symbole.',
    highlight:
      'Verhindert Dispositionsfehler und unmögliche Fahrzeug-/Filial-Wechsel bereits vor der Terminzusage.',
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
    title: 'Sofortstart per CSV-/Excel-Import ohne Systemwechsel',
    description:
      'Fahrschulen RoutePilot bleibt unabhängig von Verlagen oder Verwaltungs-Suiten. Bestehende Schülerlisten übernehmen Sie in Minuten per CSV/XLSX-Upload inklusive pseudonymisiertem KI-Spaltenmapping, Vorlagen und 1-Klick-Rollback.',
    highlight:
      'Keine Wechselhürde: über CSV-/Excel-Import sowie offene .ics-, CSV- und JSON-Exporte ab Tag 1 parallel nutzbar.',
  },
  {
    id: 'mobile-focus',
    badge: 'Alltagstauglich',
    title: 'Schlankes Smartphone-Erlebnis mit Themen & „Nur Planung“',
    description:
      'Im Fahrschulwagen reduziert RoutePilot auf das Wesentliche: sichtbare Ausbildungsthemen bleiben strikt von internen Fahrlehrer-Notizen getrennt, und die Karte blendet auf Wunsch jede Fahrt einzeln ein.',
    highlight:
      'Auch für Schüler ohne E-Mail im Modus „Nur Planung“ nutzbar – inklusive 1-Klick-Nachrücker- & Messenger-Text.',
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
  {
    id: 'faq-import',
    question: 'Wie schnell können wir unseren bestehenden Schülerstamm übernehmen?',
    answer:
      'In wenigen Minuten über den integrierten CSV-/Excel-Import (.csv und .xlsx). Passende Spalten werden lokal oder per DSGVO-pseudonymisiertem KI-Mapping zugeordnet und als Vorlage gespeichert; fehlende Adress-Koordinaten ergänzt der Server im Hintergrund. Auf Wunsch lässt sich jeder Import-Durchgang per 1-Klick-Rollback sauber rückgängig machen.',
  },
  {
    id: 'faq-cancellations-exams',
    question: 'Wie hilft RoutePilot bei kurzfristigen Absagen und nahenden Prüfungsterminen?',
    answer:
      'Hinterlegen Sie pro Schüler das praktische Prüfungsdatum, berechnet RoutePilot automatisch die verbleibenden Wochenstunden und warnt bei Engpässen per Ampel. Sagt ein Schüler kurzfristig ab, rankt das Spontan-Nachrücker-Radar sofort passende Ersatzkandidaten nach Prüfungsdringlichkeit, Routenumweg und Fahrzeug-Kompatibilität – inklusive atomarer 1-Klick-Annahme per Einmal-Link oder Messenger-Text.',
  },
];
