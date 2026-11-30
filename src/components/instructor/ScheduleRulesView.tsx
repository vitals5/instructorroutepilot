import React, { useEffect, useState } from 'react';
import { CalendarOff, CarFront, Clock3, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import {
  formatDateDe,
  WEEKDAY_LABELS_LONG,
  WEEKDAY_TO_NUM,
  WEEKDAYS,
} from '../../domain/dateUtils';
import { GERMAN_STATES } from '../../domain/holidays';
import {
  ALL_LICENSE_CLASSES,
  ALL_VEHICLE_TYPES,
  VEHICLE_TYPE_LABELS,
} from '../../domain/trainingRules';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  GermanState,
  LicenseClass,
  TransmissionType,
  VehicleDto,
  VehicleType,
  WorkRulesDto,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { VehicleBadge } from '../common/VehicleBadge';

function defaultClassesForType(vt: VehicleType): LicenseClass[] {
  if (vt === 'car_automatic') return ['B78', 'B197'];
  if (vt === 'trailer') return ['BE'];
  if (vt === 'motorcycle' || vt === 'support_vehicle') return ['A', 'A2', 'A1', 'AM'];
  return ['B', 'B197'];
}

export const ScheduleRulesView: React.FC = () => {
  const {
    workspace,
    createVehicle,
    updateVehicle,
    deleteVehicle,
    updateWorkRules,
    createBlockedPeriod,
    deleteBlockedPeriod,
  } = useInstructor();
  const { pushToast } = useToast();

  const [rulesDraft, setRulesDraft] = useState<Omit<WorkRulesDto, 'instructorId'> | null>(
    null,
  );
  const [savingRules, setSavingRules] = useState(false);

  // Vehicle modal
  const [vehModalOpen, setVehModalOpen] = useState(false);
  const [editingVeh, setEditingVeh] = useState<VehicleDto | null>(null);
  const [vehCode, setVehCode] = useState('');
  const [vehLabel, setVehLabel] = useState('');
  const [vehType, setVehType] = useState<VehicleType>('car_manual');
  const [vehTransmission, setVehTransmission] = useState<TransmissionType>('manual');
  const [vehCompatibleClasses, setVehCompatibleClasses] = useState<LicenseClass[]>(['B', 'B197']);
  const [vehHomeBranchId, setVehHomeBranchId] = useState('');
  const [vehHomeLocation, setVehHomeLocation] = useState('');
  const [vehDefault, setVehDefault] = useState(false);
  const [vehActive, setVehActive] = useState(true);

  // Blocked period form
  const [bpStart, setBpStart] = useState('');
  const [bpEnd, setBpEnd] = useState('');
  const [bpReason, setBpReason] = useState<'vacation' | 'holiday' | 'other'>('vacation');
  const [bpLabel, setBpLabel] = useState('');

  useEffect(() => {
    if (workspace) {
      const { instructorId: _ignored, ...rest } = workspace.workRules;
      setRulesDraft(rest);
    }
  }, [workspace]);

  if (!workspace || !rulesDraft) return null;

  const openCreateVehicle = () => {
    setEditingVeh(null);
    setVehCode('');
    setVehLabel('');
    setVehType('car_manual');
    setVehTransmission('manual');
    setVehCompatibleClasses(['B', 'B197']);
    setVehHomeBranchId('');
    setVehHomeLocation('');
    setVehDefault(false);
    setVehActive(true);
    setVehModalOpen(true);
  };

  const openEditVehicle = (v: VehicleDto) => {
    setEditingVeh(v);
    setVehCode(v.code);
    setVehLabel(v.label);
    setVehType(v.vehicleType ?? 'car_manual');
    setVehTransmission(v.transmission);
    setVehCompatibleClasses(
      v.compatibleClasses && v.compatibleClasses.length > 0 ? v.compatibleClasses : ['B', 'B197'],
    );
    setVehHomeBranchId(v.homeBranchId ?? '');
    setVehHomeLocation(v.homeLocation ?? '');
    setVehDefault(v.isDefaultForTransmission);
    setVehActive(v.isActive);
    setVehModalOpen(true);
  };

  const handleVehTypeChange = (nextType: VehicleType) => {
    setVehType(nextType);
    if (nextType === 'car_automatic') setVehTransmission('automatic');
    else if (nextType === 'trailer') setVehTransmission('none');
    else if (nextType === 'car_manual') setVehTransmission('manual');
    if (!editingVeh) {
      setVehCompatibleClasses(defaultClassesForType(nextType));
    }
  };

  const toggleVehCompatibleClass = (cls: LicenseClass) => {
    setVehCompatibleClasses((prev) => {
      if (prev.includes(cls)) {
        return prev.length > 1 ? prev.filter((c) => c !== cls) : prev;
      }
      return [...prev, cls];
    });
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        code: vehCode.trim(),
        label: vehLabel.trim() || vehCode.trim(),
        vehicleType: vehType,
        transmission: vehTransmission,
        compatibleClasses:
          vehCompatibleClasses.length > 0
            ? vehCompatibleClasses
            : defaultClassesForType(vehType),
        homeLocation: vehHomeLocation.trim(),
        homeBranchId: vehHomeBranchId || null,
        isDefaultForTransmission: vehDefault,
        isActive: vehActive,
        color:
          vehTransmission === 'manual'
            ? '#0f766e'
            : vehTransmission === 'automatic'
              ? '#2563eb'
              : '#4f46e5',
      };
      if (editingVeh) {
        await updateVehicle(editingVeh.id, payload);
        pushToast('success', 'Fahrzeug aktualisiert.');
      } else {
        await createVehicle(payload);
        pushToast('success', 'Fahrzeug hinzugefügt.');
      }
      setVehModalOpen(false);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Fehler beim Speichern.');
    }
  };

  const handleSaveRules = async () => {
    setSavingRules(true);
    try {
      const activeDays = WEEKDAYS.filter((w) => rulesDraft.daySchedules[w].enabled).map(
        (w) => WEEKDAY_TO_NUM[w],
      );
      await updateWorkRules({
        ...rulesDraft,
        activeDays: activeDays.length > 0 ? activeDays : [1, 2, 3, 4, 5],
      });
      pushToast('success', 'Arbeitszeit- & B197-Regeln gespeichert.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSavingRules(false);
    }
  };

  const handleAddBlockedPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bpStart || !bpEnd) return;
    try {
      await createBlockedPeriod({
        startDate: bpStart,
        endDate: bpEnd < bpStart ? bpStart : bpEnd,
        reason: bpReason,
        label: bpLabel.trim() || 'Urlaub',
      });
      setBpStart('');
      setBpEnd('');
      setBpLabel('');
      pushToast('success', 'Sperrzeit eingetragen.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Fehler beim Eintragen.');
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Fahrzeuge */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <CarFront className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Fahrzeugpool (PKW, Zweirad, Anhänger &amp; Begleitfahrzeuge)
              </h2>
              <p className="text-xs text-slate-500">
                Variabler Fuhrpark mit Fahrzeugtyp, Getriebeart, kompatiblen Führerscheinklassen
                sowie Standort/Filial-Depot.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openCreateVehicle}
            className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Fahrzeug hinzufügen</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {workspace.vehicles.map((v) => {
            const depotBranch = v.homeBranchId
              ? workspace.branches.find((b) => b.id === v.homeBranchId)
              : undefined;
            const depotLabel = depotBranch?.name || v.homeLocation || '';
            return (
              <div
                key={v.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <div className="min-w-0">
                  <VehicleBadge code={v.code} transmission={v.transmission} />
                  <div className="mt-1.5 text-xs font-medium text-slate-800">{v.label}</div>
                  <div className="text-[11px] text-slate-500">
                    {VEHICLE_TYPE_LABELS[v.vehicleType ?? 'car_manual']}
                    {v.isDefaultForTransmission ? ' · Standard' : ''}
                    {!v.isActive ? ' · Deaktiviert' : ''}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {(v.compatibleClasses ?? []).map((cls) => (
                      <span
                        key={cls}
                        className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200"
                      >
                        {cls}
                      </span>
                    ))}
                  </div>
                  {depotLabel && (
                    <div className="mt-1 truncate text-[11px] text-slate-500">
                      Standort: {depotLabel}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => openEditVehicle(v)}
                    className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {workspace.vehicles.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void deleteVehicle(v.id)}
                      className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. B197-Schwelle & Arbeitszeitkorridor */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Clock3 className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                B197-Getriebelogik, Arbeitszeitkorridor &amp; Feiertage
              </h2>
              <p className="text-xs text-slate-500">
                Steuert automatische B197-Schaltwechsel, Wechselpuffer und Blockierung von
                Feiertagen.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveRules()}
            disabled={savingRules}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingRules ? 'Speichere…' : 'Regeln speichern'}</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              B197: Schalter ab Termin Nr.
            </label>
            <input
              type="number"
              min={1}
              max={50}
              value={rulesDraft.b197ManualFromLesson}
              onChange={(e) =>
                setRulesDraft((prev) =>
                  prev ? { ...prev, b197ManualFromLesson: Number(e.target.value) || 1 } : prev,
                )
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              B197: Anzahl Schalt-Termine (leer = ab dort offen)
            </label>
            <input
              type="number"
              min={1}
              max={50}
              placeholder="z. B. 10"
              value={rulesDraft.b197ManualLessonCount ?? ''}
              onChange={(e) =>
                setRulesDraft((prev) =>
                  prev
                    ? {
                        ...prev,
                        b197ManualLessonCount: e.target.value ? Number(e.target.value) : null,
                      }
                    : prev,
                )
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Standard-Puffer (Min.)
            </label>
            <input
              type="number"
              min={0}
              max={90}
              value={rulesDraft.bufferMinutes}
              onChange={(e) =>
                setRulesDraft((prev) =>
                  prev ? { ...prev, bufferMinutes: Number(e.target.value) || 0 } : prev,
                )
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Wechselpuffer Fahrzeugwechsel (Min.)
            </label>
            <input
              type="number"
              min={0}
              max={120}
              value={rulesDraft.vehicleSwitchBufferMinutes}
              onChange={(e) =>
                setRulesDraft((prev) =>
                  prev
                    ? { ...prev, vehicleSwitchBufferMinutes: Number(e.target.value) || 0 }
                    : prev,
                )
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Bundesland (gesetzliche Feiertage)
            </label>
            <select
              value={rulesDraft.federalState}
              onChange={(e) =>
                setRulesDraft((prev) =>
                  prev ? { ...prev, federalState: e.target.value as GermanState } : prev,
                )
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {GERMAN_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {WEEKDAYS.map((wd) => {
            const cfg = rulesDraft.daySchedules[wd];
            return (
              <div
                key={wd}
                className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs"
              >
                <label className="flex items-center justify-between font-semibold text-slate-800">
                  <span>{WEEKDAY_LABELS_LONG[wd]}</span>
                  <input
                    type="checkbox"
                    checked={cfg.enabled}
                    onChange={(e) =>
                      setRulesDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              daySchedules: {
                                ...prev.daySchedules,
                                [wd]: { ...cfg, enabled: e.target.checked },
                              },
                            }
                          : prev,
                      )
                    }
                  />
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="time"
                    disabled={!cfg.enabled}
                    value={cfg.start}
                    onChange={(e) =>
                      setRulesDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              daySchedules: {
                                ...prev.daySchedules,
                                [wd]: { ...cfg, start: e.target.value },
                              },
                            }
                          : prev,
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 disabled:opacity-50"
                  />
                  <span>–</span>
                  <input
                    type="time"
                    disabled={!cfg.enabled}
                    value={cfg.end}
                    onChange={(e) =>
                      setRulesDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              daySchedules: {
                                ...prev.daySchedules,
                                [wd]: { ...cfg, end: e.target.value },
                              },
                            }
                          : prev,
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 disabled:opacity-50"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Urlaube & Sperrzeiten */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <CalendarOff className="h-5 w-5 text-rose-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Urlaube &amp; individuelle Sperrtage
            </h2>
            <p className="text-xs text-slate-500">
              Blockieren reguläre Planungen im Kalender und in der KI-Planung.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleAddBlockedPeriod(e)}
          className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-5"
        >
          <input
            type="date"
            required
            value={bpStart}
            onChange={(e) => {
              setBpStart(e.target.value);
              if (!bpEnd) setBpEnd(e.target.value);
            }}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="date"
            required
            value={bpEnd}
            onChange={(e) => setBpEnd(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={bpReason}
            onChange={(e) => setBpReason(e.target.value as 'vacation' | 'holiday' | 'other')}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="vacation">Urlaub</option>
            <option value="holiday">Eigener Feiertag</option>
            <option value="other">Sonstige Abwesenheit</option>
          </select>
          <input
            type="text"
            placeholder="Bezeichnung (z. B. Sommerurlaub)"
            value={bpLabel}
            onChange={(e) => setBpLabel(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Eintragen
          </button>
        </form>

        <div className="mt-4 divide-y divide-slate-100 text-xs">
          {workspace.blockedPeriods.map((bp) => (
            <div key={bp.id} className="flex items-center justify-between py-2.5">
              <div>
                <span className="font-semibold text-slate-900">{bp.label}</span>{' '}
                <span className="text-slate-500">
                  ({formatDateDe(bp.startDate)}
                  {bp.endDate !== bp.startDate ? ` – ${formatDateDe(bp.endDate)}` : ''})
                </span>
              </div>
              <button
                type="button"
                onClick={() => void deleteBlockedPeriod(bp.id)}
                className="rounded-lg p-1 text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </section>

      <Modal
        isOpen={vehModalOpen}
        title={editingVeh ? 'Fahrzeug / Gespann-Komponente bearbeiten' : 'Neues Fahrzeug anlegen'}
        onClose={() => setVehModalOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleSaveVehicle(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Fahrzeugkennung / Kennzeichen *
              </label>
              <input
                type="text"
                required
                value={vehCode}
                onChange={(e) => setVehCode(e.target.value)}
                placeholder="z. B. SR-FS 101"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Beschreibung
              </label>
              <input
                type="text"
                value={vehLabel}
                onChange={(e) => setVehLabel(e.target.value)}
                placeholder="z. B. VW Golf / Anhänger / Motorrad"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Fahrzeugtyp / Kategorie *
              </label>
              <select
                value={vehType}
                onChange={(e) => handleVehTypeChange(e.target.value as VehicleType)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {ALL_VEHICLE_TYPES.map((vt) => (
                  <option key={vt} value={vt}>
                    {VEHICLE_TYPE_LABELS[vt]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Getriebeart *
              </label>
              <select
                value={vehTransmission}
                onChange={(e) => setVehTransmission(e.target.value as TransmissionType)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="manual">Schaltgetriebe (Schalter)</option>
                <option value="automatic">Automatikgetriebe (Automatik)</option>
                <option value="none">Kein Getriebe (Anhänger / Sonder)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Kompatible Führerscheinklassen *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_LICENSE_CLASSES.map((cls) => {
                const selected = vehCompatibleClasses.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => toggleVehCompatibleClass(cls)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      selected
                        ? 'border-teal-600 bg-teal-50 text-teal-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cls}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Heimat-Filiale / Depot
              </label>
              <select
                value={vehHomeBranchId}
                onChange={(e) => setVehHomeBranchId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Keine feste Filiale</option>
                {workspace.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Abstellort / Standort-Hinweis (optional)
              </label>
              <input
                type="text"
                value={vehHomeLocation}
                onChange={(e) => setVehHomeLocation(e.target.value)}
                placeholder="z. B. Anhänger-Stellplatz Nord"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={vehDefault}
                onChange={(e) => setVehDefault(e.target.checked)}
              />
              Standard für diese Getriebeart
            </label>
            <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={vehActive}
                onChange={(e) => setVehActive(e.target.checked)}
              />
              Aktiv
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setVehModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
            >
              Speichern
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
