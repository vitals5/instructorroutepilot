import React from 'react';
import {
  CarFront,
  CheckCircle2,
  ClipboardList,
  Download,
  MapPin,
  Printer,
  XCircle,
} from 'lucide-react';
import { formatDateDe } from '../../domain/dateUtils';
import {
  downloadExamSessionRunSheetHtml,
  openExamSessionRunSheetPrintView,
} from '../../domain/examSessions';
import { useToast } from '../../store/ToastContext';
import type { ExamSessionDto } from '../../types/api';
import { Modal } from '../common/Modal';
import { useI18n } from '../../store/I18nContext';

interface ExamRunSheetModalProps {
  isOpen: boolean;
  session: ExamSessionDto | null;
  schoolName: string;
  onClose: () => void;
}

export const ExamRunSheetModal: React.FC<ExamRunSheetModalProps> = ({
  isOpen,
  session,
  schoolName,
  onClose,
}) => {
  const { tr } = useI18n();
  const { pushToast } = useToast();

  if (!isOpen || !session) return null;

  const sortedSlots = session.slots
    .slice()
    .sort((a, b) => a.examStartTime.localeCompare(b.examStartTime));

  const vehicleText = session.secondaryVehicleCode
    ? `${session.vehicleCode} (${session.vehicleLabel}) + ${session.secondaryVehicleCode}`
    : `${session.vehicleCode} (${session.vehicleLabel})`;

  const handlePrint = () => {
    const ok = openExamSessionRunSheetPrintView(session, schoolName);
    if (!ok) {
      pushToast(
        'warning',
        'Direktdruck wird von diesem Browser nicht unterstützt. Bitte „HTML speichern“ nutzen.',
      );
    }
  };

  const handleDownload = () => {
    const ok = downloadExamSessionRunSheetHtml(session, schoolName);
    if (ok) {
      pushToast('success', 'Prüfungstag-Laufzettel als HTML heruntergeladen.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={tr('Prüfungstag-Laufzettel · {{v0}}', { v0: formatDateDe(session.examDate) })}
      subtitle={tr('{{v0}} · {{v1}} Prüfling(e)', { v0: session.examLocationLabel, v1: sortedSlots.length })}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-2">
          <div>
            <div className="text-[10.5px] font-bold uppercase text-slate-500">{tr('Prüfungsort')}</div>
            <div className="mt-0.5 flex items-start gap-1 font-bold text-slate-900">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
              <div>
                <div>{session.examLocationLabel}</div>
                {session.examLocationAddress && (
                  <div className="font-normal text-slate-600">{session.examLocationAddress}</div>
                )}
              </div>
            </div>
          </div>
          <div>
            <div className="text-[10.5px] font-bold uppercase text-slate-500">
              {tr('Fahrzeug & Fahrlehrer')}</div>
            <div className="mt-0.5 flex items-start gap-1 font-bold text-slate-900">
              <CarFront className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
              <div>
                <div>{vehicleText}</div>
                <div className="font-normal text-slate-600">
                  {tr('Fahrlehrer:')}{' '}{session.instructorName || 'Fahrlehrer'}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          {sortedSlots.map((slot, idx) => (
            <div
              key={slot.examRideId}
              className="rounded-2xl border border-slate-200 bg-white p-3.5 text-xs shadow-2xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                    {idx + 1}
                  </span>
                  <span className="text-sm font-bold text-slate-900">{slot.studentName}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                    {tr('Klasse')}{' '}{slot.licenseClass}
                  </span>
                </div>

                {slot.practicalExamStatus === 'passed' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                    <CheckCircle2 className="h-3 w-3" /> {tr('Bestanden')}</span>
                ) : slot.practicalExamStatus === 'failed' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-900">
                    <XCircle className="h-3 w-3" /> {tr('Nicht bestanden')}</span>
                ) : (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200">
                    {tr('Angemeldet')}</span>
                )}
              </div>

              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-xl border border-teal-200 bg-teal-50/60 px-2.5 py-2">
                  <div className="text-[10.5px] font-bold uppercase text-teal-800">
                    {tr('Aufwärmfahrt')}</div>
                  {slot.warmUpStartTime && slot.warmUpEndTime ? (
                    <>
                      <div className="mt-0.5 font-mono font-bold text-teal-950">
                        {slot.warmUpStartTime}–{slot.warmUpEndTime} ({slot.warmUpDurationMin ?? 45}{' '}
                        {tr('Min.)')}</div>
                      <div className="text-[11px] text-teal-900">
                        {tr('Abholung:')}{' '}{slot.warmUpPickupLabel || 'Prüfungszentrum'}
                        {slot.warmUpPickupAddress ? ` (${slot.warmUpPickupAddress})` : ''}
                      </div>
                    </>
                  ) : (
                    <div className="mt-0.5 text-[11px] text-slate-500">{tr('Ohne Aufwärmfahrt')}</div>
                  )}
                </div>

                <div className="rounded-xl border border-rose-200 bg-rose-50/60 px-2.5 py-2">
                  <div className="text-[10.5px] font-bold uppercase text-rose-800">
                    {tr('Praktische Prüfung')}</div>
                  <div className="mt-0.5 font-mono font-bold text-rose-950">
                    {slot.examStartTime}–{slot.examEndTime} ({slot.examDurationMin} {tr('Min.)')}</div>
                  <div className="text-[11px] text-rose-900">
                    {tr('Danach:')}{' '}{slot.postExamDropoffLabel || session.examLocationLabel}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
          <div className="flex items-center gap-1.5 font-bold text-amber-900">
            <ClipboardList className="h-4 w-4" />
            <span>{tr('Checkliste vor Prüfungsbeginn')}</span>
          </div>
          <div className="mt-1 text-[11.5px]">
            {tr('Personalausweis / Reisepass im Original · ggf. Brille/Kontaktlinsen · geeignetes Schuhwerk · Ausbildungs- / B197-Bescheinigung · bei Zweirad Schutzkleidung & Funk.')}</div>
        </div>

        {session.notes && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <strong>{tr('Hinweise:')}</strong> {session.notes}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
          >
            {tr('Schließen')}</button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            <span>{tr('HTML speichern')}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Printer className="h-4 w-4" />
            <span>{tr('A4 drucken / als PDF speichern')}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
