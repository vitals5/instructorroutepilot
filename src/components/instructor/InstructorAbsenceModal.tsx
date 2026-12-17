import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarX2,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { addDays, formatDateDe, todayIso } from '../../domain/dateUtils';
import { ApiError } from '../../services/apiClient';
import { useAuth } from '../../store/AuthContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  AbsenceAffectedRidePreviewDto,
  AbsenceApplyDecisionItem,
  InstructorAbsencePreviewResponseDto,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { useI18n } from '../../store/I18nContext';

interface InstructorAbsenceModalProps {
  isOpen: boolean;
  initialInstructorId?: string | null;
  initialDate?: string | null;
  onClose: () => void;
}

interface DecisionDraft {
  action: 'reassign' | 'cancel_by_school' | 'keep';
  substituteInstructorId: string;
  vehicleId: string;
  secondaryVehicleId: string;
}

export const InstructorAbsenceModal: React.FC<InstructorAbsenceModalProps> = ({
  isOpen,
  initialInstructorId,
  initialDate,
  onClose,
}) => {
  const { tr } = useI18n();
  const { user } = useAuth();
  const { workspace, canSwitchInstructor, previewInstructorAbsence, applyInstructorAbsence } =
    useInstructor();
  const { pushToast } = useToast();

  const instructors = (workspace?.schoolInstructors ?? []).filter((i) => i.isActive);
  const defaultInstructorId =
    initialInstructorId ||
    workspace?.targetInstructorId ||
    workspace?.instructorProfile.id ||
    user?.id ||
    '';

  const [absentInstructorId, setAbsentInstructorId] = useState(defaultInstructorId);
  const [startDate, setStartDate] = useState(initialDate || todayIso());
  const [endDate, setEndDate] = useState(initialDate || todayIso());
  const [startTime, setStartTime] = useState('06:00');
  const [endTime, setEndTime] = useState('22:00');
  const [studentNote, setStudentNote] = useState('Krankheitsbedingter Ausfall');
  const [blockTitle, setBlockTitle] = useState('Krankheitsbedingter Ausfall');
  const [createAbsenceBlock, setCreateAbsenceBlock] = useState(true);
  const [notifyStudents, setNotifyStudents] = useState(true);
  const [confirmFahrlgOverride, setConfirmFahrlgOverride] = useState(false);

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [applying, setApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<InstructorAbsencePreviewResponseDto | null>(null);
  const [decisions, setDecisions] = useState<Record<string, DecisionDraft>>({});

  useEffect(() => {
    if (!isOpen) return;
    setAbsentInstructorId(
      initialInstructorId ||
        workspace?.targetInstructorId ||
        workspace?.instructorProfile.id ||
        user?.id ||
        '',
    );
    const d = initialDate || todayIso();
    setStartDate(d);
    setEndDate(d);
    setStartTime('06:00');
    setEndTime('22:00');
    setStudentNote('Krankheitsbedingter Ausfall');
    setBlockTitle('Krankheitsbedingter Ausfall');
    setCreateAbsenceBlock(true);
    setNotifyStudents(true);
    setConfirmFahrlgOverride(false);
    setPreview(null);
    setDecisions({});
    setErrorMsg(null);
  }, [
    isOpen,
    initialInstructorId,
    initialDate,
    workspace?.targetInstructorId,
    workspace?.instructorProfile.id,
    user?.id,
  ]);

  const applyRangePreset = (preset: 'today' | 'tomorrow' | 'three_days') => {
    const base = todayIso();
    if (preset === 'today') {
      setStartDate(base);
      setEndDate(base);
      setStartTime('06:00');
      setEndTime('22:00');
    } else if (preset === 'tomorrow') {
      const tom = addDays(base, 1);
      setStartDate(tom);
      setEndDate(tom);
      setStartTime('06:00');
      setEndTime('22:00');
    } else {
      setStartDate(base);
      setEndDate(addDays(base, 2));
      setStartTime('06:00');
      setEndTime('22:00');
    }
    setPreview(null);
  };

  const buildInitialDecisions = (res: InstructorAbsencePreviewResponseDto) => {
    const next: Record<string, DecisionDraft> = {};
    for (const ride of res.affectedRides) {
      if (ride.recommendedSubstituteId) {
        next[ride.rideId] = {
          action: 'reassign',
          substituteInstructorId: ride.recommendedSubstituteId,
          vehicleId: ride.recommendedVehicleId ?? ride.vehicleId ?? '',
          secondaryVehicleId: ride.recommendedSecondaryVehicleId ?? ride.secondaryVehicleId ?? '',
        };
      } else {
        next[ride.rideId] = {
          action: 'cancel_by_school',
          substituteInstructorId: '',
          vehicleId: ride.vehicleId ?? '',
          secondaryVehicleId: ride.secondaryVehicleId ?? '',
        };
      }
    }
    setDecisions(next);
  };

  const handleLoadPreview = async () => {
    if (!absentInstructorId) {
      setErrorMsg('Bitte zuerst den betroffenen Fahrlehrer auswählen.');
      return;
    }
    setLoadingPreview(true);
    setErrorMsg(null);
    try {
      const res = await previewInstructorAbsence(absentInstructorId, {
        startDate,
        endDate,
        startTime,
        endTime,
      });
      setPreview(res);
      buildInitialDecisions(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Vorschau konnte nicht geladen werden.',
      );
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleSelectAllEligible = () => {
    if (!preview) return;
    const next: Record<string, DecisionDraft> = { ...decisions };
    for (const ride of preview.affectedRides) {
      if (ride.recommendedSubstituteId) {
        next[ride.rideId] = {
          action: 'reassign',
          substituteInstructorId: ride.recommendedSubstituteId,
          vehicleId: ride.recommendedVehicleId ?? ride.vehicleId ?? '',
          secondaryVehicleId: ride.recommendedSecondaryVehicleId ?? ride.secondaryVehicleId ?? '',
        };
      }
    }
    setDecisions(next);
  };

  const handleCancelRemainingWithoutSub = () => {
    if (!preview) return;
    const next: Record<string, DecisionDraft> = { ...decisions };
    for (const ride of preview.affectedRides) {
      const cur = next[ride.rideId];
      if (!cur || !cur.substituteInstructorId) {
        next[ride.rideId] = {
          action: 'cancel_by_school',
          substituteInstructorId: '',
          vehicleId: ride.vehicleId ?? '',
          secondaryVehicleId: ride.secondaryVehicleId ?? '',
        };
      }
    }
    setDecisions(next);
  };

  const handleRideDecisionChange = (
    ride: AbsenceAffectedRidePreviewDto,
    action: 'reassign' | 'cancel_by_school' | 'keep',
    overrideSubId?: string,
    overrideVehicleId?: string,
  ) => {
    const prev = decisions[ride.rideId] ?? {
      action,
      substituteInstructorId: ride.recommendedSubstituteId ?? '',
      vehicleId: ride.recommendedVehicleId ?? ride.vehicleId ?? '',
      secondaryVehicleId: ride.recommendedSecondaryVehicleId ?? ride.secondaryVehicleId ?? '',
    };

    if (action !== 'reassign') {
      setDecisions((old) => ({
        ...old,
        [ride.rideId]: { ...prev, action },
      }));
      return;
    }

    const subId = overrideSubId ?? prev.substituteInstructorId ?? ride.recommendedSubstituteId ?? '';
    const cand = ride.candidates.find((c) => c.instructorId === subId);
    const chosenVeh =
      overrideVehicleId !== undefined
        ? cand?.compatibleVehicles.find((v) => v.vehicleId === overrideVehicleId)
        : cand?.compatibleVehicles.find((v) => v.vehicleId === prev.vehicleId) ??
          cand?.compatibleVehicles[0];

    setDecisions((old) => ({
      ...old,
      [ride.rideId]: {
        action: 'reassign',
        substituteInstructorId: subId,
        vehicleId: chosenVeh?.vehicleId ?? cand?.recommendedVehicleId ?? '',
        secondaryVehicleId: chosenVeh?.secondaryVehicleId ?? cand?.recommendedSecondaryVehicleId ?? '',
      },
    }));
  };

  const handleApply = async () => {
    if (!preview) return;
    setApplying(true);
    setErrorMsg(null);
    try {
      const payloadDecisions: AbsenceApplyDecisionItem[] = preview.affectedRides.map((r) => {
        const d = decisions[r.rideId];
        if (!d || d.action === 'keep') {
          return { rideId: r.rideId, action: 'keep' };
        }
        if (d.action === 'cancel_by_school') {
          return { rideId: r.rideId, action: 'cancel_by_school' };
        }
        return {
          rideId: r.rideId,
          action: 'reassign',
          substituteInstructorId: d.substituteInstructorId || null,
          vehicleId: d.vehicleId || null,
          secondaryVehicleId: d.secondaryVehicleId || null,
        };
      });

      const res = await applyInstructorAbsence(absentInstructorId, {
        startDate,
        endDate,
        startTime,
        endTime,
        studentNote: studentNote.trim() || null,
        blockTitle: blockTitle.trim() || 'Krankheitsbedingter Ausfall',
        createAbsenceBlock,
        notifyStudents,
        confirmFahrlgOverride,
        decisions: payloadDecisions,
      });

      pushToast(
        'success',
        `Ausfall verarbeitet: ${res.reassignedCount} übergeben, ${res.cancelledCount} abgesagt, ${res.createdAbsenceBlocksCount} Ausfall-Blocker gesetzt (${res.notificationsQueued} E-Mail(s)).`,
      );
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Vertretungs-Änderungen konnten nicht gespeichert werden.',
        );
      }
    } finally {
      setApplying(false);
    }
  };

  const canSelectAnyInstructor = canSwitchInstructor && user?.role !== 'instructor';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={tr('Fahrlehrer-Ausfall & Vertretung regeln')}
      subtitle={tr('Betroffene Termine prüfen, automatisch auf kompatible Kollegen umverteilen (inkl. Klasse, Getriebe & 495-Min.-FahrlG) oder ausfallbedingt absagen.')}
      maxWidthClass="max-w-4xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-500">
            {preview
              ? tr('{{v0}} betroffene Termine ({{v1}} direkt übergebbar)', { v0: preview.summary.totalAffectedCount, v1: preview.summary.reassignableCount })
              : tr('Zeitraum wählen und Prüfung starten')}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {tr('Schließen')}</button>
            {preview && (
              <button
                type="button"
                disabled={applying}
                onClick={() => void handleApply()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {applying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{tr('Entscheidungen & Ausfall-Blocker anwenden')}</span>
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">{tr('1. Fahrlehrer & Ausfallzeitraum')}</span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyRangePreset('today')}
                className="rounded-full border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-50"
              >
                {tr('Heute ganztägig')}</button>
              <button
                type="button"
                onClick={() => applyRangePreset('tomorrow')}
                className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {tr('Morgen')}</button>
              <button
                type="button"
                onClick={() => applyRangePreset('three_days')}
                className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                {tr('3 Tage')}</button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                {tr('Betroffener Fahrlehrer')}</label>
              <select
                value={absentInstructorId}
                disabled={!canSelectAnyInstructor}
                onChange={(e) => {
                  setAbsentInstructorId(e.target.value);
                  setPreview(null);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs disabled:bg-slate-100"
              >
                {instructors.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">{tr('Von Datum')}</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (e.target.value > endDate) setEndDate(e.target.value);
                  setPreview(null);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">{tr('Bis Datum')}</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setPreview(null);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">{tr('Ab')}</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    setPreview(null);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">{tr('Bis')}</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => {
                    setEndTime(e.target.value);
                    setPreview(null);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                {tr('Optionaler Hinweis an Schüler')}</label>
              <input
                type="text"
                maxLength={200}
                value={studentNote}
                onChange={(e) => setStudentNote(e.target.value)}
                placeholder={tr('z. B. Krankheitsbedingter Ausfall')}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex flex-col justify-end gap-1.5">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={createAbsenceBlock}
                  onChange={(e) => setCreateAbsenceBlock(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>{tr('Ausfall-Blocker („absence_sick“) im KI-Planer automatisch setzen')}</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={notifyStudents}
                  onChange={(e) => setNotifyStudents(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>{tr('Betroffene Fahrschüler automatisch per E-Mail informieren')}</span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={loadingPreview}
              onClick={() => void handleLoadPreview()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {loadingPreview ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Users className="h-3.5 w-3.5" />
              )}
              <span>{tr('Betroffene Termine & Vertretungen prüfen')}</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          </div>
        )}

        {preview && preview.affectedRides.length === 0 && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              {tr('Im gewählten Zeitraum (')}{formatDateDe(preview.startDate)} – {formatDateDe(preview.endDate)}{tr(') liegen keine aktiven Fahrtermine vor. Sie können dennoch den Ausfall-Blocker direkt speichern.')}</span>
          </div>
        )}

        {preview && preview.affectedRides.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                {tr('2. Aktionsliste pro Termin (')}{preview.affectedRides.length} {tr('Termine)')}</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleSelectAllEligible}
                  className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                >
                  {tr('Alle lösbaren automatisch übergeben')}</button>
                <button
                  type="button"
                  onClick={handleCancelRemainingWithoutSub}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                >
                  {tr('Übrige ausfallbedingt absagen')}</button>
              </div>
            </div>

            <div className="space-y-2.5 max-h-[38vh] overflow-y-auto pr-1">
              {preview.affectedRides.map((ride) => {
                const dec = decisions[ride.rideId] ?? {
                  action: 'keep',
                  substituteInstructorId: '',
                  vehicleId: ride.vehicleId ?? '',
                  secondaryVehicleId: ride.secondaryVehicleId ?? '',
                };
                const selectedCand = ride.candidates.find(
                  (c) => c.instructorId === dec.substituteInstructorId,
                );
                const eligibleCount = ride.candidates.filter((c) => c.eligible).length;

                return (
                  <div
                    key={ride.rideId}
                    className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900">
                          {formatDateDe(ride.date)}, {ride.startTime}–{ride.endTime} {tr('Uhr')}</span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-800">
                          {ride.studentName}
                        </span>
                        <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                          {tr('Kl.')}{' '}{ride.licenseClass}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {ride.vehicleCode} · {ride.pickupLabel}
                        </span>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          eligibleCount > 0
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {eligibleCount > 0
                          ? tr('{{v0}} Vertretung(en) frei', { v0: eligibleCount })
                          : tr('Keine freie Vertretung')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={eligibleCount === 0}
                        onClick={() => handleRideDecisionChange(ride, 'reassign')}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                          dec.action === 'reassign'
                            ? 'border-teal-600 bg-teal-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-45'
                        }`}
                      >
                        <UserCheck className="h-3 w-3" />
                        <span>{tr('An Kollege übergeben')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRideDecisionChange(ride, 'cancel_by_school')}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                          dec.action === 'cancel_by_school'
                            ? 'border-rose-600 bg-rose-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <CalendarX2 className="h-3 w-3" />
                        <span>{tr('Ausfallbedingt absagen')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRideDecisionChange(ride, 'keep')}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                          dec.action === 'keep'
                            ? 'border-slate-700 bg-slate-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{tr('Unverändert')}</span>
                      </button>
                    </div>

                    {dec.action === 'reassign' && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                        <div>
                          <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                            {tr('Vertretungsfahrlehrer (inkl. FahrlG-Minuten)')}</label>
                          <select
                            value={dec.substituteInstructorId}
                            onChange={(e) =>
                              handleRideDecisionChange(ride, 'reassign', e.target.value)
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          >
                            {ride.candidates.map((cand) => (
                              <option
                                key={cand.instructorId}
                                value={cand.instructorId}
                                disabled={!cand.eligible}
                              >
                                {cand.eligible ? '✓ ' : '✗ '}
                                {cand.instructorName} ({cand.dailyMinutesBefore}→
                                {cand.dailyMinutesAfter}/{cand.maxDailyPracticalMinutes} {tr('Min.)')}{' '}{!cand.eligible && cand.ineligibleReasons[0]
                                  ? ` — ${cand.ineligibleReasons[0]}`
                                  : ''}
                              </option>
                            ))}
                          </select>
                        </div>

                        {selectedCand && selectedCand.compatibleVehicles.length > 0 && (
                          <div>
                            <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">
                              {tr('Kompatibles Fahrzeug')}</label>
                            <select
                              value={dec.vehicleId}
                              onChange={(e) =>
                                handleRideDecisionChange(
                                  ride,
                                  'reassign',
                                  selectedCand.instructorId,
                                  e.target.value,
                                )
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            >
                              {selectedCand.compatibleVehicles.map((v) => (
                                <option key={v.vehicleId} value={v.vehicleId}>
                                  {v.vehicleCode} · {v.vehicleLabel}
                                  {v.isOriginalRideVehicle
                                    ? tr('(bisheriges Fahrzeug)')
                                    : v.isInstructorDefaultVehicle
                                      ? ' (Stammfahrzeug Kollege)'
                                      : ''}
                                  {v.secondaryVehicleCode ? ` + ${v.secondaryVehicleCode}` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}

                    {dec.action === 'cancel_by_school' && (
                      <div className="rounded-lg border border-rose-100 bg-rose-50/70 px-2.5 py-1.5 text-[11px] text-rose-800 flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {tr('Status wird auf „Fahrschul-Absage (Ausfall)“ gesetzt — Slot wird sofort frei, dem Schüler wird nichts angelastet.')}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {workspace?.school?.fahrlgEnforcementMode === 'warn_only' && (
              <label className="flex items-center gap-2 text-xs text-amber-900">
                <input
                  type="checkbox"
                  checked={confirmFahrlgOverride}
                  onChange={(e) => setConfirmFahrlgOverride(e.target.checked)}
                  className="rounded border-amber-400 text-amber-700"
                />
                <span>{tr('FahrlG-Warnung bei Vertretung ausdrücklich bestätigen (warn_only)')}</span>
              </label>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
