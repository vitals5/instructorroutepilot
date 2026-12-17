import React, { useEffect, useState } from 'react';
import { RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import { SectionCard, ToggleOptionCard } from '../common/UiChrome';
import { useI18n } from '../../store/I18nContext';

export const AutoSlotSwapSettingsCard: React.FC = () => {
  const { tr } = useI18n();
  const { workspace, canManageSchool, updateSchoolAutoSlotSwap } = useInstructor();
  const { pushToast } = useToast();

  const school = workspace?.school ?? null;
  const [enabled, setEnabled] = useState(false);
  const [maxCandidates, setMaxCandidates] = useState(3);
  const [cutoffMinutes, setCutoffMinutes] = useState(120);
  const [waiveFeeOnFill, setWaiveFeeOnFill] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!school) return;
    setEnabled(Boolean(school.autoSlotSwapEnabled));
    setMaxCandidates(school.autoSlotSwapMaxCandidates ?? 3);
    setCutoffMinutes(school.autoSlotSwapCutoffMinutes ?? 120);
    setWaiveFeeOnFill(school.autoSlotSwapWaiveFeeOnFill ?? true);
  }, [
    school?.autoSlotSwapEnabled,
    school?.autoSlotSwapMaxCandidates,
    school?.autoSlotSwapCutoffMinutes,
    school?.autoSlotSwapWaiveFeeOnFill,
    school,
  ]);

  if (!school) return null;

  const handleSave = async () => {
    if (!canManageSchool) return;
    setSaving(true);
    try {
      await updateSchoolAutoSlotSwap({
        enabled,
        maxCandidates,
        cutoffMinutes,
        waiveFeeOnFill,
      });
      pushToast(
        'success',
        enabled
          ? 'Selbstständiger Schüler-Slot-Tausch aktiviert.'
          : 'Selbstständiger Schüler-Slot-Tausch deaktiviert (manuelles Nachrücker-Radar bleibt aktiv).',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einstellung konnte nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard
      tone="emerald"
      icon={<RefreshCw className="h-4.5 w-4.5" />}
      title={tr('Selbstständiger Schüler-Slot-Tausch bei Kurzfrist-Stornos (Opt-In)')}
      subtitle={tr('Standardmäßig AUS: Fragt bei aktivierter Fahrschule automatisch passende Nachrücker per Link an, wenn ein Schüler kurzfristig absagt.')}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-slate-700">
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
            <span>
              {tr('Aktueller Status:')}{' '}
              <strong className={enabled ? 'text-emerald-700' : 'text-slate-800'}>
                {enabled ? tr('AKTIV (Automatischer Tausch)') : tr('AUS (Standard – volle manuelle Kontrolle)')}
              </strong>
            </span>
          </div>
          {!canManageSchool && (
            <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-500 ring-1 ring-slate-200">
              {tr('Nur durch Fahrschulleitung änderbar')}</span>
          )}
        </div>

        <ToggleOptionCard
          tone="emerald"
          checked={enabled}
          disabled={!canManageSchool}
          onChange={setEnabled}
          title={tr('Automatischen Schüler-Slot-Tausch aktivieren (Standard: AUS)')}
          description={tr('Sagt ein Fahrschüler innerhalb der Stornofrist ab, lädt das System automatisch bis zu N kompatible Nachrücker (gleiche Klasse, passendes Getriebe/B197, Route & Zeitfenster) per Direktlink ein. Wer zuerst bestätigt, erhält den Termin.')}
        />

        {enabled && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Max. gleichzeitig angefragte Kandidaten')}</label>
              <select
                value={maxCandidates}
                disabled={!canManageSchool}
                onChange={(e) => setMaxCandidates(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50"
              >
                {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? tr('Kandidat') : tr('Top-Kandidaten')}
                    {n === 3 ? tr('(Standard)') : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Mindestvorlauf vor Terminbeginn')}</label>
              <select
                value={cutoffMinutes}
                disabled={!canManageSchool}
                onChange={(e) => setCutoffMinutes(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50"
              >
                <option value={60}>{tr('60 Minuten vor Fahrtbeginn')}</option>
                <option value={90}>{tr('90 Minuten vor Fahrtbeginn')}</option>
                <option value={120}>{tr('120 Minuten vor Fahrtbeginn (Standard)')}</option>
                <option value={180}>{tr('180 Minuten (3 Std.) vor Fahrtbeginn')}</option>
                <option value={240}>{tr('240 Minuten (4 Std.) vor Fahrtbeginn')}</option>
                <option value={360}>{tr('360 Minuten (6 Std.) vor Fahrtbeginn')}</option>
              </select>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:col-span-2 lg:col-span-1">
              <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-800">
                <input
                  type="checkbox"
                  disabled={!canManageSchool}
                  checked={waiveFeeOnFill}
                  onChange={(e) => setWaiveFeeOnFill(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>
                  <strong>{tr('Ausfallgebühr bei Übernahme erlassen')}</strong>
                  <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                    {tr('Stellt den abgesagten Termin automatisch auf')}{' '}<code>cancelled_free</code>{' '}
                    {tr('(gebührenfrei), sobald ein Nachrücker zusagt.')}</span>
                </span>
              </label>
            </div>
          </div>
        )}

        {canManageSchool && (
          <div className="flex justify-end border-t border-slate-100 pt-3">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? tr('Speichere…') : tr('Slot-Tausch-Regeln speichern')}</span>
            </button>
          </div>
        )}
      </div>
    </SectionCard>
  );
};
