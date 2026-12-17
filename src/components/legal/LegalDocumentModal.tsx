import React, { useEffect } from 'react';
import { Download, FileText, Printer, ShieldCheck, X } from 'lucide-react';
import { exportTextToFile } from '../../services/routing';
import { useLegal, type ActiveLegalModalDoc } from '../../store/LegalContext';
import type { LegalDocType } from '../../types/api';
import { LegalMarkdown } from './LegalMarkdown';
import { useI18n } from '../../store/I18nContext';

const DOC_TABS: Array<{ id: LegalDocType; label: string }> = [
  { id: 'imprint', label: 'Impressum' },
  { id: 'privacy', label: 'Datenschutz' },
  { id: 'terms', label: 'AGB' },
  { id: 'dpa_avv', label: 'AVV (Muster)' },
];

export const LegalDocumentModal: React.FC = () => {
  const { tr } = useI18n();
  const {
    activeDoc,
    openLegalDocument,
    closeLegalDocument,
    documents,
    myConsents,
  } = useLegal();

  useEffect(() => {
    if (!activeDoc || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeLegalDocument();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDoc, closeLegalDocument]);

  if (!activeDoc) return null;

  const isPersonalized = activeDoc === 'personalized_dpa';
  const currentDoc = !isPersonalized
    ? documents.find((d) => d.docType === activeDoc) ?? documents[0]
    : null;

  const title = isPersonalized
    ? 'Mein Auftragsverarbeitungsvertrag (AVV nach Art. 28 DSGVO)'
    : currentDoc?.title ?? 'Rechtliche Hinweise';

  const version = isPersonalized
    ? myConsents?.currentVersions.dpa_avv ?? '1.0'
    : currentDoc?.version ?? '1.0';

  const updatedAt = isPersonalized
    ? myConsents?.consents.find((c) => c.consentType === 'dpa_avv')?.acceptedAt ?? null
    : currentDoc?.updatedAt ?? null;

  const markdown = isPersonalized
    ? myConsents?.personalizedDpa ??
      documents.find((d) => d.docType === 'dpa_avv')?.contentMarkdown ??
      ''
    : currentDoc?.contentMarkdown ?? '';

  const handleDownloadMarkdown = async () => {
    const filename =
      activeDoc === 'personalized_dpa'
        ? `Fahrschulen-RoutePilot-AVV-v${version}.md`
        : `Fahrschulen-RoutePilot-${activeDoc}-v${version}.md`;
    await exportTextToFile(filename, markdown, 'text/markdown;charset=utf-8');
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const switchTab = (tabId: Exclude<ActiveLegalModalDoc, null>) => {
    openLegalDocument(tabId);
  };

  return (
    <div
      className="print-legal-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeLegalDocument();
      }}
    >
      <div className="print-legal-card flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Kopfleiste */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600/10 text-teal-700">
              {isPersonalized ? <ShieldCheck className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">{title}</h2>
              <p className="text-xs text-slate-500">
                {tr('Stand / Version')}{' '}{version}
                {updatedAt ? ` · ${new Date(updatedAt).toLocaleDateString('de-DE')}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Printer className="h-3.5 w-3.5" />
              {tr('Drucken / PDF')}</button>
            <button
              type="button"
              onClick={() => void handleDownloadMarkdown()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              {tr('Export (.md)')}</button>
            <button
              type="button"
              onClick={closeLegalDocument}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
              aria-label={tr('Rechtsdokument schließen')}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Dokument-Navigation */}
        <div className="no-print flex flex-wrap gap-1.5 border-b border-slate-200 bg-white px-5 py-2.5">
          {DOC_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => switchTab(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeDoc === tab.id
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
          {myConsents?.personalizedDpa && (
            <button
              type="button"
              onClick={() => switchTab('personalized_dpa')}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeDoc === 'personalized_dpa'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {tr('Mein AVV (Art. 28)')}</button>
          )}
        </div>

        {/* Inhalt */}
        <div className="print-legal-body flex-1 overflow-y-auto px-6 py-5">
          <LegalMarkdown content={markdown} />
        </div>
      </div>
    </div>
  );
};
