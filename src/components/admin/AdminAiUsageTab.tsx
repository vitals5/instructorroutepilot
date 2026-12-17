import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Coins,
  Download,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import {
  apiDownloadAdminAiUsageCsv,
  apiGetAdminAiUsage,
} from '../../services/apiClient';
import { useToast } from '../../store/ToastContext';
import type { AdminAiUsageReportDto, AiUsageFeature } from '../../types/api';
import { SectionCard } from '../common/UiChrome';
import { useI18n } from '../../store/I18nContext';

type UsageRangeOption = 'today' | '7d' | '30d' | 'month' | 'all' | 'custom';
type UsageFeatureFilter = 'all' | AiUsageFeature;

function formatEur(val: number): string {
  return `${val.toLocaleString('de-DE', {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  })} €`;
}

function formatUsd(val: number): string {
  return `$${val.toLocaleString('en-US', {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  })}`;
}

function formatDateTimeDe(iso: string | null): string {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminAiUsageTab: React.FC = () => {
  const { tr } = useI18n();
  const { pushToast } = useToast();
  const [range, setRange] = useState<UsageRangeOption>('month');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [feature, setFeature] = useState<UsageFeatureFilter>('all');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [report, setReport] = useState<AdminAiUsageReportDto | null>(null);
  const [expandedSchools, setExpandedSchools] = useState<Record<string, boolean>>({});

  const loadUsage = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGetAdminAiUsage({
        range,
        from: range === 'custom' && fromDate ? fromDate : undefined,
        to: range === 'custom' && toDate ? toDate : undefined,
        feature,
      });
      setReport(res);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'KI-Verbrauchsdaten konnten nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [range, fromDate, toDate, feature, pushToast]);

  useEffect(() => {
    void loadUsage();
  }, [loadUsage]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const res = await apiDownloadAdminAiUsageCsv({
        range,
        from: range === 'custom' && fromDate ? fromDate : undefined,
        to: range === 'custom' && toDate ? toDate : undefined,
        feature,
      });
      pushToast('success', tr('CSV-Export heruntergeladen ({{v0}}).', { v0: res.filename }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'CSV-Export fehlgeschlagen.',
      );
    } finally {
      setExporting(false);
    }
  };

  const toggleSchool = (key: string) => {
    setExpandedSchools((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <SectionCard
      tone="indigo"
      icon={<Coins className="h-4.5 w-4.5" />}
      title={tr('KI-Verbrauch & Kosten pro Fahrschule und Fahrlehrer')}
      subtitle={tr('Auswertung aller KI-Läufe (Planung & CSV-Import) inklusive Prompt-, Completion-, Reasoning-Tokens und OpenRouter-Kosten (inkl. geschätzter Abbruch-Tokens).')}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting || loading}
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>{tr('CSV-Export')}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadUsage()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{tr('Aktualisieren')}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'today', label: 'Heute' },
                { id: '7d', label: '7 Tage' },
                { id: '30d', label: '30 Tage' },
                { id: 'month', label: 'Aktueller Monat' },
                { id: 'all', label: 'Gesamt' },
                { id: 'custom', label: 'Benutzerdefiniert' },
              ] as Array<{ id: UsageRangeOption; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                  range === opt.id
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {range === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                />
              </div>
            )}
            <select
              aria-label={tr('KI-Funktion filtern')}
              value={feature}
              onChange={(e) => setFeature(e.target.value as UsageFeatureFilter)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
            >
              <option value="all">{tr('Alle KI-Funktionen')}</option>
              <option value="schedule_plan">{tr('Nur KI-Fahrplaner')}</option>
              <option value="csv_import_mapping">{tr('Nur CSV-Import-Assistent')}</option>
            </select>
          </div>
        </div>

        {loading && !report ? (
          <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-8 text-xs text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            {tr('Berechne KI-Verbrauchsdaten…')}</div>
        ) : report ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="text-[11px] font-semibold text-slate-500 uppercase">
                  {tr('KI-Läufe (Erfolg / Fallback)')}</div>
                <div className="mt-1 text-lg font-bold text-slate-900">
                  {report.totals.runsCount.toLocaleString('de-DE')}{' '}
                  <span className="text-xs font-medium text-slate-500">
                    ({report.totals.successRuns} / {report.totals.fallbackRuns})
                  </span>
                </div>
                {report.totals.estimatedRuns > 0 && (
                  <div className="mt-0.5 text-[11px] text-amber-700">
                    inkl. {report.totals.estimatedRuns} {tr('geschätzter Timeout-/Abbruch-Läufe')}</div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="text-[11px] font-semibold text-slate-500 uppercase">
                  {tr('Tokens gesamt')}</div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                  {report.totals.totalTokens.toLocaleString('de-DE')}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                  {tr('In:')}{' '}{report.totals.promptTokens.toLocaleString('de-DE')} {tr('· Out:')}{' '}
                  {report.totals.completionTokens.toLocaleString('de-DE')}
                  {report.totals.reasoningTokens > 0
                    ? tr('(Reasoning: {{v0}})', { v0: report.totals.reasoningTokens.toLocaleString('de-DE') })
                    : ''}
                </div>
              </div>

              <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5">
                <div className="text-[11px] font-semibold text-indigo-800 uppercase">
                  {tr('Kosten gesamt')}</div>
                <div className="mt-1 font-mono text-lg font-bold text-indigo-950">
                  {formatEur(report.totals.costEur)}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-indigo-700">
                  {formatUsd(report.totals.costUsd)} {tr('· Kurs')}{' '}{report.usdToEurRate}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="text-[11px] font-semibold text-slate-500 uppercase">
                  {tr('Ø pro KI-Lauf')}</div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900">
                  {formatEur(report.totals.avgCostEurPerRun)}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                  Ø {report.totals.avgTokensPerRun.toLocaleString('de-DE')} {tr('Tokens / Lauf')}</div>
              </div>
            </div>

            {report.bySchool.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                {tr('Für den gewählten Zeitraum liegen noch keine KI-Läufe vor.')}</div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase">
                    <tr>
                      <th className="px-3.5 py-2.5 text-left">{tr('Fahrschule / Fahrlehrer')}</th>
                      <th className="px-3 py-2.5 text-right">{tr('Läufe')}</th>
                      <th className="px-3 py-2.5 text-right">{tr('Prompt')}</th>
                      <th className="px-3 py-2.5 text-right">{tr('Completion')}</th>
                      <th className="px-3 py-2.5 text-right">{tr('Gesamt-Tokens')}</th>
                      <th className="px-3 py-2.5 text-right">{tr('Kosten (EUR / USD)')}</th>
                      <th className="px-3 py-2.5 text-right">{tr('Letzter Lauf')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.bySchool.map((sch) => {
                      const sKey = sch.schoolId ?? '__none__';
                      const expanded = Boolean(expandedSchools[sKey]);
                      return (
                        <React.Fragment key={sKey}>
                          <tr
                            onClick={() => toggleSchool(sKey)}
                            className="cursor-pointer bg-slate-50/40 font-semibold text-slate-900 hover:bg-indigo-50/40"
                          >
                            <td className="px-3.5 py-2.5">
                              <span className="inline-flex items-center gap-1.5">
                                {expanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                                )}
                                <span>{sch.schoolName}</span>
                                <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                                  {sch.instructors.length} {tr('Fahrer')}</span>
                                {sch.estimatedRuns > 0 && (
                                  <span
                                    title={tr('Enthält geschätzte Tokens bei Timeouts/Abbrüchen')}
                                    className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
                                  >
                                    ~{sch.estimatedRuns} {tr('geschätzt')}</span>
                                )}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono">
                              {sch.runsCount}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono text-slate-600">
                              {sch.promptTokens.toLocaleString('de-DE')}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono text-slate-600">
                              {sch.completionTokens.toLocaleString('de-DE')}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono font-bold">
                              {sch.totalTokens.toLocaleString('de-DE')}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono">
                              <span className="font-bold text-indigo-900">
                                {formatEur(sch.costEur)}
                              </span>{' '}
                              <span className="text-[10.5px] text-slate-500">
                                ({formatUsd(sch.costUsd)})
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right text-[11px] font-normal text-slate-500">
                              {formatDateTimeDe(sch.lastRunAt)}
                            </td>
                          </tr>
                          {expanded &&
                            sch.instructors.map((inst, idx) => (
                              <tr
                                key={inst.instructorId ?? `${sKey}-anon-${idx}`}
                                className="bg-white text-slate-700"
                              >
                                <td className="py-2 pr-3.5 pl-9">
                                  <div className="flex items-center gap-1.5">
                                    <Activity className="h-3 w-3 text-teal-600" />
                                    <span>{inst.instructorName}</span>
                                    {inst.estimatedRuns > 0 && (
                                      <span className="rounded bg-amber-50 px-1 py-0.5 text-[10px] text-amber-800 ring-1 ring-amber-200">
                                        ~{inst.estimatedRuns} {tr('geschätzt')}</span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3.5 py-2 text-right font-mono">
                                  {inst.runsCount} ({inst.successRuns}/{inst.fallbackRuns})
                                </td>
                                <td className="px-3.5 py-2 text-right font-mono text-slate-500">
                                  {inst.promptTokens.toLocaleString('de-DE')}
                                </td>
                                <td className="px-3.5 py-2 text-right font-mono text-slate-500">
                                  {inst.completionTokens.toLocaleString('de-DE')}
                                  {inst.reasoningTokens > 0
                                    ? ` (R: ${inst.reasoningTokens.toLocaleString('de-DE')})`
                                    : ''}
                                </td>
                                <td className="px-3.5 py-2 text-right font-mono font-semibold text-slate-900">
                                  {inst.totalTokens.toLocaleString('de-DE')}
                                </td>
                                <td className="px-3.5 py-2 text-right font-mono">
                                  {formatEur(inst.costEur)}{' '}
                                  <span className="text-[10.5px] text-slate-400">
                                    ({formatUsd(inst.costUsd)})
                                  </span>
                                </td>
                                <td className="px-3.5 py-2 text-right text-[11px] text-slate-400">
                                  {formatDateTimeDe(inst.lastRunAt)}
                                </td>
                              </tr>
                            ))}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {report.byModel.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <div className="mb-2 text-[11px] font-bold text-slate-600 uppercase">
                  {tr('Verbrauch nach KI-Modell')}</div>
                <div className="flex flex-wrap gap-2">
                  {report.byModel.map((m) => (
                    <div
                      key={m.model}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px]"
                    >
                      <div className="font-mono font-semibold text-slate-800">
                        {m.model}
                      </div>
                      <div className="text-slate-600">
                        {m.runsCount} {tr('Läufe ·')}{' '}{m.totalTokens.toLocaleString('de-DE')} {tr('Tokens ·')}{' '}
                        <strong>{formatEur(m.costEur)}</strong>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>
    </SectionCard>
  );
};
