import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Loader2, Save } from 'lucide-react';
import { formatDateDe } from '../../domain/dateUtils';
import {
  apiGetAvailabilityReminderSettings,
  apiUpdateAvailabilityReminderSettings,
} from '../../services/apiClient';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { WeeklyAvailabilityReminderSettingsDto } from '../../types/api';
import { SectionCard, ToggleOptionCard } from '../common/UiChrome';
import { useI18n } from '../../store/I18nContext';

const WEEKDAY_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: 'Montag' },
  { value: 2, label: 'Dienstag' },
  { value: 3, label: 'Mittwoch' },
  { value: 4, label: 'Donnerstag (Standard)' },
  { value: 5, label: 'Freitag' },
  { value: 6, label: 'Samstag' },
  { value: 7, label: 'Sonntag' },
];

export const AvailabilityReminderSettingsCard: React.FC = () => {
  const { tr } = useI18n();
  const { workspace } = useInstructor();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<WeeklyAvailabilityReminderSettingsDto | null>(null);

  const [enabled, setEnabled] = useState(true);
  const [weekday, setWeekday] = useState(4);
  const [time, setTime] = useState('17:00');
  const [horizonDays, setHorizonDays] = useState(7);
  const [minSlots, setMinSlots] = useState(1);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGetAvailabilityReminderSettings();
      setSettings(res.settings);
      setEnabled(res.settings.enabled);
      setWeekday(res.settings.weekday);
      setTime(res.settings.time);
      setHorizonDays(res.settings.horizonDays);
      setMinSlots(res.settings.minSlots);
    } catch {
      // ignore initial load error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings, workspace?.instructorProfile.id]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiUpdateAvailabilityReminderSettings({
        enabled,
        weekday,
        time,
        horizonDays,
        minSlots,
      });
      setSettings(res.settings);
      setEnabled(res.settings.enabled);
      setWeekday(res.settings.weekday);
      setTime(res.settings.time);
      setHorizonDays(res.settings.horizonDays);
      setMinSlots(res.settings.minSlots);
      pushToast(
        'success',
        'Automatischer wöchentlicher Zeitfenster-Reminder gespeichert.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Zeitfenster-Reminder-Einstellungen konnten nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard
      tone="amber"
      icon={<CalendarClock className="h-4.5 w-4.5" />}
      title={tr('Automatischer Zeitfenster-Reminder („Zeitfenster-Stupser“)')}
      subtitle={tr('Erinnert wöchentlich automatisch nur aktive Schüler, die für die kommende Woche noch keine ausreichenden Zeitfenster (und kein gedecktes Stundenkontingent) haben.')}
    >
      {loading && !settings ? (
        <div className="flex items-center gap-2 py-3 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
          <span>{tr('Lade Reminder-Konfiguration…')}</span>
        </div>
      ) : (
        <div className="space-y-4">
          <ToggleOptionCard
            tone="amber"
            checked={enabled}
            onChange={setEnabled}
            title={tr('Wöchentlichen automatischen Zeitfenster-Reminder aktivieren')}
            description={tr('Maximal 1 automatische Erinnerung pro Schüler und Ziel-Kalenderwoche (mit Direktlink zum Zeitfenster-Tab; Pausierte, Abgemeldete oder im Urlaub gesperrte Schüler werden nie angeschrieben).')}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Versand-Wochentag')}</label>
              <select
                value={weekday}
                onChange={(e) => setWeekday(Number(e.target.value))}
                disabled={!enabled}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:opacity-50"
              >
                {WEEKDAY_OPTIONS.map((w) => (
                  <option key={w.value} value={w.value}>
                    {tr(w.label)}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Uhrzeit (Europe/Berlin)')}</label>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                disabled={!enabled}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:opacity-50"
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Ziel-Horizont')}</label>
              <select
                value={horizonDays}
                onChange={(e) => setHorizonDays(Number(e.target.value))}
                disabled={!enabled}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:opacity-50"
              >
                <option value={7}>{tr('7 Tage (kommende Woche Mo–So)')}</option>
                <option value={14}>{tr('14 Tage (nächste 2 Wochen)')}</option>
              </select>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Mindest-Zeitfenster (Abdeckung)')}</label>
              <select
                value={minSlots}
                onChange={(e) => setMinSlots(Number(e.target.value))}
                disabled={!enabled}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:opacity-50"
              >
                <option value={1}>{tr('Mind. 1 Zeitfenster (Standard)')}</option>
                <option value={2}>{tr('Mind. 2 Zeitfenster')}</option>
                <option value={3}>{tr('Mind. 3 Zeitfenster')}</option>
              </select>
            </div>
          </div>

          {settings && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/60 px-3.5 py-2.5 text-xs text-amber-950">
              <span>
                <strong>{tr('Nächster Zielzeitraum:')}</strong> {settings.nextTargetWeekKey} (
                {formatDateDe(settings.nextTargetRangeStart)} –{' '}
                {formatDateDe(settings.nextTargetRangeEnd)}{tr(') · Ebene:')}{' '}
                {settings.canEditSchoolDefaults
                  ? tr('Fahrschul-Standard')
                  : settings.scope === 'instructor'
                    ? 'Persönliche Fahrlehrer-Regel'
                    : 'Fahrschul-Standard (individuell anpassbar)'}
              </span>
            </div>
          )}

          <div className="flex justify-end border-t border-slate-100 pt-3">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-amber-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? tr('Speichere…') : tr('Zeitfenster-Reminder speichern')}</span>
            </button>
          </div>
        </div>
      )}
    </SectionCard>
  );
};
