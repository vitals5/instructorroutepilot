import React, { useEffect, useState } from 'react';
import { CalendarOff, CarFront, Clock3, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import {
  formatDateDe,
  WEEKDAY_LABELS_LONG,
  WEEKDAY_TO_NUM,
  WEEKDAYS,
} from '../../domain/dateUtils';
import { GERMAN_STATES } from '../../domain/holidays';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { GermanState, TransmissionType, VehicleDto, WorkRulesDto } from '../../types/api';
import { Modal } from '../common/Modal';
import { VehicleBadge } from '../common/VehicleBadge';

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
  const [vehTransmission, setVehTransmission] = useState<TransmissionType>('manual');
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
    setVehTransmission('manual');
    setVehDefault(false);
    setVehActive(true);
    setVehModalOpen(true);
  };

  const openEditVehicle = (v: VehicleDto) => {
    setEditingVeh(v);
    setVehCode(v.code);
    setVehLabel(v.label);
    setVehTransmission(v.transmission);
    setVehDefault(v.isDefaultForTransmission);
    setVehActive(v.isActive);
    setVehModalOpen(true);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        code: vehCode.trim(),
        label: vehLabel.trim() || vehCode.trim(),
        transmission: vehTransmission,
        isDefaultForTransmission: vehDefault,
        isActive: vehActive,
        color: vehTransmission === 'manual' ? '#0f766e' : '#2563eb',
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
                Ausbildungsfahrzeuge (Schalter &amp; Automatik)
              </h2>
              <p className="text-xs text-slate-500">
                Standardmäßig hinterlegt: RMB 828 (Schaltgetriebe) &amp; RMB 833 (Automatik).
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
          {workspace.vehicles.map((v) => (
            <div
              key={v.id}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
            >
              <div>
                <VehicleBadge code={v.code} transmission={v.transmission} />
                <div className="mt-1.5 text-xs font-medium text-slate-700">{v.label}</div>
                <div className="text-[11px] text-slate-500">
                  {v.isDefaultForTransmission ? 'Standard für diese Getriebeart' : 'Zusatzfahrzeug'}
                  {!v.isActive ? ' · Deaktiviert' : ''}
                </div>
              </div>
              <div className="flex gap-1">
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
          ))}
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
        title={editingVeh ? 'Fahrzeug bearbeiten' : 'Neues Fahrzeug anlegen'}
        onClose={() => setVehModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSaveVehicle(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Fahrzeugkennung / Kennzeichen *
            </label>
            <input
              type="text"
              required
              value={vehCode}
              onChange={(e) => setVehCode(e.target.value)}
              placeholder="z. B. RMB 828"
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
              placeholder="z. B. VW Golf (Schalter)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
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
            </select>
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
