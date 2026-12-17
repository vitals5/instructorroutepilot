import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Plus,
  RefreshCw,
  Route,
  Save,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { todayIso } from '../../domain/dateUtils';
import { GERMAN_STATES } from '../../domain/holidays';
import {
  TRAFFIC_PRESET_LABELS,
  buildTrafficPresetProfile,
  formatFederalStateCode,
  normalizeFederalStateCode,
  resolveDateHolidayStatus,
  resolveWindowForMoment,
} from '../../domain/trafficProfiles';
import {
  apiEstimateRoutingTravel,
  apiGetSchoolTrafficProfile,
} from '../../services/apiClient';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  SchoolHolidayPeriodDto,
  TrafficCalibrationSuggestionDto,
  TrafficEstimateContextType,
  TrafficEstimateResponseDto,
  TrafficPresetKey,
  TrafficProfileDto,
  TrafficTimeWindowDto,
} from '../../types/api';
import { SectionCard } from '../common/UiChrome';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { useI18n } from '../../store/I18nContext';

const WEEKDAY_SHORT_BTNS: Array<{ num: number; label: string }> = [
  { num: 1, label: 'Mo' },
  { num: 2, label: 'Di' },
  { num: 3, label: 'Mi' },
  { num: 4, label: 'Do' },
  { num: 5, label: 'Fr' },
  { num: 6, label: 'Sa' },
  { num: 7, label: 'So' },
];

const GRID_HOURS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];

function heatmapCellClass(factor: number, isHolidayDowngraded: boolean): string {
  if (isHolidayDowngraded) return 'bg-sky-100 text-sky-900 border-sky-200';
  if (factor >= 1.4) return 'bg-rose-200 text-rose-950 border-rose-300';
  if (factor >= 1.25) return 'bg-amber-200 text-amber-950 border-amber-300';
  if (factor >= 1.1) return 'bg-amber-50 text-amber-900 border-amber-200';
  if (factor < 0.98) return 'bg-emerald-100 text-emerald-900 border-emerald-200';
  return 'bg-slate-50 text-slate-600 border-slate-200';
}

function makeSampleWeekdayIso(weekday1to7: number): string {
  // 2026-11-02 is Monday (not a public holiday in any DE state during normal school weeks)
  const baseDay = 2 + (weekday1to7 - 1);
  return `2026-11-${String(baseDay).padStart(2, '0')}`;
}

export const TrafficProfileEditorCard: React.FC = () => {
  const { tr } = useI18n();
  const { workspace, canManageSchool, updateTrafficProfile, applyTrafficCalibration } =
    useInstructor();
  const { pushToast } = useToast();

  const schoolId = workspace?.school?.id ?? workspace?.instructorProfile?.schoolId ?? null;
  const branches = workspace?.branches ?? [];
  const defaultState = workspace?.workRules.federalState ?? 'BY';

  const [draft, setDraft] = useState<TrafficProfileDto>(() =>
    workspace?.trafficProfile
      ? { ...workspace.trafficProfile }
      : buildTrafficPresetProfile('mid_city', {
          schoolId: schoolId ?? 'default',
          federalState: defaultState,
        }),
  );
  const [holidays, setHolidays] = useState<SchoolHolidayPeriodDto[]>(
    () => workspace?.schoolHolidays ?? [],
  );
  const [suggestions, setSuggestions] = useState<TrafficCalibrationSuggestionDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [applyingCalId, setApplyingCalId] = useState<string | null>(null);

  // Live preview route state
  const geocodedBranches = useMemo(
    () =>
      branches.filter(
        (b) => typeof b.lat === 'number' && typeof b.lng === 'number' && Number.isFinite(b.lat),
      ),
    [branches],
  );
  const [originKey, setOriginKey] = useState('branch_0');
  const [destKey, setDestKey] = useState('branch_1');
  const [previewDate, setPreviewDate] = useState(() => todayIso());
  const [previewTime, setPreviewTime] = useState('16:30');
  const [previewContext, setPreviewContext] = useState<TrafficEstimateContextType>('transfer');
  const [previewVehicleSwitch, setPreviewVehicleSwitch] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewResult, setPreviewResult] = useState<TrafficEstimateResponseDto | null>(null);

  useEffect(() => {
    if (!schoolId) return;
    let active = true;
    setLoading(true);
    apiGetSchoolTrafficProfile(schoolId)
      .then((bundle) => {
        if (!active) return;
        setDraft(bundle.profile);
        setHolidays(bundle.holidayPeriods ?? []);
        setSuggestions(bundle.calibrationSuggestions ?? []);
      })
      .catch(() => {
        // fallback cleanly to workspace state if offline/unavailable
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [schoolId]);

  const todayStatus = useMemo(
    () => resolveDateHolidayStatus(todayIso(), draft.federalState ?? defaultState, holidays),
    [draft.federalState, defaultState, holidays],
  );

  const handleSelectPreset = (preset: TrafficPresetKey) => {
    const built = buildTrafficPresetProfile(preset, {
      schoolId: schoolId ?? 'default',
      federalState: draft.federalState ?? defaultState,
    });
    setDraft((prev) => ({
      ...built,
      id: prev.id,
      schoolId: prev.schoolId,
      federalState: prev.federalState ?? built.federalState,
    }));
  };

  const handleUpdateWindow = (idx: number, patch: Partial<TrafficTimeWindowDto>) => {
    setDraft((prev) => ({
      ...prev,
      presetKey: prev.presetKey === 'neutral' ? 'custom' : prev.presetKey,
      windows: prev.windows.map((w, i) => (i === idx ? { ...w, ...patch } : w)),
    }));
  };

  const handleToggleWindowWeekday = (idx: number, wdNum: number) => {
    const win = draft.windows[idx];
    if (!win) return;
    const exists = win.weekdays.includes(wdNum);
    const nextDays = exists
      ? win.weekdays.filter((d) => d !== wdNum)
      : [...win.weekdays, wdNum].sort((a, b) => a - b);
    if (nextDays.length === 0) return;
    handleUpdateWindow(idx, { weekdays: nextDays });
  };

  const handleAddWindow = () => {
    const newWin: TrafficTimeWindowDto = {
      id: `custom-${Date.now()}`,
      label: 'Neues Zeitfenster',
      weekdays: [1, 2, 3, 4, 5],
      startTime: '15:00',
      endTime: '17:00',
      urbanFactor: 1.25,
      ruralFactor: 1.1,
      highwayFactor: 1.15,
      fixedBufferMin: 2,
      isSchoolTraffic: false,
      applyDuringSchoolHolidays: false,
      holidayFallbackFactor: 1.05,
      sortOrder: draft.windows.length + 1,
    };
    setDraft((prev) => ({
      ...prev,
      presetKey: 'custom',
      isActive: true,
      windows: [...prev.windows, newWin],
    }));
  };

  const handleRemoveWindow = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      presetKey: 'custom',
      windows: prev.windows.filter((_, i) => i !== idx),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSchool || !schoolId) return;
    setSaving(true);
    try {
      const bundle = await updateTrafficProfile({
        branchId: draft.branchId ?? null,
        name: draft.name.trim() || TRAFFIC_PRESET_LABELS[draft.presetKey] || 'Verkehrsprofil',
        presetKey: draft.presetKey,
        isActive: draft.isActive,
        federalState: draft.federalState,
        handoverBufferMin: Math.max(0, Math.min(30, Math.round(draft.handoverBufferMin))),
        vehicleSwitchBufferMin: Math.max(0, Math.min(60, Math.round(draft.vehicleSwitchBufferMin))),
        examSafetyFactor: Math.max(1, Math.min(2, Number(draft.examSafetyFactor) || 1.15)),
        examMinExtraMin: Math.max(0, Math.min(45, Math.round(draft.examMinExtraMin))),
        windows: draft.windows.map((w, idx) => ({
          ...w,
          sortOrder: idx + 1,
        })),
      });
      setDraft(bundle.profile);
      setHolidays(bundle.holidayPeriods ?? holidays);
      setSuggestions(bundle.calibrationSuggestions ?? suggestions);
      pushToast('success', 'Verkehrs- & Stauprofil gespeichert.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  const resolveEndpointCoords = (key: string, fallbackIdx: number): { lat: number; lng: number } => {
    if (key.startsWith('branch_')) {
      const idx = Number(key.replace('branch_', ''));
      const b = geocodedBranches[idx];
      if (b && b.lat != null && b.lng != null) {
        return { lat: b.lat, lng: b.lng };
      }
    }
    if (fallbackIdx === 0) {
      if (
        typeof workspace?.instructorProfile?.homeLat === 'number' &&
        typeof workspace?.instructorProfile?.homeLng === 'number'
      ) {
        return {
          lat: workspace.instructorProfile.homeLat,
          lng: workspace.instructorProfile.homeLng,
        };
      }
      return { lat: 48.8812, lng: 12.5736 };
    }
    return { lat: 48.921, lng: 12.632 };
  };

  const handleRunLivePreview = async () => {
    setPreviewLoading(true);
    try {
      const origin = resolveEndpointCoords(originKey, 0);
      const destination = resolveEndpointCoords(destKey, 1);
      const res = await apiEstimateRoutingTravel({
        origin,
        destination,
        departureDate: previewDate,
        departureTime: previewTime,
        contextType: previewContext,
        bookedDurationMin: previewContext === 'highway' || previewContext === 'overland' ? 90 : 45,
        isVehicleSwitch: previewVehicleSwitch,
        includeHandoverBuffer: true,
      });
      setPreviewResult(res);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Vorschau fehlgeschlagen.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleApplySuggestion = async (s: TrafficCalibrationSuggestionDto) => {
    if (!canManageSchool) return;
    setApplyingCalId(s.id);
    try {
      const res = await applyTrafficCalibration({
        windowId: s.windowId,
        windowLabel: s.windowLabel,
        weekday: s.weekday,
        departureHour: s.departureHour,
        dominantSegment: s.dominantSegment,
        suggestedFactor: s.suggestedFactor,
      });
      setDraft(res.profile);
      setSuggestions(res.calibrationSuggestions ?? []);
      pushToast('success', tr('Kalibrierung für „{{v0}}“ übernommen.', { v0: s.windowLabel }));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Kalibrierung fehlgeschlagen.');
    } finally {
      setApplyingCalId(null);
    }
  };

  const currentStateCode = normalizeFederalStateCode(draft.federalState ?? defaultState);

  return (
    <div className="space-y-5">
      <SectionCard
        tone="indigo"
        icon={<Activity className="h-4.5 w-4.5" />}
        title={tr('Realistische Fahrzeiten & Stau-/Verkehrsprofile')}
        subtitle={tr('Passt OSRM-Transferzeiten automatisch an Schulverkehr, Berufsverkehr, Streckentypen (Innerorts/Überland/Autobahn), Puffer und Bundesland-Schulferien an.')}
        action={
          <div className="flex items-center gap-2">
            <ContextHelpLink category="vehicles-classes" />
            {loading && <RefreshCw className="h-3.5 w-3.5 animate-spin text-indigo-600" />}
          </div>
        }
      >
        {!canManageSchool && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              {tr('Nur die Fahrschulleitung (Admin) kann Verkehrsprofile zentral ändern. Du siehst hier das aktive Schulprofil und kannst die Live-Routenvorschau nutzen.')}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
          {/* Presets & Active toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-700">{tr('Schnell-Presets')}</div>
              <div className="flex flex-wrap gap-1.5">
                {(['neutral', 'rural', 'mid_city', 'metro'] as TrafficPresetKey[]).map((key) => {
                  const active = draft.presetKey === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!canManageSchool}
                      onClick={() => handleSelectPreset(key)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60 ${
                        active
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {tr(TRAFFIC_PRESET_LABELS[key])}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                disabled={!canManageSchool}
                checked={draft.isActive}
                onChange={(e) => setDraft((p) => ({ ...p, isActive: e.target.checked }))}
              />
              <span>{tr('Verkehrsprofile aktiv')}</span>
            </label>
          </div>

          {/* Bundesland & Ferienstatus */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Bundesland (Ferien- & Feiertagskalender)')}</label>
              <select
                disabled={!canManageSchool}
                value={currentStateCode}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    federalState: formatFederalStateCode(e.target.value),
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 disabled:bg-slate-100"
              >
                {GERMAN_STATES.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.label} ({st.code === 'NONE' ? tr('Aus') : tr('DE-{{v0}}', { v0: st.code })})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs text-sky-900">
              <Sun className="h-4 w-4 shrink-0 text-sky-600" />
              <div>
                <span className="font-semibold">{tr('Heutiger Status:')}</span>
                {todayStatus.isPublicHoliday ? (
                  <span>
                    {tr('Gesetzlicher Feiertag (')}{todayStatus.label}{tr(') — Stoßzeit-Faktoren reduziert.')}</span>
                ) : todayStatus.isSchoolHoliday ? (
                  <span>
                    {tr('Schulferien (')}{todayStatus.label}{tr(') — reine Schulverkehrs-Blöcke herabgestuft.')}</span>
                ) : (
                  <span>
                    {tr('Regulärer Schultag / Normalbetrieb (')}{' '}{holidays.length} {tr('Ferienzeiträume geladen).')}</span>
                )}
              </div>
            </div>
          </div>

          {/* Global Puffer & Prüfungszuschlag */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Schülerwechsel-Puffer (Min.)')}</label>
              <input
                type="number"
                min={0}
                max={30}
                disabled={!canManageSchool}
                value={draft.handoverBufferMin}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, handoverBufferMin: Number(e.target.value) || 0 }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Fahrzeugwechsel-Puffer (Min.)')}</label>
              <input
                type="number"
                min={0}
                max={60}
                disabled={!canManageSchool}
                value={draft.vehicleSwitchBufferMin}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, vehicleSwitchBufferMin: Number(e.target.value) || 0 }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Prüfungs-Faktor (z. B. 1.15)')}</label>
              <input
                type="number"
                step={0.05}
                min={1}
                max={2}
                disabled={!canManageSchool}
                value={draft.examSafetyFactor}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, examSafetyFactor: Number(e.target.value) || 1.15 }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {tr('Prüfung Mind.-Puffer (Min.)')}</label>
              <input
                type="number"
                min={0}
                max={45}
                disabled={!canManageSchool}
                value={draft.examMinExtraMin}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, examMinExtraMin: Number(e.target.value) || 0 }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm disabled:bg-slate-100"
              />
            </div>
          </div>

          {/* Wochenraster Heatmap */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-800">
                {tr('Visuelles Wochenraster (Innerorts-Faktoren Mo–So × 06:00–21:00)')}</div>
              <span className="text-[11px] text-slate-500">
                {tr('Grün ≤ 0.98x · Amber ≥ 1.10x · Rot ≥ 1.40x')}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-center text-[10px]">
                <thead>
                  <tr>
                    <th className="py-1 pr-2 text-left font-semibold text-slate-500">{tr('Tag')}</th>
                    {GRID_HOURS.map((h) => (
                      <th key={h} className="px-0.5 py-1 font-medium text-slate-500">
                        {String(h).padStart(2, '0')}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {WEEKDAY_SHORT_BTNS.map((wd) => {
                    const iso = makeSampleWeekdayIso(wd.num);
                    return (
                      <tr key={wd.num}>
                        <td className="py-0.5 pr-2 text-left font-semibold text-slate-700">
                          {wd.label}
                        </td>
                        {GRID_HOURS.map((h) => {
                          const moment = resolveWindowForMoment({
                            profile: draft,
                            isoDate: iso,
                            minuteOfDay: h * 60 + 15,
                            holidayPeriods: [],
                          });
                          return (
                            <td key={h} className="p-0.5">
                              <div
                                title={`${wd.label} ${String(h).padStart(2, '0')}:00 · ${moment.label} · Innerorts ${moment.urbanFactor.toFixed(2)}x`}
                                className={`rounded border px-1 py-1 font-mono ${heatmapCellClass(
                                  moment.urbanFactor,
                                  moment.regime === 'HOLIDAY_REDUCED',
                                )}`}
                              >
                                {moment.urbanFactor.toFixed(2)}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Zeitfenster-Editor */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-800">
                {tr('Konfigurierte Zeitfenster (')}{draft.windows.length})
              </div>
              {canManageSchool && (
                <button
                  type="button"
                  onClick={handleAddWindow}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{tr('Zeitfenster hinzufügen')}</span>
                </button>
              )}
            </div>

            {draft.windows.map((win, idx) => (
              <div
                key={win.id || idx}
                className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/50 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    disabled={!canManageSchool}
                    value={win.label}
                    onChange={(e) => handleUpdateWindow(idx, { label: e.target.value })}
                    className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 disabled:bg-slate-100"
                  />
                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      disabled={!canManageSchool}
                      value={win.startTime}
                      onChange={(e) => handleUpdateWindow(idx, { startTime: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                    <span className="text-xs text-slate-400">–</span>
                    <input
                      type="time"
                      disabled={!canManageSchool}
                      value={win.endTime}
                      onChange={(e) => handleUpdateWindow(idx, { endTime: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                    {canManageSchool && (
                      <button
                        type="button"
                        onClick={() => handleRemoveWindow(idx)}
                        title={tr('Zeitfenster löschen')}
                        className="rounded-lg border border-rose-200 p-1 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1">
                    {WEEKDAY_SHORT_BTNS.map((wd) => {
                      const active = win.weekdays.includes(wd.num);
                      return (
                        <button
                          key={wd.num}
                          type="button"
                          disabled={!canManageSchool}
                          onClick={() => handleToggleWindowWeekday(idx, wd.num)}
                          className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                            active
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                              : 'border-slate-200 bg-white text-slate-500'
                          }`}
                        >
                          {wd.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700">
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        disabled={!canManageSchool}
                        checked={win.isSchoolTraffic}
                        onChange={(e) =>
                          handleUpdateWindow(idx, { isSchoolTraffic: e.target.checked })
                        }
                      />
                      <span>{tr('Schulverkehr (Ferien-Herabstufung)')}</span>
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        disabled={!canManageSchool}
                        checked={win.applyDuringSchoolHolidays}
                        onChange={(e) =>
                          handleUpdateWindow(idx, {
                            applyDuringSchoolHolidays: e.target.checked,
                          })
                        }
                      />
                      <span>{tr('Auch in Ferien')}</span>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <label className="text-[11px] text-slate-600">
                    {tr('Innerorts (')}{Math.round((win.urbanFactor - 1) * 100)}%)
                    <input
                      type="number"
                      step={0.05}
                      min={0.5}
                      max={3}
                      disabled={!canManageSchool}
                      value={win.urbanFactor}
                      onChange={(e) =>
                        handleUpdateWindow(idx, { urbanFactor: Number(e.target.value) || 1 })
                      }
                      className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-mono"
                    />
                  </label>
                  <label className="text-[11px] text-slate-600">
                    {tr('Überland (')}{Math.round((win.ruralFactor - 1) * 100)}%)
                    <input
                      type="number"
                      step={0.05}
                      min={0.5}
                      max={3}
                      disabled={!canManageSchool}
                      value={win.ruralFactor}
                      onChange={(e) =>
                        handleUpdateWindow(idx, { ruralFactor: Number(e.target.value) || 1 })
                      }
                      className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-mono"
                    />
                  </label>
                  <label className="text-[11px] text-slate-600">
                    {tr('Autobahn (')}{Math.round((win.highwayFactor - 1) * 100)}%)
                    <input
                      type="number"
                      step={0.05}
                      min={0.5}
                      max={3}
                      disabled={!canManageSchool}
                      value={win.highwayFactor}
                      onChange={(e) =>
                        handleUpdateWindow(idx, { highwayFactor: Number(e.target.value) || 1 })
                      }
                      className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-mono"
                    />
                  </label>
                  <label className="text-[11px] text-slate-600">
                    {tr('Fixpuffer (Min.)')}{' '}<input
                      type="number"
                      min={0}
                      max={45}
                      disabled={!canManageSchool}
                      value={win.fixedBufferMin}
                      onChange={(e) =>
                        handleUpdateWindow(idx, {
                          fixedBufferMin: Math.max(0, Math.round(Number(e.target.value) || 0)),
                        })
                      }
                      className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-mono"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>

          {canManageSchool && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? tr('Speichere…') : tr('Verkehrsprofil speichern')}</span>
              </button>
            </div>
          )}
        </form>
      </SectionCard>

      {/* Live-Vorschau an Beispielstrecke */}
      <SectionCard
        tone="teal"
        icon={<Route className="h-4.5 w-4.5" />}
        title={tr('Live-Vorschau an Beispielstrecke')}
        subtitle={tr('Prüft OSRM-Streckenanteile (Innerorts/Überland/Autobahn) und das aktuelle Verkehrsprofil inkl. Ferienstatus.')}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">{tr('Start')}</label>
            <select
              value={originKey}
              onChange={(e) => setOriginKey(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {geocodedBranches.map((b, i) => (
                <option key={b.id} value={`branch_${i}`}>
                  {tr('Filiale')}{' '}{b.name}
                </option>
              ))}
              <option value="sample_a">{tr('Beispielpunkt Innenstadt')}</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">{tr('Ziel')}</label>
            <select
              value={destKey}
              onChange={(e) => setDestKey(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {geocodedBranches.map((b, i) => (
                <option key={b.id} value={`branch_${i}`}>
                  {tr('Filiale')}{' '}{b.name}
                </option>
              ))}
              <option value="sample_b">{tr('Beispielpunkt Außenbezirk')}</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">{tr('Datum')}</label>
            <input
              type="date"
              value={previewDate}
              onChange={(e) => setPreviewDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">{tr('Abfahrt')}</label>
            <input
              type="time"
              value={previewTime}
              onChange={(e) => setPreviewTime(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-700">{tr('Kontext')}</label>
            <select
              value={previewContext}
              onChange={(e) => setPreviewContext(e.target.value as TrafficEstimateContextType)}
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="transfer">{tr('Schüler-Übergang')}</option>
              <option value="exam">{tr('Prüfungsfahrt (TÜV)')}</option>
              <option value="highway">{tr('Autobahn-Sonderfahrt')}</option>
              <option value="overland">{tr('Überland-Sonderfahrt')}</option>
              <option value="night">{tr('Nachtfahrt')}</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={previewVehicleSwitch}
              onChange={(e) => setPreviewVehicleSwitch(e.target.checked)}
            />
            <span>{tr('Mit Fahrzeugwechsel-Puffer berechnen')}</span>
          </label>
          <button
            type="button"
            disabled={previewLoading}
            onClick={() => void handleRunLivePreview()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <Clock3 className="h-3.5 w-3.5" />
            <span>{previewLoading ? tr('Berechne…') : tr('Fahrzeit berechnen')}</span>
          </button>
        </div>

        {previewResult && (
          <div className="mt-3 space-y-2 rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-xs text-slate-800">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold text-teal-950">
                {tr('Gesamtbedarf:')}{' '}{previewResult.realTotalMin} {tr('Min.')}</span>
              <span>{tr('Basis:')}{' '}{previewResult.baseMin} {tr('Min. (')}{previewResult.km} {tr('km)')}</span>
              <span>{tr('Stau-/Verkehrszuschlag: +')}{previewResult.trafficDelayMin} {tr('Min.')}</span>
              <span>{tr('Puffer gesamt: +')}{previewResult.bufferMin} {tr('Min.')}</span>
              <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-teal-800 ring-1 ring-teal-200">
                {previewResult.appliedWindowLabel}
              </span>
            </div>
            <div className="text-[11px] text-slate-600">
              {tr('Streckenmix:')}{' '}{previewResult.segmentBreakdown.urbanPct}{tr('% Innerorts ·')}{' '}
              {previewResult.segmentBreakdown.ruralPct}{tr('% Überland ·')}{' '}
              {previewResult.segmentBreakdown.highwayPct}{tr('% Autobahn (')}{previewResult.routingSource})
            </div>
            {previewResult.specialRideWarning && (
              <div className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>{previewResult.specialRideWarning}</span>
              </div>
            )}
          </div>
        )}
      </SectionCard>

      {/* Erfahrungs-Kalibrierung */}
      <SectionCard
        tone="amber"
        icon={<Sparkles className="h-4.5 w-4.5" />}
        title={tr('Monatliche Erfahrungs-Kalibrierung (Fahrlehrer-Feedback)')}
        subtitle={tr('Aggregiert anonymisierte Verspätungs-Meldungen aus dem Kalender und schlägt Faktor-Anpassungen vor (Übernahme nur nach Bestätigung).')}
      >
        {suggestions.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>
              {tr('Aktuell liegen keine offenen Kalibrierungsvorschläge vor. Fahrlehrer können bei Tagesketten direkt über „Stau melden (+10 / +15 Min.)“ Feedback geben.')}</span>
          </div>
        ) : (
          <div className="space-y-2">
            {suggestions.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-amber-950">{s.windowLabel}</div>
                  <div className="text-[11px] text-amber-900">{s.reason}</div>
                </div>
                {canManageSchool && (
                  <button
                    type="button"
                    disabled={applyingCalId === s.id}
                    onClick={() => void handleApplySuggestion(s)}
                    className="inline-flex items-center gap-1 rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {applyingCalId === s.id
                        ? tr('Übernehme…')
                        : tr('Auf {{v0}}x übernehmen', { v0: s.suggestedFactor.toFixed(2) })}
                    </span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
};
