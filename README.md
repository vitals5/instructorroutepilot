<p align="center">
  <img src="./brands/landing-banner.png" alt="Fahrschulen RoutePilot — KI-Fahrtenplanung für Fahrschulen" width="680" />
</p>

# Fahrschulen RoutePilot (`v2.12.0`)

**KI-Fahrtenplanung, § 28 FahrlG-Schutz, Digitaler Ausbildungsnachweis, Prüfungstage & Spontan-Nachrücker-Radar für Fahrschulen**

`Fahrschulen RoutePilot` (interner Paket-, Datenbank- und Infrastruktur-Bezeichner: `instructorroutepilot`) ist eine spezialisierte Dispositions-, Routenplanungs-, Nachweis- und Portal-Lösung für Fahrschulen — konzipiert für den **Parallelbetrieb** neben bestehenden Verwaltungs- und Theorie-Systemen sowie bestehend aus einem **statischen Web-/PWA-Frontend** (GitHub Pages), einem optionalen **Desktop-Client** (Electron) und einem **DSGVO-orientierten EU-Backend** (Node.js / Fastify / PostgreSQL).

Fahrlehrer, Fahrschulleitungen und Bürokräfte (Zuteiler) organisieren damit ihren variablen Fuhrpark inklusive **2-Wochen-Fahrzeug-Sharing & Verfügbarkeitsfenstern**, überwachen **§ 28 FahrlG-Tageslimits (495 Min.) & ArbZG-Pausen**, erfassen **digitale Touch-Ausbildungsnachweise direkt im Auto**, bündeln **TÜV/DEKRA-Prüfungstage inklusive Aufwärmstunden**, werten Leerfahrten & Auslastung im **Wirtschaftlichkeits-Report** aus, schließen kurzfristige Absagen per **Spontan-Nachrücker-Radar & Web-Push** und optimieren Wochenrouten unter Berücksichtigung flexibler **Theorie-Zeitblöcke** per **KI-Planung inklusive 1-Klick-Rollback**. Fahrschüler sehen ihre Termine, Ausbildungsthemen und Sonderfahrten-Zähler im eigenen Portal oder starten im Modus **„Nur Planung“** auch ohne E-Mail.

<table width="100%">
  <tr>
    <td align="center" width="33%">
      <img src="./brands/badge-ki-planung.png" alt="KI-Planung" width="88" /><br />
      <strong>KI-Planung</strong><br />
      <sub>Optimierte Tages- &amp; Wochenrouten inkl. Sonderfahrten- &amp; B197-Logik über DSGVO-EU-Proxy.</sub>
    </td>
    <td align="center" width="33%">
      <img src="./brands/badge-fahrzeugsharing.png" alt="Fahrzeugsharing" width="88" /><br />
      <strong>Fahrzeugsharing</strong><br />
      <sub>Gemeinsamer Fuhrpark mit 2-Wochen-Wechsel, Kollegentausch &amp; atomarer Konfliktprüfung.</sub>
    </td>
    <td align="center" width="33%">
      <img src="./brands/badge-fahrlehrer-entlastung.png" alt="Fahrlehrer-Entlastung" width="88" /><br />
      <strong>Fahrlehrer-Entlastung</strong><br />
      <sub>Zentrale Disposition, Erinnerungsmails mit <code>.ics</code>-Anhang &amp; papierloser Workflow.</sub>
    </td>
  </tr>
</table>

---

## Inhaltsverzeichnis

1. [Systemarchitektur](#systemarchitektur)
2. [Funktionsumfang nach Rollen](#funktionsumfang-nach-rollen)
   - [Fahrlehrer-Arbeitsbereich](#fahrlehrer-arbeitsbereich)
   - [Fahrschüler-Portal](#fahrschüler-portal)
   - [Admin-Zentrale](#admin-zentrale)
3. [Sicherheit & Datenschutz (DSGVO)](#sicherheit--datenschutz-dsgvo)
4. [Technologie-Stack & Projektstruktur](#technologie-stack--projektstruktur)
5. [Lokale Entwicklung](#lokale-entwicklung)
6. [Konfiguration & Umgebungsvariablen](#konfiguration--umgebungsvariablen)
7. [Deployment & Betrieb](#deployment--betrieb)
   - [Web-Frontend (GitHub Pages & PWA)](#web-frontend-github-pages--pwa)
   - [EU-Backend (Docker Compose, Hetzner VPS & Cloudflare Tunnel)](#eu-backend-docker-compose-hetzner-vps--cloudflare-tunnel)
   - [Desktop-App (Electron)](#desktop-app-electron)
   - [Wartung, Backups & Notfall-Skripte (Break-Glass)](#wartung-backups--notfall-skripte-break-glass)
8. [API-Überblick](#api-überblick)
9. [Tests & Qualitätssicherung](#tests--qualitätssicherung)
10. [Pflege des integrierten Handbuchs & UI/UX-Konzept](#pflege-des-integrierten-handbuchs--uiux-konzept)

---

## Systemarchitektur

```mermaid
flowchart LR
  subgraph Client["Client (Browser / PWA / Electron)"]
    UI["React 19 + Tailwind CSS + Leaflet<br/>Statisches Bundle inkl. Offline-Handbuch"]
  end

  subgraph Edge["Edge / Transport"]
    GH["GitHub Pages<br/>(Custom Domain)"]
    CF["Cloudflare DNS &amp; Tunnel<br/>(HTTPS, CF-Connecting-IP)"]
  end

  subgraph Backend["EU-Server (Docker Compose)"]
    API["Fastify API (:3000)<br/>Argon2id · JWT/Refresh · Multi-Tenant · Async KI-Jobs · System-Prompts · Diagnose · SMTP"]
    DB[("PostgreSQL 17<br/>(Schema-Migrationen 001–029)")]
    BKP[("Backups (/backups)<br/>pg_dump · SHA-256")]
  end

  subgraph External["Externe Dienste (pseudonymisiert / konfiguriert)"]
    OR["OpenRouter KI-API<br/>(nur S#, F#, X#, H1 – keine Klarnamen)"]
    OSRM["OSRM &amp; Nominatim<br/>(Koordinaten / Geokodierung)"]
    SMTP["SMTP-Mailserver<br/>(STARTTLS / SSL/TLS)"]
    PUSH["Web-Push (VAPID)<br/>(Optionale Storno-Alerts)"]
  end

  UI -- "lädt statisch" --- GH
  UI -- "HTTPS JSON API" --> CF
  CF --> API
  API <--> DB
  API <--> BKP
  API -- "pseudonymisierte Prompts" --> OR
  UI -. "Kartenrouting / Adressauflösung" .-> OSRM
  API -- "Double-Opt-In / Hinweise" --> SMTP
  API -. "Storno-Push" .-> PUSH
```

**Kernprinzipien:**
- **Keine Klartext-Geheimnisse im Browser:** OpenRouter API-Keys, SMTP-Passwörter, `JWT_SECRET` und Session-Hashes verbleiben vollständig auf dem EU-Backend (`AES-256-GCM` in PostgreSQL verschlüsselt).
- **Pseudonymisierung vor KI-Nutzung:** Bevor Planungsdaten an OpenRouter gesendet werden, ersetzt das Backend alle Schülernamen (`S#`), Filialen (`F#`), Sonderorte (`X#`) und den optionalen Fahrlehrer-Wohnort (`H1`) serverseitig durch anonyme Codes.
- **Statisches Frontend ohne Vendor-Lock-in:** Die gesamte Weboberfläche inklusive PWA-Service-Worker (`sw.js`) und integriertem Benutzerhandbuch läuft auf GitHub Pages oder im Electron-Client.

---

## Funktionsumfang nach Rollen

### Mehrfahrlehrer-Fahrschulen & Rollenmodell (`v2.0.0`)

- **Geschlossene Fahrschul-Mandanten (`driving_schools` / `school_id`):**
  - Registriert sich ein Einzel-Fahrlehrer neu (`schoolName` optional), entsteht automatisch ein eigener Fahrschul-Mandant mit `school_admin`-Rechten.
  - **Rollen innerhalb der Fahrschule:**
    - `school_admin` (Fahrschulleitung): Verwaltet Fahrschul-Stammdaten, Filialen, gemeinsamen Fuhrpark, Mitarbeiter-Einladungen (`/#/staff-invite?token=…`) und kann für alle Kollegen planen.
    - `instructor` (Fahrlehrer): Greift auf den gemeinsamen Fuhrpark und Schülerstamm zu, pflegt eigene Arbeitszeiten/Urlaubs-/Krankheits-Sperrzeiten sowie persönliche Schüler-Favoriten (N:M) und vertritt Kollegen nahtlos.
    - `dispatcher` (Zuteiler / Bürokraft): Plant ohne eigenes Fahrlehrer-Konto zentral über den Header-Switcher („Du planst gerade für: [Name]“, inkl. Audit-Feld `created_by_user_id` / *„Geplant von …“*) und verwaltet den gemeinsamen Pool.
- **Gemeinsamer Fuhrpark, Schülerstamm & atomare Konfliktprüfung (`HTTP 409`):**
  - Gleichzeitige Buchungen desselben Fahrlehrers, desselben Fahrzeugs (inkl. Zweitfahrzeug/Gespann) oder desselben Fahrschülers über verschiedene Kollegen hinweg werden atomar blockiert; im KI-Planer fließen Kollegen-Belegungen pseudonymisiert als `vehicle_busy_slots` und `student_busy_slots` ein.
  - Zentrale Ausbildungszähler summieren absolvierte Fahrstunden automatisch über alle Fahrlehrer der Fahrschule hinweg; der Assistent **Vertretungs-Übergabe** überträgt Favoriten/betroffene Schüler bei Urlaub oder Krankheit.

### Fahrlehrer-Arbeitsbereich

- **Terminkalender, Tages-Routenketten & Web-Push (`Mein Plan` vs. `Team & Fuhrpark`, `Tag & Kette`, `Woche`, `Monat`, `Karte`)**
  - Verwaltung aller Terminstatus (`draft`, `confirmed`, `locked`, `completed`, `cancelled`, `cancelled_by_student`, `cancelled_billable`, `no_show`) inklusive Kategorie **Praktische Prüfung (`practical_exam`)**.
  - **Gesetzlicher § 28 FahrlG-Tageslimit-Wächter (`495 Min.`), ArbZG-Pausen & Behörden-Tagesprotokoll (`v2.9.0`):** Echtzeit-Überwachung (max. 495 Min. / 11 Einheiten pro Tag + 30/45-Min.-Ruhepausen nach ArbZG) in Kalender, KI-Planer, Prüfungsblöcken und Nachrücker-Radar (wahlweise `strict_block` oder `warn_confirm` mit Audit-Log) sowie Monats-Tagesprotokoll (CSV & A4-Druck).
  - **TÜV/DEKRA-Prüfungstag-Bündelung & Aufwärm-Fahrstunden (`v2.8.0`):** Zusammenhängende Prüfungsblöcke im festen Takt am Prüfungsstandort (`exam_sessions`) inklusive optional vorgeschalteter Aufwärm-Fahrstunden (`warm_up_ride`), Fahrzeug-/Getriebe-Compliance, Laufzettel-Druck und Standortanker für die KI-Planung.
  - **Digitaler Ausbildungsnachweis & Touch-Quittung im Fahrzeug (`v2.7.0`):** Finger-Unterschrift direkt am Handy/Tablet (inklusive Offline-Warteschlange in `IndexedDB` und optionaler Portal-Quittierung), Getriebeerfassung (Automatik vs. Schalter bei B197) und **Popup-freier A4-Sammel-Ausbildungsnachweis** (mobilfähig auf Android/iOS).
  - **Ausbildungsthemen, Notiz-Trennung & gespeicherte Schüler-Orte (`v2.3.0`):** Schulweite Themenvorlagen (`lesson_topic`) getrennt von `internal_notes`; zeitfenster-gebundene Abhol- und Zielorte (Schule, Arbeitsplatz, Bahnhof, Sonder-Treffpunkte `X#`) für nahtlose Einwegketten.
  - **Spontan-Nachrücker-Radar & Echtzeit-Web-Push (`v2.4.0`):** VAPID-Web-Push bei Schüler-Absagen, intelligentes Kandidaten-Ranking inkl. FahrlG-Budgetcheck, fertige Messenger-Texte sowie **Einmal-Buchungslinks** (`HTTP 409` First-Come-First-Served).
- **KI-Routen- & Fahrtenplaner (Theorie-Blöcke, Live-Stream & 1-Klick-Rollback)**
  - **Flexible Wochen-Zeitblöcke / Theorieunterricht (`v2.10.0`):** Pre-Planning-Step vor der KI-Planung zum Anlegen wöchentlicher Theorieunterrichte, Dienstbesprechungen oder Büroblöcke (individuell oder fahrschulweit, optional mit Pufferzeit und Filial-Anker) inklusive **1-Klick-Übernahme der Vorwoche als Entwurf** — zählt bewusst **nicht** auf das 495-Min.-FahrlG-Praxiskonto.
  - Asynchrone Planungs-Jobs (`POST /api/instructor/ai/plan/jobs`) mit **Live-Phasenstatus**, Live-Timer (`60–900 s`), aufklappbarem **pseudonymisiertem Reasoning-Stream** (`S#`, `F#`, `V#`, `X#`, `H1`), Abbruch-Funktion (`cancel`), gedeckeltem Repair-Lauf, Teil-Rettung (`salvageConflictFreeAiSchedule`) und heuristischem Fallback.
  - **KI-Planungs-Rollback & Batch-Historie (`v2.11.0`):** Jede KI-Ausspielung erhält eine eigene `plan_batch_id` mit 7-Tage-Historie, Konflikt-Vorschau, Schutz für manuell veränderte/fixierte/unterschriebene/vergangene Termine und automatischer Bereinigung ausstehender E-Mail-Erinnerungen (optional mit Storno-Mail).
  - Konfigurierbare Blockgröße (`1–4 Std.`), vergangenheitsgeschützter Planungsstart, saisonale Dunkelheitsfenster, Priorisierung enger **Prüfungskandidaten** sowie **Ferien- & Intensivkurs-Modus (`v2.5.0`)**.
- **Variabler Fahrzeugpool, Sharing-Rhythmen, E-Auto- & Verbund-Logik**
  - **Fahrzeug-Verfügbarkeitsfenster & 2-Wochen-Wechsel (`v2.12.0`):** Umschaltbarer Modus (`unrestricted` vs. `scheduled_windows`) pro Fahrzeug mit wiederkehrenden Rhythmus-Regeln (`1–8` Wochen), **1-Klick 2-Wochen-Wechsel-Assistent**, einmaligen Tagesausnahmen (`allow`/`deny`) inklusive **atomarem Kollegentausch**, optionalem Übergabeort, Live-Konfliktprüfung, neutral grau schraffierter Kalenderanzeige sowie B197-Schaltwagen-Hinweis auf die nächste freie KW im KI-Planer.
  - **Werkstatt-, HU- & E-Auto-Ladeblocker (`v2.2.0`):** Zentrale Fahrzeugsperren (`vehicle_blocked_periods`) für Wartung, TÜV/HU, Reparatur oder Laden inklusive Reichweiten-Puffer (`max_consecutive_drive_minutes`, Sommer/Winter-Saisonprofil) und automatischer Ausweichfahrzeug-Vorschläge.
  - Beliebig erweiterbarer Fuhrpark mit **Fahrzeugtyp-Symbolen** (`car_manual`, `car_automatic`, `motorcycle`, `trailer`, `support_vehicle`), **Motorrad+PKW-Verbund** (`A`, `A2`, `A1`, `AM`), **BE-Anhänger-Regeln** (5 Pflicht-Sonderfahrten), **konfigurierbarer B197-Wechselschwelle** und Privatnutzungs-Start ab `H1`.
- **Schülerverwaltung, CSV-Delta-Import, Wirtschaftlichkeit & Abrechnung**
  - **CSV-/Excel-Import mit Delta-Abgleich (`v2.9.0`):** Automatische oder **anonymisierte KI-Spaltenzuordnung**, Vorlagen, Hintergrund-Geocoding, Batch-Rollback sowie Modus **Gesamt-Bestandsabgleich** zur Erkennung bereits abgemeldeter/bestandener Schüler (Archivierungs-Vorschlag unter Erhalt lokaler Abholorte) — plus **30-Sek.-Schnell-Schüler**.
  - **Leerfahrten-, Auslastungs- & Wirtschaftlichkeits-Report (`v2.6.0`):** Betriebswirtschaftliche Auswertung über produktive Ausbildungsminuten, unbezahlte Leerfahrten, Fahrzeugauslastung und Ausfallquoten je Fahrlehrer, Fahrzeug und Filiale im Vorperiodenvergleich (inkl. CSV-Export).
  - **Abrechnungs-Abgleichliste (`v2.2.0`), Wochen-Reminder (`v2.5.0`) & Kommunikation:** Dreistufiger Abrechnungsstatus (`pending` → `exported` → `synced`), konfigurierbarer wöchentlicher Zeitfenster-Reminder per Mail an säumige Schüler, Modus **„Nur Planung“ (ohne E-Mail)**, Prüfungs-Countdown und persistente `.ics`-Benachrichtigungs-Outbox (`notification_jobs`).

### Fahrschüler-Portal

- Übersicht über alle kommenden und vergangenen Fahrstunden inklusive Fahrzeugtyp-Symbolen, Kategorie und **sichtbarem Fahrstundenthema**, eigenem **Ausbildungsnachweis** (inkl. optionaler Portal-Quittierung) sowie **Zeitraum-Export (`.ics`, `.csv`, `.json`) & Popup-freier A4-Druckansicht**.
- Fortschrittsanzeige für allgemeine Stunden, Sonderfahrten (Ist/Soll), praktischen **Prüfungs-Countdown** und aktuellen B197-Status.
- Selbstständige Pflege der eigenen **Abhol-/Zielorte (`student_saved_locations`)**, wöchentlichen Zeitfenster, Ausschlusszeiten, Ferien-/Intensivzeiträume sowie der persönlichen E-Mail-Erinnerung (`reminderEmailsEnabled` oder **1-Klick-Abmeldelink** `/#/unsubscribe-reminders?token=…`); zudem **1-Klick-Annahme spontaner Nachrücker-Termine** über `/#/short-notice-offer?token=…`.
- Strukturierte Terminabsage (`cancelled_by_student`) mit optionalem Absagegrund, Kurzfristig-Warnung und sofortiger E-Mail an den Fahrlehrer; zusätzlich **DSGVO-Datenexport (JSON, Art. 20)**, **unwiderrufliche Kontolöschung** und integrierte Hilfe.
- Aktivierung über persönliche Einmal-Einladungslinks (`/#/invite?token=…`) nach Bestätigung von AGB & Datenschutz.

### Admin-Zentrale

- **OpenRouter API, Limits & Kosten-Tracking (`AdminPortal`):** Verschlüsselter API-Key in PostgreSQL, Modellauswahl, Konfiguration von **KI-Temperatur** (`0,00–2,00`), **Reasoning-Tiefe** (`Modell-Standard` bis `xhigh`), **KI-Timeout** (`60–900 s`), **Planungs-Limits** (max. Schüler & max. Tage je KI-Lauf), **Auto-Repair-Schalter** sowie **Token- & Kostenauswertung** nach Fahrschule/Fahrlehrer inkl. CSV-Export (`/api/admin/ai-usage/export.csv`).
- **KI-System-Prompt-Verwaltung & Versionierung (`AdminSystemPromptTab`):** Bearbeitung des zentralen KI-System-Prompts durch natürliche Spracheingabe (**Meta-Prompting** mit OpenRouter), Experten-Editor, automatische **Platzhalter-/JSON-Struktur-Guardrails** + **KI-Auto-Repair**, **Zeilen-Diff-Vorschau**, anonymer **Sandbox-Test** gegen gespeicherte Planungssnapshots und **1-Klick-Rollback** (plus JSON-Import/-Export).
- **KI-Diagnose & Fehlerberichte (`AdminAiDiagnosticsTab`):** Automatische Erfassung von Timeouts/Fallbacks sowie von Fahrschulen aktiv gemeldete Probleme (DSGVO-bereinigt inkl. geschützter ISO-/deutscher Datumsangaben), mobile Master-Detail-Ansicht sowie Export als **Markdown (`.md`)**, **JSON (`.json`)** und **„Für KI-Chat kopieren“**.
- **E-Mail / SMTP & Registrierungsschutz:** SMTP-Konfiguration mit `.env`-Fallback, Sofort-Testmail, Wegwerf-Domain-Blocklist, optionaler Domain-Whitelist/manueller Freigabe und Bereinigung abgelaufener unbestätigter Konten.
- **Benutzerverwaltung, Backup & Restore, Recht & DSGVO (`AdminLegalTab`):** Benutzer-/Passwort-Verwaltung, konsistente `.dump`-Backups (SHA-256, Test-Restore/Verify, Pre-Restore-Snapshot, Break-Glass-CLI), Betreiber-Platzhalter nach § 5 DDG und versionierte Rechtstexte/AVV.

---

## Sicherheit & Datenschutz (DSGVO)

| Schutzbereich | Implementierte Maßnahme |
| :--- | :--- |
| **Passwort-Hashing** | **Argon2id** (`19 MiB`, `t=2`, `p=1`) mit nahtlosem Upgrade älterer `scrypt`-Hashes beim Login. |
| **Passwort-Richtlinie** | 10–128 Zeichen; blockiert triviale Passwörter, Zeichenfolgen sowie Bestandteile aus E-Mail/Name (`server/src/services/passwordPolicy.ts`). |
| **Verschlüsselte Secrets** | OpenRouter-Key und SMTP-Passwort werden mit **AES-256-GCM** verschlüsselt in PostgreSQL abgelegt (`SETTINGS_MASTER_KEY` bzw. `JWT_SECRET`). |
| **Brute-Force- & Bot-Schutz** | Zweidimensionales Rate-Limiting pro `CF-Connecting-IP` (nur über vertrauenswürdigen Tunnel-Proxy) und normalisierter E-Mail-Adresse; exponentieller Account-Lockout ab 5 Fehlversuchen (`15 Min. → 30 Min. → …`, `HTTP 423`). |
| **Adaptives CAPTCHA** | Optionales **Cloudflare Turnstile** ab `>= 3` Fehlversuchen (`CAPTCHA_REQUIRED`). |
| **Sitzungsverwaltung** | Kurzlebige Access-JWTs (Standard `15 Min.`) + **14-Tage rotierende Refresh-Tokens** mit Token-Family-Widerruf bei Replay (`REFRESH_TOKEN_REUSED`). |
| **Double-Opt-In (Fahrlehrer)** | Pflicht-Verifizierung vor Login (`HTTP 403 EMAIL_NOT_VERIFIED`); Einmal-Link (`/#/verify-email?token=...`) & 6-stelliger Code nur als **SHA-256-Hash** gespeichert; max. 5 Code-Fehlversuche; max. 3 Registrierungen/Std. (5/Tag) pro IP; 60s Resend-Cooldown; automatische Löschung unbestätigter Konten nach **48 Stunden**. |
| **Anti-Enumeration** | Konstantzeit-Argon2id-Prüfung auch bei unbekannten E-Mails beim Login; einheitliches `HTTP 202` bei Doppel-Registrierungen (inkl. Sicherheits-Infomail an aktive Kontoinhaber) und Resend-Anfragen. |
| **Schüler-Einladungen** | Fahrschüler registrieren sich nicht offen, sondern ausschließlich über signierte Einmal-Tokens (`POST /api/auth/invite/accept`) nach Bestätigung von AGB & Datenschutzhinweis (`terms` + `student_notice`). |
| **Recht, TDDDG & AVV (Art. 28)** | Opt-In-Banner mit gleichwertigen Schaltflächen blockiert OpenStreetMap/OSRM & Cloudflare Turnstile vor Zustimmung; dynamische Betreiber-Platzhalter (`{{BETREIBER_*}}`) in AGB/AVV/Rechtstexten; **STRATO AG (Deutschland)** als SMTP-Unterauftragsverarbeiter; versionierte Einwilligungsprotokolle (`user_consents`, IP als HMAC-Hash) inkl. personalisiertem AVV mit PDF-Druck; Art.-20-Datenexport (JSON), Schüler-Anonymisierung, konfigurierbare Aufbewahrungsfristen & Kontolöschung für Fahrlehrer und Fahrschüler. |
| **HTTP- & Log-Hygiene** | `@fastify/helmet` (`CSP`, `X-Frame-Options: DENY`, `HSTS`, `no-referrer`), strikte CORS-Whitelist; Audit-Logs (`security_audit_logs`) speichern E-Mails ausschließlich als HMAC-Hash und anonymisieren IP-Adressen (`x.y.z.0`). |

---

## Technologie-Stack & Projektstruktur

- **Frontend:** React 19, TypeScript, Vite 7, Tailwind CSS 4, Leaflet, Lucide Icons, PWA Service Worker
- **Desktop:** Electron 45 & Electron Builder (NSIS, DMG, AppImage/DEB)
- **Backend:** Node.js 22+, Fastify 5, Zod, `pg`, `@node-rs/argon2`, `nodemailer`
- **Datenbank:** PostgreSQL 17 (SQL-Migrationen unter `server/migrations/`)
- **Tests:** Vitest (Frontend & Backend inkl. API-Integrations- & Sicherheits-Tests)

```text
instructorroutepilot/
├── .github/workflows/
│   └── deploy-pages.yml          # CI/CD: Typecheck, Tests & Build -> GitHub Pages
├── brands/                       # Offizielle Markenressourcen (Logo, Banner, App-Icon, Benefit-Badges & Doku)
├── deploy/
│   ├── docker-compose.yml        # PostgreSQL 17 + API-Container (Hetzner VPS)
│   ├── deploy.sh                 # Zero-downtime Pull, Build & Healthcheck auf dem VPS
│   └── scripts/                  # Server-CLI: backup-db.sh, restore-db.sh, recover-corrupt-db.sh, break-glass-admin.sh
├── docs/
│   └── UI_UX_KONZEPT.md          # Anzeige- & Bedienkonzept („Ruhiges Fahrschul-Cockpit“, ab v1.5.0)
├── electron/
│   ├── main.ts                   # Electron Hauptprozess
│   └── preload.ts                # Sichere IPC-Bridge
├── public/
│   ├── manifest.webmanifest      # PWA-Manifest
│   ├── robots.txt & sitemap.xml  # Suchmaschinen-Steuerung & SEO-Sitemap
│   ├── favicon.svg               # Lenkrad-Navigation-Favicon
│   ├── brands/                   # Web-/PWA- & UI-Brand-Grafiken (Logo, Banner, App-Icon, Badges, WebP)
│   └── icons/                    # PWA-, Maskable- & Apple-Touch-Icons
├── server/
│   ├── Dockerfile                # Multi-stage Alpine-Build inkl. postgresql17-client
│   ├── migrations/
│   │   ├── 001_initial_schema.sql
│   │   ├── ...                   # 002–018: Basis, Auth/DSGVO, CSV-Import, KI-Diagnose & Prompts
│   │   ├── 019_billing_sync_vehicle_blockers_ev.sql
│   │   ├── 020_student_saved_locations_and_chain_routing.sql
│   │   ├── 021_web_push_subscriptions.sql
│   │   ├── 022_availability_reminders_and_intensive_mode.sql
│   │   ├── 023_efficiency_reports_and_unit_revenue.sql
│   │   ├── 024_digital_training_proof_signatures.sql
│   │   ├── 025_exam_sessions_and_warmup_rides.sql
│   │   ├── 026_fahrlg_compliance_and_delta_import.sql
│   │   ├── 027_schedule_time_blocks.sql
│   │   ├── 028_ai_planning_batches.sql
│   │   └── 029_vehicle_availability_rules.sql
│   └── src/
│       ├── cli/breakGlassAdmin.ts
│       ├── middleware/auth.ts
│       ├── routes/               # admin, adminBackups, adminSystemPrompts, aiPlanning, aiPlanningBatches, auth, availabilityReminders, billingSync, examSessions, instructor, intensivePeriods, legal, locations, push, reports, scheduleTimeBlocks, school, student, studentImport, trainingProof, vehicleAvailability, vehicleBlockers
│       ├── services/             # aiDiagnostics, aiPlanJobs, aiPlanningBatches, anonymizer, audit, availabilityReminders, backups, conflicts, crypto, darkness, efficiencyReports, emailPolicy, evCharging, examCountdown, examSessions, fahrlgCompliance, gapFillers, icsBuilder, intensivePeriods, legal, localOptimizer, mailer, notifications, openrouter, passwordPolicy, promptBuilder, spreadsheetParser, studentImport, studentLocations, systemPrompts, trainingProof, validator, vehicleAvailability, vehicleBlockers, vehicles, webPush, workspace, ...
│       └── __tests__/            # Server Unit- & Integrationstests (42 Suiten / 176 Tests)
├── landing.html                  # Öffentliche Landing-Page-Einstiegsseite
└── src/
    ├── components/               # admin/, auth/, common/, help/, instructor/ (inkl. EfficiencyReportView, BillingSyncView, SchoolTeamView, GapFillerDrawer, VehicleAvailabilityModal), layout/, legal/, map/, student/
    ├── domain/                   # address, aiDiagnosticExport, aiPlanningBatches, authRoute, billingSyncExport, dateUtils, efficiencyReportExport, examCountdown, examSessions, exporters, fahrlgCompliance, fahrlgProtocolExport, holidays, intensivePeriods, lessonTopics, locationHelpers, printHtmlDocument, promptDiff, roles, scheduleTimeBlocks, studentPortal, trainingProofExport, trainingRules, vehicleAvailability, vehicleBlockers, version
    ├── help/                     # manualTypes.ts, manualEntries.ts, helpSearch.ts
    ├── hooks/                    # usePwaInstall.ts
    ├── landing/                  # LandingPage.tsx, landingData.ts, ScreenshotGallery.tsx, LandingLegalSection.tsx, theme.ts
    ├── legal/                    # consentStorage.ts, defaultLegalFallback.ts
    ├── seo/                      # seoPages.ts (6 Themen-Hubs, Impressum, Datenschutz & Prerender-HTML)
    ├── services/                 # apiClient.ts, offlineSignatureQueue.ts, pwa.ts, routing.ts
    ├── store/                    # AuthContext.tsx, HelpContext.tsx, InstructorContext.tsx, LegalContext.tsx, ToastContext.tsx
    └── __tests__/                # Frontend Unit-Tests (30 Suiten / 122 Tests)
```

---

## Lokale Entwicklung

### Voraussetzungen

- **Node.js 22+** und **npm 10+**
- **PostgreSQL 17** (lokal installiert oder per Docker Container)

### Einrichtung & Start

1. **Abhängigkeiten installieren (Frontend & Backend):**
   ```bash
   npm install
   npm --prefix server install
   ```

2. **Umgebungsvariablen für das Backend anlegen:**
   Kopiere `.env.example` (oder erstelle eine `.env` für den Server) und passe mindestens `POSTGRES_*` und `JWT_SECRET` (mind. 32 zufällige Zeichen) an.

3. **Backend und Frontend starten:**
   ```bash
   # Terminal 1: API-Server mit automatischem Reload & DB-Migrationen
   npm --prefix server run dev

   # Terminal 2: Vite-Entwicklungsserver (http://localhost:5173)
   npm run dev
   ```
   Optional kann auch die Desktop-App im Entwicklungsmodus gestartet werden:
   ```bash
   npm run electron:dev
   ```

### Wichtige `npm`-Skripte

| Befehl | Beschreibung |
| :--- | :--- |
| `npm run dev` | Startet den Frontend-Dev-Server (`vite`). |
| `npm run build` | Baut das Web-Bundle (`dist/`) und den Electron-Main-Prozess (`dist-electron/`). |
| `npm run build:web` | Baut ausschließlich das statische Web-/PWA-Bundle (`dist/`). |
| `npm run typecheck` | Führt TypeScript-Prüfungen für Frontend und Electron aus. |
| `npm test` | Führt alle Frontend-Tests mit Vitest aus. |
| `npm --prefix server run dev` | Startet das Backend mit `tsx watch`. |
| `npm --prefix server run typecheck` | Prüft TypeScript-Typen des Backends. |
| `npm --prefix server test` | Führt alle Backend-Tests mit Vitest aus. |
| `npm run test:all` | Führt nacheinander alle Frontend- und Backend-Tests aus. |
| `npm run electron:dist` | Erstellt plattformspezifische Electron-Installer in `release/`. |

---

## Konfiguration & Umgebungsvariablen

### Frontend (Build-Zeit / Vite)

| Variable | Standard | Beschreibung |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `https://instructorroutepilot-api.vs-net.uk` | Basis-URL der Backend-API (ohne abschließenden `/`). |
| `VITE_BASE_PATH` | `./` | Basis-Pfad für Assets/PWA (z. B. `./` für GitHub Pages & Electron). |

### Backend (`server/` / `.env`)

| Variable | Standard | Beschreibung |
| :--- | :--- | :--- |
| `DATABASE_URL` | *(aus `POSTGRES_*`)* | Optionaler vollständiger PostgreSQL-Connection-String. |
| `POSTGRES_HOST` / `POSTGRES_PORT` | `db` / `5432` | PostgreSQL-Host und Port (falls `DATABASE_URL` nicht gesetzt). |
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | `instructorroutepilot` / `postgres` / — | PostgreSQL-Datenbank, Benutzer und Passwort. |
| `JWT_SECRET` | *(erforderlich in Prod.)* | Zufälliges Secret (mind. 32 Zeichen) zum Signieren von JWTs und als Fallback-Schlüssel. |
| `SETTINGS_MASTER_KEY` | *(optional, >= 16 Zeichen)* | Dedizierter Master-Key für `AES-256-GCM`-Verschlüsselung von OpenRouter-Key & SMTP-Passwort (bestehende Keys bleiben über Fallback lesbar). |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` | Lebensdauer eines Access-JWT in Sekunden (`60`–`86400`, Standard 15 Minuten). |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | HTTP-Bind-Port und -Interface der Fastify-API. |
| `CORS_ORIGINS` | `https://instructorroutepilot.vs-net.uk`, `https://vitals5.github.io`, `localhost` | Kommagetrennte Liste zusätzlicher erlaubter Frontend-Origins. |
| `ALLOW_NULL_ORIGIN` | `false` | Optional `true`, falls `Origin: null` explizit erlaubt werden soll (`file://` ist standardmäßig erlaubt). |
| `FRONTEND_URL` | `https://instructorroutepilot.vs-net.uk` | Basis-URL für Bestätigungslinks (`/#/verify-email?token=...`) in E-Mails. |
| `ADMIN_EMAIL` | `instructorroutepilot@vs-net.de` | E-Mail für den initialen Admin-Account beim ersten Start. |
| `ADMIN_INITIAL_PASSWORD` | *(zufällig generiert)* | Optionales Initialpasswort für den ersten Admin-Benutzer. |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | — / `~deepseek/deepseek-flash-latest` | Optionale Initialwerte für OpenRouter (überschreibbar in der Admin-Zentrale). |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | — / `587` (`465` bei TLS) / `starttls` | Optionaler `.env`-Fallback für SMTP (`starttls`, `tls`, `none`), solange in der DB kein Host gespeichert ist. |
| `SMTP_USER` / `SMTP_PASSWORD` | — | Optionale SMTP-Zugangsdaten als `.env`-Fallback. |
| `SMTP_FROM_NAME` / `SMTP_FROM_EMAIL` | `Fahrschulen RoutePilot` / `noreply@vs-net.uk` | Absendername und -E-Mail für den `.env`-Fallback. |
| `EMAIL_VERIFICATION_TTL_MINUTES` | `60` | Gültigkeit neuer Verifizierungs-Tokens/-Codes (`5`–`10080` Minuten) als Fallback. |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | — | Optionales Cloudflare Turnstile für adaptive Login-Challenges nach Fehlversuchen (Opt-In im Consent-Banner). |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | — / `mailto:instructorroutepilot@vs-net.de` | Optionale VAPID-Schlüssel für serverseitigen Web-Push bei kurzfristigen Schüler-Absagen (`POST /api/push/subscribe`). |
| `LEGAL_OPERATOR_*` | *(Defaults / Admin-UI)* | Optionale Initialwerte für Betreiberdaten nach § 5 DDG (`NAME`, `COMPANY`, `STREET`, `POSTAL_CODE`, `CITY`, `COUNTRY`, `EMAIL`, `PHONE`, `VAT_ID`, `RESPONSIBLE_PERSON`, `SUPERVISORY_AUTHORITY`), überschreibbar im Admin-Tab *„Recht & DSGVO“*. |
| `BACKUP_DIR` | `/backups` | Zielverzeichnis für Server-Backups (im Container `chmod 700`). |

---

## Deployment & Betrieb

### Web-Frontend (GitHub Pages & PWA)

Jeder Push auf `main` triggert [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml):
1. Installiert Frontend- & Backend-Abhängigkeiten (`npm ci`).
2. Führt Typprüfungen und sämtliche Vitest-Suites für Frontend und Server aus.
3. Baut das statische Bundle (`VITE_API_BASE_URL=https://instructorroutepilot-api.vs-net.uk npm run build:web`), erstellt `404.html` + `.nojekyll` und veröffentlicht auf GitHub Pages.

### EU-Backend (Docker Compose, Hetzner VPS & Cloudflare Tunnel)

Auf dem Produktivserver unter `/opt/instructorroutepilot` automatisiert [`deploy/deploy.sh`](deploy/deploy.sh) den kompletten Rollout:

```bash
# Auf dem VPS als Deploy-User ausführen:
/opt/instructorroutepilot/deploy.sh
```

Das Skript aktualisiert das Repository auf `main`, übernimmt `docker-compose.yml` sowie alle Wartungsskripte, setzt strikte Dateirechte (`chmod 700 backups`), baut `irp-api` neu (`docker compose up -d --build api`) und prüft `/health` (wobei ausstehende SQL-Migrationen unter `server/migrations/` beim Start automatisch unter PostgreSQL Advisory Lock eingespielt werden). Der öffentliche Zugriff erfolgt über einen lokalen **Cloudflare Tunnel** auf `127.0.0.1:3000`.

### Desktop-App (Electron)

Die Konfiguration in [`electron-builder.yml`](electron-builder.yml) erzeugt signierbare/installierbare Desktop-Pakete für Windows (`NSIS`), macOS (`DMG`) und Linux (`AppImage`, `DEB`):

```bash
npm run electron:pack   # Ungepacktes Verzeichnis in release/
npm run electron:dist   # Fertige Installer in release/
```

### Wartung, Backups & Notfall-Skripte (Break-Glass)

Alle Betriebsskripte liegen unter `deploy/scripts/` (auf dem VPS nach `/opt/instructorroutepilot/scripts/` synchronisiert):

```bash
# 1. Manuelles PostgreSQL-Backup (inkl. pg_restore --list Prüfung & optionaler Retention)
/opt/instructorroutepilot/scripts/backup-db.sh --keep 14 --note "Vor Wartungsfenster"

# 2. Wiederherstellung eines Backups bei laufender DB (inkl. Pre-Restore-Sicherung & SHA-256-Prüfung)
/opt/instructorroutepilot/scripts/restore-db.sh irp-backup-YYYYMMDD-HHMMSS.dump

# 3. Disaster Recovery bei beschädigtem postgres-data Verzeichnis (baut DB aus verifiziertem Dump neu auf)
/opt/instructorroutepilot/scripts/recover-corrupt-db.sh irp-backup-YYYYMMDD-HHMMSS.dump

# 4. Break-Glass Admin-Reset / Konto-Entsperrung direkt über PostgreSQL (ohne Web-Login)
/opt/instructorroutepilot/scripts/break-glass-admin.sh --email admin@beispiel.de
```

---

## API-Überblick

| Bereich | Endpunkte | Authentifizierung |
| :--- | :--- | :--- |
| **System** | `GET /health` | Öffentlich |
| **Auth & Onboarding** | `POST /api/auth/register-instructor` (`/register`), `POST /api/auth/verify-email`, `POST /api/auth/resend-verification`, `POST /api/auth/login`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/invite/:token`, `POST /api/auth/activate-invite` (`/invite/accept`), `GET /api/auth/staff-invite/:token`, `POST /api/auth/staff-invite/accept`, `GET/POST /api/auth/unsubscribe-reminders`, `GET /api/auth/short-notice-offer`, `POST /api/auth/short-notice-offer/claim` | Öffentlich (Rate-Limited) |
| **Konto** | `GET /api/auth/me`, `POST /api/auth/change-password` | Bearer JWT |
| **Fahrschul-Mandant & Team** | `GET/PUT /api/school`, `GET /api/school/instructors`, `GET /api/school/staff`, `POST /api/school/invites`, `DELETE /api/school/invites/:id`, `PATCH/DELETE /api/school/staff/:id` | `school_admin` / Staff |
| **Fahrlehrer & Zuteiler** | `GET /api/instructor/workspace`, `PUT /api/instructor/profile`, `PUT /api/instructor/notification-settings`, CRUD `/api/instructor/branches`, `/api/instructor/vehicles`, `/api/instructor/blocked-periods`, `/api/instructor/students`, `/api/instructor/lessons`, `GET/POST/DELETE /api/instructor/topic-templates`, `PUT /api/instructor/favorites/:studentId`, `POST /api/instructor/favorites/bulk`, `GET /api/instructor/handoff-suggestions`, `POST /api/instructor/handoff`, `POST /api/instructor/students/:id/invite`, `POST /api/instructor/students/:id/anonymize`, `GET /api/instructor/data-export`, `GET/POST /api/instructor/retention/*`, `DELETE /api/instructor/account`, `POST /api/instructor/geocode-missing`, `POST /api/instructor/gap-fillers` (`/api/rides/gap-fillers`) | Rollen `school_admin`, `instructor`, `dispatcher` |
| **KI-Planungs-Jobs, Rollback & Diagnose** | `POST /api/instructor/ai/plan` (Sync), `POST /api/instructor/ai/plan/jobs`, `GET /api/instructor/ai/plan/jobs/:jobId`, `POST /api/instructor/ai/plan/jobs/:jobId/cancel`, `GET /api/plan/batches`, `GET /api/plan/batches/:id/preview-rollback`, `POST /api/plan/batches/:id/rollback`, `POST /api/instructor/ai/diagnostics/report` | Rollen `school_admin`, `instructor`, `dispatcher` |
| **Fuhrpark-Sharing, Blocker & Zeitblöcke** | `GET /api/vehicle-availability`, `PATCH /api/vehicles/:id/availability-mode`, `POST /api/vehicle-availability/alternating-wizard`, `POST /api/vehicle-availability/check-conflicts`, CRUD `/api/vehicle-availability(/:id)`, CRUD `/api/vehicle-blockers(/:id)`, CRUD `/api/schedule-time-blocks(/:id)`, `POST /api/schedule-time-blocks/copy-prev-week` | Rollen `school_admin`, `instructor`, `dispatcher` |
| **Ausbildungsnachweis, Prüfungen & Reports** | `POST /api/rides/:id/sign-in-car`, `POST /api/rides/:id/reset-signature`, `GET /api/students/:id/training-proof`, CRUD `/api/exam-sessions(/:id)`, `GET /api/billing-sync`, `POST /api/billing-sync/mark-synced`, `GET /api/reports/efficiency`, `GET /api/reports/fahrlg-protocol` | Rollen `school_admin`, `instructor`, `dispatcher` |
| **Standorte, Web-Push & Reminder** | CRUD `/api/instructor/special-locations(/:id)`, CRUD `/api/student/locations(/:id)`, `GET/POST /api/student/intensive-periods`, `GET /api/push/vapid-public-key`, `POST /api/push/subscribe`, `POST /api/push/test`, `/api/availability-reminders/*` | Staff / `student` |
| **Schüler-Import (CSV/XLSX)** | `GET /api/instructor/students/import/sample-csv`, `POST .../upload`, `POST .../reparse`, `POST .../suggest-mapping`, `POST .../preview`, `POST .../execute`, `DELETE .../sessions/:sessionId`, CRUD `.../templates`, CRUD `.../batches`, `GET .../geocoding-status` | Rollen `school_admin`, `instructor`, `dispatcher` |
| **Fahrschüler** | `GET /api/student/me`, `PATCH /api/student/preferences`, `GET /api/student/lessons`, `PATCH /api/student/lessons/:id/status`, `GET/PUT /api/student/availabilities`, `GET /api/student/data-export`, `DELETE /api/student/account` | Rolle `student` |
| **Recht & Einwilligungen** | `GET /api/legal/documents`, `GET /api/legal/documents/:docType` (öffentlich); `GET /api/legal/my-consents`, `POST /api/legal/consents/accept` (Bearer JWT); `GET /api/admin/legal`, `PUT /api/admin/legal/operator`, `PUT /api/admin/legal/documents/:docType` (Rolle `admin`) | Öffentlich / JWT / `admin` |
| **Admin** | `GET/PUT /api/admin/settings`, `GET /api/admin/openrouter/models`, `POST /api/admin/openrouter/test`, `GET/PUT /api/admin/smtp`, `POST /api/admin/smtp/test`, `POST /api/admin/cleanup/unverified`, `GET/POST /api/admin/users`, `PATCH/DELETE /api/admin/users/:id`, `GET /api/admin/stats`, `GET /api/admin/ai-usage`, `GET /api/admin/ai-usage/export.csv` | Rolle `admin` |
| **Admin-KI-Prompts & Diagnose** | `GET/POST /api/admin/system-prompts`, `GET /export`, `POST /import`, `PUT /config`, `POST /propose-edit`, `POST /repair-draft`, `POST /validate`, `POST /sandbox-test`, `POST /reset-default`, `DELETE /:id`, `POST /:id/activate`, `GET/PATCH/DELETE /api/admin/ai-diagnostics(/:id)` | Rolle `admin` |
| **Admin-Backups** | `GET /api/admin/backups`, `GET /api/admin/backups/status`, `PUT /api/admin/backups/config`, `POST /api/admin/backups`, `POST /api/admin/backups/download-now`, `GET /api/admin/backups/:id/download`, `POST /api/admin/backups/:id/verify`, `POST /api/admin/backups/:id/restore`, `POST /api/admin/backups/upload-restore`, `DELETE /api/admin/backups/:id` | Rolle `admin` |

---

## Tests & Qualitätssicherung

Vor jedem Push auf `main` sollten Typprüfungen, alle Tests und Builds fehlerfrei durchlaufen:

```bash
npm run typecheck
npm --prefix server run typecheck
npm run test:all
npm run build
npm --prefix server run build
```

---

## Pflege des integrierten Handbuchs & UI/UX-Konzept

Die In-App-Dokumentation lebt als strukturierte TypeScript-Datenbank direkt im selben Repository unter [`src/help/manualEntries.ts`](src/help/manualEntries.ts) (Typen in [`src/help/manualTypes.ts`](src/help/manualTypes.ts), Suchmaschine in [`src/help/helpSearch.ts`](src/help/helpSearch.ts)). Das visuelle Anzeige- und Bedienkonzept („Ruhiges Fahrschul-Cockpit“, eingeführt mit **v1.5.0**) mit Farbsystem, Navigationsgruppierung und Tab-Strukturierung gegen Überladung ist in [`docs/UI_UX_KONZEPT.md`](docs/UI_UX_KONZEPT.md) festgehalten.

Bei neuen Funktionen oder geänderten Sicherheitsregeln sollte der passende Eintrag in `src/help/manualEntries.ts` idealerweise im selben Commit ergänzt oder aktualisiert werden, sodass Software, README und In-App-Handbuch stets synchron bleiben.
