import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import {
  apiGetAdminLegalOverview,
  apiUpdateLegalDocument,
  apiUpdateLegalOperatorConfig,
} from '../../services/apiClient';
import { useLegal } from '../../store/LegalContext';
import { useToast } from '../../store/ToastContext';
import type {
  AdminLegalOverviewDto,
  LegalDocType,
  LegalOperatorConfigDto,
} from '../../types/api';
import { LegalMarkdown } from '../legal/LegalMarkdown';

const DOC_META: Record<LegalDocType, { label: string; hint: string }> = {
  imprint: {
    label: 'Impressum (§ 5 DDG)',
    hint: 'Anbieterkennzeichnung mit ladungsfähiger Anschrift und Kontaktmöglichkeiten.',
  },
  privacy: {
    label: 'Datenschutzerklärung (DSGVO / TDDDG)',
    hint: 'Informationen zu GitHub Pages, Cloudflare, Hetzner EU, OpenRouter, SMTP & Rechten.',
  },
  terms: {
    label: 'AGB & Nutzungsbedingungen',
    hint: 'Vertragliche Nutzungsregeln für Fahrlehrer und Fahrschulen.',
  },
  dpa_avv: {
    label: 'AVV nach Art. 28 DSGVO',
    hint: 'Mustervertrag zur Auftragsverarbeitung inkl. TOMs und Unterauftragsverarbeitern.',
  },
};

const TEMPLATE_PLACEHOLDERS = [
  '{{BETREIBER_NAME}}',
  '{{BETREIBER_FIRMA}}',
  '{{BETREIBER_STRASSE}}',
  '{{BETREIBER_PLZ}}',
  '{{BETREIBER_ORT}}',
  '{{BETREIBER_EMAIL}}',
  '{{BETREIBER_TELEFON}}',
  '{{BETREIBER_UST_ID}}',
] as const;

function resolvePreviewPlaceholders(
  markdown: string,
  op: LegalOperatorConfigDto,
): string {
  const fullAddress = `${op.street}, ${`${op.postalCode} ${op.city}`.trim()}`.replace(
    /^,\s*|,\s*$/g,
    '',
  );
  const map: Record<string, string> = {
    '{{BETREIBER_NAME}}': op.name,
    '{{BETREIBER_FIRMA}}': op.company || op.name,
    '{{BETREIBER_STRASSE}}': op.street,
    '{{BETREIBER_PLZ}}': op.postalCode,
    '{{BETREIBER_ORT}}': op.city,
    '{{BETREIBER_LAND}}': op.country,
    '{{BETREIBER_ANSCHRIFT}}': fullAddress,
    '{{BETREIBER_EMAIL}}': op.email,
    '{{BETREIBER_TELEFON}}': op.phone,
    '{{BETREIBER_UST_ID}}': op.vatId,
    '{{BETREIBER_VERANTWORTLICHER}}': op.responsiblePerson || op.name,
    '{{AUFSICHTSBEHOERDE}}': op.supervisoryAuthority,
  };
  let out = markdown;
  for (const [token, value] of Object.entries(map)) {
    out = out.split(token).join(value);
  }
  return out;
}

export const AdminLegalTab: React.FC = () => {
  const { pushToast } = useToast();
  const { refreshPublicLegal } = useLegal();

  const [overview, setOverview] = useState<AdminLegalOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);

  const [operatorDraft, setOperatorDraft] = useState<LegalOperatorConfigDto | null>(null);
  const [savingOperator, setSavingOperator] = useState(false);

  const [selectedDoc, setSelectedDoc] = useState<LegalDocType>('imprint');
  const [docVersion, setDocVersion] = useState('1.0');
  const [docMarkdown, setDocMarkdown] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiGetAdminLegalOverview();
      setOverview(data);
      setOperatorDraft(data.operator);
      const currentDoc = data.documents.find((d) => d.docType === selectedDoc) ?? data.documents[0];
      if (currentDoc) {
        setDocVersion(currentDoc.version);
        setDocMarkdown(currentDoc.templateMarkdown ?? currentDoc.contentMarkdown);
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Rechtsdaten konnten nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [pushToast, selectedDoc]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectDoc = (docType: LegalDocType) => {
    setSelectedDoc(docType);
    const found = overview?.documents.find((d) => d.docType === docType);
    if (found) {
      setDocVersion(found.version);
      setDocMarkdown(found.templateMarkdown ?? found.contentMarkdown);
    }
  };

  const applyServerOverview = async (data: AdminLegalOverviewDto) => {
    setOverview(data);
    setOperatorDraft(data.operator);
    const currentDoc = data.documents.find((d) => d.docType === selectedDoc);
    if (currentDoc) {
      setDocVersion(currentDoc.version);
      setDocMarkdown(currentDoc.templateMarkdown ?? currentDoc.contentMarkdown);
    }
    await refreshPublicLegal();
  };

  const handleSaveOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!operatorDraft) return;
    setSavingOperator(true);
    try {
      const updated = await apiUpdateLegalOperatorConfig({
        name: operatorDraft.name,
        company: operatorDraft.company,
        street: operatorDraft.street,
        postalCode: operatorDraft.postalCode,
        city: operatorDraft.city,
        country: operatorDraft.country,
        email: operatorDraft.email,
        phone: operatorDraft.phone,
        vatId: operatorDraft.vatId,
        responsiblePerson: operatorDraft.responsiblePerson,
        supervisoryAuthority: operatorDraft.supervisoryAuthority,
      });
      await applyServerOverview(updated);
      pushToast('success', 'Betreiberdaten (§ 5 DDG) gespeichert und in Rechtstexte übernommen.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSavingOperator(false);
    }
  };

  const handleSaveDocument = async (resetToDefault = false) => {
    setSavingDoc(true);
    try {
      const updated = await apiUpdateLegalDocument(selectedDoc, {
        version: docVersion.trim() || '1.0',
        contentMarkdown: resetToDefault ? undefined : docMarkdown,
        resetToDefault,
      });
      await applyServerOverview(updated);
      pushToast(
        'success',
        resetToDefault
          ? 'Standardvorlage aus Betreiberdaten wiederhergestellt.'
          : `${DOC_META[selectedDoc].label} (Version ${docVersion.trim() || '1.0'}) gespeichert.`,
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSavingDoc(false);
    }
  };

  if (loading || !operatorDraft || !overview) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Lade Betreiberdaten &amp; Rechtstexte…
      </div>
    );
  }

  const activeDocMeta = overview.documents.find((d) => d.docType === selectedDoc);

  return (
    <div className="space-y-6">
      {/* Betreiberdaten § 5 DDG */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Scale className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Betreiber- &amp; Impressumsdaten (§ 5 DDG / Art. 13 DSGVO)
              </h2>
              <p className="text-xs text-slate-500">
                Änderungen fließen automatisch in alle nicht manuell überschriebenen Rechtstexte ein.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Aktualisieren
          </button>
        </div>

        <form onSubmit={(e) => void handleSaveOperator(e)} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Name / Vertretungsberechtigter *
            </label>
            <input
              type="text"
              required
              value={operatorDraft.name}
              onChange={(e) => setOperatorDraft({ ...operatorDraft, name: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Firma / Projektbezeichnung
            </label>
            <input
              type="text"
              value={operatorDraft.company}
              onChange={(e) => setOperatorDraft({ ...operatorDraft, company: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Ladungsfähige Straße &amp; Hausnummer *
            </label>
            <input
              type="text"
              required
              value={operatorDraft.street}
              onChange={(e) => setOperatorDraft({ ...operatorDraft, street: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">PLZ *</label>
              <input
                type="text"
                required
                value={operatorDraft.postalCode}
                onChange={(e) =>
                  setOperatorDraft({ ...operatorDraft, postalCode: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Ort *</label>
              <input
                type="text"
                required
                value={operatorDraft.city}
                onChange={(e) => setOperatorDraft({ ...operatorDraft, city: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Land *</label>
            <input
              type="text"
              required
              value={operatorDraft.country}
              onChange={(e) => setOperatorDraft({ ...operatorDraft, country: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Kontakt-E-Mail (§ 5 DDG) *
            </label>
            <input
              type="email"
              required
              value={operatorDraft.email}
              onChange={(e) => setOperatorDraft({ ...operatorDraft, email: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Telefonnummer
            </label>
            <input
              type="text"
              value={operatorDraft.phone}
              onChange={(e) => setOperatorDraft({ ...operatorDraft, phone: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              USt-IdNr. (optional)
            </label>
            <input
              type="text"
              value={operatorDraft.vatId}
              onChange={(e) => setOperatorDraft({ ...operatorDraft, vatId: e.target.value })}
              placeholder="z. B. DE123456789"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Verantwortlicher (§ 18 Abs. 2 MStV / DSGVO)
            </label>
            <input
              type="text"
              value={operatorDraft.responsiblePerson}
              onChange={(e) =>
                setOperatorDraft({ ...operatorDraft, responsiblePerson: e.target.value })
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Zuständige Datenschutz-Aufsichtsbehörde
            </label>
            <input
              type="text"
              value={operatorDraft.supervisoryAuthority}
              onChange={(e) =>
                setOperatorDraft({ ...operatorDraft, supervisoryAuthority: e.target.value })
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end sm:col-span-2">
            <button
              type="submit"
              disabled={savingOperator}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {savingOperator ? 'Speichere…' : 'Betreiberdaten speichern'}
            </button>
          </div>
        </form>
      </section>

      {/* Rechtstexte & Versionierung */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <FileText className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Rechtstexte &amp; Versionierung (AGB, Datenschutz, AVV, Impressum)
              </h2>
              <p className="text-xs text-slate-500">
                Eine Erhöhung der Versionsnummer bei AGB, Datenschutz oder AVV fordert bestehende
                Fahrlehrer beim nächsten Login automatisch zur erneuten Zustimmung auf.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Eye className="h-3.5 w-3.5" />
            {showPreview ? 'Editor anzeigen' : 'Markdown-Vorschau'}
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(Object.keys(DOC_META) as LegalDocType[]).map((docType) => {
            const meta = overview.documents.find((d) => d.docType === docType);
            return (
              <button
                key={docType}
                type="button"
                onClick={() => handleSelectDoc(docType)}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  selectedDoc === docType
                    ? 'bg-teal-700 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {DOC_META[docType].label}{' '}
                <span className="opacity-75">
                  (v{meta?.version ?? '1.0'}
                  {meta?.isCustomized ? ' · Angepasst' : ''})
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="text-xs text-slate-600">{DOC_META[selectedDoc].hint}</p>
            <div className="w-40">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Dokument-Version
              </label>
              <input
                type="text"
                value={docVersion}
                onChange={(e) => setDocVersion(e.target.value)}
                placeholder="z. B. 1.1"
                className="w-full rounded-xl border border-slate-300 px-3 py-1.5 font-mono text-sm"
              />
            </div>
          </div>

          <div className="rounded-xl border border-teal-100 bg-teal-50/70 px-3.5 py-2.5 text-[11px] text-teal-900">
            <span className="font-semibold">Dynamische Betreiber-Platzhalter:</span>{' '}
            {TEMPLATE_PLACEHOLDERS.map((token, idx) => (
              <React.Fragment key={token}>
                <code className="rounded bg-white px-1 py-0.5 font-mono text-[10.5px] text-teal-800 ring-1 ring-teal-200">
                  {token}
                </code>
                {idx < TEMPLATE_PLACEHOLDERS.length - 1 ? ' · ' : ''}
              </React.Fragment>
            ))}{' '}
            — werden automatisch aus den oben gespeicherten Betreiberdaten (§ 5 DDG) ersetzt.
          </div>

          {showPreview ? (
            <div className="max-h-[420px] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-5">
              <LegalMarkdown content={resolvePreviewPlaceholders(docMarkdown, operatorDraft)} />
            </div>
          ) : (
            <textarea
              rows={15}
              value={docMarkdown}
              onChange={(e) => setDocMarkdown(e.target.value)}
              className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs leading-relaxed focus:border-teal-600 focus:outline-none"
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={savingDoc || !activeDocMeta?.isCustomized}
              onClick={() => void handleSaveDocument(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Auf Standardtext zurücksetzen
            </button>

            <button
              type="button"
              disabled={savingDoc}
              onClick={() => void handleSaveDocument(false)}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {savingDoc ? 'Speichere…' : 'Dokument & Version speichern'}
            </button>
          </div>
        </div>
      </section>

      {/* Organisatorische Compliance-Checkliste (AVV & Art. 30 VVT) */}
      <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div className="space-y-2 text-xs text-amber-950">
            <h3 className="flex items-center gap-1.5 text-sm font-bold">
              Organisatorische Betreiber-Pflichten (AVV-Unterauftragsverarbeiter &amp; Art. 30 DSGVO)
            </h3>
            <p className="leading-relaxed text-amber-900">
              Folgende rechtliche/organisatorische Schritte außerhalb des Source-Codes müssen vor
              dem kommerziellen Produktivbetrieb abgeschlossen sein:
            </p>
            <ul className="list-disc space-y-1 pl-4 text-amber-900">
              <li>
                <strong>Hetzner Online GmbH:</strong> AVV im Hetzner Konfigurator/Cloud-Console
                elektronisch abschließen.
              </li>
              <li>
                <strong>Cloudflare:</strong> Data Processing Addendum (DPA) in den Account-Einstellungen
                aktivieren (EU-Edge/Standardvertragsklauseln).
              </li>
              <li>
                <strong>OpenRouter &amp; STRATO AG (SMTP-Anbieter):</strong> DPA/AVV bei OpenRouter
                sowie AVV bei der STRATO AG (bzw. dem konfigurierten SMTP-Anbieter) dokumentieren
                (KI erhält nur serverseitig pseudonymisierte Kürzel).
              </li>
              <li>
                <strong>Verzeichnis von Verarbeitungstätigkeiten (Art. 30 DSGVO):</strong> Interne
                Dokumentation der TOMs (Argon2id, AES-256-GCM, JWT/Refresh-Rotation, verschlüsselte
                Backups) sowie anwaltliche Prüfung der finalen AGB &amp; AVV-Texte.
              </li>
            </ul>
            <p className="flex items-center gap-1.5 pt-1 text-[11px] font-medium text-amber-800">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Hinweis: Die mitgelieferten Texte sind technisch vollständige Mustertexte und ersetzen
              keine individuelle Rechtsberatung.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
