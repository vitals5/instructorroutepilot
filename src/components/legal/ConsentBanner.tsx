import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Cookie, MapPin, Shield, SlidersHorizontal, X } from 'lucide-react';
import { useLegal } from '../../store/LegalContext';

export const ConsentBanner: React.FC = () => {
  const {
    consent,
    isBannerOpen,
    isBannerExpanded,
    acceptAllConsent,
    acceptNecessaryOnlyConsent,
    saveCustomConsent,
    closeConsentBanner,
    openLegalDocument,
  } = useLegal();

  const [showDetails, setShowDetails] = useState(isBannerExpanded);
  const [mapsEnabled, setMapsEnabled] = useState(consent.externalMaps);
  const [securityEnabled, setSecurityEnabled] = useState(consent.externalSecurity);

  useEffect(() => {
    setMapsEnabled(consent.externalMaps);
    setSecurityEnabled(consent.externalSecurity);
  }, [consent.externalMaps, consent.externalSecurity, isBannerOpen]);

  useEffect(() => {
    if (isBannerExpanded) {
      setShowDetails(true);
    }
  }, [isBannerExpanded]);

  if (!isBannerOpen) return null;

  return (
    <div
      className="no-print fixed inset-x-0 bottom-0 z-[45] p-3 sm:p-4"
      role="region"
      aria-label="Cookie- und Speicher-Einstellungen"
    >
      <div className="mx-auto max-w-4xl rounded-2xl border border-slate-300 bg-white/95 p-4 shadow-2xl backdrop-blur sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Cookie className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Datenschutz & Speicher-Einstellungen (TDDDG / DSGVO)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Wir verwenden ausschließlich technisch notwendigen LocalStorage für Ihre Anmeldung
                und setzen <strong>keine Tracking- oder Werbe-Cookies</strong> ein. Optionale
                Drittanbieter-Dienste (OpenStreetMap-Karten/OSRM &amp; Cloudflare Turnstile) werden erst
                nach Ihrer aktiven Einwilligung geladen.{' '}
                <button
                  type="button"
                  onClick={() => openLegalDocument('privacy')}
                  className="font-semibold text-teal-700 underline hover:text-teal-900"
                >
                  Datenschutzerklärung
                </button>{' '}
                ·{' '}
                <button
                  type="button"
                  onClick={() => openLegalDocument('imprint')}
                  className="font-semibold text-teal-700 underline hover:text-teal-900"
                >
                  Impressum
                </button>
              </p>
            </div>
          </div>

          {consent.decided && (
            <button
              type="button"
              onClick={closeConsentBanner}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Einstellungen schließen"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {showDetails && (
          <div className="mt-3.5 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex items-start justify-between gap-3 rounded-lg bg-white p-3 ring-1 ring-slate-200">
              <div className="flex items-start gap-2.5">
                <Shield className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Technisch erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG)
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    LocalStorage für Login-Sitzung (<code>irp_auth_token_v1</code>,{' '}
                    <code>irp_refresh_token_v1</code>) und Ihre Einwilligungsentscheidung (
                    <code>irp_consent_v1</code>). Ohne diese Speicher ist kein geschützter Login möglich.
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                Immer aktiv
              </span>
            </div>

            <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg bg-white p-3 ring-1 ring-slate-200 hover:ring-teal-300">
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Externe Karten, Adresssuche &amp; OSRM-Routing
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Lädt Kartenkacheln (OpenStreetMap), Geokodierung (Photon/Nominatim) und reale
                    Straßenrouten (OSRM). Dabei wird Ihre IP-Adresse an die externen Dienstbetreiber
                    übertragen. Ohne Einwilligung rechnet das System per Luftlinie ohne Kartenkacheln.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={mapsEnabled}
                onChange={(e) => setMapsEnabled(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg bg-white p-3 ring-1 ring-slate-200 hover:ring-teal-300">
              <div className="flex items-start gap-2.5">
                <Shield className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Externe Sicherheitsprüfung (Cloudflare Turnstile)
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Lädt bei mehrfachen fehlgeschlagenen Anmeldeversuchen optional das
                    Bot-Schutz-Widget von Cloudflare (<code>challenges.cloudflare.com</code>).
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={securityEnabled}
                onChange={(e) => setSecurityEnabled(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
            </label>
          </div>
        )}

        {/* Gleichwertige Schaltflächen ohne Dark Patterns */}
        <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Einstellungen anpassen
            {showDetails ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showDetails && (
            <button
              type="button"
              onClick={() =>
                saveCustomConsent({
                  externalMaps: mapsEnabled,
                  externalSecurity: securityEnabled,
                })
              }
              className="rounded-xl border border-teal-700 bg-white px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50"
            >
              Auswahl speichern
            </button>
          )}

          <button
            type="button"
            onClick={acceptNecessaryOnlyConsent}
            className="rounded-xl border border-slate-300 bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200"
          >
            Nur notwendige verwenden
          </button>

          <button
            type="button"
            onClick={acceptAllConsent}
            className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            Alle akzeptieren
          </button>
        </div>
      </div>
    </div>
  );
};
