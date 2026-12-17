import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarSync,
  CheckCircle2,
  Home,
  Loader2,
  MapPin,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { WEEKDAY_LABELS_LONG, WEEKDAYS, WEEKDAY_TO_NUM } from '../../domain/dateUtils';
import {
  apiCompleteStudentOnboarding,
  apiCreateStudentLocation,
  apiDeleteStudentLocation,
  apiGetCalendarFeedSettings,
  apiSaveStudentAvailabilities,
  apiUpdateCalendarFeedSettings,
  apiUpdateStudentHomeAddress,
  apiUpdateStudentPreferences,
} from '../../services/apiClient';
import { useToast } from '../../store/ToastContext';
import type {
  AvailabilitySlotDto,
  CalendarFeedSettingsDto,
  StudentLocationCategory,
  StudentPortalProfile,
  StudentSavedLocationDto,
} from '../../types/api';
import { CalendarSubscribeActions } from '../common/CalendarFeedCard';
import { Modal } from '../common/Modal';
import { useI18n } from '../../store/I18nContext';

interface StudentOnboardingWizardProps {
  isOpen: boolean;
  profile: StudentPortalProfile;
  availabilities: AvailabilitySlotDto[];
  onClose: () => void;
  onRefreshAll: () => Promise<void>;
}

const QUICK_PLACE_PRESETS: Array<{
  label: string;
  category: StudentLocationCategory;
  hint: string;
}> = [
  { label: 'Schule', category: 'school', hint: 'z. B. Gymnasium / Realschule' },
  { label: 'Berufsschule', category: 'school', hint: 'z. B. Berufsschulzentrum' },
  { label: 'Arbeitsplatz', category: 'work', hint: 'z. B. Betrieb / Büro' },
  { label: 'Bahnhof', category: 'transit_hub', hint: 'z. B. Hauptbahnhof' },
];

export const StudentOnboardingWizard: React.FC<StudentOnboardingWizardProps> = ({
  isOpen,
  profile,
  availabilities,
  onClose,
  onRefreshAll,
}) => {
  const { tr } = useI18n();
  const { pushToast } = useToast();
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Home address + additional saved locations
  const [street, setStreet] = useState(profile.homeAddress.street);
  const [postalCode, setPostalCode] = useState(profile.homeAddress.postalCode);
  const [city, setCity] = useState(profile.homeAddress.city);
  const [savingHome, setSavingHome] = useState(false);
  const [homeGeoOk, setHomeGeoOk] = useState<boolean | null>(
    profile.homeAddress.lat !== undefined ? Boolean(profile.homeAddress.lat) : null,
  );
  const [homeGeoWarn, setHomeGeoWarn] = useState<string | null>(null);
  const [extraLabel, setExtraLabel] = useState('Schule');
  const [extraCategory, setExtraCategory] = useState<StudentLocationCategory>('school');
  const [extraAddress, setExtraAddress] = useState('');
  const [savingLoc, setSavingLoc] = useState(false);

  // Step 2: Weekly availabilities
  const [draftSlots, setDraftSlots] = useState<AvailabilitySlotDto[]>(availabilities);
  const [newWeekday, setNewWeekday] = useState<number>(1);
  const [newStart, setNewStart] = useState('16:00');
  const [newEnd, setNewEnd] = useState('19:30');
  const [newPickupLocId, setNewPickupLocId] = useState<string>('home');
  const [savingAvail, setSavingAvail] = useState(false);

  // Step 3: WebCal & Preferences
  const [feedSettings, setFeedSettings] = useState<CalendarFeedSettingsDto | null>(null);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [enablingFeed, setEnablingFeed] = useState(false);
  const [reminderEmailsEnabled, setReminderEmailsEnabled] = useState(profile.reminderEmailsEnabled);
  const [reminder24hEnabled, setReminder24hEnabled] = useState(profile.reminder24hEnabled ?? true);
  const [reminder2hEnabled, setReminder2hEnabled] = useState(profile.reminder2hEnabled ?? false);
  const [availabilityReminderOptIn, setAvailabilityReminderOptIn] = useState(
    profile.availabilityReminderOptIn !== false,
  );
  const [allowRideBuddy, setAllowRideBuddy] = useState(profile.allowRideBuddy !== false);
  const [completing, setCompleting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setStreet(profile.homeAddress.street);
    setPostalCode(profile.homeAddress.postalCode);
    setCity(profile.homeAddress.city);
    setHomeGeoOk(
      profile.homeAddress.lat !== undefined ? Boolean(profile.homeAddress.lat) : null,
    );
    setHomeGeoWarn(null);
    setDraftSlots(availabilities);
    setReminderEmailsEnabled(profile.reminderEmailsEnabled);
    setReminder24hEnabled(profile.reminder24hEnabled ?? true);
    setReminder2hEnabled(profile.reminder2hEnabled ?? false);
    setAvailabilityReminderOptIn(profile.availabilityReminderOptIn !== false);
    setAllowRideBuddy(profile.allowRideBuddy !== false);

    setLoadingFeed(true);
    void apiGetCalendarFeedSettings()
      .then((res) => setFeedSettings(res))
      .catch(() => {})
      .finally(() => setLoadingFeed(false));
  }, [isOpen, profile, availabilities]);

  const savedLocations: StudentSavedLocationDto[] = profile.savedLocations ?? [];

  const handleSaveHome = async () => {
    setSavingHome(true);
    setHomeGeoWarn(null);
    try {
      const res = await apiUpdateStudentHomeAddress({ street, postalCode, city });
      setHomeGeoOk(res.homeAddress.lat !== null && res.homeAddress.lng !== null);
      setHomeGeoWarn(res.geocodingWarning);
      await onRefreshAll();
      pushToast(
        res.geocodingWarning ? 'warning' : 'success',
        res.geocodingWarning || 'Wohnadresse gespeichert & Geokoordinaten geprüft.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Wohnadresse konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingHome(false);
    }
  };

  const handleAddLocation = async () => {
    if (!extraLabel.trim() || !extraAddress.trim()) {
      pushToast('error', 'Bitte Bezeichnung und Adresse angeben.');
      return;
    }
    setSavingLoc(true);
    try {
      const res = await apiCreateStudentLocation({
        label: extraLabel.trim(),
        locationCategory: extraCategory,
        address: extraAddress.trim(),
      });
      setExtraAddress('');
      await onRefreshAll();
      pushToast(
        res.geocodingWarning ? 'warning' : 'success',
        res.geocodingWarning || `Abholort „${extraLabel.trim()}“ gespeichert.`,
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Ort konnte nicht gespeichert werden.');
    } finally {
      setSavingLoc(false);
    }
  };

  const handleDeleteLocation = async (id: string) => {
    try {
      await apiDeleteStudentLocation(id);
      await onRefreshAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Ort konnte nicht gelöscht werden.');
    }
  };

  const addQuickAvailabilityPreset = (mode: 'mon_thu' | 'fri' | 'sat') => {
    const newItems: AvailabilitySlotDto[] = [];
    const days = mode === 'mon_thu' ? [1, 2, 3, 4] : mode === 'fri' ? [5] : [6];
    const startT = mode === 'mon_thu' ? '16:00' : mode === 'fri' ? '13:30' : '09:00';
    const endT = mode === 'mon_thu' ? '19:30' : mode === 'fri' ? '18:00' : '14:00';

    for (const d of days) {
      newItems.push({
        id: `draft-${d}-${startT}-${Math.random().toString(36).slice(2, 6)}`,
        studentId: profile.id,
        dayOfWeek: d,
        specificDate: null,
        startTime: startT,
        endTime: endT,
        pickupOverrideAddress: null,
        pickupLocationType: 'student_location',
        pickupLocationId: newPickupLocId === 'home' ? null : newPickupLocId,
        dropoffLocationType: 'same_as_pickup',
        isExclusion: false,
        note: null,
      });
    }
    setDraftSlots((prev) => [...prev, ...newItems]);
  };

  const addSingleSlot = () => {
    if (newEnd <= newStart) {
      pushToast('error', 'Endzeit muss nach Startzeit liegen.');
      return;
    }
    setDraftSlots((prev) => [
      ...prev,
      {
        id: `draft-${Date.now()}`,
        studentId: profile.id,
        dayOfWeek: newWeekday,
        specificDate: null,
        startTime: newStart,
        endTime: newEnd,
        pickupOverrideAddress: null,
        pickupLocationType: 'student_location',
        pickupLocationId: newPickupLocId === 'home' ? null : newPickupLocId,
        dropoffLocationType: 'same_as_pickup',
        isExclusion: false,
        note: null,
      },
    ]);
  };

  const handleSaveStep2AndNext = async () => {
    setSavingAvail(true);
    try {
      await apiSaveStudentAvailabilities(draftSlots);
      await onRefreshAll();
      setStep(3);
      pushToast('success', 'Wochen-Zeitfenster gespeichert.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Zeitfenster konnten nicht gespeichert werden.',
      );
    } finally {
      setSavingAvail(false);
    }
  };

  const handleEnableWebCal = async () => {
    setEnablingFeed(true);
    try {
      const updated = await apiUpdateCalendarFeedSettings({ enabled: true });
      setFeedSettings(updated);
      pushToast('success', 'Live-Kalender-Abo aktiviert!');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Kalender-Abo konnte nicht aktiviert werden.',
      );
    } finally {
      setEnablingFeed(false);
    }
  };

  const handleFinishOnboarding = async () => {
    setCompleting(true);
    try {
      await apiUpdateStudentPreferences({
        reminderEmailsEnabled,
        reminder24hEnabled,
        reminder2hEnabled,
        availabilityReminderOptIn,
        allowRideBuddy,
      });
      await apiCompleteStudentOnboarding();
      await onRefreshAll();
      pushToast('success', 'Start-Einrichtung abgeschlossen — herzlich willkommen!');
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einrichtung konnte nicht abgeschlossen werden.',
      );
    } finally {
      setCompleting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={tr('Start-Einrichtung für dein Schüler-Portal')}
      subtitle={tr('In unter 2 Minuten alle wichtigen Angaben für deine Fahrstunden-Planung hinterlegen.')}
      maxWidthClass="max-w-2xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            {tr('Später erledigen')}</button>
          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {tr('Zurück')}</button>
            )}
            {step === 1 && (
              <button
                type="button"
                onClick={() => setStep(2)}
                className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                {tr('Weiter zu Schritt 2')}</button>
            )}
            {step === 2 && (
              <button
                type="button"
                disabled={savingAvail}
                onClick={() => void handleSaveStep2AndNext()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {savingAvail && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{tr('Zeitfenster speichern & weiter')}</span>
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                disabled={completing}
                onClick={() => void handleFinishOnboarding()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {completing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>{tr('Einrichtung abschließen')}</span>
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Progress Header */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { num: 1 as const, label: '1. Abhol- & Zielorte' },
            { num: 2 as const, label: '2. Zeitfenster' },
            { num: 3 as const, label: '3. Kalender & E-Mails' },
          ].map((item) => (
            <button
              key={item.num}
              type="button"
              onClick={() => setStep(item.num)}
              className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                step === item.num
                  ? 'border-teal-600 bg-teal-50 text-teal-900'
                  : step > item.num
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-500'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Step 1: Locations */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <Home className="h-4 w-4 text-teal-700" />
                  <span>{tr('Wohnadresse (H1) prüfen')}</span>
                </div>
                {homeGeoOk === true && (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    {tr('Geokoordinaten vorhanden ✓')}</span>
                )}
                {homeGeoOk === false && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                    {tr('Bitte Adresse prüfen')}</span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <input
                  type="text"
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  placeholder={tr('Straße Hausnr.')}
                  className="sm:col-span-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  placeholder={tr('PLZ')}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder={tr('Ort')}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              {homeGeoWarn && (
                <div className="flex items-center gap-1.5 text-[11px] text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{homeGeoWarn}</span>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingHome}
                  onClick={() => void handleSaveHome()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingHome && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{tr('Wohnadresse bestätigen & prüfen')}</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <MapPin className="h-4 w-4 text-teal-700" />
                <span>{tr('Weitere typische Abhol- & Zielorte hinzufügen (optional)')}</span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_PLACE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setExtraLabel(p.label);
                      setExtraCategory(p.category);
                    }}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                      extraLabel === p.label
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    + {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={extraLabel}
                  onChange={(e) => setExtraLabel(e.target.value)}
                  placeholder={tr('Bezeichnung (z. B. Berufsschule)')}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={extraAddress}
                  onChange={(e) => setExtraAddress(e.target.value)}
                  placeholder={tr('Straße Hausnr., PLZ Ort')}
                  className="sm:col-span-2 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingLoc}
                  onClick={() => void handleAddLocation()}
                  className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                >
                  {savingLoc ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>{tr('Ort hinzufügen')}</span>
                </button>
              </div>

              {savedLocations.filter((l) => !l.isDefaultHome).length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {savedLocations
                    .filter((l) => !l.isDefaultHome)
                    .map((loc) => (
                      <div
                        key={loc.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-slate-800">{loc.label}</span>
                          <span className="ml-2 text-slate-500">
                            {loc.street}, {loc.postalCode} {loc.city}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteLocation(loc.id)}
                          className="text-rose-600 hover:text-rose-800"
                          title={tr('Ort entfernen')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Step 2: Availability & Holiday Mode */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  {tr('Regelmäßige Wochen-Zeitfenster')}</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => addQuickAvailabilityPreset('mon_thu')}
                    className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-50"
                  >
                    {tr('+ Mo–Do 16:00–19:30')}</button>
                  <button
                    type="button"
                    onClick={() => addQuickAvailabilityPreset('fri')}
                    className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-50"
                  >
                    {tr('+ Fr 13:30–18:00')}</button>
                  <button
                    type="button"
                    onClick={() => addQuickAvailabilityPreset('sat')}
                    className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {tr('+ Sa 09:00–14:00')}</button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                <select
                  value={newWeekday}
                  onChange={(e) => setNewWeekday(Number(e.target.value))}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {WEEKDAYS.map((wk) => (
                    <option key={wk} value={WEEKDAY_TO_NUM[wk]}>
                      {tr(WEEKDAY_LABELS_LONG[wk])}
                    </option>
                  ))}
                </select>
                <input
                  type="time"
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                />
                <input
                  type="time"
                  value={newEnd}
                  onChange={(e) => setNewEnd(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                />
                <select
                  value={newPickupLocId}
                  onChange={(e) => setNewPickupLocId(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="home">{tr('Abholung: Wohnort')}</option>
                  {savedLocations
                    .filter((l) => !l.isDefaultHome)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {tr('Abholung:')}{' '}{l.label}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  onClick={addSingleSlot}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{tr('Hinzufügen')}</span>
                </button>
              </div>

              {draftSlots.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {tr('Noch keine Zeitfenster eingetragen — wähle oben eine Vorlage oder lege eigene Zeiten an.')}</p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {draftSlots.map((slot) => {
                    const dayLabel = slot.specificDate
                      ? slot.specificDate
                      : WEEKDAYS.find((wk) => WEEKDAY_TO_NUM[wk] === slot.dayOfWeek)
                        ? WEEKDAY_LABELS_LONG[
                            WEEKDAYS.find((wk) => WEEKDAY_TO_NUM[wk] === slot.dayOfWeek)!
                          ]
                        : 'Wochentag';
                    const startLoc = slot.pickupLocationId
                      ? savedLocations.find((l) => l.id === slot.pickupLocationId)?.label ?? 'Gespeicherter Ort'
                      : 'Wohnort';
                    return (
                      <div
                        key={slot.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-slate-900">{dayLabel}</span>
                          <span className="ml-2 font-mono text-slate-700">
                            {slot.startTime}–{slot.endTime} {tr('Uhr')}</span>
                          <span className="ml-2 text-slate-500">{tr('· Start:')}{' '}{startLoc}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftSlots((prev) => prev.filter((x) => x.id !== slot.id))
                          }
                          className="text-rose-600 hover:text-rose-800"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900 flex items-start gap-2">
              <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-sky-700" />
              <div>
                <span className="font-semibold">{tr('Tipp für Ferien & Urlaub:')}</span>{' '}
                {tr('Unter dem Tab')}{' '}<strong>{tr('„Verfügbarkeit“')}</strong> {tr('kannst du jederzeit Schulferien als')}{' '}
                <strong>{tr('Intensiv-Zeitraum')}</strong> {tr('(mehr Fahrstunden pro Woche) oder Urlaub als')}{' '}
                <strong>{tr('Sperrzeit')}</strong> eintragen.
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Live WebCal Feed & Reminders */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-teal-200 bg-teal-50/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-teal-950">
                  <CalendarSync className="h-4 w-4 text-teal-700" />
                  <span>{tr('Live-Kalender-Abo (iCal / WebCal)')}</span>
                </div>
                {loadingFeed ? (
                  <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
                ) : feedSettings?.enabled && feedSettings.webcalUrl ? (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    {tr('Aktiv ✓')}</span>
                ) : (
                  <button
                    type="button"
                    disabled={enablingFeed}
                    onClick={() => void handleEnableWebCal()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {enablingFeed && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{tr('Live-Kalender-Abo jetzt aktivieren')}</span>
                  </button>
                )}
              </div>

              <p className="text-xs text-slate-600">
                {tr('Abonniere deinen persönlichen Kalender einmalig auf dem Smartphone — neue oder verschobene Fahrstunden aktualisieren sich automatisch.')}</p>

              {feedSettings?.enabled && feedSettings.httpsUrl && (
                <CalendarSubscribeActions
                  httpsUrl={feedSettings.httpsUrl}
                  webcalUrl={feedSettings.webcalUrl}
                  compact
                />
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 mb-1">
                <Bell className="h-4 w-4 text-teal-700" />
                <span>{tr('Benachrichtigungen & Fahrgemeinschaften')}</span>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={reminderEmailsEnabled}
                  onChange={(e) => setReminderEmailsEnabled(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-teal-700"
                />
                <span>
                  <strong>{tr('Terminbestätigungen & Erinnerungen per E-Mail erhalten')}</strong>
                  <span className="block text-[11px] text-slate-500">
                    {tr('Informiert dich automatisch bei neuen Wochenplänen und vor Fahrstunden.')}</span>
                </span>
              </label>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pl-6">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={reminder24hEnabled}
                    onChange={(e) => setReminder24hEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>{tr('24 Stunden vorher erinnern')}</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={reminder2hEnabled}
                    onChange={(e) => setReminder2hEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>{tr('2 Stunden vorher Kurz-Ping')}</span>
                </label>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={availabilityReminderOptIn}
                  onChange={(e) => setAvailabilityReminderOptIn(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-teal-700"
                />
                <span>
                  <strong>{tr('Wöchentliche Zeitfenster-Erinnerung')}</strong>
                  <span className="block text-[11px] text-slate-500">
                    {tr('Kurzer Wochen-Check per E-Mail, falls sich deine Zeiten ändern.')}</span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={allowRideBuddy}
                  onChange={(e) => setAllowRideBuddy(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-teal-700"
                />
                <span>
                  <strong>{tr('Ride-Buddy-Fahrgemeinschaften erlauben (Opt-In)')}</strong>
                  <span className="block text-[11px] text-slate-500">
                    {tr('Ermöglicht nahtlose Übergaben mit befreundeten Fahrschülern (nur Vornamen sichtbar).')}</span>
                </span>
              </label>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
