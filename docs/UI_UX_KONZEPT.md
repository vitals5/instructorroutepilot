<p>
  <img src="../brands/logo-horizontal.png" alt="Fahrschulen RoutePilot" height="58" />
</p>

# Anzeige- & Bedienkonzept: „Ruhiges Fahrschul-Cockpit“ (`Fahrschulen RoutePilot v1.5.0+`)

## 1. Ausgangslage & Diagnose

Mit dem Ausbau der Plattform (KI-Planer, Fuhrpark & B197-Getriebelogik, Einladungs-Onboarding, Termin-E-Mails mit `.ics`-Anhang, Perioden-Exporte, DSGVO/AVV, SMTP- & KI-Administration) sind sehr viele Einstellungs- und Steuerungsmöglichkeiten entstanden. Dadurch traten drei typische Überladungs-Effekte auf:

1. **Visuelle Gleichförmigkeit („Weiß auf Grau“):** Fast jede Karte nutzte dieselbe weiße Fläche mit grauem Rahmen auf einheitlichem `#f8fafc`-Hintergrund. Wichtige Bereiche (z. B. KI-Planung vs. Kommunikation vs. Datenschutz vs. Gefahrenzone) ließen sich optisch kaum auf den ersten Blick unterscheiden.
2. **Vertikale Scroll-Überladung (Wall of Settings):** Ansichten wie *Einstellungen & Export*, *Fahrzeuge & Regeln* und das *Schüler-Modal* stapelten 4 bis 6 komplexe Sektionen bzw. über 20 Formularfelder untereinander.
3. **Hohe Textdichte bei Optionen:** Rohe Checkboxen mit langen Fließtexten ohne Status-Kopfzeile erforderten viel Leseaufwand beim schnellen Kontrollieren der aktuellen Konfiguration.

---

## 2. Gestaltungsprinzipien („Calm Cockpit“)

- **Ruhige Atmosphäre statt bunter Kacheln:** Der Grundton bleibt hell, seriös und augenschonend (`#f6f8fb` mit extrem dezenten radialen Farbwäschen), während **50er-/100er-Pastellakzente**, **3px-Kopfstreifen** und **4px-Statusleisten** Orientierung ohne Unruhe schaffen.
- **Semantische Farbsprache:** Jede Fachdomäne erhält eine feste, wiederkehrende Farbe in Navigation, Bereichs-Header, Kartenköpfen und Status-Badges.
- **Progressive Disclosure (Fokussierte Untertabs):** Lange Konfigurationsseiten und komplexe Modale werden in **3 bis 4 logische Themen-Tabs** mit sofort sichtbarer Status-Zusammenfassung (`SummaryStrip`) gegliedert.
- **Schaltbare Klarheit:** Wichtige Ein-/Aus-Einstellungen nutzen einheitliche **Switch-Karten (`ToggleOptionCard`)**, deren aktiver Zustand über den Rahmen, eine leichte Hintergrundtönung und einen modernen Schiebeschalter sofort erkennbar ist.

---

## 3. Semantisches Farb- & Grafiksystem

| Farbfamilie | Fachliche Bedeutung | Einsatzorte |
| :--- | :--- | :--- |
| **Teal (`teal`)** | Kernbetrieb & Kalender | Tageskalender, Primäraktionen, OSRM-Karten, Standard-Navigation |
| **Indigo (`indigo`)** | KI & Intelligenz | KI-Fahrtenplaner (3-Schritte-Workflow), Admin OpenRouter API/Temperatur/Reasoning, Fahrlehrer-Wohnort (`H1`), Nachtfahrten |
| **Sky (`sky`)** | Kommunikation & Portal | E-Mail-Erinnerungen, Sofort-Termin-E-Mails (`.ics`), SMTP-Einstellungen, Filialen, Autobahn-Fortschritt |
| **Emerald (`emerald`)** | Fuhrpark & Aktivstatus | Fahrzeugpool (mit individueller Fahrzeugfarbe als linker Akzentbalken), aktive Schüler, Überlandfahrten, Systemzustand/AVV bestätigt |
| **Amber (`amber`)** | Regeln, Exporte & Hinweise | Arbeitszeiten & B197-Wechselregeln, Zeitraum-Exporte (`.ics`/`.csv`/`.json`/A4), ausstehende Aktivierungen, Aufbewahrungsfristen |
| **Slate (`slate`)** | Sicherheit & Technik | Passwort-Änderung, Backup & Restore, Rechtliches/DSGVO |
| **Rose (`rose`)** | Sperrzeiten & Gefahrenzone | Urlaubs-/Sperrtage, Konto-Löschung (Art. 17 DSGVO), kritische Warnungen |

### Dezente grafische Elemente (`UiChrome.tsx`)
1. **Atmosphärischer Hintergrund (`.irp-shell-bg`, `.irp-auth-bg`):** Sehr zurückhaltende radiale Verläufe für räumliche Tiefe (beim Druck über `.no-print` und `@media print` automatisch neutralisiert).
2. **`SectionCard`:** Einheitliche Inhaltskarte mit 3px farbiger Oberkante, zartem Header-Verlauf (`from-<tone>-50/75 via-<tone>-50/25 to-white`) und getöntem Icon-Chip.
3. **`SummaryStrip` / `MetricChip`:** 4 kompakte Status-Kacheln am Seitenanfang (z. B. *Erinnerungen aktiv*, *Sofort-.ics ein/aus*, *Aktive Schüler*, *Tagesfahrten*), damit der aktuelle Zustand ohne Scrollen erfassbar ist.
4. **`SegmentedTabs`:** Aufgeräumte Tab-Leiste für Sub-Bereiche in *Einstellungen*, *Fahrzeuge & Regeln*, *Admin-Zentrale*, *Schüler-Portal* und *Schüler-Modal*.
5. **`ToggleOptionCard`:** Klickbare Optionskarte mit Schiebeschalter und dezenter Zustandstönung.
6. **`MiniProgressBar`:** Kompakte Fortschrittsbalken für Pflicht-Sonderfahrten (*Überland*, *Autobahn*, *Nacht*) auf Schülerkarten und im Schüler-Portal.

---

## 4. Überarbeitete Bedien- & Informationsarchitektur

### 4.1 Globale Navigation (`Sidebar` + `Header`)
- **Gruppierte Sidebar:** Trennung in *Tagesgeschäft* (Terminkalender, KI-Planer), *Stammdaten & Betrieb* (Fahrschüler, Filialen, Fahrzeuge & Regeln) sowie *System & Hilfe* (Einstellungen & Export, Hilfe & Handbuch).
- **Bereichs-Header:** Zeigt das passende Icon im Themenfarbton und die aktuelle KW/Datums-Pill.

### 4.2 Strukturierte Fachbereiche
1. **Terminkalender (`CalendarView`):** Tages-KPI-Leiste (*Aktive Fahrten*, *Ausbildungszeit*, *Fahrzeugwechsel*, *Absagen*) + 4px linker Farbakzent je Terminkarte in Fahrzeugfarbe (bei Absagen in Rose).
2. **KI-Planer (`AiPlannerView`):** Geführter **3-Schritte-Aufbau** (1. Zeitraum & Fahrten-Kategorien, 2. Fahrschüler-Auswahl, 3. Optionaler Hinweis & Berechnung) sowie klar strukturierter Übernahme-Bereich inkl. `.ics`-Versand-Option.
3. **Fahrschüler (`StudentsView`):**
   - `SummaryStrip` mit Kennzahlen (Aktive Schüler, Portal aktiv, Wartet auf Aktivierung, GPS fehlt).
   - Schülerkarten mit linker Status-Farbleiste (Emerald/Amber/Slate) und visuellen `MiniProgressBar`-Fortschrittsbalken für Sonderfahrten.
   - **Schüler-Modal in 3 fokussierten Tabs:** *Stammdaten & Adresse* · *Ausbildung & Fahrzeug* · *Portal & Zeitfenster* (inkl. automatischem Tab-Sprung bei Validierungshinweisen).
4. **Fahrzeuge & Regeln (`ScheduleRulesView`):**
   - `SummaryStrip` + **3 Sub-Tabs:** *Fuhrpark & Wohnort* · *Arbeitszeit & B197* · *Urlaub & Sperrtage*.
   - Fahrzeuge erhalten eine linke Akzentleiste in ihrer Kartenfarbe; aktive vs. freie Wochentage sind sofort farblich unterscheidbar.
5. **Einstellungen & Export (`SettingsView`):**
   - `SummaryStrip` + **4 Sub-Tabs:** *Benachrichtigungen* · *Export & Druck* · *Karten & App* · *Sicherheit & DSGVO*.
6. **Admin-Zentrale (`AdminPortal`):** Ruhigere `SegmentedTabs` mit farbcodierten Icons, `SectionCard`-Layouts und Status-Orientierung.
7. **Fahrschüler-Portal (`StudentPortalView`) & Login (`AuthView`):** Harmonischer Willkommens-Header mit Sonderfahrten-Fortschrittsbalken bzw. ruhiger, moderner Login-Karte auf atmosphärischem Hintergrund.

---

## 5. Brand Identity & Markenelemente (`brands/`)

Ergänzend zum ruhigen Cockpit-System nutzt **Fahrschulen RoutePilot** konsistente Markenassets aus [`brands/`](../brands/README.md) (gespiegelt in [`public/brands/`](../public/brands/) und [`public/icons/`](../public/icons/)):

- **Markenfarben:** Deep Navy (`#072F53`), Signal-Türkis (`#13D3C6`) und Ocean Teal (`#2A7787`).
- **Einsatzorte im Frontend & System:**
  - **Login & Einladungsseiten (`AuthView.tsx`):** Landing-Banner, drei Benefit-Badges (*KI-Planung*, *Fahrzeugsharing*, *Fahrlehrer-Entlastung*) sowie horizontales Logo.
  - **App-Shell & Portale (`Sidebar.tsx`, `AdminPortal.tsx`, `StudentPortalView.tsx`, `UnsubscribeRemindersView.tsx`):** App-Icon im Header; gleiches Motiv als SVG-Favicon, PWA-Icons (inkl. Maskable/Apple-Touch) und Electron-Fenstericon.
  - **Kernbereiche (`AiPlannerView.tsx`, `ScheduleRulesView.tsx`, `SchoolTeamView.tsx`):** Dezente thematische Benefit-Badges im Kartenkopf (`SectionCard.leadingVisual`).
  - **Dokumentation & Druck (`HelpManualView.tsx`, `DateRangeExportPanel.tsx`, `README.md`):** Horizontales Logo und Feature-Übersicht im integrierten Handbuch sowie Marken-Signet auf gedruckten A4-Tourenzetteln.
