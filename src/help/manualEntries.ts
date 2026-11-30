import type {
  HelpCategoryId,
  HelpCategoryMeta,
  ManualEntry,
} from './manualTypes';

export const HELP_CATEGORIES: HelpCategoryMeta[] = [
  {
    id: 'quickstart',
    label: 'Schnellstart & Hilfe',
    description: 'Erste Schritte, Tastenkürzel, App-Installation und Bedienung',
    order: 1,
  },
  {
    id: 'calendar',
    label: 'Kalender & Verbund',
    description: 'Fahrstunden, Fixtermine, Statuswechsel, Absagen und Tages-Routenketten',
    order: 2,
  },
  {
    id: 'ai-planner',
    label: 'KI-Planung',
    description: 'Routen- und Getriebeoptimierung, Sonderfahrten, Dunkelheit und EU-Proxy',
    order: 3,
  },
  {
    id: 'vehicles-classes',
    label: 'Fahrzeuge & Klassen',
    description: 'Variabler Fuhrpark, Gespanne, B197-Wechsel, Privatfahrzeug und Arbeitszeiten',
    order: 4,
  },
  {
    id: 'students',
    label: 'Fahrschüler & Ausbildung',
    description: 'Klassen, Stundenzähler, manuelle Korrekturen, Einladungslinks und Zeitfenster',
    order: 5,
  },
  {
    id: 'locations-map',
    label: 'Standorte & Karte',
    description: 'Filialen, automatisches GPS-Geocoding, Routenkarte und Fahrzeugfarben',
    order: 6,
  },
  {
    id: 'security-backup',
    label: 'Exporte & Sicherheit',
    description: 'CSV/iCal/JSON-Exporte, Kontoschutz sowie Server-Backups und Wiederherstellung',
    order: 7,
  },
  {
    id: 'admin-portal',
    label: 'Admin-Zentrale',
    description: 'OpenRouter-Konfiguration, Benutzerverwaltung und System-Metriken',
    order: 8,
  },
  {
    id: 'student-portal',
    label: 'Schüler-Portal',
    description: 'Termine ansehen, Zeitfenster pflegen, Stunden absagen und Profil verwalten',
    order: 9,
  },
];

export const HELP_CATEGORY_MAP: Record<HelpCategoryId, HelpCategoryMeta> =
  HELP_CATEGORIES.reduce(
    (acc, cat) => {
      acc[cat.id] = cat;
      return acc;
    },
    {} as Record<HelpCategoryId, HelpCategoryMeta>,
  );

export const MANUAL_ENTRIES: ManualEntry[] = [
  // =========================================================================
  // 1. Schnellstart & Hilfe
  // =========================================================================
  {
    id: 'quickstart-overview',
    title: 'Schnellstart: So richten Sie InstructorRoutePilot optimal ein',
    roles: ['instructor'],
    category: 'quickstart',
    keywords: [
      'Schnellstart',
      'Einrichtung',
      'Onboarding',
      'Reihenfolge',
      'Start',
      'Erste Schritte',
    ],
    summary:
      'Mit einer klaren Einrichtungsreihenfolge liefern Kalender, Routenkarte und KI-Planer sofort präzise Vorschläge.',
    steps: [
      'Legen Sie unter „Filialen“ mindestens eine Fahrschul-Filiale an – die GPS-Koordinaten werden beim Speichern automatisch ermittelt.',
      'Hinterlegen Sie unter „Fahrzeuge & Regeln“ Ihren variablen Fahrzeugpool sowie optional Ihren Wohnort (falls Sie ein Fahrzeug auch privat nutzen).',
      'Prüfen Sie dort B197-Wechselschwelle, Fahrzeugwechsel-Puffer, Wochenarbeitszeit und das Bundesland für automatische Feiertage.',
      'Erfassen Sie unter „Fahrschüler“ Ihre Schüler mit Führerscheinklasse, bisherigem Stundenstand und wöchentlichen Zeitfenstern.',
      'Planen Sie Termine direkt im „Terminkalender“ oder starten Sie im „KI-Planer“ eine optimierte Wochenplanung.',
    ],
    tip: 'Je vollständiger Adressen (inkl. GPS-Status „GPS ermittelt“) und Schüler-Zeitfenster gepflegt sind, desto weniger manuelle Nacharbeit entsteht bei der KI-Optimierung.',
    deepLink: {
      role: 'instructor',
      tab: 'rules',
      label: 'Zu Fahrzeuge & Regeln',
    },
  },
  {
    id: 'help-shortcuts',
    title: 'Handbuch, Schnellsuche (Strg+K) und PDF-Druck nutzen',
    roles: ['instructor', 'student', 'admin'],
    category: 'quickstart',
    keywords: [
      'Hilfe',
      'Handbuch',
      'Suche',
      'Strg+K',
      'Cmd+K',
      'Escape',
      'Drucken',
      'PDF',
      'Tastenkürzel',
    ],
    summary:
      'Das integrierte Handbuch funktioniert ohne Server-Verzögerung direkt im Browser und im Desktop-Client.',
    steps: [
      'Drücken Sie jederzeit Strg+K (macOS: Cmd+K) oder klicken Sie oben rechts auf „Handbuch“ / „?“, um die Schnellhilfe-Seitenleiste zu öffnen.',
      'Tippen Sie direkt los: Titel und Schlagwörter (z. B. „B197“, „RMB 828“ oder „Backup“) werden höher gewichtet als Fließtext.',
      'Nutzen Sie „Hilfe zu diesem Bereich“ in einzelnen Modulen für vorgefilterte Themen oder heben Sie den Bereichsfilter per Klick auf das „×“ wieder auf.',
      'Klicken Sie auf „Vollständiges Handbuch öffnen“, um das gesamte Nachschlagewerk mit Inhaltsverzeichnis und „Drucken / als PDF“ zu nutzen.',
    ],
    tip: 'Mit Escape schließen Sie die Schnellhilfe-Seitenleiste sofort wieder, ohne geöffnete Dialoge oder ungespeicherte Eingaben dahinter zu verlieren.',
  },
  {
    id: 'pwa-electron-install',
    title: 'App auf Smartphone, Tablet (PWA) oder Desktop installieren',
    roles: ['instructor', 'student'],
    category: 'quickstart',
    keywords: [
      'PWA',
      'Installieren',
      'App',
      'Handy',
      'Smartphone',
      'iOS',
      'Android',
      'Desktop',
      'Electron',
      'Update',
    ],
    summary:
      'InstructorRoutePilot läuft als installierbare Progressive Web App (PWA) im Browser sowie als eigenständige Electron-Desktop-App.',
    steps: [
      'Öffnen Sie die Web-App auf Android/Desktop (Chrome/Edge) und klicken Sie auf „Als App installieren“ in der Seitenleiste oder Kopfzeile.',
      'Auf dem iPhone/iPad (Safari) tippen Sie auf „Teilen“ und anschließend auf „Zum Home-Bildschirm“.',
      'Erscheint nach einer neuen Version der Hinweis „Update verfügbar · Neu laden“, genügt ein Klick auf die Schaltfläche zum Aktualisieren.',
    ],
    tip: 'Im Menü „Einstellungen & Export“ sehen Sie jederzeit den aktuellen App-Modus (Electron Desktop-App, Installierte App oder Web-App).',
    deepLink: {
      role: 'instructor',
      tab: 'settings',
      label: 'Einstellungen öffnen',
    },
  },

  // =========================================================================
  // 2. Kalender & Verbund
  // =========================================================================
  {
    id: 'calendar-views-and-create',
    title: 'Terminkalender: Ansichten und neue Fahrstunde anlegen',
    roles: ['instructor'],
    category: 'calendar',
    keywords: [
      'Kalender',
      'Tag',
      'Woche',
      'Monat',
      'Karte',
      'Neue Fahrt',
      'Fahrt anlegen',
      'Termin',
    ],
    summary:
      'Im Terminkalender wechseln Sie flexibel zwischen Tages- & Routenkette, Wochenübersicht, Monatskalender und interaktiver Karte.',
    steps: [
      'Wählen Sie oben rechts über „Tag & Kette“, „Woche“, „Monat“ oder „Karte“ die gewünschte Perspektive.',
      'Klicken Sie auf „Fahrt anlegen“ oder auf einen Zeitslot im Kalender, um Schüler, Datum, Uhrzeit, Dauer, Kategorie und Fahrzeug festzulegen.',
      'Wählen Sie Start-/Abholort und Zielort (z. B. Zuhause, Filiale oder Treffpunkt) sowie den gewünschten Status.',
      'Speichern Sie den Termin – Konflikte mit bestehenden Fahrten oder Sperrzeiten werden automatisch geprüft.',
    ],
    tip: 'Bei Doppelstunden erhöhen Sie einfach die Dauer (z. B. 90 Minuten) oder setzen den Haken für zusammenhängende Einheiten.',
    deepLink: {
      role: 'instructor',
      tab: 'calendar',
      label: 'Kalender öffnen',
    },
  },
  {
    id: 'locked-rides-attach',
    title: 'Fixtermine (locked), Doppelstunden und Verbundstunden planen',
    roles: ['instructor'],
    category: 'calendar',
    keywords: [
      'locked',
      'Fixtermin',
      'fixiert',
      'anheften',
      'Doppelstunde',
      'Verbund',
      'Verbundstunde',
      'Prüfung',
      'Sonderfahrt',
    ],
    summary:
      'Fixierte Termine bleiben bei jeder KI-Planung unverändert stehen und dienen als Anker für davor und danach liegende Fahrten.',
    steps: [
      'Öffnen Sie eine bestehende Fahrstunde oder legen Sie eine neue Fahrt an.',
      'Setzen Sie den Status auf „Fixiert (locked)“ bzw. nutzen Sie die Sperr-Option am Termin.',
      'Aktivieren Sie bei Bedarf das Kennzeichen „Verbundstunde“ (z. B. bei anschließender Prüfung oder festem Sonderfahrten-Block).',
      'Starten Sie anschließend die KI-Planung: Die KI baut neue Vorschläge nahtlos rund um Ihre fixierten Termine auf.',
    ],
    tip: 'Fixieren Sie Prüfungsfahrten und fest vereinbarte Sonderfahrten frühzeitig als „locked“, damit die KI nur noch offene Lücken optimiert.',
    deepLink: {
      role: 'instructor',
      tab: 'calendar',
      label: 'Zum Terminkalender',
    },
  },
  {
    id: 'lesson-status-complete',
    title: 'Fahrten als absolviert markieren und Zähler automatisch erhöhen',
    roles: ['instructor'],
    category: 'calendar',
    keywords: [
      'completed',
      'absolviert',
      'wahrgenommen',
      'bestätigt',
      'Entwurf',
      'draft',
      'no_show',
      'Zähler',
      'B197',
    ],
    summary:
      'Sobald eine Fahrt als „absolviert“ markiert wird, zählt sie automatisch auf das passende Ausbildungskonto des Fahrschülers.',
    steps: [
      'Öffnen Sie den Termin nach der Fahrt im Kalender (Tages- oder Wochenansicht).',
      'Ändern Sie den Status auf „Absolviert (completed)“.',
      'Je nach eingestellter Kategorie (Allgemein, Überland, Autobahn, Nachtfahrt oder klassenspezifisch) wird automatisch der passende Zähler erhöht.',
      'Bei Schülern der Klasse B197 rückt zudem der Fortschritt Richtung Schaltfahrzeug-Wechsel um einen Termin weiter.',
    ],
    tip: 'Entwürfe („draft“) aus dem KI-Planer zählen noch nicht als feste Zusagen und blockieren auf Wunsch erst nach Bestätigung.',
    deepLink: {
      role: 'instructor',
      tab: 'calendar',
      label: 'Termine prüfen',
    },
  },
  {
    id: 'cancel-vs-delete',
    title: 'Unterschied zwischen „Absagen (cancelled)“ und „Löschen“',
    roles: ['instructor'],
    category: 'calendar',
    keywords: [
      'Absagen',
      'cancelled',
      'Stornieren',
      'Löschen',
      'Entfernen',
      'no_show',
      'Nicht erschienen',
      'Historie',
    ],
    summary:
      'Abgesagte Fahrten bleiben als nachvollziehbare Historie erhalten, während Löschen den Datensatz dauerhaft entfernt.',
    steps: [
      'Nutzen Sie „Abgesagt (cancelled)“, wenn ein Termin vereinbart war, aber von Schüler oder Fahrschule abgesagt wurde.',
      'Nutzen Sie „Nicht erschienen (no_show)“, wenn ein Schüler unentschuldigt gefehlt hat.',
      'Abgesagte oder als „no_show“ markierte Fahrten geben Zeitfenster und Fahrzeug in der Tagesplanung wieder frei und erhöhen keine Ausbildungszähler.',
      'Verwenden Sie „Löschen“ nur bei versehentlich falsch angelegten Entwürfen oder Test-Terminen.',
    ],
    tip: 'Auch Schüler können kommende Fahrten im Schüler-Portal absagen – diese erscheinen dann im Kalender deutlich als abgesagt.',
    deepLink: {
      role: 'instructor',
      tab: 'calendar',
      label: 'Kalender öffnen',
    },
  },
  {
    id: 'day-route-chain',
    title: 'Tages-Routenkette, Übergabeorte und Leerfahrten verstehen',
    roles: ['instructor'],
    category: 'calendar',
    keywords: [
      'Routenkette',
      'Kette',
      'Übergabe',
      'handoff',
      'meeting_point',
      'Treffpunkt',
      'Leerfahrt',
      'Puffer',
    ],
    summary:
      'In der Ansicht „Tag & Kette“ zeigt InstructorRoutePilot die räumliche Reihenfolge aller Stopps vom Tagesstart bis zum Feierabend.',
    steps: [
      'Wählen Sie im Kalender die Ansicht „Tag & Kette“ und das gewünschte Datum.',
      'Prüfen Sie pro Fahrt Abholort, Zielort, eingesetztes Fahrzeug (inkl. Anhänger/Begleitfahrzeug) und geschätzte Wegezeit zwischen zwei Terminen.',
      'Nutzen Sie den Ortstyp „Übergabe (handoff)“ oder „Treffpunkt“, wenn der nächste Schüler direkt am Absetzpunkt des vorherigen zusteigt.',
      'Bei Wechsel auf ein anderes Fahrzeug warnt die Ansicht automatisch, wenn der konfigurierte Wechselpuffer unterschritten wird.',
    ],
    tip: 'Direkte Übergaben zwischen zwei Schülern („handoff“) reduzieren Leerfahrten und sparen täglich wertvolle Fahrzeit.',
    deepLink: {
      role: 'instructor',
      tab: 'calendar',
      label: 'Zur Tageskette',
    },
  },

  // =========================================================================
  // 3. KI-Planung
  // =========================================================================
  {
    id: 'ai-planner-workflow',
    title: 'KI-Planer: Optimierten Wochen- oder Tagesplan erzeugen',
    roles: ['instructor'],
    category: 'ai-planner',
    keywords: [
      'KI-Planer',
      'KI-Planung',
      'Optimierung',
      'Automatikplanung',
      'Entwurf',
      'Vorschlag',
      'Zeitraum',
    ],
    summary:
      'Der KI-Planer erstellt anhand von Schüler-Zeitfenstern, Entfernungen, Fahrzeugpool und Fixterminen einen konkreten Fahrplan-Entwurf.',
    steps: [
      'Öffnen Sie den Tab „KI-Planer“ und legen Sie Start- und Enddatum („Zeitraum von / bis“) fest.',
      'Prüfen Sie die gewünschten Kategorien (Allgemeine Stunden und/oder Sonderfahrten) sowie ob Doppelstunden/Blöcke bevorzugt werden sollen.',
      'Optional können Sie einzelne Schüler priorisieren oder besondere Hinweise ergänzen.',
      'Klicken Sie auf „KI-Plan generieren“, prüfen Sie alle vorgeschlagenen Fahrten inklusive Begründung und übernehmen Sie passende Vorschläge in den Kalender.',
    ],
    tip: 'Der KI-Planer erstellt zunächst unverbindliche Vorschläge – erst beim Übernehmen werden Termine in Ihrem Kalender gespeichert.',
    deepLink: {
      role: 'instructor',
      tab: 'planner',
      label: 'KI-Planer öffnen',
    },
  },
  {
    id: 'ai-special-rides',
    title: 'Sonderfahrten gezielt in der KI-Planung berücksichtigen',
    roles: ['instructor'],
    category: 'ai-planner',
    keywords: [
      'Sonderfahrten',
      'Überland',
      'Überlandfahrt',
      'Autobahn',
      'Autobahnfahrt',
      'Nachtfahrt',
      'Beleuchtungsfahrt',
      'Pflichtstunden',
      'Block',
    ],
    summary:
      'Im KI-Planer wählen Sie gezielt aus, welche Sonderfahrten-Kategorien neben allgemeinen Übungsstunden eingeplant werden dürfen.',
    steps: [
      'Aktivieren Sie im KI-Planer neben „Allgemeine Fahrstunde“ die gewünschten Häkchen für Überlandfahrt, Autobahnfahrt, Nacht-/Dunkelheitsfahrt oder Klassen-Sonderfahrt.',
      'Optional aktivieren Sie die Block-Präferenz, damit Sonderfahrten nach Möglichkeit als zusammenhängende Einheiten (z. B. 2–3 Einheiten am Stück) vorgeschlagen werden.',
      'Die KI berücksichtigt automatisch die offenen Rest-Sollstunden jedes Schülers gemäß seiner Führerscheinklasse.',
    ],
    tip: 'Bei Klasse BE (3 Überland, 1 Autobahn, 1 Nacht) oder Klasse AM (keine Standard-Pflichtsonderfahrten) kennt die Planung automatisch die passenden Kontingente.',
    deepLink: {
      role: 'instructor',
      tab: 'planner',
      label: 'Sonderfahrten planen',
    },
  },
  {
    id: 'ai-night-darkness',
    title: 'Saisonale Dunkelheitszeiten für Nachtfahrten im KI-Planer',
    roles: ['instructor'],
    category: 'ai-planner',
    keywords: [
      'Nachtfahrt',
      'Dunkelheit',
      'Sonnenuntergang',
      'Dämmerung',
      'saisonal',
      'Beleuchtungsfahrt',
      'Winter',
      'Sommer',
    ],
    summary:
      'Beleuchtungs- und Nachtfahrten schlägt der KI-Planer automatisch nur in realistischen Dämmerungs- und Dunkelheitsfenstern passend zur Jahreszeit vor.',
    steps: [
      'Hinterlegen Sie GPS-Standorte für Filiale/Wohnort, damit die geografische Lage berücksichtigt werden kann.',
      'Aktivieren Sie im KI-Planer die Kategorie „Nacht-/Dunkelheitsfahrt“.',
      'Stellen Sie sicher, dass Ihre Wochenarbeitszeiten in den Regeln bis in die Abend- oder frühen Morgenstunden reichen und Schüler passende Abend-Zeitfenster eingetragen haben.',
    ],
    tip: 'Im Sommer verschiebt sich das Dunkelheitsfenster deutlich in den späten Abend (oft nach 21:00 Uhr), während im Winter bereits ab dem späten Nachmittag Nachtfahrten möglich sind.',
    deepLink: {
      role: 'instructor',
      tab: 'planner',
      label: 'Zum KI-Planer',
    },
  },
  {
    id: 'ai-privacy-eu-proxy',
    title: 'DSGVO-Schutz: Pseudonymisierung über den EU-Server vor KI-Aufruf',
    roles: ['instructor', 'admin'],
    category: 'ai-planner',
    keywords: [
      'DSGVO',
      'Datenschutz',
      'Anonymisierung',
      'Pseudonymisierung',
      'EU-Server',
      'OpenRouter',
      'S#',
      'F#',
      'X#',
      'H1',
    ],
    summary:
      'Es werden niemals Klarnamen, E-Mail-Adressen oder vollständige Privatadressen von Fahrschülern an externe KI-Modelle gesendet.',
    steps: [
      'Vor der Anfrage ersetzt Ihr eigener EU-Backend-Server alle Schüler durch Codes wie S1, S2…, Filialen durch F1, F2…, sonstige Orte durch X1… und Ihren Wohnort durch H1.',
      'An das KI-Modell gehen ausschließlich Koordinaten/Fahrzeiten, Zeitfenster, Fahrzeug-IDs und Trainingscodes.',
      'Erst nach Rückkehr der KI-Antwort übersetzt Ihr Server die Codes wieder zurück in echte Namen und Termine.',
    ],
    tip: 'Der OpenRouter API-Key liegt verschlüsselt auf dem EU-Server und wird nie an Browser oder Schüler-Clients übertragen.',
    deepLink: {
      role: 'instructor',
      tab: 'planner',
      label: 'KI-Planer öffnen',
    },
  },
  {
    id: 'ai-debug-and-review',
    title: 'KI-Vorschläge prüfen, selektiv übernehmen & Debug-Antwort nutzen',
    roles: ['instructor'],
    category: 'ai-planner',
    keywords: [
      'Vorschlag',
      'Übernehmen',
      'Verwerfen',
      'Debug',
      'Prompt',
      'Warnung',
      'Rohantwort',
      'Prüfen',
    ],
    summary:
      'Jeder KI-Plan lässt sich Fahrt für Fahrt prüfen, einzeln abwählen und bei Bedarf über die Debug-Ansicht nachvollziehen.',
    steps: [
      'Prüfen Sie nach dem Lauf jede vorgeschlagene Fahrt in der Ergebnisliste inklusive Fahrzeug, Kategorie und Routenhinweis.',
      'Entfernen Sie unerwünschte Vorschläge oder übernehmen Sie den Plan als Entwürfe bzw. bestätigte Termine in den Kalender.',
      'Falls die KI weniger Fahrten als erwartet vorschlägt, öffnen Sie unterhalb den Bereich „Debug-Details“ (Prompt/Rohantwort/Hinweise), um z. B. fehlende Zeitfenster oder Konflikte zu erkennen.',
    ],
    tip: 'Wenn ein Termin nicht geplant wurde, fehlt meist entweder ein freies Schüler-Zeitfenster im gewählten Zeitraum oder kein kompatibles Fahrzeug hat zu der Uhrzeit frei.',
    deepLink: {
      role: 'instructor',
      tab: 'planner',
      label: 'Vorschläge prüfen',
    },
  },

  // =========================================================================
  // 4. Fahrzeuge & Klassen
  // =========================================================================
  {
    id: 'vehicle-pool-setup',
    title: 'Variabler Fahrzeugpool: Fahrzeuge, Getriebe & Klassen verwalten',
    roles: ['instructor'],
    category: 'vehicles-classes',
    keywords: [
      'Fahrzeug',
      'Fahrzeugpool',
      'Fuhrpark',
      'Kennzeichen',
      'RMB 828',
      'RMB 833',
      'Schalter',
      'Automatik',
      'car_manual',
      'car_automatic',
      'motorcycle',
      'trailer',
      'support_vehicle',
    ],
    summary:
      'Statt fest einprogrammierter Kennzeichen (wie z. B. RMB 828 oder RMB 833 als Beispiele) pflegen Sie Ihren gesamten Fuhrpark flexibel selbst.',
    steps: [
      'Öffnen Sie „Fahrzeuge & Regeln“ und klicken Sie im Bereich „Fahrzeugpool“ auf „Fahrzeug hinzufügen“.',
      'Vergeben Sie Bezeichnung/Kennzeichen, Fahrzeugtyp (PKW Schalter, PKW Automatik, Motorrad/Zweirad, Anhänger oder Begleit-/Transportfahrzeug) und Getriebeart.',
      'Markieren Sie alle geeigneten Führerscheinklassen (B, B197, B78, BE, A, A2, A1, AM) und wählen Sie optional das Depot/die Heimatfiliale.',
      'Legen Sie bei Bedarf eine Wunschfarbe für die Kartendarstellung sowie die Option „Auch privat genutzt“ fest.',
    ],
    tip: 'Legen Sie jedes Ausbildungsfahrzeug inklusive Zweirädern, Anhängern und Begleitfahrzeug einzeln an – sowohl der manuelle Kalender als auch die KI nutzen diesen Pool direkt.',
    deepLink: {
      role: 'instructor',
      tab: 'rules',
      label: 'Zum Fahrzeugpool',
    },
  },
  {
    id: 'vehicle-combinations-be-a',
    title: 'Gespanne (BE) und Zweirad-Kombinationen (Klasse A) planen',
    roles: ['instructor'],
    category: 'vehicles-classes',
    keywords: [
      'Gespann',
      'Anhänger',
      'BE',
      'Zugfahrzeug',
      'Motorrad',
      'Zweirad',
      'Begleitfahrzeug',
      'Klasse A',
      'A2',
      'A1',
      'AM',
      'Depot',
    ],
    summary:
      'Für Anhängerfahrten (BE) oder Zweiradausbildung (A/A2/A1/AM) lassen sich zwei Fahrzeuge gleichzeitig als Kombination einer Fahrt zuordnen.',
    steps: [
      'Legen Sie im Fahrzeugpool sowohl das Zugfahrzeug/Ausbildungs-Zweirad als auch den Anhänger bzw. das Begleitfahrzeug separat an.',
      'Hinterlegen Sie beim Anhänger oder Spezialfahrzeug das passende Depot (Standortfiliale).',
      'Wählen Sie beim Anlegen einer Fahrt das Hauptfahrzeug (z. B. Zugfahrzeug oder Motorrad) und optional das zweite Fahrzeug (Anhänger oder Begleitfahrzeug) aus.',
      'In der Tageskette und im Kalender wird die Kombination kompakt zusammen angezeigt (z. B. „Zugfahrzeug + Anhänger“) und beide Fahrzeuge sind in dieser Zeit belegt.',
    ],
    tip: 'Auch im KI-Planer berücksichtigt das System Gespann- und Zweirad-Kombinationen automatisch inklusive möglicher Depotwege.',
    deepLink: {
      role: 'instructor',
      tab: 'rules',
      label: 'Fahrzeuge konfigurieren',
    },
  },
  {
    id: 'b197-switch-rule',
    title: 'B197-Wechsel auf Schaltfahrzeug (Standard ab dem 5. Termin)',
    roles: ['instructor', 'student'],
    category: 'vehicles-classes',
    keywords: [
      'B197',
      'B 197',
      'Automatik',
      'Schalter',
      'Schaltgetriebe',
      '5. Termin',
      'Wechselschwelle',
      'Getriebe',
      'RMB 828',
      'RMB 833',
    ],
    summary:
      'Bei der Klasse B197 beginnt die Ausbildung auf einem Automatikfahrzeug und wechselt ab der konfigurierten Schwelle (Standard: 5. Termin) auf ein Schaltfahrzeug.',
    steps: [
      'Unter „Fahrzeuge & Regeln“ finden Sie das Feld „B197: Schalter ab Termin Nr.“ (Standardwert: 5).',
      'Für Schüler der Klasse B197 schlägt die App vor Erreichen dieser Schwelle automatisch ein kompatibles Automatikfahrzeug vor.',
      'Ab dem konfigurierten Termin (Standard: nach 4 absolvierten allgemeinen Stunden) wechselt die Empfehlung und KI-Planung automatisch auf ein Schaltfahrzeug (sofern mindestens eines im Pool aktiv ist).',
      'Abweichungen pro Schüler können Sie jederzeit in den Schüler-Stammdaten per Fahrzeugvorgabe übersteuern.',
    ],
    tip: 'Bereits zuvor absolvierte allgemeine Stunden aus Altdaten können Sie beim Schüler manuell eintragen – der B197-Zähler übernimmt diesen Stand sofort.',
    deepLink: {
      role: 'instructor',
      tab: 'rules',
      label: 'B197-Regel anpassen',
    },
  },
  {
    id: 'private-vehicle-home-anchor',
    title: 'Privat genutztes Fahrschulauto & Start ab Wohnort (H1)',
    roles: ['instructor'],
    category: 'vehicles-classes',
    keywords: [
      'Privatfahrzeug',
      'privat',
      'Wohnort',
      'Fahrlehrer-Wohnort',
      'H1',
      'Startpunkt',
      'Feierabend',
      'Filiale',
    ],
    summary:
      'Wird ein Fahrschulwagen vom Fahrlehrer auch privat gefahren, startet der Arbeitstag direkt ab Ihrem Wohnort statt erst an einer Filiale.',
    steps: [
      'Hinterlegen Sie unter „Fahrzeuge & Regeln“ ganz oben Ihre private Wohnadresse („Wohnort des Fahrlehrers“) – die GPS-Koordinaten werden beim Speichern ermittelt.',
      'Öffnen Sie das entsprechende Fahrzeug im Fahrzeugpool und aktivieren Sie die Option für private Nutzung.',
      'Ist die erste Fahrt des Tages mit einem Privatfahrzeug geplant, nutzen KI-Planer, Tageskette und Routenkarte automatisch Ihren Wohnort (H / H1) als Startpunkt.',
      'Bei Fahrzeugen ohne Privatnutzung startet und endet die Route an der zugewiesenen Fahrschul-Filiale.',
    ],
    tip: 'Wenn keine Filialen oder Startpunkte mehr fehlen, plant die KI auch den Feierabend bei Privatfahrzeugen bevorzugt wieder in Richtung Ihres Wohnorts.',
    deepLink: {
      role: 'instructor',
      tab: 'rules',
      label: 'Wohnort & Fahrzeuge öffnen',
    },
  },
  {
    id: 'vehicle-colors-and-switch-buffer',
    title: 'Individuelle Fahrzeugfarben & Fahrzeugwechsel-Puffer festlegen',
    roles: ['instructor'],
    category: 'vehicles-classes',
    keywords: [
      'Farbe',
      'Fahrzeugfarbe',
      'Kartenfarbe',
      'Wechselpuffer',
      'Puffer',
      'Minuten',
      'Fahrzeugwechsel',
    ],
    summary:
      'Jedes Fahrzeug erhält eine frei wählbare Farbe für Routenkarte und Legende sowie einen Mindestpuffer bei Fahrzeugwechseln am selben Tag.',
    steps: [
      'Klicken Sie im Fahrzeugpool beim gewünschten Fahrzeug auf „Bearbeiten“ und wählen Sie über den Farbwähler die Kennfarbe für die Karte.',
      'Stellen Sie im Abschnitt „B197-Getriebelogik, Arbeitszeitkorridor & Feiertage“ den Fahrzeugwechsel-Puffer in Minuten ein.',
      'Speichern Sie über „Regeln speichern“ – bei knappen Wechseln zwischen zwei unterschiedlichen Fahrzeugen werden Sie fortan direkt gewarnt.',
    ],
    tip: 'Vergeben Sie kontrastreiche Farben für Ihre häufigsten Fahrzeuge (z. B. Automatik vs. Schalter vs. Motorrad), um Fahrzeugwechsel auf der Karte auf einen Blick zu erkennen.',
    deepLink: {
      role: 'instructor',
      tab: 'rules',
      label: 'Farben & Puffer einstellen',
    },
  },
  {
    id: 'working-hours-holidays',
    title: 'Arbeitszeiten, Tagespausen, Urlaube und Bundesland-Feiertage',
    roles: ['instructor'],
    category: 'vehicles-classes',
    keywords: [
      'Arbeitszeit',
      'Pause',
      'Mittagspause',
      'Urlaub',
      'Sperrtag',
      'Feiertag',
      'Bundesland',
      'Wochenplan',
    ],
    summary:
      'Wochenarbeitszeiten, optionale Pausenfenster, Urlaube und gesetzliche Feiertage verhindern automatisch Fehlplanungen an arbeitsfreien Zeiten.',
    steps: [
      'Definieren Sie unter „Fahrzeuge & Regeln“ je Wochentag (Mo–So), ob gearbeitet wird und von wann bis wann Termine stattfinden dürfen.',
      'Wählen Sie Ihr Bundesland aus, damit bewegliche und feste gesetzliche Feiertage automatisch im Kalender markiert und in der KI-Planung blockiert werden.',
      'Tragen Sie im Bereich „Urlaube & individuelle Sperrtage“ längere Abwesenheiten oder Prüfungstage ein.',
    ],
    tip: 'Prüfen Sie vor einem Urlaubszeitraum die Blockierung, damit KI-Läufe über das Monatsende hinweg keine Schüler in Ihre freien Tage legen.',
    deepLink: {
      role: 'instructor',
      tab: 'rules',
      label: 'Arbeitszeiten & Feiertage',
    },
  },

  // =========================================================================
  // 5. Fahrschüler & Ausbildung
  // =========================================================================
  {
    id: 'student-create-and-classes',
    title: 'Fahrschüler anlegen, Führerscheinklasse & Fahrzeugvorgabe wählen',
    roles: ['instructor'],
    category: 'students',
    keywords: [
      'Fahrschüler',
      'Schüler',
      'anlegen',
      'Klasse',
      'B',
      'B197',
      'B78',
      'BE',
      'A',
      'A2',
      'A1',
      'AM',
      'Abholort',
      'Fahrzeugvorgabe',
    ],
    summary:
      'Für jeden Fahrschüler hinterlegen Sie Klasse, Adresse, bevorzugten Abholort und optionale feste Fahrzeugvorgaben.',
    steps: [
      'Öffnen Sie „Fahrschüler“ und klicken Sie auf „Schüler anlegen“.',
      'Geben Sie Name, Klasse (B, B197, B78, BE, A, A2, A1 oder AM), Status (aktiv/pausiert/abgeschlossen) und Abholadresse ein.',
      'Wählen Sie bei Bedarf eine feste Fahrzeugvorgabe („Immer Automatik“, „Immer Schalter“ oder ein konkretes Fahrzeug) oder belassen Sie die automatische Klassen-/B197-Logik.',
      'Speichern Sie den Datensatz – die GPS-Koordinaten der Adresse werden automatisch ermittelt.',
    ],
    tip: 'Für pausierte oder fertig ausgebildete Schüler setzen Sie den Status auf „Pausiert“ bzw. „Abgeschlossen“, damit sie bei der KI-Planung nicht mehr vorgeschlagen werden.',
    deepLink: {
      role: 'instructor',
      tab: 'students',
      label: 'Zur Schülerverwaltung',
    },
  },
  {
    id: 'student-counters-manual',
    title: 'Stundenzähler (Allgemein & Sonderfahrten) und manuelle Korrektur',
    roles: ['instructor'],
    category: 'students',
    keywords: [
      'Zähler',
      'Stundenstand',
      'Sonderfahrten',
      'Ist/Soll',
      'manuell',
      'korrigieren',
      'überschreiben',
      'Altliste',
      'Fahrschulwechsel',
      'Überland',
      'Autobahn',
      'Nacht',
    ],
    summary:
      'Allgemeine Übungsstunden und jede Sonderfahrten-Kategorie werden getrennt gezählt (Ist vs. Soll) und lassen sich jederzeit manuell korrigieren.',
    steps: [
      'Öffnen Sie den gewünschten Fahrschüler unter „Fahrschüler“.',
      'Sie sehen getrennt die Anzahl der allgemeinen Stunden sowie pro Sonderfahrt-Typ den aktuellen Stand im Vergleich zum Pflichtkontingent (z. B. Überland 2/5, Autobahn 0/4, Nacht 0/3).',
      'Um Vorstunden aus einer Papierliste oder nach Fahrschulwechsel nachzutragen, passen Sie die Zahlenwerte direkt in den Zählerfeldern des Schülers an und speichern.',
      'Künftig erhöhen alle im Kalender auf „Absolviert“ gesetzten Fahrten diese Zähler automatisch weiter.',
    ],
    tip: 'Eine nachträgliche manuelle Korrektur beeinflusst auch sofort die B197-Schaltphase sowie den offenen Sonderfahrten-Bedarf im KI-Planer.',
    deepLink: {
      role: 'instructor',
      tab: 'students',
      label: 'Schülerzähler bearbeiten',
    },
  },
  {
    id: 'student-invite-links',
    title: 'Fahrschüler sicher per Einmal-Einladungslink registrieren',
    roles: ['instructor'],
    category: 'students',
    keywords: [
      'Einladung',
      'Einladungslink',
      'Registrierung',
      'Portal-Zugang',
      'Account',
      'Schülerzugang',
      'Token',
      'Link kopieren',
    ],
    summary:
      'Für das Schüler-Portal vergeben Sie zeitlich begrenzte Einmal-Einladungslinks, mit denen der Schüler sein eigenes Passwort wählt.',
    steps: [
      'Öffnen Sie den gewünschten Fahrschüler in der Schülerverwaltung.',
      'Klicken Sie auf „Einladungslink erstellen“ (oder erneuern Sie bei Ablauf einen bestehenden Link).',
      'Kopieren Sie den erzeugten Einmal-Link und senden Sie ihn direkt an den Fahrschüler (z. B. per WhatsApp/E-Mail).',
      'Der Schüler öffnet den Link, bestätigt seine E-Mail/Daten und setzt ein eigenes sicheres Passwort (mindestens 10 Zeichen).',
    ],
    tip: 'Aus Sicherheitsgründen ist jeder Einladungslink nur einmal verwendbar und läuft automatisch ab – Klartext-Passwörter müssen Sie nie verschicken.',
    deepLink: {
      role: 'instructor',
      tab: 'students',
      label: 'Schüler einladen',
    },
  },
  {
    id: 'student-availability-windows',
    title: 'Schüler-Zeitfenster (Verfügbarkeiten) pflegen und prüfen',
    roles: ['instructor'],
    category: 'students',
    keywords: [
      'Zeitfenster',
      'Verfügbarkeit',
      'Wochentag',
      'Zeiten',
      'Schülerwunsch',
      'Schule',
      'Arbeit',
    ],
    summary:
      'Wöchentliche Zeitfenster zeigen exakt an, an welchen Tagen und zu welchen Uhrzeiten ein Fahrschüler für Fahrstunden verfügbar ist.',
    steps: [
      'Öffnen Sie einen Fahrschüler und wechseln Sie zu dessen wöchentlichen Zeitfenstern.',
      'Fügen Sie pro Wochentag ein oder mehrere Zeitfenster (z. B. Montag 15:30–19:00) hinzu oder passen Sie bestehende Fenster an.',
      'Fahrschüler mit Portalzugang können ihre Zeitfenster zudem selbst im Schüler-Portal aktualisieren.',
    ],
    tip: 'Tragen Sie realistische Puffer nach Schul- oder Arbeitsende ein, damit die KI Abholorte ohne Verspätungsrisiko verketten kann.',
    deepLink: {
      role: 'instructor',
      tab: 'students',
      label: 'Zeitfenster öffnen',
    },
  },
  {
    id: 'student-geocoding',
    title: 'Automatisches GPS-Geocoding & Sammel-Ermittlung für Adressen',
    roles: ['instructor'],
    category: 'students',
    keywords: [
      'GPS',
      'Geocoding',
      'Koordinaten',
      'Adresse',
      'Karte',
      'Fehlende GPS',
      'Entfernung',
    ],
    summary:
      'Beim Speichern einer Adresse fragt die App automatisch die GPS-Koordinaten ab – fehlende Koordinaten lassen sich per Klick nachermitteln.',
    steps: [
      'Geben Sie die Adresse möglichst im einzeiligen Format „Straße Hausnummer, PLZ Ort“ ein.',
      'Beim Speichern ermittelt InstructorRoutePilot die Position automatisch im Hintergrund, ohne dass Sie Koordinaten manuell eintippen müssen.',
      'Sollten bei importierten Schülern noch Koordinaten fehlen, klicken Sie in der Schüler-Toolbar oben auf „Fehlende GPS-Daten ermitteln“.',
    ],
    tip: 'Prüfen Sie in den „Einstellungen & Export“ den Geocoding-Datenschutzmodus (genaue Adresse vs. nur PLZ & Ort).',
    deepLink: {
      role: 'instructor',
      tab: 'students',
      label: 'Schüleradressen prüfen',
    },
  },

  // =========================================================================
  // 6. Standorte & Karte
  // =========================================================================
  {
    id: 'branches-auto-gps',
    title: 'Fahrschul-Filialen verwalten (inkl. automatischem GPS-Abruf)',
    roles: ['instructor'],
    category: 'locations-map',
    keywords: [
      'Filiale',
      'Filialen',
      'Standort',
      'Hauptstelle',
      'Adresse',
      'GPS',
      'Farbe',
      'Depot',
    ],
    summary:
      'Filialen dienen als Start- und Endpunkte für Dienstfahrzeuge, als Sammelorte für Schüler und als Depots für Anhänger oder Motorräder.',
    steps: [
      'Öffnen Sie den Bereich „Filialen“ und klicken Sie auf „Neue Filiale“.',
      'Vergeben Sie Namen, Filialfarbe und die vollständige Adresse – die GPS-Koordinaten werden beim Speichern automatisch abgefragt.',
      'Markieren Sie eine Filiale bei Bedarf als Standard-Startpunkt für dienstliche Touren.',
    ],
    tip: 'Koordinatenfelder sind im Filial-Formular bewusst ausgeblendet – das automatische Geocoding übernimmt die exakte Verortung auf der Karte im Hintergrund.',
    deepLink: {
      role: 'instructor',
      tab: 'branches',
      label: 'Filialen öffnen',
    },
  },
  {
    id: 'route-map-dynamic-colors',
    title: 'Routenkarte: Dynamische Fahrzeugfarben, Legende & Marker',
    roles: ['instructor'],
    category: 'locations-map',
    keywords: [
      'Karte',
      'Routenkarte',
      'Farben',
      'Legende',
      'Marker',
      'Schalter',
      'Automatik',
      'Wohnort',
      'H',
      'Filiale',
    ],
    summary:
      'Die Routenkarte stellt nur die am gewählten Tag tatsächlich eingesetzten Fahrzeuge und Routenabschnitte farbig dar.',
    steps: [
      'Wechseln Sie im Terminkalender auf „Karte“ oder öffnen Sie die Tageskarten-Vorschau in der Tagesansicht.',
      'Jeder Streckenabschnitt und Stopp trägt die Kennfarbe des konkret zugeordneten Fahrzeugs (inkl. Gespann-/Begleitfahrzeug-Hinweisen).',
      'Die Kartenlegende unterhalb passt sich dynamisch an und zeigt nur die am Tag tatsächlich vorkommenden Fahrzeuge, Filialen sowie Ihren Wohnort-Marker (H).',
    ],
    tip: 'Wenn ein Fahrzeug keine eigene Wunschfarbe hat, vergibt die Karte automatisch konsistente Standardfarben pro Fahrzeugtyp.',
    deepLink: {
      role: 'instructor',
      tab: 'calendar',
      label: 'Karte im Kalender öffnen',
    },
  },
  {
    id: 'route-map-simulation-osrm',
    title: 'Tagessimulation auf der Karte & OSRM-Straßenrouting nutzen',
    roles: ['instructor'],
    category: 'locations-map',
    keywords: [
      'OSRM',
      'Simulation',
      'Tagessimulation',
      'Abspielen',
      'Straßenroute',
      'Luftlinie',
      'OpenStreetMap',
    ],
    summary:
      'Mit OSRM-Routing folgen die Linien realen Straßenverläufen; die Tagessimulation lässt Sie den gesamten Tagesablauf Schritt für Schritt abfahren.',
    steps: [
      'Aktivieren Sie unter „Einstellungen & Export“ die Option „Echte Straßenrouten über OSRM in Karte & KI-Planung nutzen“.',
      'Es werden dabei ausschließlich anonyme Koordinaten (Breiten-/Längengrad) ohne Namen an OSRM übertragen.',
      'Starten Sie in der Kartenansicht die Tagessimulation über die Play-Steuerung, um die Reihenfolge und Leerfahrten visuell zu prüfen.',
    ],
    tip: 'Bei kurzen Offline-Phasen oder fehlender OSRM-Erreichbarkeit fällt die Darstellung automatisch sicher auf geschätzte Streckenverläufe zurück.',
    deepLink: {
      role: 'instructor',
      tab: 'settings',
      label: 'Routing-Einstellungen',
    },
  },

  // =========================================================================
  // 7. Exporte & Sicherheit
  // =========================================================================
  {
    id: 'instructor-exports',
    title: 'Daten exportieren: CSV, iCal (.ics), JSON und Druckansicht',
    roles: ['instructor'],
    category: 'security-backup',
    keywords: [
      'Export',
      'CSV',
      'iCal',
      'ics',
      'JSON',
      'Drucken',
      'Kalenderabo',
      'Excel',
    ],
    summary:
      'Alle geplanten Fahrstunden lassen sich mit Fahrzeug- und Getriebeangaben jederzeit in gängige Formate exportieren.',
    steps: [
      'Wechseln Sie zu „Einstellungen & Export“.',
      'Wählen Sie „CSV exportieren“ für Excel/Steuerbüro, „iCal (.ics)“ für Outlook/Apple/Google Kalender oder „JSON-Export“ als vollständige strukturierte Datensicherung.',
      'Für den gedruckten Tages- oder Wochenplan nutzen Sie „Drucken“ bzw. die Druckfunktion im Kalender.',
    ],
    tip: 'Für eine vollständige serverseitige Datenbanksicherung inklusive aller Konten wenden Sie sich an den Administrator („Backup & Restore“).',
    deepLink: {
      role: 'instructor',
      tab: 'settings',
      label: 'Zu den Exporten',
    },
  },
  {
    id: 'auth-security-lockout',
    title: 'Anmeldesicherheit, Passwortrichtlinie & temporäre Kontosperre',
    roles: ['instructor', 'student', 'admin'],
    category: 'security-backup',
    keywords: [
      'Passwort',
      'Sicherheit',
      'Lockout',
      'Sperre',
      '423',
      '429',
      'Rate-Limit',
      'Argon2',
      'Abmelden',
      'Login',
      'Brute-Force',
    ],
    summary:
      'Mehrstufiger Brute-Force-Schutz, starke Passwörter (ab 10 Zeichen) und rotierende Sitzungen schützen alle Konten vor unbefugtem Zugriff.',
    steps: [
      'Verwenden Sie ein starkes Passwort mit 10 bis 128 Zeichen (möglichst Passphrase aus mehreren Wörtern, Zahlen oder Sonderzeichen).',
      'Nach 5 fehlgeschlagenen Login-Versuchen wird das Konto vorübergehend für mindestens 15 Minuten geschützt gesperrt (bei wiederholten Fehlversuchen verlängert sich die Wartezeit).',
      'Ihr aktuelles Passwort können Sie jederzeit selbst in den Einstellungen bzw. im Profil (Schüler) oder unter „Metriken & Passwort“ (Admin) ändern.',
    ],
    tip: 'Sollte ein Fahrlehrer oder Schüler gesperrt sein, hilft abwarten bis Ablauf der angezeigten Wartezeit oder ein Passwort-Reset durch den Admin.',
    deepLink: {
      role: 'instructor',
      tab: 'settings',
      label: 'Passwort & Einstellungen',
    },
  },
  {
    id: 'backup-restore',
    title: 'Server-Backups erstellen, herunterladen & Zeitplan (Retention) pflegen',
    roles: ['admin'],
    category: 'security-backup',
    keywords: [
      'Backup',
      'Sicherung',
      'Off-Site',
      'Zeitplan',
      'Retention',
      'pg_dump',
      'SHA-256',
      'Restore',
      'Herunterladen',
    ],
    summary:
      'Im Admin-Bereich erstellen Sie konsistente PostgreSQL-Backups mit SHA-256-Prüfsumme und steuern automatische Zeitpläne sowie Aufbewahrung.',
    steps: [
      'Öffnen Sie in der Admin-Zentrale den Tab „Backup & Restore“.',
      'Klicken Sie auf „Jetzt auf Server sichern“ für einen sofortigen Snapshot oder auf „Sichern & im Browser herunterladen (Off-Site)“, um zusätzlich eine lokale Kopie abzulegen.',
      'Konfigurieren Sie rechts unter „Konfigurierbare Backup-Regeln & Retention Policy“ den Zeitplan (Intervall in Stunden) und die maximale Anzahl aufbewahrter Sicherungen.',
      'Ältere reguläre Sicherungen oberhalb der Aufbewahrungsgrenze werden automatisch bereinigt; Pre-Restore-Schutzbackups bleiben erhalten.',
    ],
    tip: 'Laden Sie vor größeren Server-Updates zusätzlich eine aktuelle `.dump`-Datei über die Off-Site-Funktion auf einen externen Speicher herunter.',
    deepLink: {
      role: 'admin',
      tab: 'backups',
      label: 'Backup & Restore öffnen',
    },
  },
  {
    id: 'admin-backup-verify-restore',
    title: 'Isolierter Test-Restore (Verify), Upload-Restore & Pre-Restore-Schutz',
    roles: ['admin'],
    category: 'security-backup',
    keywords: [
      'Verify',
      'Test-Restore',
      'Wiederherstellen',
      'Restore',
      'Upload',
      'Pre-Restore',
      'Wartungsmodus',
      'Prüfsumme',
    ],
    summary:
      'Jedes Backup kann vorab risikofrei in einer temporären Datenbank verifiziert werden; vor jedem echten Restore erstellt das System automatisch ein Schutzbackup.',
    steps: [
      'Prüfen Sie ein vorhandenes Backup über „Test-Restore (Verify)“: Die Integrität und das Einspielen werden isoliert getestet, ohne Produktivdaten zu verändern.',
      'Für eine Wiederherstellung vom Server wählen Sie bei dem gewünschten Snapshot „Wiederherstellen“ und bestätigen die Sicherheitsabfrage.',
      'Für eine externe `.dump`-, `.sql`- oder `.sql.gz`-Datei (bis 50 MB) nutzen Sie „Eigene Backup-Datei hochladen & wiederherstellen“.',
      'Während des Restores aktiviert sich kurzzeitig der Wartungs- und Schreibschutzmodus und ein automatisches Pre-Restore-Backup sichert den vorherigen Stand.',
    ],
    tip: 'Führen Sie regelmäßig einen „Test-Restore“ durch, um sicherzustellen, dass archivierte Sicherungen im Ernstfall fehlerfrei einspielbar sind.',
    deepLink: {
      role: 'admin',
      tab: 'backups',
      label: 'Zur Backup-Verifikation',
    },
  },
  {
    id: 'admin-backup-breakglass',
    title: 'Notfall-Wiederherstellung per Server-CLI (Break-Glass) & Speicher-Monitor',
    roles: ['admin'],
    category: 'security-backup',
    keywords: [
      'Break-Glass',
      'CLI',
      'Notfall',
      'Speicherplatz',
      'VPS',
      'chmod',
      'Schema',
      'Migration',
      'Wartung',
    ],
    summary:
      'Falls die Web-Oberfläche nicht erreichbar sein sollte, stehen gewohnte Break-Glass-CLI-Befehle und eine VPS-Speicherüberwachung bereit.',
    steps: [
      'Im oberen Bereich von „Backup & Restore“ überwachen Sie den freien VPS-Speicherplatz, den genutzten Backup-Speicher, App-Version und Migrationsstand.',
      'Im unteren Abschnitt finden Sie kopierfertige Server-CLI-Kommandos für Notfälle („Break-Glass“) direkt per SSH auf dem VPS.',
      'Alle Dump-Dateien im Container-Verzeichnis sind mit restriktiven Rechten (`chmod 700/600`) gegen unbefugtes Lesen geschützt.',
    ],
    tip: 'Halten Sie den freien Speicher auf dem VPS stets deutlich über der Größe Ihrer letzten drei Dumps, damit automatische Pre-Restore-Sicherungen nie an Speichermangel scheitern.',
    deepLink: {
      role: 'admin',
      tab: 'backups',
      label: 'Status & CLI-Befehle',
    },
  },

  // =========================================================================
  // 8. Admin-Zentrale
  // =========================================================================
  {
    id: 'admin-openrouter-config',
    title: 'OpenRouter API-Key & Standard-KI-Modell zentral konfigurieren',
    roles: ['admin'],
    category: 'admin-portal',
    keywords: [
      'OpenRouter',
      'API-Key',
      'Modell',
      'KI-Modell',
      'Admin',
      'Verschlüsselt',
      'Verbindungstest',
    ],
    summary:
      'Als Administrator hinterlegen Sie zentral den OpenRouter-API-Key und das verwendete Sprachmodell für alle Fahrlehrer.',
    steps: [
      'Wechseln Sie in der Admin-Zentrale auf „OpenRouter API & Modell“.',
      'Tragen Sie bei Ersteinrichtung oder Wechsel einen gültigen API-Key (`sk-or-v1-…`) ein (leer lassen behält den bestehenden Key bei).',
      'Wählen oder testen Sie das gewünschte KI-Modell und speichern Sie die Konfiguration – der Key wird verschlüsselt in PostgreSQL abgelegt.',
    ],
    tip: 'Prüfen Sie nach einem Key-Wechsel die KI-Funktion direkt über einen kurzen Testlauf mit dem Test-Button.',
    deepLink: {
      role: 'admin',
      tab: 'ai',
      label: 'Zu OpenRouter & Modell',
    },
  },
  {
    id: 'admin-user-management',
    title: 'Admin: Fahrlehrer & Fahrschüler anlegen, zurücksetzen & löschen',
    roles: ['admin'],
    category: 'admin-portal',
    keywords: [
      'Benutzer',
      'Fahrlehrer',
      'Schüler',
      'Passwort zurücksetzen',
      'Löschen',
      'Konto anlegen',
      'Admin',
    ],
    summary:
      'In der Benutzerverwaltung legen Sie neue Fahrlehrer-Konten an, helfen bei vergessenen Passwörtern und bereinigen inaktive Accounts.',
    steps: [
      'Öffnen Sie den Tab „Fahrlehrer & Schüler“ und filtern oder suchen Sie nach Name, E-Mail oder Rolle.',
      'Legen Sie über „Benutzer anlegen“ bei Bedarf neue Fahrlehrer oder direkt Konten mit mindestens 10-stelligem Startpasswort an.',
      'Über „Passwort zurücksetzen“ vergeben Sie ein neues temporäres Passwort; „Löschen“ entfernt nach Bestätigung den Benutzer inklusive zugehöriger Daten.',
    ],
    tip: 'Vor dem endgültigen Löschen eines Fahrlehrer-Kontos empfiehlt sich immer ein kurzer manueller Server-Snapshot im Tab „Backup & Restore“.',
    deepLink: {
      role: 'admin',
      tab: 'users',
      label: 'Zur Benutzerverwaltung',
    },
  },
  {
    id: 'admin-metrics-password',
    title: 'System-Metriken einsehen und Admin-Passwort ändern',
    roles: ['admin'],
    category: 'admin-portal',
    keywords: [
      'Metriken',
      'Statistik',
      'Admin-Passwort',
      'Audit',
      'Sicherheit',
      'Passwort ändern',
    ],
    summary:
      'Der Tab „Metriken & Passwort“ liefert einen kompakten Überblick über Konten, geplante Fahrten sowie die eigene Passwortverwaltung.',
    steps: [
      'Öffnen Sie „Metriken & Passwort“ in der Admin-Zentrale.',
      'Prüfen Sie dort Systemzahlen und Aktivitäten auf einen Blick.',
      'Nutzen Sie die Karte zum Ändern Ihres Admin-Passworts (mind. 10 Zeichen) regelmäßig.',
    ],
    deepLink: {
      role: 'admin',
      tab: 'stats',
      label: 'Metriken & Passwort öffnen',
    },
  },

  // =========================================================================
  // 9. Schüler-Portal
  // =========================================================================
  {
    id: 'student-portal-lessons',
    title: 'Schüler-Portal: Fahrstunden, Fahrzeugzuordnung & Stundenstand sehen',
    roles: ['student'],
    category: 'student-portal',
    keywords: [
      'Schüler-Portal',
      'Fahrstunden',
      'Termine',
      'Fahrzeug',
      'B197',
      'Sonderfahrten',
      'Fortschritt',
    ],
    summary:
      'Im Tab „Fahrstunden“ siehst du alle kommenden Termine, das geplante Fahrzeug sowie deinen aktuellen Ausbildungsstand.',
    steps: [
      'Oben auf deiner Übersichts-Karte siehst du direkt deine nächste geplante Fahrzeugzuordnung (inkl. B197-Hinweis, ob Automatik oder Schaltfahrzeug vorgesehen ist).',
      'Darunter stehen deine bereits absolvierten allgemeinen Stunden sowie deine Sonderfahrten (Überland, Autobahn, Nachtfahrt im Ist/Soll-Vergleich).',
      'In der Terminliste siehst du Datum, Uhrzeit, Dauer, Treffpunkt/Abholort und Kategorie jeder kommenden Fahrstunde.',
    ],
    tip: 'Aktualisiere über das Pfeil-Symbol oben rechts bei Bedarf die Ansicht, um frisch freigegebene Termine deines Fahrlehrers sofort zu sehen.',
    deepLink: {
      role: 'student',
      tab: 'lessons',
      label: 'Zu meinen Fahrstunden',
    },
  },
  {
    id: 'student-portal-availability',
    title: 'Schüler-Portal: Eigene Zeitfenster (Verfügbarkeiten) eintragen',
    roles: ['student'],
    category: 'student-portal',
    keywords: [
      'Zeitfenster',
      'Verfügbarkeit',
      'Schule',
      'Arbeit',
      'Wann ich Zeit habe',
      'Speichern',
    ],
    summary:
      'Halte im Tab „Zeitfenster“ immer aktuell fest, an welchen Wochentagen und Uhrzeiten du fahren kannst.',
    steps: [
      'Wechsle auf den Tab „Zeitfenster“.',
      'Füge für jeden passenden Wochentag ein Zeitfenster mit Start- und Endzeit hinzu.',
      'Klicke unbedingt auf „Speichern“, damit dein Fahrlehrer die aktualisierten Zeiten direkt bei der nächsten Planung nutzen kann.',
    ],
    tip: 'Wenn sich dein Stundenplan oder Schichtdienst ändert, passe die Zeitfenster hier möglichst frühzeitig an.',
    deepLink: {
      role: 'student',
      tab: 'availability',
      label: 'Zeitfenster bearbeiten',
    },
  },
  {
    id: 'student-portal-cancel-profile',
    title: 'Schüler-Portal: Fahrstunde absagen & eigenes Passwort ändern',
    roles: ['student'],
    category: 'student-portal',
    keywords: [
      'Absagen',
      'Stornieren',
      'Krank',
      'Profil',
      'Passwort',
      'Adresse',
      'Abmelden',
    ],
    summary:
      'Sollte dir ein wichtiger Termin dazwischenkommen, kannst du eine kommende Fahrstunde rechtzeitig direkt im Portal absagen oder dein Passwort ändern.',
    steps: [
      'Öffne im Tab „Fahrstunden“ die betroffene Stunde und klicke auf „Absagen“ (mit Sicherheitsabfrage).',
      'Dein Fahrlehrer sieht die Absage sofort in seinem Kalender und kann die Lücke neu vergeben.',
      'Im Tab „Profil“ prüfst du deine hinterlegte Abholadresse und kannst jederzeit dein persönliches Passwort ändern.',
    ],
    tip: 'Bitte beachte die Absagefristen deiner Fahrschule und melde kurzfristige Ausfälle am besten zusätzlich telefonisch.',
    deepLink: {
      role: 'student',
      tab: 'profile',
      label: 'Zum Profil',
    },
  },
];
