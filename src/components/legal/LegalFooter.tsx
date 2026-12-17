import React from 'react';
import { Cookie, FileText, Scale, ShieldCheck } from 'lucide-react';
import { useLegal } from '../../store/LegalContext';
import { useI18n } from '../../store/I18nContext';

export const LegalFooter: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { tr } = useI18n();
  const { openLegalDocument, openConsentSettings, consent, myConsents } = useLegal();

  return (
    <footer
      className={`no-print border-t border-slate-200 bg-white/90 text-xs text-slate-600 ${
        compact ? 'mt-4 rounded-xl border px-4 py-2.5' : 'px-4 py-3'
      }`}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <button
            type="button"
            onClick={() => openLegalDocument('imprint')}
            className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-teal-700 hover:underline"
          >
            <Scale className="h-3.5 w-3.5 text-slate-400" />
            {tr('Impressum')}</button>
          <button
            type="button"
            onClick={() => openLegalDocument('privacy')}
            className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-teal-700 hover:underline"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
            {tr('Datenschutzerklärung')}</button>
          <button
            type="button"
            onClick={() => openLegalDocument('terms')}
            className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-teal-700 hover:underline"
          >
            <FileText className="h-3.5 w-3.5 text-slate-400" />
            {tr('AGB / Nutzungsbedingungen')}</button>
          <button
            type="button"
            onClick={() =>
              openLegalDocument(myConsents?.personalizedDpa ? 'personalized_dpa' : 'dpa_avv')
            }
            className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-teal-700 hover:underline"
          >
            <FileText className="h-3.5 w-3.5 text-slate-400" />
            {tr('AVV (Art. 28)')}</button>
          <button
            type="button"
            onClick={openConsentSettings}
            className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-900 hover:underline"
          >
            <Cookie className="h-3.5 w-3.5" />
            {tr('Cookie- / Speicher-Einstellungen')}{' '}<span className="ml-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
              {consent.decided
                ? consent.externalMaps
                  ? 'Karten aktiv'
                  : 'Nur erforderlich'
                : tr('Offen')}
            </span>
          </button>
        </div>

        <span className="text-[11px] text-slate-400">
          {tr('Fahrschulen RoutePilot · KI-Fahrtenplanung für Fahrschulen')}</span>
      </div>
    </footer>
  );
};
