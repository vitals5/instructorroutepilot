import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  Clock3,
  Link2,
  Loader2,
  MapPin,
  Moon,
  PhoneCall,
  Route,
  Search,
  UserCheck,
} from 'lucide-react';
import {
  addDays,
  formatDateDe,
  todayIso,
  WEEKDAY_LABELS_SHORT,
  WEEKDAY_TO_NUM,
  WEEKDAYS,
} from '../../domain/dateUtils';
import { isStudentTrainingActive } from '../../domain/fahrlgCompliance';
import { ALL_RIDE_CATEGORIES, RIDE_CATEGORY_LABELS } from '../../domain/trainingRules';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  BestSlotCandidateDto,
  FindBestSlotsResponse,
  PlannableRideCategory,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { CategoryBadge, VehicleBadge } from '../common/VehicleBadge';

interface QuickSlotFinderDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  initialStudentId?: string;
  initialDate?: string;
  onBooked?: (candidate: BestSlotCandidateDto) => void;
}

type PickupMode = 'student_default' | 'branch' | 'special' | 'saved_location' | 'custom';

export const QuickSlotFinderDrawer: React.FC<QuickSlotFinderDrawerProps> = ({
  isOpen,
  onClose,
  initialStudentId,
  initialDate,
  onBooked,
}) => {
  const { workspace, canSwitchInstructor, targetInstructorId, findBestSlots, createLesson } =
    useInstructor();
  const { pushToast } = useToast();

  const activeStudents = useMemo(
    () =>
      (workspace?.students ?? [])
        .filter((s) => s.isActive && isStudentTrainingActive(s))
        .slice()
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'de')),
    [workspace?.students],
  );

  const [studentQuery, setStudentQuery] = useState('');
  const [studentId, setStudentId] = useState('');
  const [dateFrom, setDateFrom] = useState(() => initialDate || todayIso());
  const [dateTo, setDateTo] = useState(() => addDays(initialDate || todayIso(), 13));
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [durationMin, setDurationMin] = useState<45 | 90 | 135>(90);
  const [category, setCategory] = useState<PlannableRideCategory>('regular');
  const [instructorFilterId, setInstructorFilterId] = useState<string>('');
  const [pickupMode, setPickupMode] = useState<PickupMode>('student_default');
  const [pickupBranchId, setPickupBranchId] = useState('');
  const [pickupSpecialId, setPickupSpecialId] = useState('');
  const [pickupSavedLocId, setPickupSavedLocId] = useState('');
  const [pickupCustomAddress, setPickupCustomAddress] = useState('');
  const [includeWithoutAvailability, setIncludeWithoutAvailability] = useState(false);

  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<FindBestSlotsResponse | null>(null);
  const [bookingSlotKey, setBookingSlotKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const baseDate = initialDate || todayIso();
    setDateFrom(baseDate);
    setDateTo(addDays(baseDate, 13));
    setResult(null);
    setStudentQuery('');
    const nextStuId =
      (initialStudentId && activeStudents.some((s) => s.id === initialStudentId)
        ? initialStudentId
        : activeStudents[0]?.id) ?? '';
    setStudentId(nextStuId);
    const stuObj = activeStudents.find((s) => s.id === nextStuId);
    if (stuObj?.lessonDurationMin) {
      setDurationMin(stuObj.lessonDurationMin);
    }
    setInstructorFilterId(canSwitchInstructor ? '' : targetInstructorId ?? '');
  }, [isOpen, initialStudentId, initialDate, activeStudents, canSwitchInstructor, targetInstructorId]);

  const filteredStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return activeStudents;
    return activeStudents.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        (s.shortCode ?? '').toLowerCase().includes(q) ||
        (s.phone ?? '').toLowerCase().includes(q),
    );
  }, [activeStudents, studentQuery]);

  const selectedStudent = activeStudents.find((s) => s.id === studentId) ?? null;

  const toggleWeekday = (wdNum: number) => {
    setSelectedWeekdays((prev) =>
      prev.includes(wdNum)
        ? prev.length > 1
          ? prev.filter((d) => d !== wdNum)
          : prev
        : [...prev, wdNum].sort((a, b) => a - b),
    );
  };

  const applyRangePreset = (days: number) => {
    const base = todayIso();
    setDateFrom(base);
    setDateTo(addDays(base, days));
  };

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!studentId) {
      pushToast('error', 'Bitte zuerst einen Fahrschüler auswählen.');
      return;
    }
    setSearching(true);
    try {
      let pickupLocation: NonNullable<Parameters<typeof findBestSlots>[0]['pickupLocation']> | null =
        null;
      if (pickupMode === 'branch' && pickupBranchId) {
        pickupLocation = { type: 'branch', branchId: pickupBranchId };
      } else if (pickupMode === 'special' && pickupSpecialId) {
        pickupLocation = { type: 'special', specialLocationId: pickupSpecialId };
      } else if (pickupMode === 'saved_location' && pickupSavedLocId) {
        pickupLocation = { type: 'saved_location', savedLocationId: pickupSavedLocId };
      } else if (pickupMode === 'custom' && pickupCustomAddress.trim()) {
        pickupLocation = {
          type: 'custom',
          address: pickupCustomAddress.trim(),
          label: pickupCustomAddress.trim(),
        };
      }

      const res = await findBestSlots({
        studentId,
        dateFrom,
        dateTo,
        weekdays: selectedWeekdays,
        durationMin,
        category,
        instructorId: canSwitchInstructor ? instructorFilterId || null : undefined,
        pickupLocation,
        includeWithoutAvailability,
        maxResults: 8,
      });
      setResult(res);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Terminsuche fehlgeschlagen.',
      );
    } finally {
      setSearching(false);
    }
  };

  const handleBookSlot = async (c: BestSlotCandidateDto) => {
    if (!studentId || bookingSlotKey) return;
    setBookingSlotKey(c.slotKey);
    try {
      await createLesson({
        targetInstructorId: c.instructorId,
        studentId,
        branchId: selectedStudent?.defaultBranchId ?? null,
        vehicleId: c.vehicleId,
        secondaryVehicleId: c.secondaryVehicleId,
        transmission: c.transmission,
        category: c.category,
        date: c.date,
        startTime: c.startTime,
        endTime: c.endTime,
        pickupType: c.pickupType,
        pickupLabel: c.pickupLabel,
        pickupAddress: c.pickupAddress,
        pickupLat: c.pickupLat,
        pickupLng: c.pickupLng,
        dropoffType: c.dropoffType,
        dropoffLabel: c.dropoffLabel,
        dropoffAddress: c.dropoffAddress,
        dropoffLat: c.dropoffLat,
        dropoffLng: c.dropoffLng,
        estimatedDeadheadMin: c.detourMinutes,
        estimatedDeadheadKm: c.detourKm,
        status: 'confirmed',
        isPublished: true,
        source: 'manual',
      });
      pushToast(
        'success',
        `Fahrstunde am ${formatDateDe(c.date)} (${c.startTime}–${c.endTime}) bei ${c.instructorName} gebucht!`,
      );
      onBooked?.(c);
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Slot konnte nicht gebucht werden.',
      );
    } finally {
      setBookingSlotKey(null);
    }
  };

  if (!workspace) return null;

  const schoolInstructors = (workspace.schoolInstructors ?? []).filter((i) => i.isActive);
  const specialLocations = workspace.specialLocations ?? [];
  const savedLocations = selectedStudent?.savedLocations ?? [];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Büro-Telefon-Assistent: Sofort-Terminfinder"
      subtitle="Findet freie, routenoptimale Zeitfenster über alle kompatiblen Fahrzeuge & Fahrlehrer und bucht mit 1 Klick."
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        <form
          onSubmit={(e) => void handleSearch(e)}
          className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/75 p-3.5"
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <PhoneCall className="h-3.5 w-3.5 text-teal-700" />
                <span>Fahrschüler am Telefon *</span>
              </label>
              <div className="relative mb-1.5">
                <Search className="absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Schüler suchen (Name, Kürzel, Telefon)…"
                  className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs"
                />
              </div>
              <select
                value={studentId}
                onChange={(e) => {
                  const id = e.target.value;
                  setStudentId(id);
                  setPickupSavedLocId('');
                  const stu = activeStudents.find((s) => s.id === id);
                  if (stu?.lessonDurationMin) setDurationMin(stu.lessonDurationMin);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
              >
                {filteredStudents.length === 0 ? (
                  <option value="">Kein aktiver Schüler gefunden</option>
                ) : (
                  filteredStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} · Klasse {s.licenseClass}
                      {s.availabilities.length === 0 ? ' (ohne Zeitfenster)' : ''}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Von
                  </label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Bis
                  </label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Heute + 6 Tage', days: 6 },
                  { label: 'Nächste 14 Tage', days: 13 },
                  { label: 'Nächste 21 Tage', days: 20 },
                ].map((p) => (
                  <button
                    key={p.days}
                    type="button"
                    onClick={() => applyRangePreset(p.days)}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Wochentage
              </label>
              <div className="flex flex-wrap gap-1">
                {WEEKDAYS.slice(0, 6).map((wd) => {
                  const num = WEEKDAY_TO_NUM[wd];
                  const active = selectedWeekdays.includes(num);
                  return (
                    <button
                      key={wd}
                      type="button"
                      onClick={() => toggleWeekday(num)}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'border-teal-600 bg-teal-700 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {WEEKDAY_LABELS_SHORT[wd]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Dauer
              </label>
              <div className="flex gap-1.5">
                {([45, 90, 135] as const).map((dur) => (
                  <button
                    key={dur}
                    type="button"
                    onClick={() => setDurationMin(dur)}
                    className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      durationMin === dur
                        ? 'border-teal-600 bg-teal-700 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {dur} Min.
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Ausbildungsart
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PlannableRideCategory)}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              >
                {ALL_RIDE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {RIDE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {canSwitchInstructor && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Fahrlehrer-Filter
                </label>
                <select
                  value={instructorFilterId}
                  onChange={(e) => setInstructorFilterId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <option value="">Alle passenden Fahrlehrer</option>
                  {schoolInstructors.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={canSwitchInstructor ? 'md:col-span-2' : 'md:col-span-3'}>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Abholort für die Suche
              </label>
              <div className="flex flex-wrap gap-2">
                <select
                  value={pickupMode}
                  onChange={(e) => setPickupMode(e.target.value as PickupMode)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <option value="student_default">Standard (Wohnort / Schüler-Zeitfenster)</option>
                  {workspace.branches.length > 0 && <option value="branch">Filiale</option>}
                  {specialLocations.length > 0 && <option value="special">Sonder-Treffpunkt</option>}
                  {savedLocations.length > 0 && (
                    <option value="saved_location">Gespeicherter Schüler-Ort</option>
                  )}
                  <option value="custom">Abweichende Adresse eingeben</option>
                </select>

                {pickupMode === 'branch' && (
                  <select
                    value={pickupBranchId}
                    onChange={(e) => setPickupBranchId(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Filiale wählen…</option>
                    {workspace.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}

                {pickupMode === 'special' && (
                  <select
                    value={pickupSpecialId}
                    onChange={(e) => setPickupSpecialId(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Treffpunkt wählen…</option>
                    {specialLocations.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.label} ({sp.city})
                      </option>
                    ))}
                  </select>
                )}

                {pickupMode === 'saved_location' && (
                  <select
                    value={pickupSavedLocId}
                    onChange={(e) => setPickupSavedLocId(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Ort wählen…</option>
                    {savedLocations.map((sl) => (
                      <option key={sl.id} value={sl.id}>
                        {sl.label} ({sl.city})
                      </option>
                    ))}
                  </select>
                )}

                {pickupMode === 'custom' && (
                  <input
                    type="text"
                    value={pickupCustomAddress}
                    onChange={(e) => setPickupCustomAddress(e.target.value)}
                    placeholder="Straße, PLZ Ort"
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={includeWithoutAvailability}
                onChange={(e) => setIncludeWithoutAvailability(e.target.checked)}
                className="rounded border-slate-300 text-teal-700"
              />
              <span>
                Auch freie Slots außerhalb hinterlegter Schüler-Zeitfenster berücksichtigen (z. B. nach mündlicher Absprache am Telefon)
              </span>
            </label>

            <button
              type="submit"
              disabled={searching || !studentId}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 disabled:opacity-50"
            >
              {searching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span>{searching ? 'Suche beste Termine…' : 'Beste Termine finden'}</span>
            </button>
          </div>
        </form>

        {result && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-semibold text-slate-800">
                {result.candidates.length > 0
                  ? `${result.candidates.length} Top-Terminvorschläge für ${result.studentName}:`
                  : `Keine passenden freien Termine für ${result.studentName} gefunden`}
              </div>
              <div className="text-[11px] text-slate-500">
                Geprüft: {result.excludedSummary.daysChecked} Tage ·{' '}
                {result.excludedSummary.instructorsChecked} Fahrlehrer
              </div>
            </div>

            {result.candidates.length === 0 ? (
              <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  <span>Filterhinweise aus der Slot-Prüfung</span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {result.excludedSummary.noAvailabilityCount > 0 && (
                    <span className="rounded-full bg-white px-2.5 py-0.5 ring-1 ring-amber-200">
                      Außerhalb Schüler-Zeitfenster: {result.excludedSummary.noAvailabilityCount}
                    </span>
                  )}
                  {result.excludedSummary.timeBlockConflicts > 0 && (
                    <span className="rounded-full bg-white px-2.5 py-0.5 ring-1 ring-amber-200">
                      Zeitblock-/Theorie-/Abwesenheitskonflikte: {result.excludedSummary.timeBlockConflicts}
                    </span>
                  )}
                  {result.excludedSummary.vehicleUnavailableCount > 0 && (
                    <span className="rounded-full bg-white px-2.5 py-0.5 ring-1 ring-amber-200">
                      Fahrzeug nicht verfügbar: {result.excludedSummary.vehicleUnavailableCount}
                    </span>
                  )}
                  {result.excludedSummary.pairedVehicleConflicts > 0 && (
                    <span className="rounded-full bg-white px-2.5 py-0.5 ring-1 ring-amber-200">
                      Begleit-/Zugfahrzeug belegt: {result.excludedSummary.pairedVehicleConflicts}
                    </span>
                  )}
                  {result.excludedSummary.darknessConflicts > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 ring-1 ring-amber-200">
                      <Moon className="h-3 w-3" />
                      Noch nicht dunkel genug: {result.excludedSummary.darknessConflicts}
                    </span>
                  )}
                  {result.excludedSummary.fahrlgLimitConflicts > 0 && (
                    <span className="rounded-full bg-white px-2.5 py-0.5 ring-1 ring-amber-200">
                      § 28 FahrlG 495-Min.-Limit: {result.excludedSummary.fahrlgLimitConflicts}
                    </span>
                  )}
                </div>
                {!includeWithoutAvailability && result.excludedSummary.noAvailabilityCount > 0 && (
                  <p className="text-[11px]">
                    Tipp: Aktiviere oben „Auch freie Slots außerhalb hinterlegter Schüler-Zeitfenster berücksichtigen“, wenn der Schüler am Telefon neue Zeiten anbietet.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {result.candidates.map((c, idx) => (
                  <div
                    key={c.slotKey}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border p-3.5 transition-colors sm:flex-row sm:items-center ${
                      idx === 0
                        ? 'border-teal-300 bg-teal-50/45'
                        : 'border-slate-200 bg-white hover:border-teal-200'
                    }`}
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {idx === 0 && (
                          <span className="rounded-full bg-teal-700 px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                            Top-Empfehlung
                          </span>
                        )}
                        <span className="rounded-lg bg-slate-900 px-2.5 py-0.5 font-mono text-xs font-bold text-white">
                          {c.weekdayLabel.slice(0, 2)} {formatDateDe(c.date)} · {c.startTime}–
                          {c.endTime}
                        </span>
                        <span className="text-xs font-semibold text-slate-700">
                          ({c.durationMin} Min.)
                        </span>
                        <CategoryBadge category={c.category} compact showRegular />
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                            c.detourMinutes <= 5
                              ? 'bg-emerald-100 text-emerald-900'
                              : c.detourMinutes <= 12
                                ? 'bg-sky-100 text-sky-900'
                                : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          <Route className="mr-0.5 inline h-3 w-3" />+{c.detourMinutes} Min. Umweg (
                          {c.detourKm} km)
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                          <UserCheck className="h-3.5 w-3.5 text-teal-700" />
                          {c.instructorName}
                        </span>
                        <VehicleBadge
                          code={c.vehicleCode}
                          secondaryCode={c.secondaryVehicleCode}
                          transmission={c.transmission}
                          compact
                        />
                        {c.secondaryVehicleCode && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-indigo-800">
                            <Link2 className="h-3 w-3" />+ {c.secondaryVehicleCode}
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            c.availabilityMatch === 'exact_slot'
                              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {c.availabilityMatch === 'exact_slot'
                            ? 'Im Schüler-Zeitfenster'
                            : 'Freier Slot außerhalb'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-slate-400" />
                          Abholung: <strong>{c.pickupLabel || 'Wohnort'}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock3 className="h-3 w-3 text-slate-400" />
                          FahrlG Rest: <strong>{c.fahrlgRemainingMinutesAfter} Min.</strong>
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">{c.reason}</p>
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(bookingSlotKey)}
                      onClick={() => void handleBookSlot(c)}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 disabled:opacity-50"
                    >
                      {bookingSlotKey === c.slotKey ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CalendarPlus className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {bookingSlotKey === c.slotKey ? 'Buche…' : 'Diesen Slot jetzt buchen'}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
