import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Eye,
  Loader2,
  Mail,
  Save,
  Send,
} from 'lucide-react';
import { formatDateDe } from '../../domain/dateUtils';
import {
  apiGetWeeklyBriefingPreview,
  apiGetWeeklyBriefingSettings,
  apiSendTestWeeklyBriefing,
  apiUpdateWeeklyBriefingSettings,
} from '../../services/apiClient';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  WeeklyBriefingSettingsDto,
  WeeklyBriefingSummaryDto,
} from '../../types/api';
import { SectionCard, ToggleOptionCard } from '../common/UiChrome';

export const WeeklyBriefingSettingsCard: React.FC = () => {
  const { workspace, reloadWorkspace } = useInstructor();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [weekday, setWeekday] = useState<1 | 7>(7);
  const [time, setTime] = useState('18:00');
  const [settings, setSettings] = useState<WeeklyBriefingSettingsDto | null>(null);
  const [saving, setSaving] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [preview, setPreview] = useState<WeeklyBriefingSummaryDto | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGetWeeklyBriefingSettings();
      setSettings(res.settings);
      setEnabled(Boolean(res.settings.enabled));
      setWeekday(res.settings.weekday === 1 ? 1 : 7);
      setTime(res.settings.time || '18:00');
    } catch {
      // Fallback to instructorProfile values if endpoint not reachable yet
      const prof = workspace?.instructorProfile;
      if (prof) {
        setEnabled(Boolean(prof.weeklyBriefingEnabled));
        setWeekday(prof.weeklyBriefingWeekday === 1 ? 1 : 7);
        setTime(prof.weeklyBriefingTime || '18:00');
      }
    } finally {
      setLoading(false);
    }
  }, [workspace?.instructorProfile]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiUpdateWeeklyBriefingSettings({
        enabled,
        weekday,
        time,
      });
      setSettings(res.settings);
      await reloadWorkspace();
      pushToast(
        'success',
        enabled
          ? `Wochenbriefing aktiviert (${weekday === 7 ? 'Sonntag' : 'Montag'} um ${time} Uhr).`
          : 'Persönliches Wochenbriefing deaktiviert.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Wochenbriefing-Einstellungen konnten nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePreview = async () => {
    if (previewOpen) {
      setPreviewOpen(false);
      return;
    }
    setPreviewOpen(true);
    setLoadingPreview(true);
    try {
      const res = await apiGetWeeklyBriefingPreview();
      setPreview(res.summary);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Vorschau konnte nicht geladen werden.',
      );
      setPreviewOpen(false);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleSendTest = async () => {
    setSendingTest(true);
    try {
      const res = await apiSendTestWeeklyBriefing();
      pushToast(
        'success',
        `Test-Wochenbriefing (${res.weekKey}) an ${res.sentTo} gesendet.`,
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Test-Briefing konnte nicht versendet werden.',
      );
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <SectionCard
      tone="indigo"
      icon={<Mail className="h-4.5 w-4.5" />}
      title="Optionales Fahrlehrer-Wochenbriefing per E-Mail (Opt-In)"
      subtitle="Standardmäßig AUS: Kompakte Übersicht über freigegebene Fahrstunden, ersten/letzten Termin, Prüfungen, Theorieblöcke & 495-Min.-Auslastung."
    >
      {loading ? (
        <div className="flex items-center gap-2 py-3 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          <span>Lade Wochenbriefing-Einstellungen…</span>
        </div>
      ) : (
        <div className="space-y-4">
          <ToggleOptionCard
            tone="indigo"
            checked={enabled}
            onChange={setEnabled}
            title="Wöchentliche Kompaktauswertung per E-Mail erhalten (Standard: AUS)"
            description={
              <>
                Sendet an{' '}
                <strong>{workspace?.instructorProfile.email || 'deine Kontoadresse'}</strong> genau
                einmal pro Woche eine Zusammenfassung aller freigegebenen Fahrstunden der kommenden
                Woche.
              </>
            }
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Versand-Wochentag
              </label>
              <select
                value={weekday}
                disabled={!enabled}
                onChange={(e) => setWeekday(Number(e.target.value) === 1 ? 1 : 7)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50"
              >
                <option value={7}>Sonntagabend (Standard)</option>
                <option value={1}>Montagmorgen</option>
              </select>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Versand-Uhrzeit
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="time"
                  value={time}
                  disabled={!enabled}
                  onChange={(e) => setTime(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={!enabled}
                  onClick={() => {
                    setWeekday(7);
                    setTime('18:00');
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  So 18:00
                </button>
                <button
                  type="button"
                  disabled={!enabled}
                  onClick={() => {
                    setWeekday(1);
                    setTime('06:30');
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  Mo 06:30
                </button>
              </div>
            </div>
          </div>

          {settings && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-600">
              <span>
                Nächste Zielwoche: <strong>{settings.nextTargetWeekKey}</strong> (
                {formatDateDe(settings.nextTargetRangeStart)} –{' '}
                {formatDateDe(settings.nextTargetRangeEnd)})
              </span>
              <span>
                Zuletzt versendet:{' '}
                <strong>{settings.lastSentWeek ? settings.lastSentWeek : 'Noch nicht gesendet'}</strong>
              </span>
            </div>
          )}

          {previewOpen && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 text-xs">
              {loadingPreview || !preview ? (
                <div className="flex items-center gap-2 text-slate-600">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                  <span>Berechne Wochenvorschau…</span>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                      <CalendarDays className="h-4 w-4 text-indigo-700" />
                      <span>
                        Vorschau {preview.weekKey} ({formatDateDe(preview.weekStart)}–
                        {formatDateDe(preview.weekEnd)}): {preview.publishedLessonsCount} freigegebene
                        Fahrstunden · {preview.publishedPracticalMinutes} Min.
                      </span>
                    </div>
                    {preview.unpublishedDraftCount > 0 && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                        +{preview.unpublishedDraftCount} Entwürfe
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {preview.days.map((d) => (
                      <div
                        key={d.date}
                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                      >
                        <div className="flex items-center justify-between font-semibold text-slate-800">
                          <span>{d.weekdayLabel}</span>
                          <span className="font-mono text-[11px] text-slate-600">
                            {d.lessonCount} Std. · {d.practicalMinutes}m
                          </span>
                        </div>
                        {d.lessonCount > 0 ? (
                          <div className="mt-0.5 text-[11px] text-slate-600">
                            {d.firstStartTime} ({d.firstPickupLabel || '—'}) bis {d.lastEndTime}
                            {d.vehicleLabels.length > 0 ? ` · ${d.vehicleLabels.join(', ')}` : ''}
                          </div>
                        ) : (
                          <div className="mt-0.5 text-[11px] text-slate-400">Keine Termine</div>
                        )}
                        {d.manualVehicleHint && (
                          <div className="mt-0.5 text-[10px] font-semibold text-indigo-700">
                            {d.manualVehicleHint}
                          </div>
                        )}
                        {(d.isHighLoad || d.limitExceeded) && (
                          <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800">
                            <AlertTriangle className="h-3 w-3" />
                            <span>
                              Auslastung {d.practicalMinutes}/{d.maxDailyPracticalMinutes} Min.
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {preview.exams.length > 0 && (
                    <div className="rounded-xl border border-indigo-200 bg-white p-2.5 text-[11px] text-indigo-900">
                      <strong>Prüfungstage ({preview.exams.length}):</strong>{' '}
                      {preview.exams
                        .map(
                          (e) =>
                            `${formatDateDe(e.examDate)} ${e.startTime} (${e.studentNames.join(', ')})`,
                        )
                        .join(' · ')}
                    </div>
                  )}

                  {preview.timeBlocks.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-white p-2.5 text-[11px] text-slate-700">
                      <strong>Wochen-Zeitblöcke / Theorie ({preview.timeBlocks.length}):</strong>{' '}
                      {preview.timeBlocks
                        .map((tb) => `${formatDateDe(tb.blockDate)} ${tb.startTime}: ${tb.title}`)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleTogglePreview()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{previewOpen ? 'Vorschau schließen' : 'Nächste Woche prüfen'}</span>
              </button>
              <button
                type="button"
                disabled={sendingTest || !workspace?.instructorProfile.email}
                onClick={() => void handleSendTest()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
              >
                {sendingTest ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>Test-Briefing jetzt senden</span>
              </button>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Speichere…' : 'Wochenbriefing speichern'}</span>
            </button>
          </div>
        </div>
      )}
    </SectionCard>
  );
};
