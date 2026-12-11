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
    title: 'Fahrschulen RoutePilot (v2.21.0)',
    subtitle: 'Spezialist für KI-Tourenplanung, Büro-Disposition & FahrlG-Schutz',
    points: [
      'Hintergrund-KI-Tourenplanung (läuft beim App-Wechsel auf dem Handy weiter, inkl. Auto-Resume, Fertig-Push & bis zu 5 automatischen Korrekturläufen) mit realistischen Fahrzeiten & Stau-/Verkehrsprofilen (inkl. Schulferienkalender, Übergangs-Ampel & 1-Klick-Kalibrierung), Sonderfahrten-Ketten-Optimierer (Überland-, Autobahn- & Nacht-Blöcke), Tagesend-Zielort-Anker, flexiblen Zeitblöcken für Theorieunterricht (ohne 495-Min.-Anrechnung), Entwurfsmodus mit Sammel-Freigabe, Stamm-Serienterminen, Ride-Buddy-Übergaben, 1-Klick-KI-Plan-Rollback sowie Spontan-Nachrücker-Radar (inkl. Opt-In Schüler-Slot-Tausch).',
      'Büro-Telefon-Assistent (Sofort-Terminfinder) am Telefon, Live-Fahrzeugstandort („Wo steht das Auto gerade?“), Fahrlehrer-Vertretungs- & Krankheits-Assistent sowie automatisch synchrones Live-Kalender-Abo (iCal / WebCal) mit 24h-/2h-Erinnerungen & Schüler-Web-Push.',
      'Gesetzlicher § 28 FahrlG-Tageslimit-Wächter (495 Min. / 11 EH), ArbZG-Pausenprüfung & astronomische Dunkelheits-Automatik für Nachtfahrten in Echtzeit plus monatliches Behörden-Tagesprotokoll (CSV & A4-Druck).',
      'Digitaler Ausbildungsnachweis direkt per Touch-Unterschrift im Fahrzeug (inkl. Offline-Puffer, B197-Getriebe & Popup-freiem A4-Sammeldruck), Prüfungsreife-Checkliste (Kompetenz-Ampel), Ausbildungsstand-Übersicht sowie TÜV/DEKRA-Prüfungstag-Bündelung mit Aufwärmstunde.',
      'Fahrzeug-Verfügbarkeitsfenster mit 2-Wochen-Wechsel-Assistent, Kollegentausch, synchroner Fahrzeug-/Begleit-Kopplung (BE-Gespann & Motorrad+PKW), E-Auto-Ladeblocker, Leerfahrten-/Wirtschaftlichkeits-Report (ROI), CSV-Delta-Abgleich, 30-Sek.-Schnell-Schüler, Abrechnungs-Abgleichliste, Rollen- & Schüler-Onboarding sowie offenen .ics-/CSV-/JSON-Exporten.',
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
    badge: 'KI, Entwurf & Kostenersparnis',
    title: 'Tagesend-Anker, Ride-Buddys & messbarer Wirtschaftlichkeits-Report',
    description:
      'Die Live-KI plant mit Tagesend-Zielort-Anker, Stamm-Serienterminen und Ride-Buddy-Fahrgemeinschaften für 0-Minuten-Übergaben im sicheren Entwurfsmodus vor Sammel-Freigabe. Bei Absagen füllen Nachrücker-Radar und optional zuschaltbarer Schüler-Slot-Tausch (Opt-In) Lücken sofort – belegt im Wirtschaftlichkeits-Report (ROI).',
    highlight:
      'Messbarer ROI: Weniger unbezahlte Abend-Heimfahrten & Leerfahrten, keine verfrühten Schüler-Mails bei Entwürfen.',
  },
  {
    id: 'training-fleet-logic',
    badge: 'FahrlG, Dunkelheit & Kompetenz',
    title: '§ 28 FahrlG (495 Min.), Dunkelheits-Automatik, Prüfungstag & Kompetenz-Ampel',
    description:
      'Echtzeit-Schutz vor 495-Min.-Überschreitungen (§ 28 FahrlG) und fehlenden ArbZG-Pausen inklusive astronomischer Dunkelheits-Automatik für Nachtfahrten, TÜV/DEKRA-Prüfungstagen mit Aufwärmstunde, Prüfungsreife-Checkliste (Kompetenz-Ampel) und synchron gekoppelten Fahrzeugen für BE-Gespanne sowie Motorrad+PKW.',
    highlight:
      'Inklusive wählbarem „Strikt blockieren“-Modus, Behörden-Tagesprotokoll (CSV & A4) und automatischer Dämmerungsprüfung.',
  },
  {
    id: 'dispatcher-handoff',
    badge: 'Büro-Telefon, Team & Vertretung',
    title: 'Sofort-Terminfinder, Live-Fahrzeugstandort & Krankheits-Vertretungsassistent',
    description:
      'Am Büro-Telefon findet der Sofort-Terminfinder routenoptimale freie Slots samt 1-Klick-Buchung; „Wo steht das Auto?“ zeigt live aktuellen Standort & nächste Übergabe. Fällt ein Fahrlehrer krankheitsbedingt aus, verteilt der Vertretungsassistent Stunden mit B197- & FahrlG-Prüfung per 1-Klick um – ergänzt durch 2-Wochen-Wechsel & Kollegentausch.',
    highlight:
      'Schnellere Telefonvergabe, schraffierte Fahrzeugzuweisung im Kalender und doppelbuchungssichere Disposition (HTTP 409).',
  },
  {
    id: 'no-lock-in',
    badge: 'Parallelbetrieb, WebCal & Onboarding',
    title: 'CSV-Delta-Abgleich, Live-Kalender-Abo (iCal/WebCal) & geführtes Onboarding',
    description:
      'RoutePilot arbeitet herstellerunabhängig neben Ihrer Hauptverwaltung: CSV-/Excel-Delta-Abgleich mit Archivierungs-Vorschlag, 30-Sek.-Schnell-Schüler, Abrechnungs-Abgleichliste und geführtes Rollen-Onboarding für Leitung, Bürokraft und Fahrlehrer. Das Live-Kalender-Abo (iCal / WebCal mit Datenschutz-Modi) hält Apple, Google, Samsung & Outlook automatisch synchron.',
    highlight:
      'Voller Parallelbetrieb mit offenen .ics-, CSV- & JSON-Exporten sowie verschlüsseltem 256-Bit-WebCal-Feed.',
  },
  {
    id: 'mobile-focus',
    badge: 'Unterwegs & Schüler-Portal',
    title: 'Touch-Ausbildungsnachweis, 24h-/2h-Erinnerungen, Onboarding & Wochenbriefing',
    description:
      'Direkt im Auto quittiert der Schüler Stunde, Thema und B197-Getriebe per Touch (offlinefähig, A4-Sammeldruck Popup-frei). Automatische 24h-/2h-Termin-Erinnerungen (E-Mail & Schüler-Web-Push), das 3-Schritte-Schüler-Onboarding, die Ausbildungsstand-Übersicht sowie ein optionales Sonntagabend-Wochenbriefing entlasten das Büro spürbar.',
    highlight:
      'Auch ohne Schüler-E-Mail im Modus „Nur Planung“ nutzbar – mit iOS-/Android-WebCal-Sync und 1-Klick-Nachrücker-Link.',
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
    headline: 'Entwurfsmodus, Terminfinder, Live-Standort, Vertretung & WebCal',
    description:
      'Planen Sie Wochenpläne sicher im Entwurfsmodus bis zur Sammel-Freigabe, vergeben Sie per Büro-Terminfinder sofort optimale Slots am Telefon, prüfen Sie in „Wo steht das Auto?“ aktuelle Fahrzeugstandorte oder verteilen Sie Stunden im Krankheits-Vertretungsassistenten – inklusive 495-Min.-Wächter, Live-Kalender-Abo (iCal/WebCal) & Prüfungstag.',
    layout: 'desktop-single',
    highlights: [
      'Wochenplan-Entwurfsmodus mit Sammel-Freigabe, Büro-Sofort-Terminfinder & „Wo steht das Auto?“-Live-Standort',
      'FahrlG-Tageslimit-Ampel (495 Min. / 11 EH & ArbZG-Pausen), Krankheits-Vertretungsassistent & TÜV/DEKRA-Prüfungsblock',
      'Live-Kalender-Abo (iCal / WebCal), 1-Klick-Touch-Nachweis & Spontan-Nachrücker-Radar (inkl. Opt-In Slot-Tausch)',
    ],
    items: [HERO_DESKTOP_SCREENSHOT],
  },
  {
    id: 'ai-planner',
    tabLabel: 'KI-Planungs-Panel',
    headline: 'Live-KI-Planung: Tagesend-Anker, Dunkelheit, Serie & Rollback',
    description:
      'Vor der Planung berücksichtigt die KI flexible Theorie-Zeitblöcke (ohne 495-Min.-Anrechnung), Stamm-Serientermine als feste Anker, Ride-Buddy-Fahrgemeinschaften für 0-Minuten-Übergaben, Ihren Tagesend-Zielort-Anker sowie astronomische Dunkelheitsfenster für Nachtfahrten – samt 1-Klick-Rollback unter Schutz bearbeiteter Termine.',
    layout: 'desktop-single',
    highlights: [
      'Tagesend-Zielort-Anker (Wohnort, Filiale oder Stellplatz), Stamm-Serientermine & Ride-Buddy-Übergaben',
      'Astronomische Dunkelheits-Automatik für Nachtfahrten, flexible Theorie-Zeitblöcke & § 28 FahrlG-/ArbZG-Check',
      '1-Klick-KI-Plan-Rollback mit Konfliktvorschau (schützt manuell verschobene/fixierte Termine) & E-Mail-Bereinigung',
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
    headline: 'Kompetenz-Ampel, gekoppelter Fuhrpark, „Wo steht das Auto?“ & ROI',
    description:
      'Dokumentieren Sie Fortschritte mit der Prüfungsreife-Checkliste (Kompetenz-Ampel), steuern Sie Live-Fahrzeugstandorte („Wo steht das Auto?“), 2-Wochen-Wechsel sowie synchron gekoppelte Fahrzeuge (BE-Gespann & Motorrad+PKW) und nutzen Sie CSV-Delta-Abgleich samt Wirtschaftlichkeits-Report.',
    layout: 'desktop-switchable',
    highlights: [
      'Prüfungsreife-Checkliste (Kompetenz-Ampel), Ausbildungsstand-Übersicht, CSV-Delta-Abgleich & 30-Sek.-Schnell-Schüler',
      'Live-Fahrzeugstandort („Wo steht das Auto?“), Leerfahrten-/Wirtschaftlichkeits-Report & Behörden-Tagesprotokoll',
      'Fahrzeug-Verfügbarkeitsfenster (2-Wochen-Wechsel), Fahrzeug-/Begleit-Kopplung (BE & Motorrad+PKW), B197 & E-Auto-Ladeblocker',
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
    headline: 'Live-WebCal-Abo, 24h-/2h-Push, Touch-Signatur & 3-Schritte-Onboarding',
    description:
      'Fahrlehrer quittieren im Wagen per Touch (offlinefähig, A4-Sammeldruck Popup-frei) und erhalten optional ein Sonntagabend-Wochenbriefing. Fahrschüler starten mit dem 3-Schritte-Onboarding, sehen ihren Ausbildungsstand inklusive Kompetenz-Ampel, abonnieren Termine per iCal/WebCal, erhalten 24h-/2h-Erinnerungen (E-Mail & Web-Push) und nutzen auf Wunsch den Opt-In Slot-Tausch.',
    layout: 'mobile-dual',
    highlights: [
      'Live-Kalender-Abo (iCal / WebCal) auf iOS & Android sowie automatische 24h-/2h-Termin-Erinnerungen per E-Mail & Web-Push',
      'Touch-Unterschrift im Fahrzeug (Offline-Warteschlange), Popup-freier A4-Sammeldruck & optionales Wochenbriefing',
      'Geführtes 3-Schritte-Schüler-Onboarding, Ausbildungsstand-Übersicht, Nachrücker-Annahme & Opt-In Slot-Tausch',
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
