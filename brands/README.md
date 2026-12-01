# Markenressourcen — Fahrschulen RoutePilot (`brands/`)

Zentrale Sammlung aller offiziellen Grafiken, Logos, App-Icons und Feature-Badges von **Fahrschulen RoutePilot** (interner Paketbezeichner: `instructorroutepilot`). Die Web-/PWA-Laufzeitdateien werden zusätzlich unter [`public/brands/`](../public/brands/) sowie als PWA-/Apple-/Electron-Icons unter [`public/icons/`](../public/icons/) bereitgestellt.

---

## Farbpalette

| Token | Hex-Wert | Einsatzbereich |
| :--- | :--- | :--- |
| **Deep Navy** | `#072F53` | Primärfarbe, Wortmarke („Fahrschulen Route“), App-Icon-Kachel, PWA `theme_color` |
| **Signal-Türkis** | `#13D3C6` | Akzentfarbe, Lenkrad-Marke im App-Icon, Richtungszeiger, Highlight-Linien |
| **Ocean Teal** | `#2A7787` | Wortmarke („Pilot“), Subtitel, UI-Akzente und Links |

---

## Asset-Katalog

| Vorschau | Datei | Größe | Verwendung |
| :---: | :--- | :--- | :--- |
| <img src="./landing-banner.png" width="220" alt="Landing Page Banner" /> | `landing-banner.png` | `544×217` (RGBA) | Login-/Einladungs-Showcase ([`AuthView.tsx`](../src/components/auth/AuthView.tsx)), [`README.md`](../README.md), Open-Graph-Vorschau (`index.html`) |
| <img src="./logo-horizontal.png" width="180" alt="Horizontales Logo" /> | `logo-horizontal.png` | `371×116` (RGBA) | Login-Kopfzeile, integriertes Benutzerhandbuch ([`HelpManualView.tsx`](../src/components/help/HelpManualView.tsx)), [`UI_UX_KONZEPT.md`](../docs/UI_UX_KONZEPT.md) |
| <img src="./logo-mark.png" width="64" alt="Signet / Marke" /> | `logo-mark.png` | `116×116` (RGBA) | Druck-/PDF-Kopfzeile für A4-Tourenzettel ([`DateRangeExportPanel.tsx`](../src/components/common/DateRangeExportPanel.tsx)) |
| <img src="./app-icon.png" width="64" alt="App Icon" /> | `app-icon.png` | `512×512` (RGBA) | Sidebar-Header, Admin-Zentrale, Schüler-Portal, Abmeldeansicht, PWA- & Electron-Fenstericon |
| <img src="./badge-ki-planung.png" width="64" alt="KI-Planung Badge" /> | `badge-ki-planung.png` | `164×164` (RGBA) | Benefit-Showcase, KI-Planer-Kopf ([`AiPlannerView.tsx`](../src/components/instructor/AiPlannerView.tsx)), Handbuch & README |
| <img src="./badge-fahrzeugsharing.png" width="64" alt="Fahrzeugsharing Badge" /> | `badge-fahrzeugsharing.png` | `164×164` (RGBA) | Benefit-Showcase, Fahrzeugpool ([`ScheduleRulesView.tsx`](../src/components/instructor/ScheduleRulesView.tsx)), Handbuch & README |
| <img src="./badge-fahrlehrer-entlastung.png" width="64" alt="Fahrlehrer-Entlastung Badge" /> | `badge-fahrlehrer-entlastung.png` | `164×164` (RGBA) | Benefit-Showcase, Fahrschul-Team ([`SchoolTeamView.tsx`](../src/components/instructor/SchoolTeamView.tsx)), Handbuch & README |

---

## Original-Brand-Sheet (`1024×686`)

![Fahrschulen RoutePilot Brand Sheet](./fahrschulen-routepilot-brand-sheet.png)
