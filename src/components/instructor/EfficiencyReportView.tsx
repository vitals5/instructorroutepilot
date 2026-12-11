import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BatteryCharging,
  CalendarRange,
  CarFront,
  CheckCircle2,
  Coins,
  Download,
  FileSpreadsheet,
  Filter,
  Loader2,
  Printer,
  Radar,
  RefreshCw,
  Route,
  Save,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  Users,
  Wrench,
} from 'lucide-react';
import {
  addDays,
  formatDateDe,
  formatIsoDate,
  todayIso,
} from '../../domain/dateUtils';
import {
  downloadEfficiencyReportCsv,
  downloadEfficiencyReportXlsx,
  openEfficiencyReportPrintView,
} from '../../domain/efficiencyReportExport';
import { RIDE_CATEGORY_LABELS, VEHICLE_TYPE_LABELS } from '../../domain/trainingRules';
import {
  apiGetEfficiencyReport,
  apiUpdateSchoolRevenueRate,
} from '../../services/apiClient';
import { useAuth } from '../../store/AuthContext';
import { useInstructor } from '../../store/InstructorContext';
import {
  FileText as ProtocolDocIcon,
  Printer as ProtocolPrintIcon,
  Scale as ProtocolScaleIcon,
} from 'lucide-react';
import {
  downloadFahrlgProtocolCsv,
  downloadFahrlgProtocolHtml,
  openFahrlgProtocolPrintView,
} from '../../domain/fahrlgProtocolExport';
import { apiGetFahrlgProtocolReport } from '../../services/apiClient';
import type { FahrlgProtocolReportDto } from '../../types/api';
import { useToast } from '../../store/ToastContext';
import type {
  EfficiencyReportCategoryMetricDto,
  EfficiencyReportResponseDto,
  LicenseClass,
} from '../../types/api';
import { EmptyState } from '../common/EmptyState';
import { SectionCard } from '../common/UiChrome';
import { VehicleBadge } from '../common/VehicleBadge';
import { FinancialControllingSection } from './FinancialControllingSection';
import { FinancialSettingsModal } from './FinancialSettingsModal';

type PresetKey =
  | 'this_week'
  | 'last_4_weeks'
  | 'this_month'
  | 'last_quarter'
  | 'this_year'
  | 'custom';

function computePresetRange(preset: Exclude<PresetKey, 'custom'>, today: string): {
  startDate: string;
  endDate: string;
} {
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);

  if (preset === 'this_week') {
    const dayIdx = (dt.getDay() + 6) % 7; // Mon=0..Sun=6
    const startDate = addDays(today, -dayIdx);
    const endDate = addDays(startDate, 6);
    return { startDate, endDate };
  }
  if (preset === 'this_month') {
    const startDate = formatIsoDate(new Date(y, m - 1, 1, 12, 0, 0, 0));
    const endDate = formatIsoDate(new Date(y, m, 0, 12, 0, 0, 0));
    return { startDate, endDate };
  }
  if (preset === 'last_quarter') {
    const currentQuarter = Math.floor((m - 1) / 3); // 0..3
    const targetQuarter = currentQuarter === 0 ? 3 : currentQuarter - 1;
    const targetYear = currentQuarter === 0 ? y - 1 : y;
    const qStartMonth = targetQuarter * 3;
    const startDate = formatIsoDate(new Date(targetYear, qStartMonth, 1, 12, 0, 0, 0));
    const endDate = formatIsoDate(new Date(targetYear, qStartMonth + 3, 0, 12, 0, 0, 0));
    return { startDate, endDate };
  }
  if (preset === 'this_year') {
    const startDate = formatIsoDate(new Date(y, 0, 1, 12, 0, 0, 0));
    return { startDate, endDate: today };
  }
  return {
    startDate: addDays(today, -27),
    endDate: today,
  };
}

function formatHours(min: number): string {
  return `${(min / 60).toFixed(1).replace('.', ',')} Std.`;
}

function formatNum(val: number | null | undefined, digits = 1): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(digits).replace('.', ',');
}

function formatEur(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val.toFixed(2).replace('.', ',')} €`;
}

interface TrendBadgeProps {
  value: number | null | undefined;
  suffix: string;
  higherIsBetter: boolean;
  labelPrefix?: string;
}

const TrendBadge: React.FC<TrendBadgeProps> = ({
  value,
  suffix,
  higherIsBetter,
  labelPrefix = 'vs. Vorzeitraum',
}) => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
        {labelPrefix}: —
      </span>
    );
  }
  const isNeutral = Math.abs(value) < 0.05;
  const isGood = isNeutral ? true : higherIsBetter ? value > 0 : value < 0;
  const sign = value > 0 ? '+' : '';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        isNeutral
          ? 'bg-slate-100 text-slate-600'
          : isGood
            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
            : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/70'
      }`}
    >
      {!isNeutral &&
        (value > 0 ? (
          <TrendingUp className="h-3 w-3 shrink-0" />
        ) : (
          <TrendingDown className="h-3 w-3 shrink-0" />
        ))}
      <span>
        {sign}
        {formatNum(value, suffix === '' ? 0 : 1)}
        {suffix} {labelPrefix}
      </span>
    </span>
  );
};

export const EfficiencyReportView: React.FC = () => {
  const { user } = useAuth();
  const { workspace, canManageSchool, canSwitchInstructor, reloadWorkspace } = useInstructor();
  const { pushToast } = useToast();

  const initialRange = useMemo(() => computePresetRange('last_4_weeks', todayIso()), []);
  const [preset, setPreset] = useState<PresetKey>('last_4_weeks');
  const [startDate, setStartDate] = useState<string>(initialRange.startDate);
  const [endDate, setEndDate] = useState<string>(initialRange.endDate);
  const [instructorId, setInstructorId] = useState<string>('');
  const [vehicleId, setVehicleId] = useState<string>('');
  const [branchId, setBranchId] = useState<string>('');
  const [licenseClassFilter, setLicenseClassFilter] = useState<LicenseClass | ''>('');
  const [financialModalOpen, setFinancialModalOpen] = useState(false);

  const [report, setReport] = useState<EfficiencyReportResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [rateDraft, setRateDraft] = useState<string>('');
  const [savingRate, setSavingRate] = useState(false);

  const [protocolMonth, setProtocolMonth] = useState<string>(() => todayIso().slice(0, 7));
  const [protocolInstructorId, setProtocolInstructorId] = useState<string>('');
  const [protocolReport, setProtocolReport] = useState<FahrlgProtocolReportDto | null>(null);
  const [protocolLoading, setProtocolLoading] = useState(false);
  const [protocolError, setProtocolError] = useState<string | null>(null);

  const loadProtocol = useCallback(async () => {
    setProtocolLoading(true);
    setProtocolError(null);
    try {
      const res = await apiGetFahrlgProtocolReport({
        month: protocolMonth || undefined,
        instructorId: canSwitchInstructor && protocolInstructorId ? protocolInstructorId : undefined,
      });
      setProtocolReport(res);
    } catch (err) {
      setProtocolError(
        err instanceof Error ? err.message : 'FahrlG-Tagesprotokoll konnte nicht geladen werden.',
      );
    } finally {
      setProtocolLoading(false);
    }
  }, [protocolMonth, protocolInstructorId, canSwitchInstructor]);

  useEffect(() => {
    void loadProtocol();
  }, [loadProtocol]);

  const handlePrintProtocol = () => {
    if (!protocolReport) return;
    if (!openFahrlgProtocolPrintView(protocolReport)) {
      pushToast('warning', 'Druckdialog nicht verfügbar – lade HTML-Datei als Alternative herunter.');
      downloadFahrlgProtocolHtml(protocolReport);
    }
  };

  const applyPreset = (nextPreset: Exclude<PresetKey, 'custom'>) => {
    const r = computePresetRange(nextPreset, todayIso());
    setPreset(nextPreset);
    setStartDate(r.startDate);
    setEndDate(r.endDate);
  };

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGetEfficiencyReport({
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        instructorId: canSwitchInstructor && instructorId ? instructorId : undefined,
        vehicleId: vehicleId || undefined,
        branchId: branchId || undefined,
        licenseClass: licenseClassFilter || undefined,
      });
      setReport(res);
      setRateDraft(
        res.avgUnitRevenueEur !== null && res.avgUnitRevenueEur !== undefined
          ? String(res.avgUnitRevenueEur)
          : '',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Wirtschaftlichkeits-Report konnte nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, canSwitchInstructor, instructorId, vehicleId, branchId, licenseClassFilter, pushToast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleSaveRevenueRate = async (clear = false) => {
    const trimmed = rateDraft.replace(',', '.').trim();
    const numeric = clear || trimmed === '' ? null : Number(trimmed);
    if (numeric !== null && (!Number.isFinite(numeric) || numeric < 0 || numeric > 1000)) {
      pushToast('error', 'Bitte einen gültigen Stundensatz zwischen 0,00 und 1.000,00 € eingeben.');
      return;
    }
    setSavingRate(true);
    try {
      await apiUpdateSchoolRevenueRate(numeric);
      pushToast(
        'success',
        numeric === null
          ? 'Stundensatz-Multiplikator entfernt.'
          : `Stundensatz (${formatEur(numeric)} je 45 Min.) gespeichert.`,
      );
      await Promise.all([loadReport(), reloadWorkspace()]);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Stundensatz konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingRate(false);
    }
  };

  const handlePrint = () => {
    if (!report) return;
    const opened = openEfficiencyReportPrintView(report);
    if (!opened) {
      window.print();
    }
  };

  const summary = report?.summary;
  const trends = report?.trends;
  const fc = report?.capacityForecast8Weeks;

  const maxTimelineTotalMin = useMemo(() => {
    if (!report || report.timeline.length === 0) return 60;
    return Math.max(
      60,
      ...report.timeline.map((b) => b.productiveMin + b.deadheadMin),
    );
  }, [report]);

  const categoryEntries: Array<{
    key: string;
    label: string;
    metric: EfficiencyReportCategoryMetricDto;
  }> = useMemo(() => {
    if (!summary) return [];
    return [
      { key: 'regular', label: RIDE_CATEGORY_LABELS.regular, metric: summary.categoryBreakdown.regular },
      { key: 'overland', label: RIDE_CATEGORY_LABELS.overland, metric: summary.categoryBreakdown.overland },
      { key: 'highway', label: RIDE_CATEGORY_LABELS.highway, metric: summary.categoryBreakdown.highway },
      { key: 'night', label: RIDE_CATEGORY_LABELS.night, metric: summary.categoryBreakdown.night },
      {
        key: 'special_class',
        label: RIDE_CATEGORY_LABELS.special_class,
        metric: summary.categoryBreakdown.specialClass,
      },
      {
        key: 'practical_exam',
        label: RIDE_CATEGORY_LABELS.practical_exam,
        metric: summary.categoryBreakdown.practicalExam,
      },
    ];
  }, [summary]);

  const istSharePct =
    summary && summary.productiveMin > 0
      ? Math.round((summary.completedMin / summary.productiveMin) * 100)
      : 0;
  const sollSharePct = summary && summary.productiveMin > 0 ? 100 - istSharePct : 0;

  return (
    <div className="space-y-5">
      {/* Filter- & Export-Steuerung */}
      <SectionCard
        tone="sky"
        icon={<Filter className="h-4.5 w-4.5" />}
        title="Filter, Vergleichszeitraum & Exporte"
        subtitle={
          report
            ? `Auswertung ${formatDateDe(report.filters.startDate)} – ${formatDateDe(
                report.filters.endDate,
              )} (${report.filters.daysCount} Tage) · Vergleich vs. ${formatDateDe(
                report.trends.previousStartDate,
              )} – ${formatDateDe(report.trends.previousEndDate)}`
            : 'Auswertungszeitraum, Fahrlehrer, Fahrzeug und Filiale wählen'
        }
        action={
          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadReport()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Aktualisieren</span>
            </button>
            <button
              type="button"
              disabled={!report || loading}
              onClick={() => report && downloadEfficiencyReportCsv(report)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV-Export</span>
            </button>
            <button
              type="button"
              disabled={!report || loading}
              onClick={() => report && downloadEfficiencyReportXlsx(report)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-100 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel (.xlsx)</span>
            </button>
            {canManageSchool && (
              <button
                type="button"
                onClick={() => setFinancialModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Kosten- &amp; Erlössätze</span>
              </button>
            )}
            <button
              type="button"
              disabled={!report || loading}
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>A4 drucken / PDF</span>
            </button>
          </div>
        }
      >
        <div className="no-print space-y-3">
          {/* Schnellauswahl */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['this_week', 'Diese Woche'],
                ['last_4_weeks', 'Letzte 4 Wochen'],
                ['this_month', 'Aktueller Monat'],
                ['last_quarter', 'Letztes Quartal'],
                ['this_year', 'Dieses Jahr'],
              ] as Array<[Exclude<PresetKey, 'custom'>, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  preset === key
                    ? 'bg-sky-700 text-white shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <CalendarRange className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Von</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setPreset('custom');
                  setStartDate(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Bis</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setPreset('custom');
                  setEndDate(e.target.value);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Fahrlehrer
              </label>
              {canSwitchInstructor ? (
                <select
                  value={instructorId}
                  onChange={(e) => setInstructorId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                >
                  <option value="">Alle Fahrlehrer</option>
                  {(workspace?.schoolInstructors ?? []).map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
                  {user?.fullName ?? 'Eigene Kennzahlen'}
                </div>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Fahrzeug / Gespann
              </label>
              <select
                value={vehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                <option value="">Alle Fahrzeuge</option>
                {(workspace?.vehicles ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.code} · {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Filiale</label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                <option value="">Alle Filialen</option>
                {(workspace?.branches ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Fahrklasse</label>
              <select
                value={licenseClassFilter}
                onChange={(e) => setLicenseClassFilter(e.target.value as LicenseClass | '')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                <option value="">Alle Klassen</option>
                {(['B', 'B197', 'B78', 'BE', 'A', 'A2', 'A1', 'AM'] as LicenseClass[]).map((lc) => (
                  <option key={lc} value={lc}>
                    Klasse {lc}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Optionaler Stundensatz-Multiplikator für ROI */}
          {canManageSchool && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs text-slate-700">
                <Coins className="h-4 w-4 text-amber-600" />
                <span>
                  <strong>Optionaler Stundensatz-Multiplikator (ROI):</strong> Ø Erlös pro
                  45-Min.-Einheit für Hochrechnung geretteter Umsätze &amp; eingesparter Leerfahrten.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="1000"
                  value={rateDraft}
                  onChange={(e) => setRateDraft(e.target.value)}
                  placeholder="z. B. 60"
                  aria-label="Durchschnittlicher Erlös pro 45-Minuten-Einheit in Euro"
                  className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                />
                <span className="text-xs font-semibold text-slate-600">€ / 45 Min.</span>
                <button
                  type="button"
                  disabled={savingRate}
                  onClick={() => void handleSaveRevenueRate(false)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
                >
                  {savingRate ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>Übernehmen</span>
                </button>
                {report?.avgUnitRevenueEur !== null && report?.avgUnitRevenueEur !== undefined && (
                  <button
                    type="button"
                    disabled={savingRate}
                    onClick={() => void handleSaveRevenueRate(true)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Zurücksetzen
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </SectionCard>

      {loading && !report ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-14 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
          <span>Berechne Wirtschaftlichkeits- &amp; Auslastungskennzahlen…</span>
        </div>
      ) : !report || !summary || !trends || !fc ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          title="Keine Reportdaten verfügbar"
          description="Prüfen Sie den gewählten Zeitraum oder aktualisieren Sie die Ansicht."
        />
      ) : (
        <>
          {/* 4 KPI-Kacheln */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
                <span>Produktive Ausbildung</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-slate-900">
                  {formatNum(summary.productiveUnits, 1)} Einh.
                </span>
                <span className="text-xs font-medium text-slate-500">
                  ({formatHours(summary.productiveMin)})
                </span>
              </div>
              <div className="mt-1 text-xs text-slate-600">
                Ist: <strong>{formatNum(summary.completedUnits, 1)}</strong> · Soll:{' '}
                <strong>{formatNum(summary.plannedUnits, 1)}</strong>
              </div>
              <div className="mt-2.5">
                <TrendBadge
                  value={trends.productiveMinDeltaPct}
                  suffix=" %"
                  higherIsBetter
                />
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200/80 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-800">
                <span>Leerfahrten &amp; Effizienz</span>
                <Route className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-slate-900">
                  {formatNum(summary.deadheadSharePercent, 1)} %
                </span>
                <span className="text-xs font-medium text-slate-500">
                  Leerfahrten ({formatNum(summary.efficiencyPercent, 1)} % Effizienz)
                </span>
              </div>
              <div className="mt-1 text-xs text-slate-600">
                {summary.deadheadMin} Min. ({formatNum(summary.deadheadKm, 1)} km) Transfer/Anfahrt
              </div>
              <div className="mt-2.5">
                <TrendBadge
                  value={trends.deadheadMinDeltaPct}
                  suffix=" %"
                  higherIsBetter={false}
                  labelPrefix="Leerfahrtzeit"
                />
              </div>
            </div>

            <div className="rounded-2xl border border-sky-200/80 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-sky-800">
                <span>Fuhrpark-Auslastung</span>
                <CarFront className="h-4 w-4 text-sky-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-slate-900">
                  {formatNum(summary.fleetUtilizationPercent, 1)} %
                </span>
                <span className="text-xs font-medium text-slate-500">
                  ({report.vehicles.length} Fahrzeuge)
                </span>
              </div>
              <div className="mt-1 text-xs text-slate-600">
                Werkstatt: {formatHours(summary.workshopBlockedMin)} · E-Laden:{' '}
                {formatHours(summary.chargingBlockedMin)}
              </div>
              <div className="mt-2.5">
                <TrendBadge
                  value={trends.fleetUtilizationDeltaPp}
                  suffix=" Pp."
                  higherIsBetter
                />
              </div>
            </div>

            <div className="rounded-2xl border border-indigo-200/80 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-indigo-800">
                <span>Gerettete Ausfallstunden</span>
                <Radar className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold text-slate-900">
                  {formatNum(summary.cancellations.rescuedUnits, 1)} Einh.
                </span>
                <span className="text-xs font-medium text-slate-500">
                  ({summary.cancellations.rescuedRidesCount} Fahrten)
                </span>
              </div>
              <div className="mt-1 text-xs text-slate-600">
                {summary.roi
                  ? `Geretteter Umsatz ≈ ${formatEur(summary.roi.estimatedRescuedRevenueEur)}`
                  : `${summary.cancellations.totalCancelledCount} Absagen (${formatNum(
                      summary.cancellations.rescueRatePercent,
                      0,
                    )} % Quote)`}
              </div>
              <div className="mt-2.5">
                <TrendBadge
                  value={trends.rescuedRidesDelta}
                  suffix=""
                  higherIsBetter
                  labelPrefix="Gerettete Fahrten"
                />
              </div>
            </div>
          </div>

          {/* Ist vs. Soll & ROI Transparenzleiste */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-bold text-slate-800">
                Transparente Aufteilung: Vergangenheit (Ist) vs. Zukunft (Plan/Soll)
              </div>
              <div className="flex flex-wrap items-center gap-3 text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                  Absolviert (Ist):{' '}
                  <strong>
                    {summary.completedRides} Fahrten · {formatNum(summary.completedUnits, 1)} Einh. (
                    {istSharePct} %)
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                  Geplant (Soll):{' '}
                  <strong>
                    {summary.plannedRides} Fahrten · {formatNum(summary.plannedUnits, 1)} Einh. (
                    {sollSharePct} %)
                  </strong>
                </span>
              </div>
            </div>
            <div className="mt-2.5 flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
              {istSharePct > 0 && (
                <div
                  className="bg-emerald-600 transition-all"
                  style={{ width: `${istSharePct}%` }}
                  title={`Absolviert (Ist): ${istSharePct} %`}
                />
              )}
              {sollSharePct > 0 && (
                <div
                  className="bg-sky-500 transition-all"
                  style={{ width: `${sollSharePct}%` }}
                  title={`Geplant (Soll): ${sollSharePct} %`}
                />
              )}
            </div>
            {summary.roi && (
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-slate-100 pt-2.5 text-xs text-slate-700">
                <span>
                  Produktiver Ertrag (à {formatEur(summary.roi.avgUnitRevenueEur)}):{' '}
                  <strong className="text-emerald-700">
                    {formatEur(summary.roi.estimatedProductiveRevenueEur)}
                  </strong>{' '}
                  (Ist {formatEur(summary.roi.estimatedCompletedRevenueEur)} / Soll{' '}
                  {formatEur(summary.roi.estimatedPlannedRevenueEur)})
                </span>
                <span>
                  Gegenwert Leerfahrten:{' '}
                  <strong className="text-amber-800">
                    {formatEur(summary.roi.estimatedDeadheadCostEquivalentEur)}
                  </strong>
                </span>
                {summary.roi.estimatedSavedDeadheadEur > 0 && (
                  <span>
                    Eingespart vs. Vorzeitraum:{' '}
                    <strong className="text-teal-700">
                      {formatEur(summary.roi.estimatedSavedDeadheadEur)}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Balkendiagramm Zeitverlauf */}
          <SectionCard
            tone="teal"
            icon={<BarChart3 className="h-4.5 w-4.5" />}
            title={`Zeitverlauf (${
              report.timelineGranularity === 'day' ? 'Tagesübersicht' : 'Wochenentwicklung'
            }): Ausbildungszeit vs. Leerfahrten`}
            subtitle="Grün = Absolviert (Ist), Blau = Geplant (Soll), Bernstein = geschätzte Leerfahrtzeit zwischen/zu Terminen."
          >
            {report.timeline.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="h-6 w-6" />}
                title="Keine Verlaufsdaten"
                description="Im ausgewählten Zeitraum liegen keine Fahrten vor."
              />
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" />
                    Absolviert (Ist)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
                    Geplant (Soll)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" />
                    Leerfahrtzeit
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                  {report.timeline.map((b) => {
                    const compPct = Math.round((b.completedMin / maxTimelineTotalMin) * 100);
                    const planPct = Math.round((b.plannedMin / maxTimelineTotalMin) * 100);
                    const deadPct = Math.round((b.deadheadMin / maxTimelineTotalMin) * 100);
                    return (
                      <div
                        key={b.bucketKey}
                        className="flex flex-col gap-1.5 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 sm:flex-row sm:items-center sm:gap-3"
                      >
                        <div className="w-24 shrink-0 text-xs font-bold text-slate-800">
                          {b.label}
                        </div>
                        <div className="flex-1">
                          <div className="flex h-4 w-full overflow-hidden rounded-lg bg-white ring-1 ring-slate-200/80">
                            {compPct > 0 && (
                              <div
                                className="bg-emerald-600"
                                style={{ width: `${compPct}%` }}
                                title={`Ist: ${b.completedMin} Min.`}
                              />
                            )}
                            {planPct > 0 && (
                              <div
                                className="bg-sky-500"
                                style={{ width: `${planPct}%` }}
                                title={`Soll: ${b.plannedMin} Min.`}
                              />
                            )}
                            {deadPct > 0 && (
                              <div
                                className="bg-amber-400"
                                style={{ width: `${deadPct}%` }}
                                title={`Leerfahrt: ${b.deadheadMin} Min.`}
                              />
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2 text-[11px] text-slate-600">
                          <span className="font-semibold text-slate-800">
                            {formatHours(b.productiveMin)}
                          </span>
                          <span className="text-amber-700">
                            +{b.deadheadMin} Min. Leer
                          </span>
                          <span className="rounded-md bg-white px-1.5 py-0.5 font-semibold text-teal-800 ring-1 ring-slate-200">
                            {formatNum(b.efficiencyPercent, 0)} % Eff.
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </SectionCard>

          {/* Kategorien & Ausfallbilanz nebeneinander */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <SectionCard
              tone="emerald"
              icon={<BarChart3 className="h-4.5 w-4.5" />}
              title="Ausbildungszeit nach Fahrten-Kategorie"
              subtitle="Alle produktiven Fahrstunden (Ist + Soll) aufgeschlüsselt nach Kategorie."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-semibold">Kategorie</th>
                      <th className="px-2 py-2 text-right font-semibold">Fahrten</th>
                      <th className="px-2 py-2 text-right font-semibold">Einheiten</th>
                      <th className="pl-2 py-2 text-right font-semibold">Ist / Soll</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {categoryEntries.map((row) => (
                      <tr key={row.key}>
                        <td className="py-2 pr-3 font-semibold text-slate-800">{row.label}</td>
                        <td className="px-2 py-2 text-right text-slate-600">
                          {row.metric.ridesCount}
                        </td>
                        <td className="px-2 py-2 text-right font-semibold text-slate-900">
                          {formatNum(row.metric.units, 1)}
                        </td>
                        <td className="pl-2 py-2 text-right text-slate-500">
                          {row.metric.completedMin} / {row.metric.plannedMin} Min.
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>

            <SectionCard
              tone="indigo"
              icon={<Radar className="h-4.5 w-4.5" />}
              title="Ausfall- & Lückenfüller-Bilanz"
              subtitle="Übersicht über Stornos, Ausfallstunden und gerettete Termine via Nachrücker-Radar."
            >
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-slate-500">Schüler-Absagen (kurzfr.)</div>
                  <div className="mt-1 text-lg font-extrabold text-slate-900">
                    {summary.cancellations.cancelledByStudentCount}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-slate-500">Kostenpflichtig / No-Show</div>
                  <div className="mt-1 text-lg font-extrabold text-slate-900">
                    {summary.cancellations.cancelledBillableCount + summary.cancellations.noShowCount}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="text-slate-500">Freie / Kulanz-Stornos</div>
                  <div className="mt-1 text-lg font-extrabold text-slate-900">
                    {summary.cancellations.cancelledFreeCount}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                  <div className="font-semibold text-emerald-800">
                    Gerettet per Nachrücker-Radar
                  </div>
                  <div className="mt-1 text-lg font-extrabold text-emerald-900">
                    {summary.cancellations.rescuedRidesCount} ({formatNum(summary.cancellations.rescuedUnits, 1)} Einh.)
                  </div>
                </div>
              </div>
              <div className="mt-3 text-xs text-slate-600">
                Ausfallvolumen gesamt: <strong>{summary.cancellations.totalCancelledMin} Min.</strong> (
                {formatNum(summary.cancellations.totalCancelledUnits, 1)} Einh.) · Erfolgsquote
                Nachbesetzung:{' '}
                <strong>{formatNum(summary.cancellations.rescueRatePercent, 0)} %</strong>
              </div>
            </SectionCard>
          </div>

          {/* 8-Wochen-Kapazitätsvorschau */}
          <SectionCard
            tone="amber"
            icon={<AlertTriangle className="h-4.5 w-4.5" />}
            title={`8-Wochen-Kapazitätsvorschau: Sonderfahrten & B197 (${formatDateDe(
              fc.horizonStart,
            )} – ${formatDateDe(fc.horizonEnd)})`}
            subtitle={`Aggregierter Ausblick über ${fc.activeStudentsCount} aktive Fahrschüler – damit fehlende Schaltwagen- oder Sonderfahrt-Kapazitäten rechtzeitig auffallen.`}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
                <div className="text-slate-500">Überland offen</div>
                <div className="mt-1 text-lg font-extrabold text-slate-900">
                  {fc.totalOpenOverlandUnits} Einh.
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
                <div className="text-slate-500">Autobahn offen</div>
                <div className="mt-1 text-lg font-extrabold text-slate-900">
                  {fc.totalOpenHighwayUnits} Einh.
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
                <div className="text-slate-500">Nachtfahrten offen</div>
                <div className="mt-1 text-lg font-extrabold text-slate-900">
                  {fc.totalOpenNightUnits} Einh.
                </div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs">
                <div className="font-semibold text-amber-900">Sonderfahrten ungeplant</div>
                <div className="mt-1 text-lg font-extrabold text-amber-950">
                  {fc.unscheduledSpecialUnits}{' '}
                  <span className="text-xs font-medium">/ {fc.totalOpenSpecialUnits} offen</span>
                </div>
              </div>
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs">
                <div className="font-semibold text-teal-900">B197 Schalter ungeplant</div>
                <div className="mt-1 text-lg font-extrabold text-teal-950">
                  {fc.unscheduledB197ManualUnits}{' '}
                  <span className="text-xs font-medium">/ {fc.totalOpenB197ManualUnits} offen</span>
                </div>
                <div className="text-[11px] text-teal-700">
                  ({fc.b197StudentsNeedingManualCount} B197-Schüler)
                </div>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs">
                <div className="font-semibold text-rose-900">Prüfungen in 8 Wochen</div>
                <div className="mt-1 text-lg font-extrabold text-rose-950">
                  {fc.urgentExamStudentsCount} Schüler
                </div>
                <div className="text-[11px] text-rose-700">
                  {fc.urgentOpenSpecialUnits} SF · {fc.urgentOpenB197ManualUnits} B197 offen
                </div>
              </div>
            </div>
          </SectionCard>

          {/* Fahrlehrer-Vergleich */}
          <SectionCard
            tone="teal"
            icon={<Users className="h-4.5 w-4.5" />}
            title={
              report.roleScope.canViewAllInstructors
                ? 'Fahrlehrer-Vergleich (Produktivität, Leerfahrten & Gerettete Stunden)'
                : 'Eigene Kennzahlen'
            }
            subtitle={
              report.roleScope.canViewAllInstructors
                ? 'Direkter Vergleich der produktiven Einheiten, Effizienz-Quote und nachbesetzten Ausfallstunden je Fahrlehrer.'
                : 'Datenschutzkonforme Einzelauswertung: Aus Rücksicht auf Kolleginnen und Kollegen sehen Sie hier ausschließlich Ihre eigenen Kennzahlen.'
            }
          >
            {report.instructors.length === 0 ? (
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title="Keine Fahrlehrer-Daten"
                description="Keine Fahrlehrer im gewählten Filter vorhanden."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-semibold">Fahrlehrer</th>
                      <th className="px-2 py-2 text-right font-semibold">Fahrten</th>
                      <th className="px-2 py-2 text-right font-semibold">Einheiten (Std.)</th>
                      <th className="px-2 py-2 text-right font-semibold">Ist / Soll</th>
                      <th className="px-2 py-2 text-right font-semibold">Leerfahrten</th>
                      <th className="px-2 py-2 text-right font-semibold">Effizienz</th>
                      <th className="px-2 py-2 text-right font-semibold">Absagen / Gerettet</th>
                      {report.avgUnitRevenueEur !== null && (
                        <th className="pl-2 py-2 text-right font-semibold">Ertrag / Gerettet</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.instructors.map((inst) => (
                      <tr key={inst.instructorId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-3 font-bold text-slate-900">
                          {inst.instructorName}
                          {!inst.isActive && (
                            <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                              inaktiv
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right text-slate-700">{inst.ridesCount}</td>
                        <td className="px-2 py-2.5 text-right font-semibold text-slate-900">
                          {formatNum(inst.productiveUnits, 1)}{' '}
                          <span className="font-normal text-slate-500">
                            ({formatHours(inst.productiveMin)})
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-right text-slate-600">
                          {inst.completedMin} / {inst.plannedMin} Min.
                        </td>
                        <td className="px-2 py-2.5 text-right text-amber-800">
                          {inst.deadheadMin} Min. ({formatNum(inst.deadheadKm, 1)} km)
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-teal-800">
                          {formatNum(inst.efficiencyPercent, 1)} %
                        </td>
                        <td className="px-2 py-2.5 text-right text-slate-700">
                          {inst.cancelledCount} /{' '}
                          <strong className="text-emerald-700">
                            {inst.rescuedCount} ({formatNum(inst.rescuedUnits, 1)} E.)
                          </strong>
                        </td>
                        {report.avgUnitRevenueEur !== null && (
                          <td className="pl-2 py-2.5 text-right font-semibold text-slate-900">
                            {formatEur(inst.estimatedRevenueEur)}
                            <span className="block text-[10.5px] font-normal text-emerald-700">
                              +{formatEur(inst.estimatedRescuedRevenueEur)} gerettet
                            </span>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {/* Fuhrpark- & Fahrzeugauslastung */}
          <SectionCard
            tone="sky"
            icon={<CarFront className="h-4.5 w-4.5" />}
            title="Fuhrpark- & Fahrzeugauslastung"
            subtitle="Einsatzstunden, Werkstatt-/HU-Blocker und E-Auto-Ladepausen im Verhältnis zur verfügbaren Arbeitszeit."
          >
            {report.vehicles.length === 0 ? (
              <EmptyState
                icon={<CarFront className="h-6 w-6" />}
                title="Keine Fahrzeuge"
                description="Für die aktuelle Auswahl wurden keine Fahrzeuge gefunden."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-semibold">Fahrzeug</th>
                      <th className="px-2 py-2 font-semibold">Typ</th>
                      <th className="px-2 py-2 text-right font-semibold">Fahrten</th>
                      <th className="px-2 py-2 text-right font-semibold">Einsatzzeit</th>
                      <th className="px-2 py-2 text-right font-semibold">Werkstatt / HU</th>
                      <th className="px-2 py-2 text-right font-semibold">E-Auto-Laden</th>
                      <th className="pl-2 py-2 font-semibold">Auslastungsgrad</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.vehicles.map((v) => {
                      const barPct = Math.min(100, Math.round(v.utilizationPercent));
                      const barTone =
                        v.utilizationPercent >= 85
                          ? 'bg-rose-500'
                          : v.utilizationPercent >= 50
                            ? 'bg-emerald-500'
                            : 'bg-sky-500';
                      return (
                        <tr key={v.vehicleId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 pr-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <VehicleBadge
                                code={v.code}
                                transmission={v.transmission}
                                vehicleType={v.vehicleType}
                              />
                              <span className="font-semibold text-slate-900">{v.label}</span>
                              {v.isElectric && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                                  <BatteryCharging className="h-3 w-3" />
                                  E-Auto
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-slate-600">
                            {VEHICLE_TYPE_LABELS[v.vehicleType] ?? v.vehicleType}
                          </td>
                          <td className="px-2 py-2.5 text-right text-slate-700">{v.ridesCount}</td>
                          <td className="px-2 py-2.5 text-right font-semibold text-slate-900">
                            {formatHours(v.productiveMin)}
                            <span className="block text-[10.5px] font-normal text-slate-500">
                              +{v.deadheadMin} Min. Leer
                            </span>
                          </td>
                          <td className="px-2 py-2.5 text-right text-slate-600">
                            <span className="inline-flex items-center gap-1">
                              <Wrench className="h-3 w-3 text-slate-400" />
                              {formatHours(v.workshopBlockedMin)}
                            </span>
                          </td>
                          <td className="px-2 py-2.5 text-right text-slate-600">
                            {formatHours(v.chargingBlockedMin)}
                          </td>
                          <td className="pl-2 py-2.5">
                            <div className="min-w-[140px]">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-bold text-slate-900">
                                  {formatNum(v.utilizationPercent, 1)} %
                                </span>
                                <span className="text-slate-500">
                                  Netto: {formatNum(v.effectiveUtilizationPercent, 1)} %
                                </span>
                              </div>
                              <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full rounded-full ${barTone}`}
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {canManageSchool && report.financialControlling && (
            <FinancialControllingSection
              controlling={report.financialControlling}
              onOpenSettingsModal={() => setFinancialModalOpen(true)}
            />
          )}
        </>
      )}

      {/* Behörden-Nachweis: FahrlG-Tagesprotokoll (§ 28 FahrlG & ArbZG) */}
      <SectionCard
        tone="amber"
        icon={<ProtocolScaleIcon className="h-4.5 w-4.5" />}
        title="Behörden-Nachweis: FahrlG-Tagesprotokoll (§ 28 FahrlG & ArbZG)"
        subtitle="Revisionssicheres Monatsprotokoll über tägliche praktische Unterrichtszeit, Prüfungsanteile & gesetzliche Ruhepausen"
        action={
          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!protocolReport || protocolLoading}
              onClick={() => protocolReport && downloadFahrlgProtocolCsv(protocolReport)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV-Export</span>
            </button>
            <button
              type="button"
              disabled={!protocolReport || protocolLoading}
              onClick={() => protocolReport && downloadFahrlgProtocolHtml(protocolReport)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <ProtocolDocIcon className="h-3.5 w-3.5" />
              <span>HTML sichern</span>
            </button>
            <button
              type="button"
              disabled={!protocolReport || protocolLoading}
              onClick={handlePrintProtocol}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              <ProtocolPrintIcon className="h-3.5 w-3.5" />
              <span>A4 drucken / PDF</span>
            </button>
          </div>
        }
      >
        <div className="no-print mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Protokoll-Monat
            </label>
            <input
              type="month"
              value={protocolMonth}
              onChange={(e) => setProtocolMonth(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Fahrlehrer
            </label>
            {canSwitchInstructor ? (
              <select
                value={protocolInstructorId}
                onChange={(e) => setProtocolInstructorId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                <option value="">Alle Fahrlehrer</option>
                {(workspace?.schoolInstructors ?? []).map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.fullName}
                  </option>
                ))}
              </select>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
                {user?.fullName ?? 'Eigene Tage'}
              </div>
            )}
          </div>
          <div className="flex items-end">
            <button
              type="button"
              disabled={protocolLoading}
              onClick={() => void loadProtocol()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${protocolLoading ? 'animate-spin' : ''}`} />
              <span>Protokoll laden</span>
            </button>
          </div>
        </div>

        {protocolError && (
          <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {protocolError}
          </div>
        )}

        {protocolReport && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Unterrichtstage</div>
                <div className="text-lg font-bold text-slate-900">
                  {protocolReport.summary.activeDaysCount} ({protocolReport.summary.compliantDaysCount} konform)
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="text-slate-500">Praxiszeit gesamt</div>
                <div className="text-lg font-bold text-slate-900">
                  {protocolReport.summary.totalPracticalMinutes} Min. ({protocolReport.summary.totalPracticalUnits} EH)
                </div>
              </div>
              <div
                className={`rounded-xl border p-3 ${
                  protocolReport.summary.limitViolationDaysCount > 0
                    ? 'border-rose-200 bg-rose-50 text-rose-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                <div className="opacity-80">495-Min.-Überschreitungen</div>
                <div className="text-lg font-bold">
                  {protocolReport.summary.limitViolationDaysCount}
                </div>
              </div>
              <div
                className={`rounded-xl border p-3 ${
                  protocolReport.summary.breakViolationDaysCount > 0
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                <div className="opacity-80">ArbZG-Pausenhinweise</div>
                <div className="text-lg font-bold">
                  {protocolReport.summary.breakViolationDaysCount}
                </div>
              </div>
            </div>

            {protocolReport.days.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                Keine aktiven Fahrstunden im ausgewählten Monat vorhanden.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500 uppercase">
                      <th className="py-2 pr-2">Datum</th>
                      <th className="px-2 py-2">Fahrlehrer</th>
                      <th className="px-2 py-2 text-right">Fahrten</th>
                      <th className="px-2 py-2">Zeitspanne</th>
                      <th className="px-2 py-2 text-right">Praxis (Min. / EH)</th>
                      <th className="px-2 py-2 text-right">Qualif. Pausen</th>
                      <th className="py-2 pl-2">Status &amp; Hinweise</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {protocolReport.days.map((d) => {
                      const badgeCls =
                        d.trafficLight === 'critical'
                          ? 'bg-rose-100 text-rose-900'
                          : d.trafficLight === 'warning'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-emerald-100 text-emerald-900';
                      const badgeText =
                        d.trafficLight === 'critical'
                          ? 'Limit überschritten'
                          : d.trafficLight === 'warning'
                            ? 'Erhöht / Prüfen'
                            : 'Konform';
                      return (
                        <tr key={`${d.instructorId}_${d.date}`}>
                          <td className="py-2 pr-2 font-semibold text-slate-900">
                            {formatDateDe(d.date)}
                          </td>
                          <td className="px-2 py-2 text-slate-700">{d.instructorName}</td>
                          <td className="px-2 py-2 text-right text-slate-700">{d.rideCount}</td>
                          <td className="px-2 py-2 font-mono text-[11px] text-slate-600">
                            {d.firstStartTime ?? '—'}–{d.lastEndTime ?? '—'}
                          </td>
                          <td className="px-2 py-2 text-right font-semibold text-slate-900">
                            {d.practicalMinutes} Min. ({d.practicalUnits} EH)
                          </td>
                          <td className="px-2 py-2 text-right text-slate-600">
                            {d.qualifyingBreakMinutes} Min.
                            {d.requiredBreakMinutes > 0 ? ` (Soll ${d.requiredBreakMinutes})` : ''}
                          </td>
                          <td className="py-2 pl-2">
                            <span className={`inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${badgeCls}`}>
                              {badgeText}
                            </span>
                            {d.notes.length > 0 && (
                              <span className="mt-0.5 block text-[10.5px] text-slate-600">
                                {d.notes.join(' · ')}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </SectionCard>

      {canManageSchool && (
        <FinancialSettingsModal
          isOpen={financialModalOpen}
          onClose={() => setFinancialModalOpen(false)}
          onSaved={() => void loadReport()}
        />
      )}
    </div>
  );
};
