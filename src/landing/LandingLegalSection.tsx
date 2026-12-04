import React, { Suspense, useCallback, useEffect, useState } from 'react';
import {
  Cookie,
  Download,
  FileText,
  Mail,
  Printer,
  Scale,
  Shield,
  ShieldCheck,
  X,
} from 'lucide-react';
import { APP_VERSION_INFO } from '../domain/version';
import { CONTACT_EMAIL, SEO_TOPIC_PAGES } from '../seo/seoPages';

const LegalMarkdown = React.lazy(() =>
  import('../components/legal/LegalMarkdown').then((m) => ({ default: m.LegalMarkdown })),
);
import {
  createConsentPreferences,
  getDefaultConsentPreferences,
  loadStoredConsent,
  parseLegalRouteFromLocation,
  saveStoredConsent,
  type ConsentPreferences,
} from '../legal/consentStorage';
import { FALLBACK_LEGAL_DOCUMENTS } from '../legal/defaultLegalFallback';
import { apiGetLegalDocuments } from '../services/apiClient';
import { exportTextToFile } from '../services/routing';
import type { LegalDocType, LegalDocumentDto } from '../types/api';

const DOC_TABS: ReadonlyArray<{ id: LegalDocType; label: string }> = [
  { id: 'imprint', label: 'Impressum' },
  { id: 'privacy', label: 'Datenschutz' },
  { id: 'terms', label: 'AGB' },
  { id: 'dpa_avv', label: 'AVV (Muster)' },
];

export interface LandingLegalController {
  documents: LegalDocumentDto[];
  activeDoc: LegalDocType | null;
  openDoc: (doc: LegalDocType) => void;
  closeDoc: () => void;
  consentOpen: boolean;
  consent: ConsentPreferences;
  openConsent: () => void;
  closeConsent: () => void;
  saveConsent: (prefs: { externalMaps: boolean; externalSecurity: boolean }) => void;
  acceptNecessaryOnly: () => void;
  acceptAll: () => void;
}

export function useLandingLegal(): LandingLegalController {
  const [documents, setDocuments] = useState<LegalDocumentDto[]>(FALLBACK_LEGAL_DOCUMENTS);
  const [activeDoc, setActiveDoc] = useState<LegalDocType | null>(() => {
    if (typeof window === 'undefined') return null;
    return parseLegalRouteFromLocation(window.location);
  });
  const [consentOpen, setConsentOpen] = useState(false);
  const [consent, setConsent] = useState<ConsentPreferences>(
    () => loadStoredConsent() ?? getDefaultConsentPreferences(),
  );

  const loadDocs = useCallback(async () => {
    try {
      const res = await apiGetLegalDocuments();
      if (Array.isArray(res.documents) && res.documents.length > 0) {
        setDocuments(res.documents);
      }
    } catch {
      // Fallback legal documents stay visible even when offline
    }
  }, []);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onHashOrPop = () => {
      const parsed = parseLegalRouteFromLocation(window.location);
      if (parsed) setActiveDoc(parsed);
    };
    window.addEventListener('hashchange', onHashOrPop);
    window.addEventListener('popstate', onHashOrPop);
    return () => {
      window.removeEventListener('hashchange', onHashOrPop);
      window.removeEventListener('popstate', onHashOrPop);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.body.classList.toggle('legal-modal-open', Boolean(activeDoc));
    return () => document.body.classList.remove('legal-modal-open');
  }, [activeDoc]);

  return {
    documents,
    activeDoc,
    openDoc: setActiveDoc,
    closeDoc: () => setActiveDoc(null),
    consentOpen,
    consent,
    openConsent: () => setConsentOpen(true),
    closeConsent: () => setConsentOpen(false),
    saveConsent: (prefs) => {
      const saved = saveStoredConsent(createConsentPreferences(prefs));
      setConsent(saved);
      setConsentOpen(false);
    },
    acceptNecessaryOnly: () => {
      const saved = saveStoredConsent(createConsentPreferences('necessary'));
      setConsent(saved);
      setConsentOpen(false);
    },
    acceptAll: () => {
      const saved = saveStoredConsent(createConsentPreferences('all'));
      setConsent(saved);
      setConsentOpen(false);
    },
  };
}

export const LandingLegalFooter: React.FC<{ legal: LandingLegalController }> = ({ legal }) => {
  const openModalOnPlainClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    docType: LegalDocType,
  ) => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
      e.preventDefault();
      legal.openDoc(docType);
    }
  };

  return (
    <footer className="landing-shell-print-hide border-t border-slate-200 bg-white/95 text-slate-600 dark:border-slate-800 dark:bg-[#09182d] dark:text-slate-300">
      <div className="mx-auto max-w-7xl space-y-4 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 text-xs">
            <a
              href="./impressum/"
              onClick={(e) => openModalOnPlainClick(e, 'imprint')}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-700 transition hover:text-[#1E3A5F] hover:underline dark:text-slate-200 dark:hover:text-[#40E0D0]"
            >
              <Scale className="h-3.5 w-3.5 text-slate-400" />
              <span>Impressum</span>
            </a>
            <a
              href="./datenschutz/"
              onClick={(e) => openModalOnPlainClick(e, 'privacy')}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-700 transition hover:text-[#1E3A5F] hover:underline dark:text-slate-200 dark:hover:text-[#40E0D0]"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
              <span>Datenschutzerklärung</span>
            </a>
            <button
              type="button"
              onClick={() => legal.openDoc('terms')}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-700 transition hover:text-[#1E3A5F] hover:underline dark:text-slate-200 dark:hover:text-[#40E0D0]"
            >
              <FileText className="h-3.5 w-3.5 text-slate-400" />
              <span>AGB &amp; Nutzungsbedingungen</span>
            </button>
            <button
              type="button"
              onClick={() => legal.openDoc('dpa_avv')}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-700 transition hover:text-[#1E3A5F] hover:underline dark:text-slate-200 dark:hover:text-[#40E0D0]"
            >
              <FileText className="h-3.5 w-3.5 text-slate-400" />
              <span>AVV (Art. 28)</span>
            </button>
            <button
              type="button"
              onClick={legal.openConsent}
              className="inline-flex items-center gap-1.5 font-semibold text-teal-700 transition hover:text-teal-900 hover:underline dark:text-[#40E0D0] dark:hover:text-teal-300"
            >
              <Cookie className="h-3.5 w-3.5" />
              <span>Cookie- &amp; Speicher-Einstellungen</span>
            </button>
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-700 transition hover:text-[#1E3A5F] hover:underline dark:text-slate-200 dark:hover:text-[#40E0D0]"
            >
              <Mail className="h-3.5 w-3.5 text-slate-400" />
              <span>Kontakt</span>
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span>Fahrschulen RoutePilot · v{APP_VERSION_INFO.version}</span>
            <span aria-hidden="true">·</span>
            <span>Keine Tracking-Cookies</span>
          </div>
        </div>

        <nav
          aria-label="Ratgeber-Links im Footer"
          className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-200/70 pt-3 text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400"
        >
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            Themen-Ratgeber:
          </span>
          {SEO_TOPIC_PAGES.map((page) => (
            <a
              key={page.slug}
              href={`./${page.slug}/`}
              className="transition hover:text-[#1E3A5F] hover:underline dark:hover:text-[#40E0D0]"
            >
              {page.navTitle}
            </a>
          ))}
        </nav>
      </div>
    </footer>
  );
};

export const LandingLegalModals: React.FC<{ legal: LandingLegalController }> = ({ legal }) => {
  const [mapsDraft, setMapsDraft] = useState(legal.consent.externalMaps);
  const [securityDraft, setSecurityDraft] = useState(legal.consent.externalSecurity);

  useEffect(() => {
    setMapsDraft(legal.consent.externalMaps);
    setSecurityDraft(legal.consent.externalSecurity);
  }, [legal.consent.externalMaps, legal.consent.externalSecurity, legal.consentOpen]);

  useEffect(() => {
    if (!legal.activeDoc && !legal.consentOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        legal.closeDoc();
        legal.closeConsent();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [legal]);

  const currentDoc = legal.activeDoc
    ? legal.documents.find((d) => d.docType === legal.activeDoc) ?? legal.documents[0]
    : null;

  const handleDownloadMarkdown = async () => {
    if (!currentDoc) return;
    await exportTextToFile(
      `Fahrschulen-RoutePilot-${currentDoc.docType}-v${currentDoc.version}.md`,
      currentDoc.contentMarkdown,
      'text/markdown;charset=utf-8',
    );
  };

  return (
    <>
      {legal.activeDoc && currentDoc && (
        <div
          className="print-legal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-xs sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={currentDoc.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) legal.closeDoc();
          }}
        >
          <div className="print-legal-card flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl">
            <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600/10 text-teal-700">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">{currentDoc.title}</h2>
                  <p className="text-xs text-slate-500">
                    Stand / Version {currentDoc.version}
                    {currentDoc.updatedAt
                      ? ` · ${new Date(currentDoc.updatedAt).toLocaleDateString('de-DE')}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Drucken / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadMarkdown()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export (.md)</span>
                </button>
                <button
                  type="button"
                  onClick={legal.closeDoc}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                  aria-label="Rechtsdokument schließen"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="no-print flex flex-wrap gap-1.5 border-b border-slate-200 bg-white px-5 py-2.5">
              {DOC_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => legal.openDoc(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    legal.activeDoc === tab.id
                      ? 'bg-[#1E3A5F] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="print-legal-body flex-1 overflow-y-auto px-6 py-5">
              <Suspense
                fallback={
                  <div className="py-8 text-center text-xs text-slate-500">
                    Rechtsdokument wird geladen…
                  </div>
                }
              >
                <LegalMarkdown content={currentDoc.contentMarkdown} />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {legal.consentOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Cookie- und Speicher-Einstellungen"
          onClick={(e) => {
            if (e.target === e.currentTarget) legal.closeConsent();
          }}
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-[#0d1f36] dark:text-slate-100">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/10 text-teal-700 dark:text-[#40E0D0]">
                  <Cookie className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold">
                    Datenschutz &amp; Speicher-Einstellungen (TDDDG / DSGVO)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Auf dieser Landing Page werden keine Tracking-Cookies gesetzt.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={legal.closeConsent}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                aria-label="Dialog schließen"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/50">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Shield className="h-4 w-4 text-emerald-600" />
                  <span>Technisch erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG)</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  LocalStorage für Ihre Designwahl (<code>irp_landing_theme_v1</code>), die
                  Einwilligungsauswahl (<code>irp_consent_v1</code>) sowie nach Login in der App für
                  Ihre Sitzungs-Tokens. Kein Tracking, keine Werbung.
                </p>
              </div>

              <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div>
                  <span className="text-xs font-semibold">
                    OpenStreetMap-Karten &amp; OSRM (App-Funktion)
                  </span>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Voreinstellung für die interaktive Kartenansicht nach dem Login in der Web-App.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={mapsDraft}
                  onChange={(e) => setMapsDraft(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div>
                  <span className="text-xs font-semibold">
                    Cloudflare Turnstile (App-Login-Schutz)
                  </span>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Wird nur bei Bedarf beim Login in der Web-App zur Bot-Abwehr verwendet.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={securityDraft}
                  onChange={(e) => setSecurityDraft(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={legal.acceptNecessaryOnly}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Nur Erforderliche
              </button>
              <button
                type="button"
                onClick={() =>
                  legal.saveConsent({ externalMaps: mapsDraft, externalSecurity: securityDraft })
                }
                className="rounded-xl border border-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-[#1E3A5F] hover:bg-slate-50 dark:border-[#40E0D0] dark:text-[#40E0D0] dark:hover:bg-slate-800"
              >
                Auswahl speichern
              </button>
              <button
                type="button"
                onClick={legal.acceptAll}
                className="rounded-xl bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162d4b] dark:bg-[#40E0D0] dark:text-slate-950 dark:hover:bg-teal-300"
              >
                Alle akzeptieren
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
