import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Building2,
  CarFront,
  Coins,
  Flame,
  GraduationCap,
  Route,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  FinancialControllingDimensionRowDto,
  FinancialControllingReportDto,
  FinancialHeatmapCellDto,
} from '../../types/api';
import { SectionCard } from '../common/UiChrome';
import { useI18n } from '../../store/I18nContext';

interface FinancialControllingSectionProps {
  controlling: FinancialControllingReportDto;
  onOpenSettingsModal: () => void;
}

type DimensionKey = 'instructor' | 'vehicle' | 'branch' | 'license_class';

function fmtEur(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val.toFixed(2).replace('.', ',')} €`;
}

function fmtNum(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(digits).replace('.', ',');
}

const HEATMAP_SLOTS_ORDER = [
  { key: '07-09', label: '07–09' },
  { key: '09-11', label: '09–11' },
  { key: '11-13', label: '11–13' },
  { key: '13-15', label: '13–15' },
  { key: '15-17', label: '15–17' },
  { key: '17-21', label: '17–21' },
];

const WEEKDAYS_ORDER = [
  { num: 1, label: 'Mo' },
  { num: 2, label: 'Di' },
  { num: 3, label: 'Mi' },
  { num: 4, label: 'Do' },
  { num: 5, label: 'Fr' },
  { num: 6, label: 'Sa' },
  { num: 7, label: 'So' },
];

function heatmapCellClass(tier: FinancialHeatmapCellDto['profitabilityTier']): string {
  if (tier === 'high') return 'border-emerald-300 bg-emerald-100/90 text-emerald-950';
  if (tier === 'medium') return 'border-teal-300 bg-teal-50 text-teal-950';
  if (tier === 'low') return 'border-amber-300 bg-amber-50 text-amber-950';
  if (tier === 'negative') return 'border-rose-300 bg-rose-100 text-rose-950';
  return 'border-slate-200 bg-slate-50/70 text-slate-400';
}

export const FinancialControllingSection: React.FC<FinancialControllingSectionProps> = ({
  controlling,
  onOpenSettingsModal,
}) => {
  const { tr } = useI18n();
  const [dimTab, setDimTab] = useState<DimensionKey>('instructor');

  const { totals, aiVsManualDeadhead: aiCmp } = controlling;

  const activeRows: FinancialControllingDimensionRowDto[] = useMemo(() => {
    if (dimTab === 'vehicle') return controlling.byVehicle;
    if (dimTab === 'branch') return controlling.byBranch;
    if (dimTab === 'license_class') return controlling.byLicenseClass;
    return controlling.byInstructor;
  }, [controlling, dimTab]);

  const maxTimelineVal = useMemo(() => {
    if (controlling.timelineFinancials.length === 0) return 100;
    return Math.max(
      100,
      ...controlling.timelineFinancials.map((p) =>
        Math.max(p.revenueEur, Math.abs(p.contributionMargin1Eur)),
      ),
    );
  }, [controlling.timelineFinancials]);

  const maxAbsRowDb1 = useMemo(() => {
    if (activeRows.length === 0) return 100;
    return Math.max(100, ...activeRows.map((r) => Math.abs(r.contributionMargin1Eur)));
  }, [activeRows]);

  const heatmapByCoord = useMemo(() => {
    const map = new Map<string, FinancialHeatmapCellDto>();
    for (const c of controlling.weekdaySlotHeatmap) {
      map.set(`${c.weekday}:${c.slotKey}`, c);
    }
    return map;
  }, [controlling.weekdaySlotHeatmap]);

  return (
    <SectionCard
      tone="indigo"
      icon={<Coins className="h-4.5 w-4.5" />}
      title={tr('Erweitertes Finanz-Controlling (Deckungsbeitragsrechnung DB I & DB II)')}
      subtitle={tr('Mehrdimensionale Erlös-, Leerfahrten- & Kostenanalyse (kalkulatorische Klassen-, Fahrzeug- und Personalsätze · aggregiert ohne Schüler-Klarnamen).')}
      action={
        <button
          type="button"
          onClick={onOpenSettingsModal}
          className="no-print inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-50"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>{tr('Kosten- & Erlössätze')}</span>
        </button>
      }
    >
      <div className="space-y-5">
        {/* Top Controlling KPI Grid */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
            <div className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
              {tr('Gesamterlös (kalk.)')}</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900">
              {fmtEur(totals.revenueEur)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {tr('Unterricht')}{' '}{fmtEur(totals.lessonRevenueEur)} {tr('· Prüfung')}{' '}{fmtEur(totals.examRevenueEur)} {tr('· Ausfall')}{' '}{fmtEur(totals.cancellationFeeRevenueEur)}
            </div>
          </div>

          <div className="rounded-2xl border border-teal-200 bg-teal-50/55 p-3.5">
            <div className="text-[11px] font-bold tracking-wide text-teal-800 uppercase">
              {tr('Deckungsbeitrag I (DB I)')}</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-xl font-extrabold ${
                  totals.contributionMargin1Eur >= 0 ? 'text-teal-950' : 'text-rose-700'
                }`}
              >
                {fmtEur(totals.contributionMargin1Eur)}
              </span>
              <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-teal-900">
                {totals.margin1Percent !== null ? `${fmtNum(totals.margin1Percent, 1)} %` : '—'}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-teal-800">
              {tr('Var. Fahrzeug')}{' '}{fmtEur(totals.variableVehicleCostEur)} {tr('· Personal')}{' '}
              {fmtEur(totals.teachingPersonnelCostEur + totals.idleAndDeadheadPersonnelCostEur)}
            </div>
          </div>

          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/55 p-3.5">
            <div className="text-[11px] font-bold tracking-wide text-indigo-900 uppercase">
              {tr('Deckungsbeitrag II (DB II)')}</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className={`text-xl font-extrabold ${
                  totals.contributionMargin2Eur >= 0 ? 'text-indigo-950' : 'text-rose-700'
                }`}
              >
                {fmtEur(totals.contributionMargin2Eur)}
              </span>
              <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-indigo-900">
                {totals.margin2Percent !== null ? `${fmtNum(totals.margin2Percent, 1)} %` : '—'}
              </span>
            </div>
            <div className="mt-1 text-[11px] text-indigo-800">
              {tr('Anteilige Fixkosten (')}{fmtNum(controlling.periodMonths, 2)} {tr('Mon.):')}{' '}
              {fmtEur(totals.totalFixedCostEur)}
            </div>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5">
            <div className="flex items-center gap-1 text-[11px] font-bold tracking-wide text-amber-900 uppercase">
              <Route className="h-3.5 w-3.5" />
              <span>{tr('Transfer-Leerfahrten (€ / km)')}</span>
            </div>
            <div className="mt-1 text-xl font-extrabold text-amber-950">
              {fmtEur(totals.deadheadTotalCostEur)}
            </div>
            <div className="mt-1 text-[11px] text-amber-900">
              {fmtNum(totals.deadheadKm, 1)} {tr('km (')}{totals.deadheadMin} {tr('Min.) · Produktiv-Anteil')}{' '}
              <strong>
                {totals.productiveTimeSharePercent !== null
                  ? `${fmtNum(totals.productiveTimeSharePercent, 1)} %`
                  : '—'}
              </strong>
            </div>
          </div>
        </div>

        {/* AI vs Manual Deadhead Savings Card */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-xs">
          <div className="flex items-start gap-2.5 text-emerald-950">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <div>
              <div className="font-bold">
                {tr('Leerfahrten-Vergleich: KI-Routenplanung vs. Manuelle Einzelbuchung')}</div>
              <div className="mt-0.5 text-[11px] text-emerald-900">
                {tr('KI-Planer (')}{aiCmp.aiRidesCount} {tr('Fahrten): Ø')}{' '}
                <strong>{fmtNum(aiCmp.aiAvgDeadheadKm, 1)} km</strong> /{' '}
                {fmtNum(aiCmp.aiAvgDeadheadMin, 1)} {tr('Min. (Kosten')}{' '}{fmtEur(aiCmp.aiDeadheadCostEur)}{tr(') · Manuell (')}{aiCmp.manualRidesCount} {tr('Fahrten): Ø')}{' '}
                <strong>{fmtNum(aiCmp.manualAvgDeadheadKm, 1)} km</strong> /{' '}
                {fmtNum(aiCmp.manualAvgDeadheadMin, 1)} {tr('Min. (Kosten')}{' '}
                {fmtEur(aiCmp.manualDeadheadCostEur)})
              </div>
            </div>
          </div>
          <div className="rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-right">
            <div className="text-[10.5px] font-semibold text-emerald-700 uppercase">
              {tr('Geschätzte Leerfahrt-Ersparnis')}</div>
            <div className="text-sm font-extrabold text-emerald-900">
              {fmtEur(aiCmp.estimatedDeadheadSavingsEur)}
            </div>
          </div>
        </div>

        {/* Revenue vs Costs vs DB I Timeline Chart */}
        {controlling.timelineFinancials.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <BarChart3 className="h-4 w-4 text-indigo-700" />
                <span>{tr('Erlös-, Kosten- & DB I-Verlauf')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> {tr('Erlös')}</span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" /> {tr('DB I')}</span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" /> {tr('Leerfahrt-Kosten')}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7 lg:grid-cols-8">
              {controlling.timelineFinancials.slice(0, 16).map((pt) => {
                const revH = Math.max(4, Math.round((pt.revenueEur / maxTimelineVal) * 72));
                const db1H = Math.max(
                  4,
                  Math.round((Math.max(0, pt.contributionMargin1Eur) / maxTimelineVal) * 72),
                );
                return (
                  <div
                    key={pt.bucketKey}
                    className="flex flex-col items-center justify-end rounded-xl border border-slate-100 bg-slate-50/70 p-2 text-[10.5px]"
                  >
                    <div className="flex h-20 items-end gap-1.5">
                      <div
                        title={tr('Erlös: {{v0}}', { v0: fmtEur(pt.revenueEur) })}
                        className="w-3 rounded-t bg-sky-500"
                        style={{ height: `${revH}px` }}
                      />
                      <div
                        title={tr('DB I: {{v0}}', { v0: fmtEur(pt.contributionMargin1Eur) })}
                        className={`w-3 rounded-t ${
                          pt.contributionMargin1Eur >= 0 ? 'bg-emerald-600' : 'bg-rose-500'
                        }`}
                        style={{ height: `${db1H}px` }}
                      />
                    </div>
                    <div className="mt-1.5 font-semibold text-slate-700">{pt.label}</div>
                    <div className="text-[10px] text-slate-500">{fmtEur(pt.contributionMargin1Eur)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Multidimensional Controlling Table */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-800">
              {tr('Mehrdimensionale Deckungsbeitrags-Auswertung')}</div>
            <div className="no-print flex flex-wrap gap-1.5">
              {(
                [
                  ['instructor', 'Fahrlehrer', Users],
                  ['vehicle', 'Fahrzeuge', CarFront],
                  ['branch', 'Filialen', Building2],
                  ['license_class', 'Fahrklassen', GraduationCap],
                ] as const
              ).map(([key, label, IconComp]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDimTab(key)}
                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                    dimTab === key
                      ? 'bg-indigo-700 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <IconComp className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {activeRows.length === 0 ? (
            <div className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-500">
              {tr('Keine Fahrdaten für diese Dimension im gewählten Zeitraum.')}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-[11px] text-slate-600 uppercase">
                  <tr>
                    <th className="px-2.5 py-2">{tr('Bezeichnung')}</th>
                    <th className="px-2 py-2 text-right">{tr('Fahrten / EH')}</th>
                    <th className="px-2 py-2 text-right">{tr('Leerfahrt')}</th>
                    <th className="px-2 py-2 text-right">{tr('Erlös')}</th>
                    <th className="px-2 py-2 text-right">{tr('Var. Kosten')}</th>
                    <th className="px-2 py-2 text-right">{tr('DB I')}</th>
                    <th className="px-2 py-2 text-right">{tr('Fixkosten')}</th>
                    <th className="px-2 py-2 text-right">{tr('DB II')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeRows.map((row) => {
                    const barPct = Math.min(
                      100,
                      Math.round((Math.abs(row.contributionMargin1Eur) / maxAbsRowDb1) * 100),
                    );
                    return (
                      <tr key={row.key} className="hover:bg-slate-50/70">
                        <td className="px-2.5 py-2">
                          <div className="font-bold text-slate-900">{row.label}</div>
                          {row.utilizationPercent !== null && (
                            <div className="text-[10.5px] text-slate-500">
                              {tr('Auslastung:')}{' '}{fmtNum(row.utilizationPercent, 1)} %
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right text-slate-700">
                          {row.ridesCount} / {fmtNum(row.productiveUnits, 1)} {tr('EH')}</td>
                        <td className="whitespace-nowrap px-2 py-2 text-right text-amber-900">
                          <div>{fmtEur(row.deadheadTotalCostEur)}</div>
                          <div className="text-[10.5px] text-slate-500">
                            {fmtNum(row.deadheadKm, 1)} km
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right font-semibold text-slate-900">
                          {fmtEur(row.revenueEur)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right text-slate-600">
                          {fmtEur(
                            row.variableVehicleCostEur +
                              row.teachingPersonnelCostEur +
                              row.idleAndDeadheadPersonnelCostEur,
                          )}
                        </td>
                        <td className="px-2 py-2 text-right">
                          <div
                            className={`font-bold ${
                              row.contributionMargin1Eur >= 0 ? 'text-teal-800' : 'text-rose-700'
                            }`}
                          >
                            {fmtEur(row.contributionMargin1Eur)}
                            {row.margin1Percent !== null ? ` (${fmtNum(row.margin1Percent, 1)} %)` : ''}
                          </div>
                          <div className="mt-1 ml-auto h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${
                                row.contributionMargin1Eur >= 0 ? 'bg-teal-600' : 'bg-rose-500'
                              }`}
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 text-right text-slate-600">
                          {fmtEur(row.fixedCostEur)}
                        </td>
                        <td
                          className={`whitespace-nowrap px-2 py-2 text-right font-extrabold ${
                            row.contributionMargin2Eur >= 0 ? 'text-indigo-900' : 'text-rose-700'
                          }`}
                        >
                          {fmtEur(row.contributionMargin2Eur)}
                          {row.margin2Percent !== null ? (
                            <div className="text-[10.5px] font-semibold">
                              {fmtNum(row.margin2Percent, 1)} %
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Weekday x Time-Slot Profitability Heatmap */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <Flame className="h-4 w-4 text-amber-600" />
              <span>{tr('Rentabilitäts-Heatmap (Wochentag × Zeitfenster · DB I / Std.)')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
              <span className="rounded border border-emerald-300 bg-emerald-100 px-1.5 py-0.5 text-emerald-950">
                {tr('Stark (≥ 55 €/Std.)')}</span>
              <span className="rounded border border-teal-300 bg-teal-50 px-1.5 py-0.5 text-teal-950">
                {tr('Solide (30–55 €)')}</span>
              <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-amber-950">
                {tr('Schwach (< 30 €)')}</span>
              <span className="rounded border border-rose-300 bg-rose-100 px-1.5 py-0.5 text-rose-950">
                {tr('Defizitär')}</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full border-separate border-spacing-1 text-center text-[11px]">
              <thead>
                <tr>
                  <th className="px-2 py-1 text-left font-semibold text-slate-500">{tr('Tag')}</th>
                  {HEATMAP_SLOTS_ORDER.map((sl) => (
                    <th key={sl.key} className="px-2 py-1 font-semibold text-slate-600">
                      {sl.label} {tr('Uhr')}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {WEEKDAYS_ORDER.map((wd) => (
                  <tr key={wd.num}>
                    <td className="px-2 py-1 text-left font-bold text-slate-700">{tr(wd.label)}</td>
                    {HEATMAP_SLOTS_ORDER.map((sl) => {
                      const cell = heatmapByCoord.get(`${wd.num}:${sl.key}`);
                      if (!cell || cell.ridesCount === 0) {
                        return (
                          <td
                            key={sl.key}
                            className="rounded-lg border border-slate-200 bg-slate-50/70 px-2 py-1.5 text-slate-300"
                          >
                            —
                          </td>
                        );
                      }
                      return (
                        <td
                          key={sl.key}
                          title={`${wd.label} ${cell.slotLabel}: ${cell.ridesCount} Fahrten · Erlös ${fmtEur(cell.revenueEur)} · Leerfahrt ${fmtEur(cell.deadheadCostEur)} · DB I ${fmtEur(cell.contributionMargin1Eur)}`}
                          className={`rounded-lg border px-2 py-1.5 ${heatmapCellClass(
                            cell.profitabilityTier,
                          )}`}
                        >
                          <div className="font-bold">
                            {cell.db1PerHourEur !== null
                              ? `${fmtNum(cell.db1PerHourEur, 0)} €/h`
                              : fmtEur(cell.contributionMargin1Eur)}
                          </div>
                          <div className="text-[9.5px] opacity-80">
                            {cell.ridesCount} F · {cell.deadheadMin}m L
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </SectionCard>
  );
};
