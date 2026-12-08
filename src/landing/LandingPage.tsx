import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calculator,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  DatabaseBackup,
  Download,
  ExternalLink,
  FileCheck2,
  GraduationCap,
  Laptop,
  LockKeyhole,
  Menu,
  Moon,
  PenTool,
  PhoneCall,
  Radar,
  Route,
  Scale,
  Server,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { BrandBenefitBadge, BrandLogo, brandAssetUrl } from '../components/common/BrandLogo';
import {
  APP_LOGIN_URL,
  APP_REGISTER_URL,
  DESKTOP_RELEASES_URL,
  FAQ_ITEMS,
  GALLERY_TABS,
  HERO_DESKTOP_SCREENSHOT,
  HERO_MOBILE_SCREENSHOT,
  LANDING_NAV_ITEMS,
  PARALLEL_ARGUMENTS,
  PARALLEL_COMPARISON,
  SEO_TOPIC_PAGES,
  TECH_API_URL,
  type ParallelArgumentItem,
  type ScreenshotMediaItem,
} from './landingData';
import { LandingLegalFooter, LandingLegalModals, useLandingLegal } from './LandingLegalSection';
import {
  DesktopFrame,
  MobileFrame,
  ScreenshotGallery,
  ScreenshotLightbox,
} from './ScreenshotGallery';
import {
  applyLandingThemeToDocument,
  resolveInitialLandingTheme,
  saveLandingTheme,
  type LandingTheme,
} from './theme';

const ARGUMENT_ICONS: Record<ParallelArgumentItem['id'], React.ReactNode> = {
  'sunday-tetris': <Calculator className="h-5 w-5" />,
  'training-fleet-logic': <GraduationCap className="h-5 w-5" />,
  'dispatcher-handoff': <Users className="h-5 w-5" />,
  'no-lock-in': <DatabaseBackup className="h-5 w-5" />,
  'mobile-focus': <Smartphone className="h-5 w-5" />,
};

export const LandingPage: React.FC = () => {
  const [theme, setTheme] = useState<LandingTheme>(() => {
    const initial = resolveInitialLandingTheme();
    applyLandingThemeToDocument(initial);
    return initial;
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaqId, setOpenFaqId] = useState<string>(FAQ_ITEMS[0].id);
  const [lightboxItem, setLightboxItem] = useState<ScreenshotMediaItem | null>(null);
  const legal = useLandingLegal();

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: LandingTheme = prev === 'dark' ? 'light' : 'dark';
      saveLandingTheme(next);
      applyLandingThemeToDocument(next);
      return next;
    });
  };

  const allLightboxItems = useMemo(() => {
    const seen = new Map<string, ScreenshotMediaItem>();
    for (const item of [
      HERO_DESKTOP_SCREENSHOT,
      HERO_MOBILE_SCREENSHOT,
      ...GALLERY_TABS.flatMap((t) => t.items),
    ]) {
      if (!seen.has(item.id)) seen.set(item.id, item);
    }
    return Array.from(seen.values());
  }, []);

  return (
    <div className="landing-hero-bg min-h-screen text-slate-900 transition-colors duration-200 dark:text-slate-100">
      <div className="landing-shell-print-hide flex min-h-screen flex-col">
        {/* 2.1 Sticky Navigation */}
        <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800/85 dark:bg-[#071426]/90">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:gap-3 sm:px-6 lg:px-8">
            <a
              href="#top"
              className="flex shrink-0 items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#40E0D0] sm:gap-2.5"
            >
              <BrandLogo
                variant="mark"
                className="h-8 w-8 shrink-0 rounded-lg bg-white p-0.5 ring-1 ring-slate-200/80 sm:h-9 sm:w-9 dark:ring-slate-700"
              />
              <span className="flex flex-col leading-none font-extrabold tracking-tight text-[#1E3A5F] sm:block sm:text-lg sm:leading-normal dark:text-white">
                <span className="text-[11px] font-bold tracking-wide text-slate-600 uppercase sm:text-lg sm:font-extrabold sm:tracking-tight sm:normal-case sm:text-[#1E3A5F] dark:text-slate-300 dark:sm:text-white">
                  Fahrschulen
                </span>{' '}
                <span className="text-sm text-teal-700 sm:text-lg dark:text-[#40E0D0]">
                  RoutePilot
                </span>
              </span>
            </a>

            <nav
              aria-label="Hauptnavigation"
              className="hidden items-center gap-5 text-xs font-semibold text-slate-600 lg:flex xl:gap-6 xl:text-sm dark:text-slate-300"
            >
              {LANDING_NAV_ITEMS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="whitespace-nowrap transition hover:text-[#1E3A5F] dark:hover:text-[#40E0D0]"
                >
                  {item.label}
                </a>
              ))}
            </nav>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={
                  theme === 'dark' ? 'Zum hellen Design wechseln' : 'Zum dunklen Design wechseln'
                }
                title={theme === 'dark' ? 'Helles Design' : 'Dunkles Design'}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:border-teal-400 hover:text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-[#40E0D0] dark:hover:text-[#40E0D0]"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              <a
                href={APP_LOGIN_URL}
                className="hidden shrink-0 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:border-[#1E3A5F] hover:bg-slate-50 sm:inline-flex dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-[#40E0D0] dark:hover:bg-slate-800"
              >
                Anmelden
              </a>

              <a
                href={APP_REGISTER_URL}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-[#1E3A5F] px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#162d4b] sm:gap-1.5 sm:px-4 dark:bg-[#40E0D0] dark:text-slate-950 dark:hover:bg-teal-300"
              >
                <span className="hidden sm:inline">Kostenlos testen</span>
                <span className="sm:hidden">Testen</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </a>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-expanded={mobileMenuOpen}
                aria-label="Navigationsmenü öffnen"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 lg:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {mobileMenuOpen && (
            <div className="border-t border-slate-200 bg-white px-4 py-3 lg:hidden dark:border-slate-800 dark:bg-[#09182d]">
              <nav className="flex flex-col gap-2 text-sm font-semibold">
                {LANDING_NAV_ITEMS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {item.label}
                  </a>
                ))}
                <div className="mt-1 flex gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <a
                    href={APP_LOGIN_URL}
                    className="flex-1 rounded-xl border border-slate-300 py-2 text-center text-xs font-semibold text-slate-800 dark:border-slate-700 dark:text-slate-100"
                  >
                    Anmelden
                  </a>
                  <a
                    href={APP_REGISTER_URL}
                    className="flex-1 rounded-xl bg-[#1E3A5F] py-2 text-center text-xs font-bold text-white dark:bg-[#40E0D0] dark:text-slate-950"
                  >
                    Kostenlos testen
                  </a>
                </div>
              </nav>
            </div>
          )}
        </header>

        <main id="top" className="flex-1">
          {/* 2.2 Hero-Sektion */}
          <section className="mx-auto max-w-7xl px-4 pt-10 pb-16 sm:px-6 sm:pt-14 sm:pb-20 lg:px-8 lg:pt-16">
            <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-6">
                <div className="inline-flex max-w-full items-center gap-2 rounded-full border border-teal-500/35 bg-teal-500/10 px-3.5 py-1.5 text-xs font-semibold text-teal-900 dark:border-[#40E0D0]/40 dark:bg-[#40E0D0]/10 dark:text-[#40E0D0]">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Aktuell 0 € in der offenen Testphase – keine Zahlungsdaten erforderlich
                  </span>
                </div>

                <h1 className="text-3xl leading-[1.14] font-extrabold tracking-tight text-[#1E3A5F] sm:text-4xl lg:text-[2.75rem] dark:text-white">
                  Weniger Leerfahrten. Mehr Fahrstunden.{' '}
                  <span className="text-teal-700 dark:text-[#40E0D0]">
                    KI-gestützte Tourenplanung
                  </span>{' '}
                  für moderne Fahrschulen.
                </h1>

                <p className="text-base leading-relaxed text-slate-600 sm:text-lg dark:text-slate-300">
                  Fahrschulen RoutePilot plant Ihre Fahrstunden mit Live-KI inklusive
                  Tagesend-Zielort-Anker, Entwurfsmodus vor Sammel-Freigabe, astronomischer
                  Dunkelheits-Automatik und Ride-Buddy-Übergaben – ergänzt um Büro-Terminfinder am
                  Telefon, Live-Kalender-Abo (iCal/WebCal), Live-Fahrzeugstandort,
                  Vertretungsassistent, § 28 FahrlG-Wächter (495 Min.), digitalen
                  Ausbildungsnachweis, Kompetenz-Ampel, ROI-Report und CSV-Delta-Abgleich.
                </p>

                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                  <a
                    href={APP_REGISTER_URL}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1E3A5F] px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-[#1E3A5F]/20 transition hover:bg-[#162d4b] dark:bg-[#40E0D0] dark:text-slate-950 dark:shadow-[#40E0D0]/15 dark:hover:bg-teal-300"
                  >
                    <span>Jetzt kostenloses Fahrschul-Konto erstellen</span>
                    <ArrowRight className="h-4 w-4" />
                  </a>

                  <a
                    href="#einblicke"
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-3.5 text-sm font-semibold text-slate-800 transition hover:border-[#1E3A5F] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 dark:hover:border-[#40E0D0]"
                  >
                    <span>Ansichten &amp; Funktionen entdecken</span>
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs font-medium text-slate-600 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-[#40E0D0]" />
                    Offene Pilot- &amp; Testphase (0 €)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <PhoneCall className="h-3.5 w-3.5 text-emerald-600 dark:text-[#40E0D0]" />
                    Terminfinder, Live-WebCal &amp; 24h-/2h-Push
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Scale className="h-3.5 w-3.5 text-emerald-600 dark:text-[#40E0D0]" />
                    § 28 FahrlG (495 Min.) &amp; Dunkelheits-Automatik
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-[#40E0D0]" />
                    Parallelbetrieb, Onboarding &amp; Server in DE (AVV)
                  </span>
                </div>
              </div>

              {/* Hero Device Mockup Combination (Desktop + Mobile foreground) */}
              <div className="relative lg:col-span-6">
                <div className="relative mx-auto max-w-2xl pb-6 sm:pr-8 sm:pb-10">
                  <DesktopFrame
                    item={HERO_DESKTOP_SCREENSHOT}
                    onZoom={setLightboxItem}
                    eager
                    priority
                  />

                  <div className="mt-4 mx-auto w-44 sm:mt-0 sm:absolute sm:right-0 sm:bottom-0 sm:w-44 md:w-48">
                    <MobileFrame
                      item={HERO_MOBILE_SCREENSHOT}
                      onZoom={setLightboxItem}
                      eager
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 2.3 Kern-Vorteile */}
          <section
            id="vorteile"
            className="border-y border-slate-200/80 bg-white/75 py-16 sm:py-20 dark:border-slate-800/80 dark:bg-[#09182d]/85"
          >
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="mx-auto max-w-3xl text-center">
                <span className="inline-flex items-center rounded-full border border-[#1E3A5F]/20 bg-[#1E3A5F]/5 px-3 py-1 text-xs font-bold text-[#1E3A5F] dark:border-[#40E0D0]/30 dark:bg-[#40E0D0]/10 dark:text-[#40E0D0]">
                  Entwickelt für den Fahrschul-Alltag
                </span>
                <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E3A5F] sm:text-3xl dark:text-white">
                  Zwölf Stärken für Tourenplanung, Büro-Alltag und Rechtssicherheit
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                  Von Tagesend-Anker, Entwurfsmodus und Büro-Terminfinder über Live-Kalender-Abo
                  (WebCal), Krankheits-Vertretung, § 28 FahrlG-Schutz und Kompetenz-Ampel bis zu
                  Live-Fahrzeugstandort, ROI-Report und geführtem Onboarding.
                </p>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {/* Card 1 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <BrandBenefitBadge variant="ki-planung" className="h-14 w-14 shrink-0" />
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      Live-KI-Planung, Tagesend-Anker &amp; Entwurfsmodus
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Prüft Theorie-Zeitblöcke (ohne 495-Min.-Anrechnung) und Stamm-Serientermine als
                    Anker, optimiert mit Tagesend-Zielort-Anker gegen Abend-Leerfahrten, plant im
                    sicheren Entwurfsmodus bis zur Sammel-Freigabe und bietet 1-Klick-Rollback.
                  </p>
                </article>

                {/* Card 2 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-teal-500/10 text-teal-700 dark:bg-[#40E0D0]/15 dark:text-[#40E0D0]">
                      <PhoneCall className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      Büro-Telefon-Assistent: Sofort-Terminfinder
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Findet während des Telefonats freie, routenoptimale Slots über alle passenden
                    Fahrlehrer und Fahrzeuge inklusive Umweg-, FahrlG- und Getriebe-Check – und
                    bucht den Wunschtermin mit 1 Klick direkt in den Kalender.
                  </p>
                </article>

                {/* Card 3 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300">
                      <CalendarClock className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      Live-Kalender-Abo (iCal / WebCal) &amp; Erinnerungen
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Automatisch synchronisierter WebCal-Feed (Apple, Google, Samsung &amp; Outlook
                    inkl. Datenschutz-Modi) plus automatische 24h-/2h-Termin-Erinnerungen (E-Mail
                    &amp; Schüler-Web-Push) und optionales Sonntagabend-Wochenbriefing.
                  </p>
                </article>

                {/* Card 4 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-700 dark:bg-[#40E0D0]/15 dark:text-[#40E0D0]">
                      <Scale className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      § 28 FahrlG-Wächter, ArbZG &amp; Dunkelheits-Automatik
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Überwacht maximal 495 Min./Tag (11 EH) und gesetzliche ArbZG-Pausen in Echtzeit,
                    prüft Nachtfahrten automatisch gegen astronomische Dämmerungszeiten am Standort
                    und erstellt das Behörden-Tagesprotokoll als CSV &amp; A4.
                  </p>
                </article>

                {/* Card 5 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-teal-500/10 text-teal-700 dark:bg-[#40E0D0]/15 dark:text-[#40E0D0]">
                      <PenTool className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      Digitaler Ausbildungsnachweis &amp; Kompetenz-Ampel
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Touch-Unterschrift im Fahrzeug (offlinefähig, B197-Getriebe &amp; Popup-freier
                    A4-Sammeldruck) kombiniert mit der strukturierten Prüfungsreife-Checkliste
                    (Kompetenz-Ampel) und transparenter Ausbildungsstand-Übersicht.
                  </p>
                </article>

                {/* Card 6 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300">
                      <ClipboardCheck className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      TÜV/DEKRA-Prüfungstag &amp; Prüfungs-Countdown
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Bündelt Vormittags-/Nachmittagsblöcke am Prüfungszentrum im 55-/60-Min.-Takt
                    inklusive vorgelagerter Aufwärm-Fahrstunden, Fahrzeug-Compliance, Laufzettel,
                    Standortanker sowie Wochen-Tempo-Warnung im Prüfungs-Countdown.
                  </p>
                </article>

                {/* Card 7 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#1E3A5F]/10 text-[#1E3A5F] dark:bg-[#40E0D0]/15 dark:text-[#40E0D0]">
                      <Radar className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      Nachrücker-Radar &amp; Opt-In Schüler-Slot-Tausch
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Web-Push bei Stornos startet das Spontan-Nachrücker-Radar mit Ranking und
                    1-Klick-Link. Optional zuschaltbar: der selbstständige Schüler-Slot-Tausch bei
                    Kurzfrist-Stornos (Opt-In, standardmäßig AUS für volle Kontrolle).
                  </p>
                </article>

                {/* Card 8 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300">
                      <Users className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      Krankheits-Vertretungsassistent &amp; Ride-Buddys
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Fällt ein Fahrlehrer krankheitsbedingt aus, prüft der Vertretungsassistent
                    sofort freie Kollegen inklusive B197- &amp; FahrlG-Limit und verteilt Stunden per
                    1-Klick um. Ride-Buddy-Fahrgemeinschaften sorgen zusätzlich für 0-Min.-Übergaben.
                  </p>
                </article>

                {/* Card 9 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <BrandBenefitBadge variant="fahrzeugsharing" className="h-14 w-14 shrink-0" />
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      Fuhrpark-Sharing, Kopplung &amp; „Wo steht das Auto?“
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Teilt Fahrzeuge mit 2-Wochen-Wechsel &amp; Kollegentausch, beantwortet in „Wo
                    steht das Auto?“ live Standort sowie nächste Übergabe und reserviert gekoppelte
                    Gespanne (BE &amp; Motorrad+PKW) sowie E-Auto-Ladeblocker doppelbuchungsfrei.
                  </p>
                </article>

                {/* Card 10 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300">
                      <BarChart3 className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      Leerfahrten-, Auslastungs- &amp; ROI-Report
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Macht bezahlte Unterrichtsminuten, eingesparte Leerfahrtzeiten, Ausfallquoten und
                    Fahrzeugauslastung pro Fahrlehrer, Fahrzeug und Filiale im direkten
                    Vorperioden-Vergleich messbar.
                  </p>
                </article>

                {/* Card 11 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-700 dark:bg-sky-400/15 dark:text-sky-300">
                      <Upload className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      CSV-Delta-Abgleich, Schnell-Schüler &amp; Abrechnung
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    CSV-/Excel-Import mit Delta-Abgleich &amp; Archivierungs-Vorschlag, 30-Sek.-
                    Schnell-Schüler im Auto, revisionssichere Abrechnungs-Abgleichliste, Rollback
                    sowie offene .ics-, CSV- &amp; JSON-Exporte.
                  </p>
                </article>

                {/* Card 12 */}
                <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3.5">
                    <BrandBenefitBadge
                      variant="fahrlehrer-entlastung"
                      className="h-14 w-14 shrink-0"
                    />
                    <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                      Rollen-Onboarding &amp; Schüler-Portal („Nur Planung“)
                    </h3>
                  </div>
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Geführte Schritt-für-Schritt-Startassistenten für Leitung, Zuteiler,
                    Fahrlehrer und neue Schüler (3-Schritte-Onboarding) – oder sofort nutzbar ohne
                    Schüler-E-Mail im Modus „Nur Planung“.
                  </p>
                </article>
              </div>
            </div>
          </section>

          {/* 2.3b Parallelbetrieb statt Systemwechsel */}
          <section id="parallelbetrieb" className="py-16 sm:py-20">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="mx-auto max-w-3xl text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E3A5F]/20 bg-[#1E3A5F]/5 px-3 py-1 text-xs font-bold text-[#1E3A5F] dark:border-[#40E0D0]/30 dark:bg-[#40E0D0]/10 dark:text-[#40E0D0]">
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>Parallelbetrieb ohne Wechselhürde</span>
                </span>
                <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E3A5F] sm:text-3xl dark:text-white">
                  Behalten Sie Ihre Fahrschulverwaltung – und ergänzen Sie den KI-Turbo für die
                  Tourenplanung
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                  Verwaltungs- und Theorie-Portale lösen ein anderes Problem: Rechnungen,
                  Lernstände und behördliche Nachweise. Im Kalender bleiben sie oft passive
                  Terminzettel – genau dort setzt Fahrschulen RoutePilot als spezialisierter
                  Dispositions-Spezialist an.
                </p>
              </div>

              {/* Verwaltung vs. Touren-Optimierung */}
              <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <CalendarClock className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        {PARALLEL_COMPARISON.classic.title}
                      </h3>
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {PARALLEL_COMPARISON.classic.subtitle}
                      </p>
                    </div>
                  </div>
                  <ul className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                    {PARALLEL_COMPARISON.classic.points.map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <span
                          aria-hidden="true"
                          className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400 dark:bg-slate-500"
                        />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl border-2 border-teal-500/50 bg-gradient-to-br from-teal-50/70 via-white to-sky-50/60 p-6 shadow-sm dark:border-[#40E0D0]/50 dark:from-[#0f2944] dark:via-[#0d1f36] dark:to-[#0a2338]">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E3A5F] text-[#40E0D0]">
                      <Route className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-[#1E3A5F] dark:text-white">
                        {PARALLEL_COMPARISON.routepilot.title}
                      </h3>
                      <p className="text-xs font-semibold text-teal-700 dark:text-[#40E0D0]">
                        {PARALLEL_COMPARISON.routepilot.subtitle}
                      </p>
                    </div>
                  </div>
                  <ul className="mt-4 space-y-2.5 text-sm text-slate-700 dark:text-slate-200">
                    {PARALLEL_COMPARISON.routepilot.points.map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-[#40E0D0]" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Die 5 Argumente */}
              <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-6">
                {PARALLEL_ARGUMENTS.map((arg, index) => (
                  <article
                    key={arg.id}
                    className={`flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-400/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36] ${
                      index < 3
                        ? 'lg:col-span-2'
                        : index === 3
                          ? 'lg:col-span-3'
                          : 'md:col-span-2 lg:col-span-3'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-bold text-teal-800 dark:border-[#40E0D0]/35 dark:bg-[#40E0D0]/10 dark:text-[#40E0D0]">
                          {arg.badge}
                        </span>
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1E3A5F]/10 text-[#1E3A5F] dark:bg-[#40E0D0]/15 dark:text-[#40E0D0]">
                          {ARGUMENT_ICONS[arg.id]}
                        </div>
                      </div>
                      <h3 className="mt-3.5 text-base font-bold text-[#1E3A5F] dark:text-white">
                        {arg.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                        {arg.description}
                      </p>
                    </div>
                    <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed font-medium text-slate-700 dark:border-slate-700/80 dark:bg-slate-900/70 dark:text-slate-200">
                      {arg.highlight}
                    </div>
                  </article>
                ))}
              </div>

              {/* Positionierungs-Statement */}
              <div className="mt-8 rounded-2xl border border-[#1E3A5F]/20 bg-gradient-to-r from-[#1E3A5F] via-[#173254] to-[#0f2540] p-6 text-white shadow-lg sm:p-8 dark:border-[#40E0D0]/30">
                <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
                  <blockquote className="max-w-3xl border-l-4 border-[#40E0D0] pl-4 text-sm leading-relaxed text-slate-100 sm:text-base">
                    „Behalten Sie Ihr bestehendes Verwaltungs- und Theorie-System für Rechnungen,
                    Prüfungsanmeldungen und Theorie-Bögen. Fahrschulen RoutePilot ergänzt genau
                    den Teil, der jede Woche Stunden kostet: automatische Tourenplanung mit
                    Tagesend-Anker &amp; Entwurfsmodus, Büro-Sofort-Terminfinder, Live-Kalender-Abo
                    (iCal/WebCal), Live-Fahrzeugstandort, Krankheits-Vertretungsassistent, § 28
                    FahrlG-Schutz (495 Min.), digitaler Ausbildungsnachweis, Kompetenz-Ampel,
                    Wirtschaftlichkeits-Report und CSV-Delta-Abgleich.“
                  </blockquote>
                  <a
                    href={APP_REGISTER_URL}
                    className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#40E0D0] px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-teal-300"
                  >
                    <span>Parallel &amp; kostenlos testen</span>
                    <ArrowRight className="h-4 w-4" />
                  </a>
                </div>
              </div>
            </div>
          </section>

          {/* 2.4 Interaktive Screenshot-Galerie */}
          <section
            id="einblicke"
            className="border-y border-slate-200/80 bg-white/75 py-16 sm:py-20 dark:border-slate-800/80 dark:bg-[#09182d]/85"
          >
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="mx-auto mb-10 max-w-3xl text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/30 bg-teal-500/10 px-3 py-1 text-xs font-bold text-teal-800 dark:text-[#40E0D0]">
                  <Route className="h-3.5 w-3.5" />
                  <span>Einblick in die Praxis – PC &amp; Smartphone</span>
                </span>
                <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E3A5F] sm:text-3xl dark:text-white">
                  Echte Ansichten aus dem täglichen Fahrbetrieb
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                  Wechseln Sie zwischen Kalender &amp; Karte, KI-Planungs-Panel, B197-/Fuhrpark-
                  Ansicht und den Smartphone-Ansichten für Fahrlehrer und Fahrschüler.
                </p>
              </div>

              <ScreenshotGallery onOpenLightbox={setLightboxItem} />
            </div>
          </section>

          {/* 2.4b Themen- & Praxis-Ratgeber (Deep SEO Content Hubs) */}
          <section id="ratgeber" className="py-16 sm:py-20">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="mx-auto max-w-3xl text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E3A5F]/20 bg-[#1E3A5F]/5 px-3 py-1 text-xs font-bold text-[#1E3A5F] dark:border-[#40E0D0]/30 dark:bg-[#40E0D0]/10 dark:text-[#40E0D0]">
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Praxis-Ratgeber &amp; Funktions-Guides</span>
                </span>
                <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E3A5F] sm:text-3xl dark:text-white">
                  Jedes Fachthema verständlich auf einer eigenen Detailseite
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                  Erfahren Sie im Detail, wie Fahrschulen RoutePilot Leerfahrten reduziert, § 28
                  FahrlG &amp; ArbZG einhält, Fahrten digital quittiert, TÜV/DEKRA-Prüfungstage
                  bündelt und Absagen per Web-Push schließt.
                </p>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {SEO_TOPIC_PAGES.map((topic) => (
                  <a
                    key={topic.slug}
                    href={`./${topic.slug}/`}
                    className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-500/70 hover:shadow-md dark:border-slate-800 dark:bg-[#0d1f36] dark:hover:border-[#40E0D0]/60"
                  >
                    <div>
                      <span className="inline-flex items-center rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-bold text-teal-800 dark:border-[#40E0D0]/35 dark:bg-[#40E0D0]/10 dark:text-[#40E0D0]">
                        {topic.badge}
                      </span>
                      <h3 className="mt-3 text-base font-bold text-[#1E3A5F] group-hover:text-teal-700 dark:text-white dark:group-hover:text-[#40E0D0]">
                        {topic.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                        {topic.description}
                      </p>
                    </div>
                    <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-[#40E0D0]">
                      <span>Ratgeber lesen</span>
                      <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                    </span>
                  </a>
                ))}
              </div>
            </div>
          </section>

          {/* Geräte & Desktop-Client */}
          <section id="geraete" className="py-16 sm:py-20">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="mx-auto max-w-3xl text-center">
                <h2 className="text-2xl font-extrabold tracking-tight text-[#1E3A5F] sm:text-3xl dark:text-white">
                  Überall synchron: Im Büro am PC &amp; unterwegs im Fahrschulwagen
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                  Web-App, Smartphone-PWA und Windows-Desktop-App greifen in Echtzeit auf denselben
                  Cloud-Datenbestand zu.
                </p>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1E3A5F]/10 text-[#1E3A5F] dark:bg-[#40E0D0]/15 dark:text-[#40E0D0]">
                    <Laptop className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-[#1E3A5F] dark:text-white">
                    Direkt im Browser (PC &amp; Mac)
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Ohne Installation sofort startklar – inklusive geführtem Rollen-Onboarding,
                    Büro-Sofort-Terminfinder und Live-Fahrzeugstandort für Disponenten und Leitung.
                  </p>
                  <a
                    href={APP_LOGIN_URL}
                    className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 hover:underline dark:text-[#40E0D0]"
                  >
                    <span>Web-App öffnen</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </a>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-500/10 text-teal-700 dark:bg-[#40E0D0]/15 dark:text-[#40E0D0]">
                    <Smartphone className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-[#1E3A5F] dark:text-white">
                    Smartphone-App (PWA für iOS &amp; Android)
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Mit einem Tipp auf dem Startbildschirm – ideal für Touch-Signatur im Wagen
                    sowie Live-iCal/WebCal-Abo, 24h-/2h-Web-Push und Schüler-Onboarding unterwegs.
                  </p>
                  <a
                    href={APP_REGISTER_URL}
                    className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 hover:underline dark:text-[#40E0D0]"
                  >
                    <span>Kostenlos testen</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </a>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-[#0d1f36]">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-700 dark:bg-sky-400/15 dark:text-sky-300">
                    <Download className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-[#1E3A5F] dark:text-white">
                    Windows-Desktop-Client (Electron)
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    Optionales Desktop-Programm für das Fahrschul-Büro – nutzt exakt dieselben
                    synchronen Cloud-Daten wie Web-App und Handy.
                  </p>
                  <a
                    href={DESKTOP_RELEASES_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 hover:underline dark:text-[#40E0D0]"
                  >
                    <span>Releases auf GitHub ansehen</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>
          </section>

          {/* 2.5 Highlight-Sektion: Kostenlose Testphase */}
          <section id="testphase" className="py-16 sm:py-20">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="overflow-hidden rounded-3xl border border-[#1E3A5F]/20 bg-gradient-to-br from-[#1E3A5F] via-[#173254] to-[#0f2540] p-6 text-white shadow-2xl sm:p-10 lg:p-12 dark:border-[#40E0D0]/30">
                <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
                  <div className="space-y-4 lg:col-span-7">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#40E0D0]/40 bg-[#40E0D0]/15 px-3 py-1 text-xs font-bold text-[#40E0D0]">
                      <CalendarClock className="h-3.5 w-3.5" />
                      <span>Offene Pilot- &amp; Testphase</span>
                    </span>
                    <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                      Kostenlose Testphase – Warum jetzt einsteigen?
                    </h2>
                    <p className="text-sm leading-relaxed text-slate-200 sm:text-base">
                      In der aktuellen Entwicklungs- und Pilotphase entstehen Ihrer Fahrschule{' '}
                      <strong className="text-[#40E0D0]">0,00 € Kosten</strong> – inklusive der
                      KI-Routenoptimierung, die aktuell vollständig vom Betreiber getragen wird.
                      Nutzen Sie die Pilotphase, testen Sie den Alltagseinsatz und gestalten Sie neue
                      Funktionen aktiv mit Ihrem Praxis-Feedback mit.
                    </p>

                    <div className="grid grid-cols-1 gap-3 pt-2 text-xs sm:grid-cols-2 sm:text-sm">
                      <div className="flex items-start gap-2 rounded-xl bg-white/8 px-3.5 py-2.5 ring-1 ring-white/10">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#40E0D0]" />
                        <span>Keine Kreditkarte &amp; keine IBAN nötig</span>
                      </div>
                      <div className="flex items-start gap-2 rounded-xl bg-white/8 px-3.5 py-2.5 ring-1 ring-white/10">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#40E0D0]" />
                        <span>Keine automatische Umwandlung in ein Abo</span>
                      </div>
                      <div className="flex items-start gap-2 rounded-xl bg-white/8 px-3.5 py-2.5 ring-1 ring-white/10">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#40E0D0]" />
                        <span>Jederzeit Export als .ics, CSV &amp; JSON</span>
                      </div>
                      <div className="flex items-start gap-2 rounded-xl bg-white/8 px-3.5 py-2.5 ring-1 ring-white/10">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#40E0D0]" />
                        <span>Vollständige Kontolöschung mit einem Klick</span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-white/15 bg-white/10 p-6 backdrop-blur-xs lg:col-span-5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-bold tracking-wide text-[#40E0D0] uppercase">
                        Pilot-Konditionen
                      </span>
                      <span className="rounded-full bg-emerald-400/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
                        Sofort startklar
                      </span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-4xl font-extrabold tracking-tight text-white">
                        0,00 €
                      </span>
                      <span className="text-xs text-slate-300">in der offenen Testphase</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-200">
                      Voller Funktionsumfang für Fahrschulleitung, Fahrlehrer, Bürokraft/Zuteiler
                      sowie unbegrenzte Schüler-Einladungen.
                    </p>
                    <div className="mt-5 space-y-2.5">
                      <a
                        href={APP_REGISTER_URL}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#40E0D0] px-4 py-3 text-sm font-bold text-slate-950 transition hover:bg-teal-300"
                      >
                        <span>Jetzt kostenlos registrieren</span>
                        <ArrowRight className="h-4 w-4" />
                      </a>
                      <a
                        href={APP_LOGIN_URL}
                        className="flex w-full items-center justify-center rounded-xl border border-white/25 bg-white/5 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/15"
                      >
                        <span>Bereits registriert? Zum Login</span>
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 2.6 Sicherheit & Datenschutz „Made in Germany / EU“ */}
          <section
            id="sicherheit"
            className="border-y border-slate-200/80 bg-white/75 py-16 sm:py-20 dark:border-slate-800/80 dark:bg-[#09182d]/85"
          >
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
              <div className="mx-auto max-w-3xl text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Sicherheit &amp; Datenschutz „Made in Germany / EU“</span>
                </span>
                <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E3A5F] sm:text-3xl dark:text-white">
                  Vertrauen und DSGVO-Klarheit für Fahrschulinhaber
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                  Entwickelt für deutsche Fahrschulen mit strikter Trennung zwischen Klarnamen auf
                  dem EU-Server und pseudonymisierter KI-Tourenberechnung.
                </p>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0d1f36]">
                  <Server className="h-6 w-6 text-[#1E3A5F] dark:text-[#40E0D0]" />
                  <h3 className="mt-3 text-sm font-bold text-[#1E3A5F] dark:text-white">
                    Serverstandort Deutschland (EU)
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Verschlüsselte PostgreSQL-Datenbank auf deutschen Servern und Transport über
                    HTTPS sowie Cloudflare-Edge.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0d1f36]">
                  <LockKeyhole className="h-6 w-6 text-[#1E3A5F] dark:text-[#40E0D0]" />
                  <h3 className="mt-3 text-sm font-bold text-[#1E3A5F] dark:text-white">
                    Datensparsame KI (Pseudonymisierung)
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Schüler-, Adress- und Spaltendaten werden bei KI-Planung, CSV-Import und
                    Diagnoseberichten vorab durch anonyme Codes (<code>S#</code>, <code>V#</code>,{' '}
                    <code>F#</code>, <code>H1</code>) ersetzt.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0d1f36]">
                  <FileCheck2 className="h-6 w-6 text-[#1E3A5F] dark:text-[#40E0D0]" />
                  <h3 className="mt-3 text-sm font-bold text-[#1E3A5F] dark:text-white">
                    Integrierter AVV (Art. 28 DSGVO)
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Direkt bei der Registrierung einsehbar, akzeptierbar und jederzeit als
                    personalisierter Vertrag (.md / Druck-PDF) im Account abrufbar.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0d1f36]">
                  <DatabaseBackup className="h-6 w-6 text-[#1E3A5F] dark:text-[#40E0D0]" />
                  <h3 className="mt-3 text-sm font-bold text-[#1E3A5F] dark:text-white">
                    Backups &amp; volle Datenhoheit
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Automatisierte Server-Backups, DSGVO-Datenexport (JSON) sowie 1-Klick-Export von
                    Fahrplänen als <code>.ics</code> und CSV.
                  </p>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-center text-xs text-slate-500 dark:text-slate-400">
                <UserCheck className="h-4 w-4 text-teal-600 dark:text-[#40E0D0]" />
                <span>
                  Produktauftritt: <strong>Fahrschulen RoutePilot</strong> · Technische EU-API unter{' '}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] dark:bg-slate-800">
                    {TECH_API_URL}
                  </code>
                </span>
              </div>
            </div>
          </section>

          {/* 2.7 Häufige Fragen (FAQ) */}
          <section id="faq" className="py-16 sm:py-20">
            <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
              <div className="text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1E3A5F]/20 bg-[#1E3A5F]/5 px-3 py-1 text-xs font-bold text-[#1E3A5F] dark:border-[#40E0D0]/30 dark:bg-[#40E0D0]/10 dark:text-[#40E0D0]">
                  <Users className="h-3.5 w-3.5" />
                  <span>Häufige Fragen</span>
                </span>
                <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#1E3A5F] sm:text-3xl dark:text-white">
                  Antworten für Fahrschulen &amp; Fahrlehrer
                </h2>
              </div>

              <div className="mt-8 space-y-3">
                {FAQ_ITEMS.map((item) => {
                  const isOpen = openFaqId === item.id;
                  const panelId = `${item.id}-panel`;
                  return (
                    <div
                      key={item.id}
                      className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#0d1f36]"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => setOpenFaqId((prev) => (prev === item.id ? '' : item.id))}
                        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-bold text-[#1E3A5F] transition hover:bg-slate-50/80 sm:text-base dark:text-white dark:hover:bg-slate-800/50"
                      >
                        <span>{item.question}</span>
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-teal-600 dark:text-[#40E0D0]' : ''
                          }`}
                        />
                      </button>
                      <div
                        id={panelId}
                        hidden={!isOpen}
                        className={
                          isOpen
                            ? 'border-t border-slate-100 px-5 py-4 text-sm leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300'
                            : 'hidden'
                        }
                      >
                        {item.answer}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 2.8 Abschluss-CTA */}
          <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
            <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-lg sm:p-10 dark:border-slate-800 dark:bg-[#0d1f36]">
              <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
                <div className="space-y-3 lg:col-span-7">
                  <h2 className="text-2xl font-extrabold tracking-tight text-[#1E3A5F] sm:text-3xl dark:text-white">
                    Bereit für entspanntere Tage ohne unnötige Leerfahrten?
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
                    Starten Sie in wenigen Minuten mit Ihrer Fahrschule – komplett kostenlos in der
                    offenen Pilotphase, ohne Zahlungsdaten und inklusive AVV.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-2">
                    <a
                      href={APP_REGISTER_URL}
                      className="inline-flex items-center gap-2 rounded-2xl bg-[#1E3A5F] px-6 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-[#162d4b] dark:bg-[#40E0D0] dark:text-slate-950 dark:hover:bg-teal-300"
                    >
                      <span>Kostenlos registrieren</span>
                      <ArrowRight className="h-4 w-4" />
                    </a>
                    <a
                      href={APP_LOGIN_URL}
                      className="inline-flex items-center rounded-2xl border border-slate-300 bg-slate-50 px-5 py-3.5 text-sm font-semibold text-slate-800 transition hover:border-[#1E3A5F] hover:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-[#40E0D0]"
                    >
                      <span>Anmelden</span>
                    </a>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700">
                    <picture>
                      <source srcSet={brandAssetUrl('landing-banner.webp')} type="image/webp" />
                      <img
                        src={brandAssetUrl('landing-banner.png')}
                        alt="Fahrschulen RoutePilot – KI-Tourenplanung Banner"
                        width={544}
                        height={217}
                        loading="lazy"
                        decoding="async"
                        className="block h-auto w-full object-contain"
                        draggable={false}
                      />
                    </picture>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </main>

        <LandingLegalFooter legal={legal} />
      </div>

      <LandingLegalModals legal={legal} />

      <ScreenshotLightbox
        item={lightboxItem}
        items={allLightboxItems}
        onSelect={setLightboxItem}
        onClose={() => setLightboxItem(null)}
      />
    </div>
  );
};
