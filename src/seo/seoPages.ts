export const SITE_ORIGIN = 'https://instructorroutepilot.vs-net.uk';
export const GOOGLE_SITE_VERIFICATION = '7bgMAYrYwgulIiAGJxW05F6QnE191X5HbfjDtxeF7io';
export const SEO_LASTMOD = '2026-12-08';
export const CONTACT_EMAIL = 'instructorroutepilot@vs-net.de';
export const TECH_API_ORIGIN = 'https://instructorroutepilot-api.vs-net.uk';

export interface FaqEntry {
  id: string;
  question: string;
  answer: string;
}

export const LANDING_FAQ_ITEMS: ReadonlyArray<FaqEntry> = [
  {
    id: 'faq-existing-system',
    question: 'Müssen wir unsere bestehende Fahrschulverwaltung oder Theorie-App ersetzen?',
    answer:
      'Nein. Fahrschulen RoutePilot ist genau dafür konzipiert, als spezialisierter KI-Dispositions- und Tourenplaner neben Ihrer bestehenden Verwaltungs- und Theorie-Software zu laufen – vollkommen unabhängig vom eingesetzten Lernmittel- oder Verwaltungsanbieter. Rechnungen, Prüfungsanmeldungen und Theorie-Bögen bleiben in Ihrem gewohnten System; RoutePilot optimiert gezielt Ihre täglichen Routen, Schüler-Zeitfenster, Sonderfahrten, den § 28 FahrlG-Tageslimit-Wächter sowie den Fuhrpark und stellt neben digitalem Ausbildungsnachweis, Leerfahrten-/Wirtschaftlichkeits-Report und der Abrechnungs-Abgleichliste offene .ics-, CSV- und JSON-Exporte bereit.',
  },
  {
    id: 'faq-cost',
    question: 'Entstehen uns in der Testphase wirklich keinerlei Kosten?',
    answer:
      'Ja. Während der aktuellen offenen Pilot- und Testphase nutzen Sie Fahrschulen RoutePilot vollständig für 0,00 € – inklusive KI-Tourenoptimierung, E-Mail-Erinnerungen, Web-Push, digitalem Ausbildungsnachweis, TÜV/DEKRA-Prüfungsbündelung und Teamfunktionen. Sie hinterlegen keine Zahlungsdaten und es findet keine automatische Umwandlung in ein kostenpflichtiges Abo statt.',
  },
  {
    id: 'faq-install',
    question:
      'Müssen wir eine Software installieren oder läuft alles im Browser und auf dem Handy?',
    answer:
      'Alles läuft direkt in jedem modernen Browser auf PC, Mac, Tablet und Smartphone – ganz ohne Installation. Zusätzlich lässt sich die Web-App als PWA direkt auf den Startbildschirm von Android und iOS legen. Für Windows-Arbeitsplätze im Büro steht optional der Windows-Desktop-Client (Electron) über GitHub Releases bereit; beide greifen synchron auf dieselben Cloud-Daten zu.',
  },
  {
    id: 'faq-team',
    question:
      'Wie funktioniert die Planung mit mehreren Fahrlehrern und geteilten Fahrzeugen?',
    answer:
      'Fahrschulen legen ihr Team unter einem gemeinsamen Fahrschul-Konto an. Fahrzeuge können einem Stamm-Fahrlehrer zugewiesen oder über feste Verfügbarkeitsfenster (inklusive 1-Klick 2-Wochen-Wechsel-Assistent, Übergabeort, spontanem Kollegentausch und Live-Konfliktprüfung) zwischen Kollegen aufgeteilt werden. Nicht zugewiesene Zeiten erscheinen im Kalender neutral grau schraffiert getrennt von Werkstattblockern; bei B197/Schaltwagen zeigt der KI-Planer direkt die nächste verfügbare KW an.',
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
    question: 'Wie schnell übernehmen wir unseren Schülerstamm und halten ihn aktuell?',
    answer:
      'Über den CSV-/Excel-Import (.csv und .xlsx) mit DSGVO-pseudonymisiertem KI-Spaltenmapping, Vorlagen und Rollback starten Sie in Minuten – neue Spontan-Kandidaten erfassen Sie zusätzlich per 30-Sekunden-Schnell-Schüler direkt im Kalender oder Schülerbereich. Bei späteren Re-Imports erkennt der intelligente Delta-Abgleich (Teil-Nachimport oder Gesamt-Bestandsabgleich), welche Schüler im Hauptsystem bereits bestanden haben oder abgemeldet wurden, schlägt deren Archivierung vor und bewahrt lokale RoutePilot-Daten wie Abholorte und Zeitfenster.',
  },
  {
    id: 'faq-cancellations-exams',
    question: 'Wie hilft RoutePilot bei kurzfristigen Absagen und nahenden Prüfungsterminen?',
    answer:
      'Hinterlegen Sie pro Schüler das praktische Prüfungsdatum, berechnet RoutePilot automatisch die verbleibenden Wochenstunden und warnt bei Engpässen per Ampel. Sagt ein Schüler kurzfristig ab, informiert eine optionale Web-Push-Benachrichtigung sofort und das Spontan-Nachrücker-Radar rankt passende Ersatzkandidaten nach Prüfungsdringlichkeit, Routenumweg, FahrlG-Restbudget und Fahrzeug-Kompatibilität – inklusive atomarer 1-Klick-Annahme per Einmal-Link.',
  },
  {
    id: 'faq-billing-fleet',
    question:
      'Wie verhindert RoutePilot vergessene Abrechnungen sowie Konflikte durch Werkstatt oder E-Auto-Laden?',
    answer:
      'Über die revisionssichere Abrechnungs-Abgleichliste verfolgt Ihr Büro jede absolvierte oder kostenpflichtig abgesagte Fahrstunde lückenlos vom Status „Offen“ über „Exportiert“ bis „Ins Hauptsystem übertragen“. Gleichzeitig blockieren zeit- und nutzungsbasierte Fuhrpark-Sperren rechtzeitig Werkstatt-/HU-Termine oder nötige E-Auto-Ladefenster im Kalender und in der KI-Planung.',
  },
  {
    id: 'faq-pickup-push-intensive',
    question:
      'Können Schüler unterschiedliche Abhol- und Zielorte sowie Ferien-Intensivkurse nutzen?',
    answer:
      'Ja. Direkt an jedem Zeitfenster hinterlegt der Schüler oder Fahrlehrer beliebige Start- und Zielorte wie Berufsschule, Arbeitsplatz, Bahnhof oder Wohnort, damit die KI nahtlose Anschlussketten ohne Leerfahrten bildet. Ein wöchentlicher Zeitfenster-Reminder erinnert säumige Schüler automatisch, während der Ferien- und Intensivkurs-Modus ganztägig verfügbare Schüler in kompakten Mehrtages-Blöcken bündelt.',
  },
  {
    id: 'faq-fahrlg-protocol',
    question: 'Wie schützt RoutePilot vor Verstößen gegen das 495-Min.-FahrlG-Limit und Pausenregeln?',
    answer:
      'Der gesetzliche FahrlG-Tageslimit-Wächter prüft in Echtzeit im Kalender, im Nachrücker-Radar, bei Prüfungsblöcken sowie in der KI-Planung die tägliche Höchstdauer praktischer Fahrstunden gemäß § 28 FahrlG (maximal 495 Minuten bzw. 11 Einheiten à 45 Min.) und die Ruhepausen nach ArbZG (30 Min. ab 360 Min. sowie 45 Min. ab 540 Min.). Flexible Wochen-Zeitblöcke wie Theorieunterricht werden dabei für praktische Fahrten gesperrt, zählen aber bewusst nicht auf das 495-Min.-Praxiskonto. Je nach Schuleinstellung („Strikt blockieren“ oder „Warnen mit Bestätigung“) verhindert das System Überschreitungen und erstellt das monatliche Behörden-Tagesprotokoll per 1-Klick als CSV oder A4-Druck.',
  },
  {
    id: 'faq-digital-proof-exams-roi',
    question: 'Wie funktionieren digitaler Ausbildungsnachweis, TÜV/DEKRA-Prüfungstage und der Wirtschaftlichkeits-Report?',
    answer:
      'Direkt am Ende der Fahrt quittiert der Schüler Dauer, Kategorie, Stunde/Getriebe (Automatik vs. Schalter bei B197) und Thema per Touch-Unterschrift am Smartphone des Fahrlehrers (auch offline mit automatischem Sync) oder im Schüler-Portal; den Sammel-Ausbildungsnachweis drucken Sie Popup-frei auf jedem Handy oder PC im A4-Format. Komplette TÜV/DEKRA-Prüfungstage lassen sich im 55-/60-Min.-Takt inklusive vorgelagerter Aufwärm-Fahrstunde und Laufzettel bündeln, während der Leerfahrten-, Auslastungs- & Wirtschaftlichkeits-Report produktive Stunden, Leerfahrten, Fahrzeugauslastung und ROI pro Fahrlehrer, Fahrzeug und Filiale messbar macht.',
  },
  {
    id: 'faq-theory-blocks-rollback',
    question: 'Wie lassen sich wechselnde Theorieunterrichte sperren und KI-Pläne rückgängig machen?',
    answer:
      'Im kompakten Vor-Schritt direkt vor der KI-Planung legen Sie wechselnde Theorieunterrichte, Dienstbesprechungen oder Büroblöcke pro Woche inklusive optionaler Pufferzeit und Filial-Anker an – oder laden Blöcke der Vorwoche mit einem Klick als Entwurf. Theorieblöcke zählen nicht gegen das 495-Min.-Praxiskonto (§ 28 FahrlG). Gefällt ein generierter KI-Lauf im Nachhinein nicht, macht das 1-Klick-Rollback den gesamten Batch sauber rückgängig: Manuell verschobene, fixierte, unterschriebene oder vergangene Termine werden vorab ausgewiesen und geschützt, während unversendete E-Mail-Erinnerungen automatisch storniert werden.',
  },
  {
    id: 'faq-ical-draft-reminders',
    question:
      'Wie funktionieren Live-Kalender-Abo (iCal / WebCal), Wochenplan-Entwurfsmodus und 24h-/2h-Erinnerungen?',
    answer:
      'Jeder Nutzer aktiviert auf Wunsch ein persönliches Live-Kalender-Abo (iCal / WebCal-Feed mit 256-Bit-Token und wählbarem Datenschutz-Modus für Apple Kalender, Google Calendar, Samsung Calendar und Microsoft Outlook) inklusive plattformgerechter Abo-Buttons. Neu geplante KI-Wochenpläne starten im Entwurfsmodus (is_published = false): Solange Sie noch schieben oder prüfen, bleiben Entwürfe für Schüler, im WebCal-Feed und bei Benachrichtigungen unsichtbar – erst nach Sammel-Freigabe werden sie verbindlich synchronisiert. Zusätzlich erinnern automatische 24h- und 2h-Pings per E-Mail sowie Schüler-Web-Push rechtzeitig an bevorstehende Fahrstunden.',
  },
  {
    id: 'faq-slot-finder-absence-locations',
    question:
      'Wie unterstützen Sofort-Terminfinder, „Wo steht das Auto?“ und Krankheits-Vertretungsassistent im Büro-Alltag?',
    answer:
      'Ruft ein Schüler spontan an, durchsucht der Büro-Telefon-Assistent (Sofort-Terminfinder) in Sekunden freie Zeitfenster über alle kompatiblen Fahrlehrer und Fahrzeuge inklusive Umweg-, B197-/Getriebe-, Dunkelheits- und FahrlG-Prüfung und bucht mit einem Klick. Unter „Wo steht das Auto?“ sieht das Team jederzeit live den aktuellen Fahrzeugstandort, die laufende Stunde und die nächste geplante Übergabe. Fällt ein Fahrlehrer kurzfristig wegen Krankheit aus, analysiert der Vertretungs- & Krankheits-Assistent alle betroffenen Termine inklusive B197- und 495-Min.-Prüfung und verteilt sie per 1-Klick sauber auf verfügbare Kollegen.',
  },
  {
    id: 'faq-slot-swap-competencies-briefing',
    question:
      'Was bieten selbstständiger Schüler-Slot-Tausch (Opt-In), Kompetenz-Ampel, Wochenbriefing und Onboarding?',
    answer:
      'Bei Kurzfrist-Stornos kann optional der selbstständige Schüler-Slot-Tausch (Opt-In, standardmäßig ausgeschaltet) passende Nachrücker automatisch anschreiben; der Standard bleibt manuell über das Nachrücker-Radar unter voller Bürokontrolle. Über die Prüfungsreife-Checkliste (Kompetenz-Ampel) und die Ausbildungsstand-Übersicht behalten Leitung, Fahrlehrer und Schüler den Fortschritt objektiv im Blick. Zusätzlich liefert ein optionales Sonntagabend-Wochenbriefing Fahrlehrern eine kompakte Vorschau auf ihre Woche, während geführte Startassistenten (Rollen-Onboarding und 3-Schritte-Schüler-Onboarding) neue Accounts Schritt für Schritt einrichten.',
  },
];

export interface SeoTopicSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface SeoTopicScreenshot {
  webp: string;
  png: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
  device: 'desktop' | 'mobile';
}

export interface SeoTopicPage {
  slug: string;
  navTitle: string;
  badge: string;
  title: string;
  description: string;
  h1: string;
  lead: string;
  screenshot: SeoTopicScreenshot;
  sections: SeoTopicSection[];
  faqs: Array<{ question: string; answer: string }>;
  relatedSlugs: string[];
}

export const SEO_TOPIC_PAGES: ReadonlyArray<SeoTopicPage> = [
  {
    slug: 'ki-tourenplanung-fahrschule',
    navTitle: 'KI-Tourenplanung',
    badge: 'Routen & Ausbildungslogik',
    title: 'KI-Tourenplanung für Fahrschulen – Weniger Leerfahrten',
    description:
      'KI-Tourenplanung für Fahrschulen: Tagesend-Anker, Entwurfsmodus, Serientermine, Ride-Buddys, Dunkelheits-Automatik & Theorie.',
    h1: 'KI-Tourenplanung für Fahrschulen: Nahtlose Anschlussketten statt Leerfahrten',
    lead: 'Fahrschulen RoutePilot berechnet auf Basis realer Fahrzeiten (OSRM), individueller Abhol-/Zielorte, Tagesend-Zielort-Anker, Stamm-Serientermine, Ride-Buddy-Fahrgemeinschaften und astronomischer Dunkelheits-Automatik optimierte Tages- und Wochenpläne – zunächst sicher im Entwurfsmodus vor der Freigabe.',
    screenshot: {
      webp: 'calendar-map-desktop.webp',
      png: 'calendar-map-desktop.png',
      width: 1440,
      height: 900,
      alt: 'Fahrschulen RoutePilot Desktop-Ansicht mit Terminkalender und OpenStreetMap-Kartenroute',
      caption:
        'Terminkalender und OpenStreetMap-Routenkette zeigen Abholorte, Filial-Depots und Fahrzeugwechsel übersichtlich auf einen Blick.',
      device: 'desktop',
    },
    sections: [
      {
        heading: 'Zeitfenster-gebundene Abhol- und Zielorte beenden unnötige Umwege',
        paragraphs: [
          'Im Fahrschulalltag starten viele Fahrstunden nicht an der Meldeadresse, sondern mittags an der Berufsschule, am Arbeitsplatz oder am Bahnhof – und enden abends zu Hause. Herkömmliche Kalender kennen meist nur eine Stamm-Adresse, was zu umständlichen Einzelabsprachen im Chat führt.',
          'In Fahrschulen RoutePilot speichern Fahrschüler oder Zuteiler mehrere benannte Orte und verknüpfen direkt am jeweiligen Zeitfenster einen eigenen Abhol- und Zielort. Die Distanzmatrix und die KI-Planungs-Engine verketten diese Einwegfahrten gezielt: Steigt Schüler A am Bahnhof aus, übernimmt Schüler B nur wenige Fahrminuten entfernt das Fahrzeug.',
        ],
        bullets: [
          'Beliebige benannte Schüler-Orte wie Wohnort, Schule, Arbeitsplatz, Bahnhof oder Filiale',
          'Exakte Fahrzeit- und Routenberechnung zwischen echtem Endpunkt und nächstem Startpunkt',
          'Auf der Karte lässt sich jede einzelne Fahrt der Tageskette Schritt für Schritt durchklicken',
        ],
      },
      {
        heading: 'Integrierte Ausbildungsregeln: B197, Motorrad+PKW-Verbund, BE & Dunkelheit',
        paragraphs: [
          'Eine gute Tourenplanung für Fahrschulen muss mehr beherrschen als reine Wegstrecken. Fahrschulen RoutePilot prüft fachliche Vorgaben direkt während der Planung, bevor ein fehlerhafter Termin überhaupt vorgeschlagen wird.',
          'Bei Klasse B197 steuert die Engine den Wechsel zwischen Automatik- und Schaltwagen automatisch. Motorrad-Schulungen (Klasse A/A1/A2/AM) werden zwingend im Verbund mit einem verfügbaren Begleit-PKW geplant, während bei Klasse BE flexible Zugfahrzeuge genutzt werden können und die vorgeschriebenen 5 Pflicht-Sonderfahrten mit Anhänger exakt verfolgt werden. Saisonale Sonnenuntergangszeiten steuern zudem Nacht- und Beleuchtungsfahrten.',
        ],
        bullets: [
          'Klare Fahrzeugtyp-Symbole für Schalter, Automatik, Motorrad, Anhänger und Begleitfahrzeug',
          'Automatische Einhaltung von § 28 FahrlG (max. 495 Min./Tag), ArbZG-Pausen, TÜV/DEKRA-Prüfungsblöcken & Blockgrößen (1–4 Std.)',
          'Strikte Trennung zwischen für Schüler sichtbaren Ausbildungsthemen und internen Fahrlehrer-Notizen',
        ],
      },
      {
        heading: 'Theorie-Zeitblöcke, Tagesend-Anker, Entwurfsmodus, Serientermine & KI-Rollback',
        paragraphs: [
          'Wechselnde Theorieunterrichte, Dienstbesprechungen oder Verwaltungszeiten folgen oft keinem starren Wochentakt. Direkt vor dem KI-Start prüft ein Vor-Schritt bestehende Wochen-Blocker (inklusive 1-Klick-Übernahme der Vorwoche) ohne Anrechnung auf das 495-Min.-Praxiskonto (§ 28 FahrlG). Gleichzeitig bilden wiederkehrende Stamm-Serientermine feste Ankerpunkte und Ride-Buddy-Fahrgemeinschaften ermöglichen 0-Minuten-Übergaben, während der Tagesend-Zielort-Anker späte Leerfahrten zum Wohnort, Stellplatz oder zur Filiale reduziert und astronomische Dämmerungsdaten Nachtfahrten automatisch korrekt legen.',
          'Alle neu berechneten Wochenpläne entstehen im Entwurfsmodus (unsichtbar für Schüler, WebCal und Mailversand bis zur Sammel-Freigabe). Passt ein KI-Lauf später nicht mehr, rollt die integrierte Rückgängig-Funktion den gesamten Batch sicher zurück, schützt manuell verschobene, fixierte oder unterschriebene Termine und bereinigt unversendete E-Mail-Erinnerungen.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Berücksichtigt die KI reale Fahrzeiten zwischen verschiedenen Abholorten?',
        answer:
          'Ja. Jeder Start- und Zielort an einem Zeitfenster wird geocodiert und über OpenStreetMap/OSRM mit realen Straßenfahrzeiten zwischen zwei aufeinanderfolgenden Terminen verrechnet.',
      },
      {
        question: 'Wie werden Motorrad-Fahrstunden mit Begleitfahrzeug geplant?',
        answer:
          'Motorradtermine werden automatisch im Verbund mit einem freien Begleit-PKW mit beliebiger Getriebeart gebucht, sodass Fahrschüler und Begleit-PKW niemals doppelt verplant werden.',
      },
      {
        question: 'Kann ich vorgeschlagene Fahrten vor der Übernahme manuell anpassen?',
        answer:
          'Ja. Jeder KI-Vorschlag lässt sich vor oder nach der Übernahme im Kalender verschieben, tauschen oder einzeln verwerfen.',
      },
    ],
    relatedSlugs: [
      'fahrlg-ausbildungsnachweis-pruefungstag',
      'spontan-nachruecker-radar',
      'fuhrpark-fahrlehrer-planung',
      'parallelbetrieb-fahrschulverwaltung',
    ],
  },
  {
    slug: 'spontan-nachruecker-radar',
    navTitle: 'Nachrücker-Radar',
    badge: 'Ausfallschutz & Push',
    title: 'Fahrstunden-Absagen füllen: Nachrücker-Radar & Push',
    description:
      'Absagen sofort füllen: Nachrücker-Radar, Opt-In Schüler-Slot-Tausch, Büro-Sofort-Terminfinder sowie 24h-/2h-Web-Push-Erinnerung.',
    h1: 'Kurzfristige Fahrstunden-Absagen in Sekunden neu besetzen',
    lead: 'Sagt ein Fahrschüler kurzfristig ab, zählt jede Minute. Fahrschulen RoutePilot benachrichtigt Sie per Web-Push in Echtzeit, rankt im Nachrücker-Radar passende Ersatzkandidaten, unterstützt auf Wunsch einen Opt-In Schüler-Slot-Tausch und hilft per Büro-Sofort-Terminfinder auch am Telefon – flankiert von 24h-/2h-Termin-Erinnerungen.',
    screenshot: {
      webp: 'mobile-instructor.webp',
      png: 'mobile-instructor.png',
      width: 600,
      height: 1298,
      alt: 'Fahrschulen RoutePilot Smartphone-Ansicht der Tageskette für Fahrlehrer unterwegs',
      caption:
        'Unterwegs auf dem Smartphone sofort einsatzbereit: Bei Stornos springt der Web-Push direkt in den betroffenen Tag oder das Nachrücker-Radar.',
      device: 'mobile',
    },
    sections: [
      {
        heading: 'Echtzeit-Web-Push bei Termin-Stornos auf Smartphone und Desktop',
        paragraphs: [
          'Zwischen zwei Fahrstunden bleibt im Fahrschulwagen oft keine Zeit, ständig E-Mails zu prüfen. Über die installierbare Web-App (PWA) mit VAPID-Web-Push erhalten Fahrlehrer, Zuteiler und Schulleitung bei einer Schüler-Absage unmittelbar eine Systembenachrichtigung auf Android oder am Büro-PC – auch wenn der Browser-Tab geschlossen ist.',
          'Ein Tipp auf die Benachrichtigung öffnet zielgenau den betroffenen Kalendertag inklusive vorausgewähltem Spontan-Nachrücker-Radar, sodass die freie Lücke sofort bearbeitet werden kann.',
        ],
        bullets: [
          'Native Push-Benachrichtigungen ohne App-Store-Pflicht über den Service Worker',
          'Direkt-Sprung aus der Meldung in den freien Zeitslot im Kalender',
          'Optional aktivierbar pro Endgerät in Büro und Fahrschulwagen',
        ],
      },
      {
        heading: 'Spontan-Nachrücker-Radar mit intelligentem Ranking und 1-Klick-Buchung',
        paragraphs: [
          'Statt auf gut Glück Telefonlisten abzutelefonieren, bewertet das Spontan-Nachrücker-Radar alle aktiven Schüler automatisch anhand mehrerer Kriterien: Ist der Schüler zu diesem Zeitpunkt frei? Wie weit liegt sein Abholort von der vorherigen und nächsten Fahrt entfernt? Und wie dringend ist sein bevorstehender Prüfungstermin?',
          'Über das Portal oder einen sicheren Einmal-Buchungslink kann der erste zusagende Fahrschüler den freien Termin atomar per 1-Klick übernehmen. Sobald der Platz vergeben ist, sind Doppelbuchungen technisch ausgeschlossen.',
        ],
        bullets: [
          'Priorisierung nach Prüfungs-Countdown, räumlichem Umweg und Fahrzeugklasse',
          'Fertiger WhatsApp-/Messenger-Text oder persönlicher Einmal-Link für Schüler',
          'Automatische .ics-Kalenderaktualisierung nach Übernahme',
        ],
      },
      {
        heading: 'Prüfungs-Countdown, 24h-/2h-Erinnerungen, Büro-Terminfinder & Opt-In Slot-Tausch',
        paragraphs: [
          'Damit Engpässe gar nicht erst kurz vor der Prüfung auffallen, berechnet der Prüfungs-Countdown pro Fahrschüler die erforderlichen Wochenstunden und warnt bei Rückstand per Ampel. Automatische 24h- und 2h-Termin-Erinnerungen per E-Mail und Schüler-Web-Push senken unangekündigte Ausfälle spürbar, während der Büro-Sofort-Terminfinder am Telefon routenoptimale freie Slots in Sekunden findet.',
          'Zusätzlich versendet der konfigurierbare wöchentliche Zeitfenster-Reminder automatisch eine Erinnerung an Schüler ohne Verfügbarkeiten. Möchte eine Fahrschule Kurzfrist-Stornos weiter automatisieren, lässt sich optional der selbstständige Schüler-Slot-Tausch (Opt-In, standardmäßig AUS) aktivieren.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Funktioniert Web-Push auch, wenn die App am Smartphone gerade geschlossen ist?',
        answer:
          'Ja. Nach Installation der PWA auf dem Startbildschirm und Aktivierung der Benachrichtigungen empfängt Android Push-Meldungen über den registrierten Service Worker auch im Hintergrund.',
      },
      {
        question: 'Was passiert, wenn zwei angeschriebene Nachrücker gleichzeitig auf den Link klicken?',
        answer:
          'Der Server vergibt den Termin über eine atomare Datenbank-Transaktion. Nur die erste Zusage erhält den Slot; der zweite Kandidat bekommt automatisch einen Hinweis, dass die Stunde bereits vergeben wurde.',
      },
      {
        question: 'Kann ich den automatischen Zeitfenster-Reminder flexibel abschalten oder anpassen?',
        answer:
          'Ja. Wochentag, Uhrzeit, Ziel-Horizont und Aktivierung lassen sich jederzeit pro Fahrschule konfigurieren. Schüler ohne E-Mail im Modus „Nur Planung“ werden übersprungen.',
      },
    ],
    relatedSlugs: [
      'ki-tourenplanung-fahrschule',
      'fuhrpark-fahrlehrer-planung',
      'parallelbetrieb-fahrschulverwaltung',
    ],
  },
  {
    slug: 'parallelbetrieb-fahrschulverwaltung',
    navTitle: 'Parallelbetrieb',
    badge: 'Ohne Systemwechsel',
    title: 'Parallelbetrieb, CSV-Delta-Abgleich & ROI-Report',
    description:
      'Parallelbetrieb zur Fahrschulverwaltung: Live-iCal/WebCal-Abo, Rollen-Onboarding, CSV-Delta-Abgleich, Abgleichliste & ROI-Report.',
    h1: 'Sofortstart im Parallelbetrieb – mit Live-WebCal, Onboarding & ROI-Report',
    lead: 'Rechnungen, Prüfungsanmeldungen und Theorie-Lernstände bleiben in Ihrem gewohnten Verwaltungsprogramm. Fahrschulen RoutePilot ergänzt Live-Kalender-Abo (iCal / WebCal), geführtes Rollen- & 3-Schritte-Schüler-Onboarding, Ausbildungsstand-Übersicht, optionales Wochenbriefing, CSV-Delta-Abgleich und den ROI-Report.',
    screenshot: {
      webp: 'students-counters-desktop.webp',
      png: 'students-counters-desktop.png',
      width: 1440,
      height: 900,
      alt: 'Schülerverwaltung mit B197-Fortschritt und Sonderfahrten-Zählern in Fahrschulen RoutePilot',
      caption:
        'Schülerstamm mit Ausbildungszählern, Prüfungs-Countdown und nahtloser Übernahme aus bestehenden Excel- oder CSV-Exporten.',
      device: 'desktop',
    },
    sections: [
      {
        heading: 'CSV-/Excel-Import mit Delta-Abgleich, 30-Sek.-Schnell-Schüler & Rollback',
        paragraphs: [
          'Kein Fahrschulbetrieb möchte Stammdaten für dutzende aktive Schüler mühsam abtippen. Laden Sie Ihren Export als .csv oder .xlsx hoch: Die Pipeline ordnet Spalten lokal oder per pseudonymisiertem KI-Mapping zu, merkt sich Ihr Format als Vorlage und ergänzt Adress-Koordinaten im Hintergrund.',
          'Beim erneuten Re-Import aus dem Hauptprogramm schützt der intelligente Delta-Abgleich vor doppelten Einträgen, erkennt bestandene oder ausgeschiedene Schüler automatisch als Archivierungs-Vorschlag und bewahrt alle in RoutePilot gepflegten Abholorte, Zeitfenster und Zähler. Für spontane Neuzugänge im Auto genügt zudem der 30-Sekunden-Schnell-Schüler.',
        ],
        bullets: [
          'Zwei Sync-Modi: „Teil-Nachimport“ (nur anlegen/aktualisieren) und „Gesamt-Bestandsabgleich“ mit Archivierungs-Vorschlägen',
          'Speicherbare Mapping-Vorlagen, 30-Sek.-Schnell-Schüler & revisionssicherer 1-Klick-Rollback',
          'Automatische Archivierung bei bestandener Prüfung inklusive sicherer Handhabung noch offener Fahrten',
        ],
      },
      {
        heading: 'Abrechnungs-Abgleichliste, digitaler Nachweis & Leerfahrten-/Wirtschaftlichkeits-Report',
        paragraphs: [
          'Über die Abrechnungs-Abgleichliste verfolgt Ihr Büro jede absolvierte oder kostenpflichtig abgesagte Fahrstunde vom Status „Offen“ bis „Übertragen“. Per Touch unterschriebene Ausbildungsnachweise liefern dabei rechtssichere Belege (inkl. Automatik/Schalter bei B197 und A4-Sammel-PDF).',
          'Der Leerfahrten-, Auslastungs- & Wirtschaftlichkeits-Report verdichtet zusätzlich produktive Ausbildungszeit, unbezahlte Leerfahrten, Fahrzeugauslastung, Ausfallquoten und den Vorperioden-Trend (ROI) je Fahrlehrer, Fahrzeug und Filiale.',
        ],
        bullets: [
          'Dreistufiger Status-Workflow: Offen → Exportiert → Übertragen ins Hauptsystem',
          'Wirtschaftlichkeits-Report mit Zeitraumvergleich (z. B. −18 % Leerfahrtzeit) & CSV-Export',
          'Direkte Verknüpfung zu digital bestätigten Sonderfahrten und dem monatlichen Behörden-Tagesprotokoll',
        ],
      },
      {
        heading: 'Live-Kalender-Abo (iCal/WebCal), geführtes Onboarding & Modus „Nur Planung“',
        paragraphs: [
          'Statt veralteter .ics-E-Mail-Anhänge abonnieren Fahrlehrer, Bürokraft, Leitung und aktivierte Schüler ihren aktuellen Kalender einmalig per Live-WebCal-Feed (Apple, Google, Samsung & Outlook). Geführte Startassistenten für alle Rollen inklusive 3-Schritte-Schüler-Onboarding nach dem CSV-Import sowie die kompakte Ausbildungsstand-Übersicht und das optionale Sonntagabend-Wochenbriefing machen den Einstieg im laufenden Betrieb besonders leicht.',
          'Nicht jeder Fahrschüler benötigt sofort einen Portal-Zugang: Mit dem Modus „Nur Planung“ legen Sie Schüler komplett ohne E-Mail an und exportieren Pläne jederzeit offen als .ics, CSV oder JSON.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Mit welchen Verwaltungsprogrammen lässt sich RoutePilot parallel nutzen?',
        answer:
          'Fahrschulen RoutePilot ist bewusst herstellerunabhängig und lässt sich neben jeder gängigen Fahrschulverwaltung nutzen, die einen Schülerexport als CSV oder Excel ermöglicht.',
      },
      {
        question: 'Müssen sich unsere Fahrschüler zwingend einloggen?',
        answer:
          'Nein. Über den Modus „Nur Planung“ lassen sich Schüler ohne eigene E-Mail-Adresse und ohne Einladung verwalten; Zeitfenster pflegt in diesem Fall der Fahrlehrer oder Zuteiler.',
      },
      {
        question: 'Wie funktioniert der Abgleich fertiger Fahrstunden für die Rechnungsstellung?',
        answer:
          'Die Abrechnungs-Abgleichliste listet alle offenen abgeschlossenen und kostenpflichtig abgesagten Fahrstunden auf. Nach dem Export oder manuellen Übertrag ins Hauptsystem markieren Sie diese als „Übertragen“.',
      },
    ],
    relatedSlugs: [
      'fahrlg-ausbildungsnachweis-pruefungstag',
      'ki-tourenplanung-fahrschule',
      'dsgvo-datenschutz-fahrschulsoftware',
      'spontan-nachruecker-radar',
    ],
  },
  {
    slug: 'fuhrpark-fahrlehrer-planung',
    navTitle: 'Fuhrpark & Team',
    badge: 'Fuhrpark & Intensivkurse',
    title: 'Fuhrpark-Sharing, Live-Standort & Vertretung',
    description:
      'Geteilter Fuhrpark ohne Konflikte: Live-Fahrzeugstandort, Krankheits-Vertretungsassistent, Fahrzeug-Kopplung & 2-Wochen-Wechsel.',
    h1: 'Geteilter Fuhrpark, Live-Standort, Fahrzeug-Kopplung & Vertretungsassistent',
    lead: 'Vom 2-Wochen-Wechsel und synchron gekoppelten Gespannen über „Wo steht das Auto gerade?“ bis hin zum Krankheits-Vertretungsassistenten und E-Auto-Ladeblockern: Fahrschulen RoutePilot koordiniert Team und Fuhrpark doppelbuchungsfrei.',
    screenshot: {
      webp: 'fleet-branches-desktop.webp',
      png: 'fleet-branches-desktop.png',
      width: 1440,
      height: 900,
      alt: 'Fuhrparkverwaltung mit Fahrzeugpool, B197-Wechselschwelle und Depotregeln in Fahrschulen RoutePilot',
      caption:
        'Gemeinsamer Fahrzeugpool über alle Fahrlehrer und Filialen hinweg – inklusive Antriebsart, Getriebe und Depot-Standort.',
      device: 'desktop',
    },
    sections: [
      {
        heading: 'Fahrzeug-Verfügbarkeitsfenster, 2-Wochen-Wechsel & spontaner Kollegentausch',
        paragraphs: [
          'Teilen sich Kollegen ein Fahrzeug im Wochenrhythmus (z. B. den gemeinsamen Schaltwagen in geraden und ungeraden KWs), richtet der 1-Klick 2-Wochen-Wechsel-Assistent die Zuweisung inklusive Übergabeort direkt am Fahrzeug ein – ohne Werkstattblocker zweckzuentfremden.',
          'Spontane Tagesausnahmen und Kollegentausche legen beide Gegenbuchungen atomar an und prüfen vorab aktive Termine auf Konflikte. Im Kalender erscheinen fremd zugewiesene Zeiten neutral grau schraffiert („Fahrzeug nicht zugewiesen (bei Kollege)“), und der KI-Planer nennt bei B/B197-Schülern transparent die nächste verfügbare Schaltwagen-KW.',
        ],
        bullets: [
          '1-Klick 2-Wochen-Wechsel-Assistent mit KW-Vorschau, Übergabeort & Live-Konfliktprüfung',
          'Lückenfüller-Radar und KI-Planung sparen fremd zugewiesene Fahrzeuge automatisch aus',
          'Visuell saubere Trennung von neutral grau schraffierten Zuweisungsfenstern und Werkstatt-Blockern',
        ],
      },
      {
        heading: 'Zeit- und nutzungsbasierte Werkstatt-, HU- und E-Auto-Ladeblocker',
        paragraphs: [
          'Wartungen, Hauptuntersuchungen (HU), Reifenwechsel oder nötige Ladezeiten von Elektro-Fahrschulwagen dürfen in der Tourenplanung nicht vergessen werden.',
          'Über Fuhrpark-Blocker hinterlegen Sie einmalige oder wiederkehrende Werkstatt- und Ladefenster pro Fahrzeug – sowohl zeitbasiert als auch abhängig von der geplanten Fahrzeugnutzung. Die KI und die manuelle Terminvergabe respektieren diese Sperrzeiten automatisch.',
        ],
        bullets: [
          'Dedizierte Blocker für Werkstatt-/HU-Termine und E-Auto-Ladefenster',
          'Visuelle Sperrbalken direkt im Kalender und automatischer Ausschluss im KI-Planer',
          'Schnelle Erfassung mit Standort- und Notizangabe durch Bürokraft oder Fahrlehrer',
        ],
      },
      {
        heading: 'Bürokraft-Disposition, „Wo steht das Auto?“, Vertretungsassistent & Kopplung',
        paragraphs: [
          'Über „Wo steht das Auto?“ sieht das Büro jederzeit live den letzten oder laufenden Fahrzeugstandort inklusive bevorstehendem Wechsel. Gekoppelte Fahrzeuge (BE-Zugfahrzeug + Anhänger bzw. Motorrad + Begleit-PKW) werden in Kalender, KI, Vertretung und Terminfinder synchron ohne Doppelbuchung reserviert.',
          'Bei Krankheit unterstützt der Fahrlehrer-Vertretungs- & Krankheits-Assistent mit automatischer Kandidatenanalyse (Getrieberegel B197 & 495-Min.-Limit) und 1-Klick-Umverteilung; im Ferien- und Intensivkurs-Modus bündelt die KI zudem kompakte Mehrtages-Blöcke.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Berücksichtigt der KI-Planer Ladezeiten von Elektro-Schulungsfahrzeugen?',
        answer:
          'Ja. Sobald Sie E-Auto-Ladeblocker oder wiederkehrende Ladesperren am Fahrzeug hinterlegen, plant die KI in diesen Fenstern keine Fahrstunden auf dem betroffenen Fahrzeug.',
      },
      {
        question: 'Was passiert im Kalender bei Krankheits- oder Urlaubsvertretung?',
        answer:
          'Über die Vertretungsfunktion lassen sich Schüler oder Zeiträume sauber an Kollegen übergeben. Alle bisherigen Sonderfahrten, Themen und Zeitfenster bleiben erhalten.',
      },
      {
        question: 'Wie funktioniert der Ferien- und Intensivkurs-Modus?',
        answer:
          'Sie markieren intensive Zeiträume oder Intensivkursschüler, sodass die KI kompakte Mehrtages-Einheiten mit höherer Tagesdichte innerhalb des verfügbaren Zeitfensters plant.',
      },
    ],
    relatedSlugs: [
      'ki-tourenplanung-fahrschule',
      'spontan-nachruecker-radar',
      'dsgvo-datenschutz-fahrschulsoftware',
    ],
  },
  {
    slug: 'dsgvo-datenschutz-fahrschulsoftware',
    navTitle: 'DSGVO & KI-Schutz',
    badge: 'Made in Germany / EU',
    title: 'DSGVO, KI-Pseudonymisierung & AVV für Fahrschulen',
    description:
      'DSGVO in RoutePilot: EU-Hosting in Deutschland, KI-Pseudonymisierung, 256-Bit-WebCal mit Datenschutz-Modi & Opt-In Slot-Tausch.',
    h1: 'DSGVO-konforme KI-Planung, 256-Bit-WebCal & Opt-In-Prinzip',
    lead: 'Fahrschülerdaten sind schützenswert. Darum trennt Fahrschulen RoutePilot konsequent zwischen Ihrer verschlüsselten Datenbank in Deutschland und pseudonymisierter KI-Optimierung – ergänzt um Datenschutz-Modi im Live-Kalender-Abo und konsequentes Opt-In beim Slot-Tausch.',
    screenshot: {
      webp: 'ai-planner-desktop.webp',
      png: 'ai-planner-desktop.png',
      width: 1440,
      height: 900,
      alt: 'KI-Routen- und Fahrtenplaner in Fahrschulen RoutePilot mit Zeitraum, Blockgröße und Schülerauswahl',
      caption:
        'Live-KI-Planung arbeitet ausschließlich mit anonymisierten Codes wie S1, F1, V1 und H1 – Klarnamen verlassen den EU-Server nicht.',
      device: 'desktop',
    },
    sections: [
      {
        heading: 'Serverstandort Deutschland (EU) und moderne Sicherheitsarchitektur',
        paragraphs: [
          'Alle produktiven Stammdaten, Termine und Ausbildungsdokumentationen werden in einer PostgreSQL-Datenbank auf deutschen Servern (Hetzner Online GmbH) gespeichert und ausschließlich Transport-verschlüsselt über HTTPS übertragen.',
          'Passwörter werden nach aktuellem Stand der Technik mit Argon2id gehasht; sensible Konfigurationswerte liegen zusätzlich mit AES-256-GCM verschlüsselt vor. Strikt getrennte Mandanten-Grenzen stellen sicher, dass jede Fahrschule ausschließlich auf ihre eigenen Daten zugreift.',
        ],
        bullets: [
          'Deutscher Serverstandort (EU) inklusive automatisierter Backups',
          'Mandantentrennung nach Fahrschule sowie differenzierte Rollen (Inhaber, Fahrlehrer, Bürokraft, Schüler)',
          'Keine Weitergabe von Schülerdaten an Werbenetzwerke oder Drittverlage',
        ],
      },
      {
        heading: 'Serverseitige KI-Pseudonymisierung vor jeder Tourenberechnung',
        paragraphs: [
          'Bevor eine Planungsanfrage oder ein CSV-Spaltenmapping an das KI-Sprachmodell gesendet wird, ersetzt der EU-Server sämtliche Klarnamen, E-Mail-Adressen und Straßenadressen automatisiert durch abstrakte Platzhalter wie S1 (Schüler), F1 (Fahrlehrer), V1 (Fahrzeug) und H1 (Filiale).',
          'Das Sprachmodell sieht somit zu keinem Zeitpunkt reale Personen- oder Adressdaten, sondern rechnet rein auf abstrahierten Zeiträumen, Klassenregeln und vorberechneten Fahrzeitmatrizen. Auch KI-Diagnoseberichte bleiben vollständig pseudonymisiert.',
        ],
        bullets: [
          'Kein Versand von Schüler-Klarnamen oder Wohnanschriften ans KI-Modell',
          'Nachvollziehbarer pseudonymisierter Reasoning-Stream und Diagnose-Export',
          'DSGVO-konformer CSV-/Excel-Import inklusive pseudonymisiertem Spaltenmapping',
        ],
      },
      {
        heading: 'Integrierter AVV, 256-Bit-WebCal mit Datenschutz-Modi & Opt-In-Automatik',
        paragraphs: [
          'Ein vollständiger Auftragsverarbeitungsvertrag (AVV gemäß Art. 28 DSGVO) ist bei der Registrierung integriert und als Druck-PDF abrufbar. Das Live-Kalender-Abo (iCal/WebCal) nutzt 256-Bit-Tokens und bietet getrennte Datenschutz-Modi („Vollständig“, „Initialen / Maskiert“ oder „Nur Belegt/Frei“) ohne personenbezogene Klartext-Details im Fremd-Kalender.',
          'Weder auf der Landing Page noch in der Web-App laufen Tracking-Cookies. Auch Automatisierungen wie der selbstständige Schüler-Slot-Tausch (standardmäßig AUS) und Ride-Buddy-Fahrgemeinschaften greifen nur nach ausdrücklicher Opt-In-Freigabe.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Erhalten die KI-Anbieter echte Namen oder Adressen unserer Fahrschüler?',
        answer:
          'Nein. Der deutsche Backend-Server pseudonymisiert vor dem Versand sämtliche Namen und Adressen durch anonyme Platzhalter (S#, F#, V#, H1). Erst bei der Rückgabe an Ihren Account ordnet der Server die Codes wieder zu.',
      },
      {
        question: 'Wo erhalten wir den Auftragsverarbeitungsvertrag (AVV)?',
        answer:
          'Der AVV gemäß Art. 28 DSGVO wird direkt bei der Registrierung abgeschlossen und steht danach jederzeit personalisiert im Rechts-/Accountbereich als Druck-PDF und Markdown-Export bereit.',
      },
      {
        question: 'Setzt die Webseite oder Web-App Tracking-Cookies von Google oder Dritten ein?',
        answer:
          'Nein. Es kommen keinerlei Tracking-, Statistik- oder Werbe-Cookies zum Einsatz. Es werden lediglich technisch notwendige LocalStorage-Einträge für Design, Einwilligung und Login-Sitzung verwendet.',
      },
    ],
    relatedSlugs: [
      'parallelbetrieb-fahrschulverwaltung',
      'ki-tourenplanung-fahrschule',
      'fuhrpark-fahrlehrer-planung',
    ],
  },
  {
    slug: 'fahrlg-ausbildungsnachweis-pruefungstag',
    navTitle: 'FahrlG & Nachweis',
    badge: 'Rechtssicherheit & Praxis',
    title: 'FahrlG 495 Min., Digitaler Nachweis & Kompetenz-Ampel',
    description:
      '§ 28 FahrlG-Wächter (495 Min.), Dunkelheits-Automatik, digitaler Ausbildungsnachweis, Kompetenz-Ampel & TÜV-Prüfungstag-Blöcke.',
    h1: '§ 28 FahrlG, Dunkelheits-Automatik, Nachweis & Kompetenz-Ampel',
    lead: 'Schützen Sie Ihre Fahrschule vor Bußgeldern durch Echtzeit-Prüfung des 495-Min.-Limits (§ 28 FahrlG), ArbZG-Pausen und astronomischer Dunkelheitszeiten – auch im Terminfinder und Vertretungsassistenten –, dokumentieren Sie Fortschritte per Touch-Nachweis & Kompetenz-Ampel und bündeln Sie TÜV/DEKRA-Prüfungstage.',
    screenshot: {
      webp: 'calendar-map-desktop.webp',
      png: 'calendar-map-desktop.png',
      width: 1440,
      height: 900,
      alt: 'Fahrschulen RoutePilot Desktop-Ansicht mit Terminkalender, FahrlG-Tageslimit und Kartenroute',
      caption:
        'Live-Auslastungsbalken bis 495 Min. (§ 28 FahrlG), TÜV/DEKRA-Prüfungsblöcke, Unterschrifts-Quittung und Kartenroute in einer Oberfläche.',
      device: 'desktop',
    },
    sections: [
      {
        heading: 'Gesetzlicher FahrlG-Tageslimit-Wächter (§ 28 FahrlG: 495 Min. & ArbZG) + Behörden-Protokoll',
        paragraphs: [
          'Gemäß § 28 FahrlG darf der tägliche praktische Fahrunterricht eines Fahrlehrers 495 Minuten (11 Einheiten à 45 Min.) nicht überschreiten – hinzu kommen gesetzliche Ruhepausen nach Arbeitszeitgesetz (mindestens 30 Min. bei über 360 Min. sowie 45 Min. bei über 540 Min.). Flexible Wochen-Zeitblöcke wie Theorieunterricht zählen bewusst nicht auf das 495-Min.-Praxiskonto.',
          'Fahrschulen RoutePilot überwacht diese Grenzen in Echtzeit über den gesamten Kalender – bei manuellen Terminen, im KI-Planer, im Spontan-Nachrücker-Radar und bei Prüfungsblöcken. Im Reporting-Bereich exportieren Sie jederzeit das revisionssichere Behörden-Tagesprotokoll pro Fahrlehrer und Monat als CSV oder A4-Druck.',
        ],
        bullets: [
          'Harte Obergrenze von 495 Min./Tag (11 EH) inklusive wählbarer Einrechnung praktischer Prüfungsfahrten',
          'Zwei Compliance-Modi pro Fahrschule: „Strikt blockieren“ (empfohlen) oder „Warnen & Bestätigen“ mit Audit-Protokoll',
          'Ampel-Auslastungsbalken direkt an jedem Tag und fertiges Monats-Tagesprotokoll für Behördenkontrollen',
        ],
      },
      {
        heading: 'Digitaler Ausbildungsnachweis, Kompetenz-Ampel & Ausbildungsstand-Übersicht',
        paragraphs: [
          'Am Ende der Fahrstunde bestätigt der Fahrschüler Dauer, Kategorie (inkl. Pflicht-Sonderfahrten), Stunde/Thema und eingesetztes Getriebe (Automatik vs. Schalter bei B197) per Touch-Unterschrift am Smartphone des Fahrlehrers oder nachträglich im Schüler-Portal. Die Prüfungsreife-Checkliste (Kompetenz-Ampel) macht zudem jede Prüfungsaufgabe von Grundfahraufgaben bis Autobahnfahrt objektiv bewertbar und speist direkt die kompakte Ausbildungsstand-Übersicht im Schüler-Portal.',
          'Auch bei Funklöchern auf Überland- oder Waldstücken geht keine Signatur verloren: Der Offline-Puffer speichert Unterschriften lokal und synchronisiert automatisch. Für die Prüfungsakte erzeugen Sie auf Knopfdruck einen Popup-freien A4-Sammel-Ausbildungsnachweis – zuverlässig auf Android, iPhone, Tablet und Desktop, flankiert von astronomischer Dunkelheits-Automatik bei Nachtfahrten sowie FahrlG-Schutz in Terminfinder und Vertretungsassistent.',
        ],
        bullets: [
          'Manipulationssichere Erfassung von Datum, Zeit, Dauer, Getriebeart (B197), Thema und Zeitstempel',
          'Offline-Signatur-Warteschlange, Prüfungsreife-Checkliste (Kompetenz-Ampel) & Ausbildungsstand-Übersicht',
          'Popup-freier A4-Sammel-Ausbildungsnachweis (Sonderfahrten + Grundausbildung + Unterschriften)',
        ],
      },
      {
        heading: 'TÜV/DEKRA-Prüfungstag-Bündelung & Leerfahrten-/Wirtschaftlichkeits-Report',
        paragraphs: [
          'Zusammenhängende Vormittags- oder Nachmittagsblöcke beim TÜV oder der DEKRA legen Sie per Assistent in einem Schritt als komplette Kette (z. B. 55- oder 60-Min.-Takt) an – inklusive optionaler, nahtlos vorgelagerter Aufwärm-Fahrstunde vor jedem Prüfling, Compliance-Prüfung und druckfertigem Prüfungstag-Laufzettel.',
          'Der Leerfahrten-, Auslastungs- & Wirtschaftlichkeits-Report zeigt zudem im Periodenvergleich genau auf, wie viele produktive Unterrichtsstunden gefahren und wie viel unbezahlte Leerfahrtszeit und Kraftstoff eingespart wurden.',
        ],
        bullets: [
          'TÜV/DEKRA-Standort als fester Ankerpunkt für die umliegende KI-Tourenplanung vor und nach dem Prüfungsblock',
          'Automatische Fahrzeug- & Getriebe-Compliance (Schalter/Automatik bei B197, Gespann bei BE, Begleit-PKW bei Klasse A)',
          'Wirtschaftlichkeits-Report nach Zeitraum, Fahrlehrer, Fahrzeug und Filiale mit Vorperioden-Trend',
        ],
      },
    ],
    faqs: [
      {
        question: 'Wie werden Pausen nach ArbZG und das 495-Min.-Limit im Alltag geprüft?',
        answer:
          'Eine echte Ruhepause zählt nur ab mindestens 15 Minuten am Stück zwischen zwei Fahrstunden oder Blöcken. Überschreitet die tägliche Gesamtdauer 360 bzw. 540 Minuten ohne insgesamt 30 bzw. 45 Minuten Pause oder erreicht 495 Minuten Unterricht, warnt oder blockiert der Wächter sofort vor dem Speichern.',
      },
      {
        question: 'Klappt der A4-Druck des Ausbildungsnachweises auch auf dem Smartphone ohne Popups?',
        answer:
          'Ja. RoutePilot druckt über ein direkt im Dokument eingebettetes Druck-Stylesheet bzw. sauberen HTML-Download vollständig ohne Popup-Fenster, sodass kein Android- oder iOS-Popup-Blocker mehr eine leere Seite verursacht.',
      },
      {
        question: 'Zählen praktische Prüfungen beim TÜV/DEKRA automatisch in das 495-Min.-Tageslimit?',
        answer:
          'Standardmäßig ja – in den Schuleinstellungen („Arbeitsregeln & Compliance“) legt die Fahrschulleitung zentral fest, ob praktische Prüfungsblöcke in das Tageslimit einfließen.',
      },
    ],
    relatedSlugs: [
      'ki-tourenplanung-fahrschule',
      'parallelbetrieb-fahrschulverwaltung',
      'fuhrpark-fahrlehrer-planung',
    ],
  },
];

export interface SeoTrustPage {
  slug: 'impressum' | 'datenschutz';
  docType: 'imprint' | 'privacy';
  navTitle: string;
  title: string;
  description: string;
  h1: string;
  lead: string;
  fallbackSections: SeoTopicSection[];
}

export const SEO_TRUST_PAGES: ReadonlyArray<SeoTrustPage> = [
  {
    slug: 'impressum',
    docType: 'imprint',
    navTitle: 'Impressum',
    title: 'Impressum & Kontakt – Fahrschulen RoutePilot',
    description:
      'Impressum und rechtliche Pflichtangaben (§ 5 DDG) sowie Kontaktmöglichkeiten für die Fahrschul-Software Fahrschulen RoutePilot.',
    h1: 'Impressum & Anbieterkennzeichnung (§ 5 DDG)',
    lead: 'Rechtliche Anbieter- und Kontaktangaben für Fahrschulen RoutePilot. Sofern der EU-API-Server erreichbar ist, werden automatisch die aktuell hinterlegten Pflichtangaben geladen.',
    fallbackSections: [
      {
        heading: 'Produkt & Kontakt',
        paragraphs: [
          'Produktauftritt: Fahrschulen RoutePilot — KI-gestützte Tourenplanung, Disposition und Fuhrparkverwaltung für Fahrschulen.',
          `Kontakt-E-Mail: ${CONTACT_EMAIL}`,
          `API-Endpunkt & vollständige Pflichtangaben: ${TECH_API_ORIGIN}/api/legal/documents`,
        ],
      },
      {
        heading: 'Hinweis zur Anbieterkennzeichnung',
        paragraphs: [
          'Vollständige ladungsfähige Betreiberangaben gemäß § 5 DDG und § 18 Abs. 2 MStV stehen direkt in der Web-App unter „Impressum“ sowie über die Live-Rechtsdokumente unserer EU-API bereit.',
        ],
      },
    ],
  },
  {
    slug: 'datenschutz',
    docType: 'privacy',
    navTitle: 'Datenschutz',
    title: 'Datenschutzerklärung (DSGVO) – Fahrschulen RoutePilot',
    description:
      'Datenschutzerklärung (DSGVO & TDDDG) für Fahrschulen RoutePilot: EU-Hosting in Deutschland, KI-Pseudonymisierung, keine Tracking-Cookies und Betroffenenrechte.',
    h1: 'Datenschutzerklärung (DSGVO & TDDDG)',
    lead: 'Transparenz über Datenverarbeitung, EU-Serverstandort in Deutschland, KI-Pseudonymisierung und den Verzicht auf Tracking-Cookies bei Fahrschulen RoutePilot.',
    fallbackSections: [
      {
        heading: '1. Grundsätze & Speichermechanismen (§ 25 TDDDG)',
        paragraphs: [
          'Fahrschulen RoutePilot setzt keine Tracking-, Analyse- oder Werbe-Cookies ein. Auf der Website und in der App kommen ausschließlich technisch notwendige LocalStorage-Einträge für Designwahl (irp_landing_theme_v1), Einwilligungsentscheidung (irp_consent_v1) und nach Login Ihre Sitzungs-Tokens zum Einsatz.',
          'Optionale Drittanbieter-Funktionen (OpenStreetMap/OSRM für Karten/Routen sowie Cloudflare Turnstile beim Login) werden erst nach ausdrücklicher Einwilligung aktiviert.',
        ],
      },
      {
        heading: '2. Hosting, KI-Pseudonymisierung & Unterauftragsverarbeiter',
        paragraphs: [
          'Die statischen Webseiten werden über GitHub Pages bereitgestellt; API und PostgreSQL-Datenbank laufen auf Servern der Hetzner Online GmbH am Standort Deutschland (EU). Vor jeder KI-Tourenberechnung werden sämtliche Klarnamen und Straßenadressen auf unserem EU-Server pseudonymisiert (S#, F#, V#, H1).',
        ],
        bullets: [
          'Hetzner Online GmbH (Deutschland / EU) — Produktivserver & PostgreSQL-Datenbank',
          'Cloudflare, Inc. — DNS, Transport- und Edge-Absicherung',
          'OpenRouter — ausschließlich mit serverseitig pseudonymisierten Planungsdaten',
        ],
      },
      {
        heading: '3. Betroffenenrechte & Kontakt',
        paragraphs: [
          `Bei Fragen zum Datenschutz sowie zur Ausübung Ihrer Rechte auf Auskunft, Berichtigung, Löschung oder Datenübertragbarkeit (Art. 15–21 DSGVO) erreichen Sie uns jederzeit unter ${CONTACT_EMAIL}.`,
          'Zudem besteht ein Beschwerderecht bei der zuständigen Datenschutz-Aufsichtsbehörde (z. B. Bayerisches Landesamt für Datenschutzaufsicht – BayLDA, Promenade 18, 91522 Ansbach).',
        ],
      },
    ],
  },
];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function serializeJsonLd(payload: unknown): string {
  return JSON.stringify(payload, null, 2).replace(/</g, '\\u003c');
}

const SHARED_SUBPAGE_CSS = `
:root {
  color-scheme: light;
  --bg: #f8fafc;
  --surface: #ffffff;
  --surface-alt: #f1f5f9;
  --text: #0f172a;
  --muted: #475569;
  --border: #e2e8f0;
  --navy: #1e3a5f;
  --teal: #0f766e;
  --teal-bg: rgba(20, 184, 166, 0.1);
}
html.dark {
  color-scheme: dark;
  --bg: #071426;
  --surface: #0d1f36;
  --surface-alt: #09182d;
  --text: #f1f5f9;
  --muted: #cbd5e1;
  --border: #1e293b;
  --navy: #f8fafc;
  --teal: #40e0d0;
  --teal-bg: rgba(64, 224, 208, 0.12);
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
}
a { color: var(--teal); text-decoration: none; }
a:hover { text-decoration: underline; }
.wrap { max-width: 1080px; margin: 0 auto; padding: 0 20px; }
header {
  position: sticky;
  top: 0;
  z-index: 30;
  background: rgba(255, 255, 255, 0.92);
  border-bottom: 1px solid var(--border);
  backdrop-filter: blur(8px);
}
html.dark header { background: rgba(7, 20, 38, 0.92); }
.hdr-in {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px;
  max-width: 1180px;
  margin: 0 auto;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 800;
  color: var(--navy);
  text-decoration: none;
}
.brand:hover { text-decoration: none; }
.brand img { border-radius: 8px; display: block; }
nav.top-links {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 13px;
  font-weight: 600;
}
nav.top-links a { color: var(--muted); }
nav.top-links a[aria-current="page"], nav.top-links a:hover { color: var(--teal); }
.hdr-actions { display: flex; align-items: center; gap: 8px; }
.btn-primary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #1e3a5f;
  color: #ffffff !important;
  font-weight: 700;
  font-size: 13px;
  padding: 9px 16px;
  border-radius: 12px;
  text-decoration: none !important;
}
html.dark .btn-primary { background: #40e0d0; color: #020617 !important; }
.btn-secondary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--surface);
  color: var(--text) !important;
  border: 1px solid var(--border);
  font-weight: 600;
  font-size: 13px;
  padding: 9px 14px;
  border-radius: 12px;
  text-decoration: none !important;
}
main { padding: 32px 0 56px; }
.crumbs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 13px;
  color: var(--muted);
  margin-bottom: 18px;
}
.badge {
  display: inline-block;
  font-size: 12px;
  font-weight: 700;
  padding: 4px 12px;
  border-radius: 999px;
  background: var(--teal-bg);
  color: var(--teal);
  border: 1px solid rgba(20, 184, 166, 0.25);
  margin-bottom: 12px;
}
h1 {
  font-size: clamp(1.75rem, 3vw, 2.5rem);
  line-height: 1.18;
  margin: 0 0 14px;
  color: var(--navy);
}
.lead {
  font-size: 1.08rem;
  color: var(--muted);
  max-width: 78ch;
  margin: 0 0 24px;
}
.hero-shot {
  margin: 26px 0 36px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 12px;
  box-shadow: 0 10px 30px -12px rgba(15, 23, 42, 0.12);
}
.hero-shot--mobile { max-width: 340px; margin-left: auto; margin-right: auto; }
.hero-shot img { width: 100%; height: auto; border-radius: 12px; display: block; }
.hero-shot figcaption { font-size: 13px; color: var(--muted); margin-top: 10px; text-align: center; }
.section-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 24px;
  margin-bottom: 20px;
}
.section-card h2 {
  margin: 0 0 12px;
  font-size: 1.32rem;
  color: var(--navy);
}
.section-card p { margin: 0 0 12px; color: var(--muted); }
.section-card p:last-child { margin-bottom: 0; }
.section-card ul { margin: 12px 0 0; padding-left: 20px; color: var(--text); }
.section-card li { margin-bottom: 6px; }
details.faq-item {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 14px 18px;
  margin-bottom: 10px;
}
details.faq-item summary {
  font-weight: 700;
  color: var(--navy);
  cursor: pointer;
}
details.faq-item p { margin: 10px 0 0; color: var(--muted); font-size: 0.96rem; }
.related-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 14px;
  margin-top: 14px;
}
.related-card {
  display: block;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 16px;
  color: var(--text);
  text-decoration: none !important;
}
.related-card:hover { border-color: var(--teal); }
.related-card strong { display: block; color: var(--navy); margin-bottom: 6px; }
.related-card span { font-size: 13px; color: var(--muted); display: block; }
.cta-box {
  margin-top: 32px;
  background: linear-gradient(135deg, #1e3a5f, #0f2540);
  color: #ffffff;
  border-radius: 22px;
  padding: 28px;
}
.cta-box h2 { color: #ffffff; margin: 0 0 8px; font-size: 1.4rem; }
.cta-box p { color: #e2e8f0; margin: 0 0 18px; max-width: 66ch; }
.cta-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.btn-accent {
  background: #40e0d0;
  color: #020617 !important;
  font-weight: 800;
  font-size: 14px;
  padding: 11px 20px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  text-decoration: none !important;
}
.btn-ghost {
  border: 1px solid rgba(255, 255, 255, 0.32);
  color: #ffffff !important;
  font-weight: 600;
  font-size: 14px;
  padding: 11px 18px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  text-decoration: none !important;
}
footer {
  border-top: 1px solid var(--border);
  background: var(--surface);
  padding: 28px 0;
  font-size: 13px;
  color: var(--muted);
}
.ftr-links { display: flex; flex-wrap: wrap; gap: 14px; margin-bottom: 10px; }
.ftr-links a { color: var(--text); font-weight: 600; }
.legal-dynamic { margin-top: 16px; }
.legal-dynamic h2, .legal-dynamic h3 { color: var(--navy); margin: 18px 0 8px; }
.legal-dynamic p { margin: 0 0 10px; color: var(--muted); }
.legal-dynamic ul { margin: 8px 0 12px; padding-left: 20px; color: var(--muted); }
`;

const THEME_INIT_SCRIPT = `<script>(function(){try{var s=localStorage.getItem('irp_landing_theme_v1');var d=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;var dark=s==='dark'||(s!=='light'&&d);document.documentElement.classList.toggle('dark',dark);document.documentElement.style.colorScheme=dark?'dark':'light';}catch(e){}})();</script>`;

function renderSubpageHeader(activeSlug: string): string {
  const navLinks = SEO_TOPIC_PAGES.map(
    (item) =>
      `<a href="../${item.slug}/"${
        item.slug === activeSlug ? ' aria-current="page"' : ''
      }>${escapeHtml(item.navTitle)}</a>`,
  ).join('');

  return `<header>
  <div class="hdr-in">
    <a href="../landing.html" class="brand">
      <picture>
        <source srcset="../brands/logo-mark.webp" type="image/webp" />
        <img src="../brands/logo-mark.png" alt="Fahrschulen RoutePilot" width="32" height="32" />
      </picture>
      <span>Fahrschulen RoutePilot</span>
    </a>
    <nav class="top-links" aria-label="Ratgeber-Navigation">
      <a href="../landing.html">Startseite</a>
      ${navLinks}
    </nav>
    <div class="hdr-actions">
      <a href="../index.html#login" class="btn-secondary">App-Login</a>
      <a href="../index.html#register" class="btn-primary">Kostenlos testen</a>
    </div>
  </div>
</header>`;
}

function renderSubpageFooter(): string {
  const topicLinks = SEO_TOPIC_PAGES.map(
    (item) => `<a href="../${item.slug}/">${escapeHtml(item.navTitle)}</a>`,
  ).join('');
  return `<footer>
  <div class="wrap">
    <div class="ftr-links">
      <a href="../landing.html">Produktübersicht</a>
      <a href="../">Web-App</a>
      ${topicLinks}
      <a href="../impressum/">Impressum</a>
      <a href="../datenschutz/">Datenschutz</a>
      <a href="mailto:${CONTACT_EMAIL}">Kontakt (${CONTACT_EMAIL})</a>
    </div>
    <div>Fahrschulen RoutePilot · KI-Tourenplanung für Fahrschulen · Serverstandort Deutschland (EU) · Keine Tracking-Cookies</div>
  </div>
</footer>`;
}

export function renderSeoTopicPageHtml(page: SeoTopicPage): string {
  const pageUrl = `${SITE_ORIGIN}/${page.slug}/`;
  const imageUrl = `${SITE_ORIGIN}/screenshots/${page.screenshot.png}`;
  const webpPath = `../screenshots/${page.screenshot.webp}`;
  const pngPath = `../screenshots/${page.screenshot.png}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        headline: page.h1,
        description: page.description,
        inLanguage: 'de',
        datePublished: SEO_LASTMOD,
        dateModified: SEO_LASTMOD,
        image: imageUrl,
        mainEntityOfPage: pageUrl,
        author: {
          '@type': 'Organization',
          name: 'Fahrschulen RoutePilot',
          url: `${SITE_ORIGIN}/landing.html`,
        },
        publisher: {
          '@type': 'Organization',
          name: 'Fahrschulen RoutePilot',
          logo: {
            '@type': 'ImageObject',
            url: `${SITE_ORIGIN}/brands/logo-mark.png`,
          },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Fahrschulen RoutePilot',
            item: `${SITE_ORIGIN}/landing.html`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: page.navTitle,
            item: pageUrl,
          },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: page.faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };

  const sectionsHtml = page.sections
    .map((sec) => {
      const paras = sec.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
      const bullets =
        sec.bullets && sec.bullets.length > 0
          ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
          : '';
      return `<section class="section-card">
  <h2>${escapeHtml(sec.heading)}</h2>
  ${paras}
  ${bullets}
</section>`;
    })
    .join('\n');

  const faqHtml = page.faqs
    .map(
      (faq, idx) => `<details class="faq-item"${idx === 0 ? ' open' : ''}>
  <summary>${escapeHtml(faq.question)}</summary>
  <p>${escapeHtml(faq.answer)}</p>
</details>`,
    )
    .join('\n');

  const relatedPages = page.relatedSlugs
    .map((slug) => SEO_TOPIC_PAGES.find((p) => p.slug === slug))
    .filter((p): p is SeoTopicPage => Boolean(p));

  const relatedHtml = relatedPages
    .map(
      (rel) => `<a class="related-card" href="../${rel.slug}/">
  <strong>${escapeHtml(rel.title)}</strong>
  <span>${escapeHtml(rel.description)}</span>
</a>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="de" class="scroll-smooth">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#072f53" />
    <meta name="google-site-verification" content="${GOOGLE_SITE_VERIFICATION}" />
    <meta name="robots" content="index, follow" />
    <title>${escapeHtml(page.title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}" />
    <link rel="canonical" href="${pageUrl}" />
    <meta property="og:type" content="article" />
    <meta property="og:locale" content="de_DE" />
    <meta property="og:site_name" content="Fahrschulen RoutePilot" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:title" content="${escapeHtml(page.title)}" />
    <meta property="og:description" content="${escapeHtml(page.description)}" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:alt" content="${escapeHtml(page.screenshot.alt)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(page.title)}" />
    <meta name="twitter:description" content="${escapeHtml(page.description)}" />
    <meta name="twitter:image" content="${imageUrl}" />
    <link rel="preload" as="image" type="image/webp" href="${webpPath}" fetchpriority="high" />
    <link rel="icon" href="../favicon.ico?v=2" sizes="48x48" />
    <link rel="icon" type="image/svg+xml" href="../favicon.svg?v=2" />
    <link rel="icon" type="image/png" sizes="192x192" href="../icons/icon-192-v2.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="../icons/apple-touch-icon.png?v=2" />
    <script type="application/ld+json">${serializeJsonLd(jsonLd)}</script>
    <style>${SHARED_SUBPAGE_CSS}</style>
    ${THEME_INIT_SCRIPT}
  </head>
  <body>
    ${renderSubpageHeader(page.slug)}
    <main class="wrap">
      <nav class="crumbs" aria-label="Breadcrumb">
        <a href="../landing.html">Startseite</a>
        <span aria-hidden="true">›</span>
        <span>${escapeHtml(page.navTitle)}</span>
      </nav>
      <article>
        <span class="badge">${escapeHtml(page.badge)}</span>
        <h1>${escapeHtml(page.h1)}</h1>
        <p class="lead">${escapeHtml(page.lead)}</p>

        <figure class="hero-shot${page.screenshot.device === 'mobile' ? ' hero-shot--mobile' : ''}">
          <picture>
            <source srcset="${webpPath}" type="image/webp" />
            <img
              src="${pngPath}"
              alt="${escapeHtml(page.screenshot.alt)}"
              width="${page.screenshot.width}"
              height="${page.screenshot.height}"
              loading="eager"
              decoding="async"
              fetchpriority="high"
            />
          </picture>
          <figcaption>${escapeHtml(page.screenshot.caption)}</figcaption>
        </figure>

        ${sectionsHtml}

        <section aria-label="Häufige Fragen zu diesem Thema">
          <h2>Häufig gestellte Fragen</h2>
          ${faqHtml}
        </section>

        <section aria-label="Verwandte Praxis-Ratgeber" style="margin-top: 28px;">
          <h2>Verwandte Themen in Fahrschulen RoutePilot</h2>
          <div class="related-grid">
            ${relatedHtml}
          </div>
        </section>

        <section class="cta-box">
          <h2>Fahrschulen RoutePilot jetzt kostenlos testen (0 € in der Testphase)</h2>
          <p>Starten Sie im Parallelbetrieb ohne Zahlungsdaten – inklusive EU-Hosting in Deutschland, KI-Pseudonymisierung und integriertem AVV.</p>
          <div class="cta-actions">
            <a class="btn-accent" href="../index.html#register">Kostenloses Fahrschul-Konto erstellen</a>
            <a class="btn-ghost" href="../landing.html">Zurück zur Produktübersicht</a>
          </div>
        </section>
      </article>
    </main>
    ${renderSubpageFooter()}
  </body>
</html>`;
}

export function renderSeoTrustPageHtml(page: SeoTrustPage): string {
  const pageUrl = `${SITE_ORIGIN}/${page.slug}/`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        name: page.title,
        description: page.description,
        url: pageUrl,
        inLanguage: 'de',
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Fahrschulen RoutePilot',
            item: `${SITE_ORIGIN}/landing.html`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: page.navTitle,
            item: pageUrl,
          },
        ],
      },
    ],
  };

  const sectionsHtml = page.fallbackSections
    .map((sec) => {
      const paras = sec.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
      const bullets =
        sec.bullets && sec.bullets.length > 0
          ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
          : '';
      return `<section class="section-card">
  <h2>${escapeHtml(sec.heading)}</h2>
  ${paras}
  ${bullets}
</section>`;
    })
    .join('\n');

  const safeEnhanceScript = `<script>(function(){
  var target = document.getElementById('live-legal-doc');
  if (!target || typeof fetch !== 'function') return;
  fetch('${TECH_API_ORIGIN}/api/legal/documents')
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(data){
      if (!data || !Array.isArray(data.documents)) return;
      var doc = data.documents.find(function(d){ return d && d.docType === '${page.docType}'; });
      if (!doc || typeof doc.contentMarkdown !== 'string' || !doc.contentMarkdown.trim()) return;
      var wrap = document.createElement('div');
      wrap.className = 'section-card legal-dynamic';
      var lines = doc.contentMarkdown.split(/\\r?\\n/);
      var activeList = null;
      lines.forEach(function(raw){
        var line = raw.trim();
        if (!line) { activeList = null; return; }
        if (line.indexOf('## ') === 0) {
          activeList = null;
          var h3 = document.createElement('h3');
          h3.textContent = line.slice(3).replace(/\\*\\*/g, '');
          wrap.appendChild(h3);
        } else if (line.indexOf('# ') === 0) {
          activeList = null;
          var h2 = document.createElement('h2');
          h2.textContent = line.slice(2).replace(/\\*\\*/g, '');
          wrap.appendChild(h2);
        } else if (line.indexOf('- ') === 0 || line.indexOf('* ') === 0) {
          if (!activeList) {
            activeList = document.createElement('ul');
            wrap.appendChild(activeList);
          }
          var li = document.createElement('li');
          li.textContent = line.slice(2).replace(/\\*\\*/g, '');
          activeList.appendChild(li);
        } else {
          activeList = null;
          var p = document.createElement('p');
          p.textContent = line.replace(/\\*\\*/g, '');
          wrap.appendChild(p);
        }
      });
      target.replaceChildren(wrap);
    })
    .catch(function(){});
})();</script>`;

  return `<!doctype html>
<html lang="de" class="scroll-smooth">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#072f53" />
    <meta name="google-site-verification" content="${GOOGLE_SITE_VERIFICATION}" />
    <meta name="robots" content="index, follow" />
    <title>${escapeHtml(page.title)}</title>
    <meta name="description" content="${escapeHtml(page.description)}" />
    <link rel="canonical" href="${pageUrl}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="de_DE" />
    <meta property="og:site_name" content="Fahrschulen RoutePilot" />
    <meta property="og:url" content="${pageUrl}" />
    <meta property="og:title" content="${escapeHtml(page.title)}" />
    <meta property="og:description" content="${escapeHtml(page.description)}" />
    <link rel="icon" href="../favicon.ico?v=2" sizes="48x48" />
    <link rel="icon" type="image/svg+xml" href="../favicon.svg?v=2" />
    <link rel="icon" type="image/png" sizes="192x192" href="../icons/icon-192-v2.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="../icons/apple-touch-icon.png?v=2" />
    <script type="application/ld+json">${serializeJsonLd(jsonLd)}</script>
    <style>${SHARED_SUBPAGE_CSS}</style>
    ${THEME_INIT_SCRIPT}
  </head>
  <body>
    ${renderSubpageHeader(page.slug)}
    <main class="wrap">
      <nav class="crumbs" aria-label="Breadcrumb">
        <a href="../landing.html">Startseite</a>
        <span aria-hidden="true">›</span>
        <span>${escapeHtml(page.navTitle)}</span>
      </nav>
      <span class="badge">Rechtliches &amp; Vertrauen</span>
      <h1>${escapeHtml(page.h1)}</h1>
      <p class="lead">${escapeHtml(page.lead)}</p>
      <div id="live-legal-doc">
        ${sectionsHtml}
      </div>
      <section class="section-card">
        <h2>Direkt weiter</h2>
        <p>Zur <a href="../landing.html">Produktübersicht</a>, zu unseren <a href="../dsgvo-datenschutz-fahrschulsoftware/">Datenschutz- &amp; KI-Details</a> oder direkt zur <a href="../index.html#register">kostenlosen Registrierung</a>.</p>
      </section>
    </main>
    ${renderSubpageFooter()}
    ${safeEnhanceScript}
  </body>
</html>`;
}

export function renderLandingFaqAndWebsiteJsonLd(): string {
  return serializeJsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: 'Fahrschulen RoutePilot',
        url: `${SITE_ORIGIN}/landing.html`,
        inLanguage: 'de',
      },
      {
        '@type': 'FAQPage',
        mainEntity: LANDING_FAQ_ITEMS.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      },
    ],
  });
}

export function renderLandingPrerenderHtml(): string {
  const topicCards = SEO_TOPIC_PAGES.map(
    (page) => `<article class="rounded-2xl border border-slate-200 bg-white p-5">
  <h3 class="text-base font-bold text-[#1E3A5F]"><a href="./${page.slug}/">${escapeHtml(page.title)}</a></h3>
  <p class="mt-2 text-sm text-slate-600">${escapeHtml(page.description)}</p>
</article>`,
  ).join('\n');

  const faqHtml = LANDING_FAQ_ITEMS.map(
    (item) => `<details open class="rounded-2xl border border-slate-200 bg-white p-4">
  <summary class="font-bold text-[#1E3A5F]">${escapeHtml(item.question)}</summary>
  <p class="mt-2 text-sm text-slate-600">${escapeHtml(item.answer)}</p>
</details>`,
  ).join('\n');

  return `<div class="min-h-screen bg-slate-50 text-slate-900">
  <header class="border-b border-slate-200 bg-white px-4 py-3">
    <div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
      <a href="#top" class="font-extrabold text-[#1E3A5F]">Fahrschulen RoutePilot</a>
      <nav aria-label="Hauptnavigation" class="flex flex-wrap gap-4 text-sm font-semibold text-slate-600">
        <a href="#vorteile">Vorteile</a>
        <a href="#parallelbetrieb">Parallelbetrieb</a>
        <a href="#ratgeber">Ratgeber</a>
        <a href="#faq">FAQ</a>
        <a href="./index.html#login">Anmelden</a>
        <a href="./index.html#register">Kostenlos testen</a>
      </nav>
    </div>
  </header>
  <main id="top" class="mx-auto max-w-7xl px-4 py-10 space-y-12">
    <section>
      <p class="text-xs font-semibold text-teal-800">Aktuell 0 € in der offenen Testphase – keine Zahlungsdaten erforderlich</p>
      <h1 class="mt-2 text-3xl font-extrabold text-[#1E3A5F]">Weniger Leerfahrten. Mehr Fahrstunden. KI-gestützte Tourenplanung für moderne Fahrschulen.</h1>
      <p class="mt-3 text-base text-slate-600">Fahrschulen RoutePilot plant Ihre Fahrstunden mit Live-KI inklusive Tagesend-Zielort-Anker, Entwurfsmodus vor Sammel-Freigabe, astronomischer Dunkelheits-Automatik, Stamm-Serienterminen und Ride-Buddy-Übergaben – ergänzt um Büro-Sofort-Terminfinder, Live-Kalender-Abo (iCal / WebCal), 24h-/2h-Erinnerungen, Live-Fahrzeugstandort („Wo steht das Auto?“), Krankheits-Vertretungsassistent, § 28 FahrlG (495 Min.) &amp; ArbZG-Pausen, digitalen Ausbildungsnachweis, Kompetenz-Ampel, TÜV/DEKRA-Prüfungstage, ROI-Report und CSV-Delta-Abgleich.</p>
      <div class="mt-5 flex flex-wrap gap-3">
        <a href="./index.html#register" class="rounded-xl bg-[#1E3A5F] px-5 py-3 text-sm font-bold text-white">Jetzt kostenloses Fahrschul-Konto erstellen</a>
        <a href="./index.html#login" class="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800">Anmelden</a>
      </div>
      <div class="mt-8">
        <picture>
          <source srcset="./screenshots/calendar-map-desktop.webp" type="image/webp" />
          <img src="./screenshots/calendar-map-desktop.png" alt="Fahrschulen RoutePilot Desktop-Ansicht mit Terminkalender und OpenStreetMap-Kartenroute" width="1440" height="900" loading="eager" fetchpriority="high" />
        </picture>
      </div>
    </section>
    <section id="vorteile">
      <h2 class="text-2xl font-extrabold text-[#1E3A5F]">Kern-Vorteile &amp; Parallelbetrieb</h2>
      <p class="mt-2 text-sm text-slate-600">Optimiert für tägliche Routenketten, Tagesend-Anker, Entwurfsmodus, Büro-Terminfinder, Live-WebCal-Abo, Live-Fahrzeugstandort, Vertretungsassistent, § 28 FahrlG-Tageslimit (495 Min.) &amp; Dunkelheits-Automatik, digitalen Touch-Ausbildungsnachweis, Kompetenz-Ampel, TÜV/DEKRA-Prüfungstage, Wirtschaftlichkeits-Report, Nachrücker-Radar (inkl. Opt-In Slot-Tausch), CSV-Delta-Abgleich sowie geführtes Rollen- &amp; Schüler-Onboarding – parallel zu Ihrer bestehenden Fahrschulverwaltung.</p>
    </section>
    <section id="ratgeber">
      <h2 class="text-2xl font-extrabold text-[#1E3A5F]">Funktionen &amp; Praxis-Ratgeber im Detail</h2>
      <div class="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">${topicCards}</div>
    </section>
    <section id="sicherheit">
      <h2 class="text-2xl font-extrabold text-[#1E3A5F]">Sicherheit, Serverstandort Deutschland &amp; DSGVO</h2>
      <p class="mt-2 text-sm text-slate-600">EU-Datenbank in Deutschland, serverseitige KI-Pseudonymisierung (S#, F#, V#, H1), integrierter AVV nach Art. 28 DSGVO und keine Tracking-Cookies.</p>
    </section>
    <section id="faq">
      <h2 class="text-2xl font-extrabold text-[#1E3A5F]">Antworten für Fahrschulen &amp; Fahrlehrer (FAQ)</h2>
      <div class="mt-4 space-y-3">${faqHtml}</div>
    </section>
  </main>
  <footer class="border-t border-slate-200 bg-white px-4 py-6 text-xs text-slate-600">
    <div class="mx-auto flex max-w-7xl flex-wrap gap-4">
      <a href="./impressum/">Impressum</a>
      <a href="./datenschutz/">Datenschutzerklärung</a>
      <a href="mailto:${CONTACT_EMAIL}">Kontakt (${CONTACT_EMAIL})</a>
      <a href="./index.html">Web-App öffnen</a>
    </div>
  </footer>
</div>`;
}

export function renderAppPrerenderHtml(): string {
  const links = SEO_TOPIC_PAGES.map(
    (page) => `<li><a href="./${page.slug}/">${escapeHtml(page.title)}</a></li>`,
  ).join('');
  return `<main class="mx-auto max-w-3xl px-6 py-12 text-slate-900">
  <h1 class="text-2xl font-extrabold text-[#1E3A5F]">Fahrschulen RoutePilot – Web-App &amp; Login</h1>
  <p class="mt-3 text-sm text-slate-600">KI-gestützte Tourenplanung mit Tagesend-Anker, Entwurfsmodus, Büro-Terminfinder, Live-Kalender-Abo (WebCal), Live-Fahrzeugstandort, Krankheits-Vertretung, § 28 FahrlG-Tageslimit (495 Min.) &amp; Dunkelheits-Automatik, digitalem Ausbildungsnachweis, Kompetenz-Ampel, Wirtschaftlichkeits-Report, Nachrücker-Radar und Fahrschüler-Portal für Fahrschulen.</p>
  <nav aria-label="Produktinfos und Rechtliches" class="mt-6 space-y-2 text-sm">
    <p><a href="./landing.html">Produktübersicht &amp; Funktionen ansehen</a> · <a href="./impressum/">Impressum</a> · <a href="./datenschutz/">Datenschutz</a></p>
    <ul>${links}</ul>
  </nav>
</main>`;
}

export function renderSitemapXml(): string {
  const urls: Array<{ loc: string; priority: string; changefreq: string }> = [
    { loc: `${SITE_ORIGIN}/landing.html`, priority: '1.0', changefreq: 'weekly' },
    { loc: `${SITE_ORIGIN}/`, priority: '0.8', changefreq: 'weekly' },
    ...SEO_TOPIC_PAGES.map((page) => ({
      loc: `${SITE_ORIGIN}/${page.slug}/`,
      priority: '0.9',
      changefreq: 'weekly',
    })),
    ...SEO_TRUST_PAGES.map((page) => ({
      loc: `${SITE_ORIGIN}/${page.slug}/`,
      priority: '0.4',
      changefreq: 'monthly',
    })),
  ];

  const entries = urls
    .map(
      (entry) => `  <url>
    <loc>${entry.loc}</loc>
    <lastmod>${SEO_LASTMOD}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}
