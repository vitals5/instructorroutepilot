import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock3,
  Loader2,
  Lock,
  RotateCcw,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { formatDateDe } from '../../domain/dateUtils';
import { formatSignatureStatusLabel } from '../../domain/trainingProofExport';
import { RIDE_CATEGORY_LABELS } from '../../domain/trainingRules';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { PlannedRideDto } from '../../types/api';
import { Modal } from '../common/Modal';
import { SignaturePadCanvas } from '../common/SignaturePadCanvas';
import { CategoryBadge, VehicleBadge } from '../common/VehicleBadge';
import { LessonTopicPicker } from './LessonTopicPicker';

interface LessonSignatureModalProps {
  isOpen: boolean;
  lesson: PlannedRideDto | null;
  onClose: () => void;
}

export const LessonSignatureModal: React.FC<LessonSignatureModalProps> = ({
  isOpen,
  lesson,
  onClose,
}) => {
  const {
    workspace,
    signLessonInCar,
    resetLessonSignature,
    createTopicTemplate,
    pendingOfflineSignatures,
  } = useInstructor();
  const { pushToast } = useToast();

  const [lessonTopic, setLessonTopic] = useState('');
  const [signatureData, setSignatureData] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetReason, setResetReason] = useState('');
  const [resetting, setResetting] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  useEffect(() => {
    if (!isOpen || !lesson) return;
    setLessonTopic(lesson.lessonTopic ?? '');
    setSignatureData(null);
    setResetOpen(false);
    setResetReason('');
    setIsOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  }, [isOpen, lesson]);

  useEffect(() => {
    const syncOnline = () => setIsOffline(!navigator.onLine);
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  if (!lesson || !workspace) return null;

  const student = workspace.students.find((s) => s.id === lesson.studentId);
  const unitMinutes =
    student?.lessonDurationMin || workspace.workRules.defaultLessonDurationMin || 45;
  const unitsCount =
    lesson.unitsCount ?? Math.max(1, Math.round(lesson.durationMin / unitMinutes));
  const isSigned =
    lesson.signatureStatus === 'signed_in_car' ||
    lesson.signatureStatus === 'confirmed_via_portal';
  const offlineQueuedItem = pendingOfflineSignatures.find((x) => x.rideId === lesson.id);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signatureData) {
      pushToast('warning', 'Bitte den Fahrschüler im Feld unterschreiben lassen.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await signLessonInCar(lesson.id, {
        signatureData,
        lessonTopic: lessonTopic.trim() || null,
        studentId: lesson.studentId,
        instructorId: lesson.instructorId,
      });
      if (res.queuedOffline) {
        pushToast(
          'info',
          'Funkloch erkannt: Unterschrift lokal gespeichert und wird bei Empfang automatisch synchronisiert.',
        );
      } else {
        pushToast('success', 'Fahrstunde abgeschlossen und digital vom Schüler quittiert.');
      }
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Unterschrift konnte nicht gespeichert werden.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetReason.trim().length < 3) {
      pushToast('warning', 'Bitte einen kurzen Korrekturgrund (mind. 3 Zeichen) eingeben.');
      return;
    }
    setResetting(true);
    try {
      await resetLessonSignature(lesson.id, resetReason.trim());
      pushToast(
        'info',
        'Unterschrift wurde mit Audit-Eintrag zurückgesetzt. Die Fahrt ist wieder bearbeitbar.',
      );
      setResetOpen(false);
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Unterschrift konnte nicht zurückgesetzt werden.',
      );
    } finally {
      setResetting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title="Fahrstunde quittieren & unterschreiben"
      subtitle={`Bestätigung für ${student?.fullName ?? 'Fahrschüler'}`}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        {/* Kompakte Eckdaten-Karte */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-slate-900">
                {student?.fullName ?? 'Fahrschüler'}
              </div>
              <div className="text-xs text-slate-600">
                {formatDateDe(lesson.date)} · {lesson.startTime}–{lesson.endTime} Uhr
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white">
                {unitsCount} × {unitMinutes} Min. ({lesson.durationMin} Min.)
              </span>
              {student && (
                <span className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700">
                  Kl. {student.licenseClass}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <CategoryBadge category={lesson.category ?? 'regular'} />
              <span className="text-xs text-slate-600">
                {RIDE_CATEGORY_LABELS[lesson.category ?? 'regular']}
              </span>
            </div>
            <VehicleBadge
              code={lesson.vehicleCode}
              vehicleType={lesson.vehicleType}
              secondaryCode={lesson.secondaryVehicleCode}
              secondaryVehicleType={lesson.secondaryVehicleType}
              transmission={lesson.transmission}
            />
          </div>

          {student?.licenseClass === 'B197' && lesson.transmission === 'manual' && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11.5px] font-medium text-indigo-900">
              Wichtiger B197-Nachweis: Diese Einheit wird als{' '}
              <strong>Schaltwagen-Ausbildungsstunde</strong> dokumentiert.
            </div>
          )}
        </div>

        {(isOffline || offlineQueuedItem) && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              {offlineQueuedItem ? (
                <>
                  <strong>Offline gepuffert:</strong> Diese Unterschrift wurde am{' '}
                  {new Date(offlineQueuedItem.signedAt).toLocaleString('de-DE', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}{' '}
                  erfasst und wartet auf automatische Übertragung bei Empfang.
                </>
              ) : (
                <>
                  <strong>Funkloch / Offline-Modus:</strong> Sie können die Stunde trotzdem jetzt
                  unterschreiben lassen. Die Signatur wird sicher zwischengespeichert und
                  automatisch synchronisiert.
                </>
              )}
            </div>
          </div>
        )}

        {isSigned ? (
          <div className="space-y-3">
            <div className="rounded-2xl border border-emerald-300 bg-emerald-50/80 p-4 text-xs text-emerald-950 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                <span>{formatSignatureStatusLabel(lesson.signatureStatus)}</span>
              </div>
              {lesson.signedAt && (
                <div className="flex items-center gap-1.5 text-emerald-800">
                  <Clock3 className="h-3.5 w-3.5" />
                  <span>
                    Zeitstempel:{' '}
                    {new Date(lesson.signedAt).toLocaleString('de-DE', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                </div>
              )}
              <div className="flex items-start gap-1.5 pt-1 text-emerald-900">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Änderungsschutz aktiv: Datum, Dauer, Kategorie, Getriebe und Thema (
                  <strong>{lesson.lessonTopic || '—'}</strong>) sind revisionssicher gesperrt.
                </span>
              </div>
            </div>

            {!resetOpen ? (
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setResetOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Unterschrift für Korrektur zurücksetzen…</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Schließen
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleReset(e)}
                className="space-y-3 rounded-xl border border-amber-300 bg-amber-50/60 p-3.5"
              >
                <div className="flex items-start gap-2 text-xs text-amber-950">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    Das Zurücksetzen entfernt die gespeicherte Schüler-Unterschrift und wird mit
                    Grund im Audit-Log protokolliert. Danach muss die Stunde neu bestätigt werden.
                  </span>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-800">
                    Korrekturgrund *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={300}
                    value={resetReason}
                    onChange={(e) => setResetReason(e.target.value)}
                    placeholder="z. B. Falscher Schüler gewählt / Fahrzeug-Nachtrag erforderlich"
                    className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={() => setResetOpen(false)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    disabled={resetting}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                  >
                    {resetting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Unterschrift zurücksetzen</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void handleConfirm(e)} className="space-y-4">
            <LessonTopicPicker
              compact
              value={lessonTopic}
              onChange={setLessonTopic}
              category={lesson.category ?? 'regular'}
              licenseClass={student?.licenseClass}
              customTemplates={workspace.topicTemplates ?? []}
              canSaveAsTemplate={true}
              onSaveAsTemplate={async (title, cat) => {
                await createTopicTemplate({ category: cat, title });
                pushToast('success', 'Themen-Vorlage gespeichert.');
              }}
              showGdprHint={false}
            />

            <SignaturePadCanvas
              value={signatureData}
              onChange={setSignatureData}
              disabled={submitting}
            />

            <p className="text-[11px] leading-snug text-slate-500">
              Mit der Unterschrift bestätigt der Fahrschüler Datum, Dauer ({lesson.durationMin}{' '}
              Min.), Kategorie und Thema dieser Ausbildungsfahrt. Nach dem Speichern sind diese
              Angaben gegen versehentliches Überschreiben gesperrt.
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                type="submit"
                disabled={submitting || !signatureData}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>Bestätigen &amp; speichern</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};
