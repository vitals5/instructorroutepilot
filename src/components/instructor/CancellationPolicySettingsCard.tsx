import React, { useEffect, useState } from 'react';
import { CalendarClock, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import {
  DEFAULT_CANCELLATION_POLICY,
  normalizeCancellationPolicy,
} from '../../domain/cancellationPolicies';
import { ALL_LICENSE_CLASSES, LICENSE_CLASS_LABELS } from '../../domain/trainingRules';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { LicenseClass } from '../../types/api';
import { SectionCard, ToggleOptionCard } from '../common/UiChrome';
import { useI18n } from '../../store/I18nContext';

export const CancellationPolicySettingsCard: React.FC = () => {
  const { tr } = useI18n();
  const { workspace, canManageSchool, updateSchoolCancellationPolicy } = useInstructor();
  const { pushToast } = useToast();

  const school = workspace?.school ?? null;
  const [freeCancellationHours, setFreeCancellationHours] = useState<number>(24);
  const [weekendHoursInput, setWeekendHoursInput] = useState<string>('');
  const [classOverrides, setClassOverrides] = useState<Partial<Record<LicenseClass, number>>>({});
  const [newOverrideClass, setNewOverrideClass] = useState<LicenseClass>('BE');
  const [newOverrideHours, setNewOverrideHours] = useState<number>(48);
  const [billableOnLateCancel, setBillableOnLateCancel] = useState<boolean>(true);
  const [autoTriggerStandbyRadar, setAutoTriggerStandbyRadar] = useState<boolean>(true);
  const [standbyRadarTriggerHours, setStandbyRadarTriggerHours] = useState<number>(72);
  const [allowStudentSlotRequests, setAllowStudentSlotRequests] = useState<boolean>(true);
  const [cancellationFeeNotice, setCancellationFeeNotice] = useState<string>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!school) return;
    const pol = normalizeCancellationPolicy(school.cancellationPolicy ?? DEFAULT_CANCELLATION_POLICY);
    setFreeCancellationHours(pol.freeCancellationHours);
    setWeekendHoursInput(
      pol.weekendFreeCancellationHours !== null && pol.weekendFreeCancellationHours !== undefined
        ? String(pol.weekendFreeCancellationHours)
        : '',
    );
    setClassOverrides(pol.cancellationClassOverrides ?? {});
    setBillableOnLateCancel(pol.billableOnLateCancel);
    setAutoTriggerStandbyRadar(pol.autoTriggerStandbyRadar);
    setStandbyRadarTriggerHours(pol.standbyRadarTriggerHours);
    setAllowStudentSlotRequests(pol.allowStudentSlotRequests);
    setCancellationFeeNotice(pol.cancellationFeeNotice ?? '');
  }, [school]);

  if (!school) return null;

  const handleSave = async () => {
    if (!canManageSchool) return;
    setSaving(true);
    try {
      const parsedWeekend =
        weekendHoursInput.trim() === ''
          ? null
          : Math.max(0, Math.min(168, Math.round(Number(weekendHoursInput) || 0)));
      const normalized = normalizeCancellationPolicy({
        freeCancellationHours,
        weekendFreeCancellationHours: parsedWeekend,
        cancellationClassOverrides: classOverrides,
        billableOnLateCancel,
        autoTriggerStandbyRadar,
        standbyRadarTriggerHours,
        cancellationFeeNotice: cancellationFeeNotice.trim() || null,
        allowStudentSlotRequests,
      });
      await updateSchoolCancellationPolicy(normalized);
      pushToast('success', 'Absagefristen & Self-Service-Regeln gespeichert.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Absagefristen konnten nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  const overrideEntries = Object.entries(classOverrides) as Array<[LicenseClass, number]>;
  const availableClassesForAdd = ALL_LICENSE_CLASSES.filter(
    (cls) => classOverrides[cls] === undefined,
  );

  return (
    <SectionCard
      tone="indigo"
      icon={<CalendarClock className="h-4.5 w-4.5" />}
      title={tr('Absagefristen, Ausfall-Regeln & Self-Service-Terminwünsche (LH-M03)')}
      subtitle={tr('Definiert verbindliche kostenfreie Stornofristen (Werktag/Wochenende/Führerscheinklasse), automatische Standby-Pushs bei Kurzfrist-Absagen sowie Schüler-Terminwünsche.')}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-slate-700">
            <ShieldCheck className="h-4 w-4 text-indigo-700" />
            <span>
              {tr('Standard-Stornofrist:')}{' '}
              <strong className="text-slate-900">{freeCancellationHours} {tr('Std. vor Beginn')}</strong>
              {weekendHoursInput.trim() !== '' && (
                <span> {tr('· Wochenende:')}{' '}{weekendHoursInput} {tr('Std.')}</span>
              )}
              {billableOnLateCancel ? tr('· verspätet = kostenpflichtig') : tr('· nur Hinweis')}
            </span>
          </div>
          {!canManageSchool && (
            <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-500 ring-1 ring-slate-200">
              {tr('Nur durch Fahrschulleitung änderbar')}</span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Standard-Frist Werktage (Std.)')}</label>
            <input
              type="number"
              min={0}
              max={168}
              disabled={!canManageSchool}
              value={freeCancellationHours}
              onChange={(e) =>
                setFreeCancellationHours(Math.max(0, Math.min(168, Number(e.target.value) || 0)))
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50"
            />
            <p className="mt-1 text-[11px] text-slate-500">{tr('z. B. 24 oder 48 Stunden (0 = keine Frist).')}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Abweichende Wochenend-Frist (Std.)')}</label>
            <input
              type="number"
              min={0}
              max={168}
              placeholder={tr('wie Standard')}
              disabled={!canManageSchool}
              value={weekendHoursInput}
              onChange={(e) => setWeekendHoursInput(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              {tr('Optional für Sa/So-Termine (leer lassen = Standard-Frist).')}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {tr('Nachrücker-Auto-Trigger (Std.)')}</label>
            <input
              type="number"
              min={1}
              max={336}
              disabled={!canManageSchool || !autoTriggerStandbyRadar}
              value={standbyRadarTriggerHours}
              onChange={(e) =>
                setStandbyRadarTriggerHours(
                  Math.max(1, Math.min(336, Number(e.target.value) || 72)),
                )
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              {tr('Berechnet Top-Nachrücker & sendet Web-Push bei Absagen < N Std. (Standard: 72 Std.).')}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <ToggleOptionCard
            tone="rose"
            checked={billableOnLateCancel}
            disabled={!canManageSchool}
            onChange={setBillableOnLateCancel}
            title={tr('Fristüberschreitung als kostenpflichtig markieren')}
            description={tr('Setzt abgesagte Termine nach Ablauf der Frist automatisch auf „cancelled_billable“ (inkl. Bestätigungs-Checkbox für den Schüler).')}
          />
          <ToggleOptionCard
            tone="amber"
            checked={autoTriggerStandbyRadar}
            disabled={!canManageSchool}
            onChange={setAutoTriggerStandbyRadar}
            title={tr('Standby-Nachrücker-Radar bei Stornos vorab berechnen')}
            description={tr('Ermittelt bei Absagen innerhalb des Fensters sofort passende Nachrücker und sendet einen DSGVO-minimierten Web-Push.')}
          />
          <ToggleOptionCard
            tone="teal"
            checked={allowStudentSlotRequests}
            disabled={!canManageSchool}
            onChange={setAllowStudentSlotRequests}
            title={tr('Self-Service-Terminwünsche im Schüler-Portal erlauben')}
            description={tr('Erlaubt Fahrschülern, offene Slots direkt zu buchen oder Wunsch-Zeitfenster in die Dispositions-Inbox zu senden.')}
          />
        </div>

        {/* Klassen-spezifische Fristen */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-800">
                {tr('Abweichende Absagefristen je Führerscheinklasse (optional)')}</div>
              <div className="text-[11px] text-slate-500">
                {tr('z. B. Klasse BE (Anhänger) oder Klasse A mit längeren Planungsfristen als Standard.')}</div>
            </div>
            {canManageSchool && availableClassesForAdd.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={
                    availableClassesForAdd.includes(newOverrideClass)
                      ? newOverrideClass
                      : availableClassesForAdd[0]
                  }
                  onChange={(e) => setNewOverrideClass(e.target.value as LicenseClass)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                >
                  {availableClassesForAdd.map((cls) => (
                    <option key={cls} value={cls}>
                      {tr(LICENSE_CLASS_LABELS[cls])}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  max={168}
                  value={newOverrideHours}
                  onChange={(e) => setNewOverrideHours(Number(e.target.value))}
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const cls = availableClassesForAdd.includes(newOverrideClass)
                      ? newOverrideClass
                      : availableClassesForAdd[0];
                    setNewOverrideClass(cls);
                    setClassOverrides((prev) => ({
                      ...prev,
                      [cls]: Math.max(0, Math.min(168, Math.round(Number(newOverrideHours) || 0))),
                    }));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{tr('Hinzufügen')}</span>
                </button>
              </div>
            )}
          </div>

          {overrideEntries.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {overrideEntries.map(([cls, hrs]) => (
                <div
                  key={cls}
                  className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs"
                >
                  <span className="font-semibold text-indigo-950">{cls}:</span>
                  {canManageSchool ? (
                    <input
                      type="number"
                      min={0}
                      max={168}
                      value={hrs}
                      onChange={(e) =>
                        setClassOverrides((prev) => ({
                          ...prev,
                          [cls]: Math.max(0, Math.min(168, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-14 rounded border border-slate-300 px-1.5 py-0.5 text-xs"
                    />
                  ) : (
                    <span>{hrs}</span>
                  )}
                  <span className="text-slate-600">{tr('Std.')}</span>
                  {canManageSchool && (
                    <button
                      type="button"
                      onClick={() =>
                        setClassOverrides((prev) => {
                          const next = { ...prev };
                          delete next[cls];
                          return next;
                        })
                      }
                      className="rounded p-0.5 text-rose-600 hover:bg-rose-50"
                      title={tr('Klassen-Abweichung entfernen')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            {tr('AGB-/Hinweis-Text bei verspäteter Schüler-Absage (optional)')}</label>
          <textarea
            rows={2}
            maxLength={600}
            disabled={!canManageSchool}
            value={cancellationFeeNotice}
            onChange={(e) => setCancellationFeeNotice(e.target.value)}
            placeholder={tr('z. B. Bei Absagen innerhalb von 24 Std. vor Fahrtbeginn wird gemäß Ausbildungsvertrag eine Ausfallgebühr von 75 % des Stundenpreises berechnet, sofern kein Ersatztermin vergeben werden kann.')}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs disabled:opacity-50"
          />
        </div>

        {canManageSchool && (
          <div className="flex justify-end border-t border-slate-100 pt-3">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? tr('Speichere…') : tr('Absagefristen & Self-Service speichern')}</span>
            </button>
          </div>
        )}
      </div>
    </SectionCard>
  );
};
