import React, { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, Download, FileCheck2, Loader2, Printer } from 'lucide-react';
import { buildB197Anlage7CertificateHtml, openB197CertificatePrintView } from '../../domain/b197CertificateExport';
import { formatDateDe } from '../../domain/dateUtils';
import {
  downloadComprehensiveTrainingProofHtml,
  openComprehensiveTrainingProofPrintView,
} from '../../domain/trainingProofExport';
import { SUPPORTED_LANGUAGE_META } from '../../i18n/types';
import { apiGetStudentTrainingProof } from '../../services/apiClient';
import { useI18n } from '../../store/I18nContext';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { LicenseClass, StudentTrainingProofDto } from '../../types/api';
import { Modal } from '../common/Modal';

interface TrainingProofPrintModalProps {
  isOpen: boolean;
  student: { id: string; fullName: string; licenseClass: LicenseClass } | null;
  initialStartDate?: string;
  initialEndDate?: string;
  onClose: () => void;
}

export const TrainingProofPrintModal: React.FC<TrainingProofPrintModalProps> = ({
  isOpen,
  student,
  initialStartDate = '',
  initialEndDate = '',
  onClose,
}) => {
  const { pushToast } = useToast();
  const { t, tr } = useI18n();
  const { issueB197Certificate } = useInstructor();
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [onlySpecialRides, setOnlySpecialRides] = useState(false);
  const [includeBilingualAid, setIncludeBilingualAid] = useState(false);
  const [proof, setProof] = useState<StudentTrainingProofDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [issuingB197, setIssuingB197] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStartDate(initialStartDate);
    setEndDate(initialEndDate);
    setOnlySpecialRides(false);
    setIncludeBilingualAid(false);
  }, [isOpen, initialStartDate, initialEndDate]);

  const loadProof = useCallback(async () => {
    if (!isOpen || !student) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiGetStudentTrainingProof(student.id, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        onlySpecialRides,
      });
      setProof(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Ausbildungsnachweis konnte nicht geladen werden.',
      );
      setProof(null);
    } finally {
      setLoading(false);
    }
  }, [isOpen, student, startDate, endDate, onlySpecialRides]);

  useEffect(() => {
    void loadProof();
  }, [loadProof]);

  if (!student) return null;

  const studentPreferredLang =
    proof?.student.preferredLanguage && proof.student.preferredLanguage !== 'de'
      ? proof.student.preferredLanguage
      : null;

  const handlePrint = () => {
    if (!proof) return;
    const ok = openComprehensiveTrainingProofPrintView(proof, {
      bilingualStudentLanguage: includeBilingualAid ? studentPreferredLang : null,
    });
    if (!ok) {
      pushToast(
        'warning',
        'Direktdruck wird von diesem Browser nicht unterstützt. Bitte nutze „HTML speichern“.',
      );
    }
  };

  const handleDownloadHtml = () => {
    if (!proof) return;
    const ok = downloadComprehensiveTrainingProofHtml(proof, {
      bilingualStudentLanguage: includeBilingualAid ? studentPreferredLang : null,
    });
    if (ok) {
      pushToast('success', 'Ausbildungsnachweis als HTML-Datei heruntergeladen.');
    }
  };

  const handleIssueAndPrintB197 = async () => {
    if (!proof || !student) return;
    let proofToPrint = proof;
    if (
      proof.b197ManualProof.readyForPracticalExam &&
      proof.b197ManualProof.certificateStatus === 'ready_to_print'
    ) {
      setIssuingB197(true);
      try {
        const res = await issueB197Certificate(student.id);
        proofToPrint = {
          ...proof,
          b197ManualProof: {
            ...proof.b197ManualProof,
            certificateStatus: 'issued',
            certificateIssuedAt: res.certificateIssuedAt,
            certificateNumber: res.certificateNumber,
          },
        };
        setProof(proofToPrint);
        pushToast('success', tr('B197-Bescheinigung ({{v0}}) ausgestellt.', { v0: res.certificateNumber }));
      } catch (err) {
        pushToast(
          'error',
          err instanceof Error ? err.message : 'B197-Bescheinigung konnte nicht ausgestellt werden.',
        );
        return;
      } finally {
        setIssuingB197(false);
      }
    }
    const ok = openB197CertificatePrintView(proofToPrint);
    if (!ok) {
      buildB197Anlage7CertificateHtml(proofToPrint);
      pushToast('warning', 'Druckansicht wird von diesem Browser nicht unterstützt.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title={tr('Ausbildungsnachweis (A4 / PDF): {{v0}}', { v0: student.fullName })}
      subtitle={tr('Klasse {{v0}} · Unterschriftsreifer Sammel-Nachweis für Prüfungsakte & Verwaltung', { v0: student.licenseClass })}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Zeitraum von')}</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">{tr('Zeitraum bis')}</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
          </div>
          <label className="sm:col-span-2 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={onlySpecialRides}
              onChange={(e) => setOnlySpecialRides(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>{tr('Nur Pflicht-Sonderfahrten anzeigen (Überland, Autobahn, Nacht, Klassen-SF)')}</span>
          </label>
          {studentPreferredLang && (
            <label className="sm:col-span-2 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-teal-900">
              <input
                type="checkbox"
                checked={includeBilingualAid}
                onChange={(e) => setIncludeBilingualAid(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>
                {t('proof.bilingualToggleLabel', {
                  language: SUPPORTED_LANGUAGE_META[studentPreferredLang].nativeLabel,
                })}
              </span>
            </label>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
            <span>{tr('Berechne Sammel-Ausbildungsnachweis…')}</span>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </div>
        ) : proof ? (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                <div className="text-[10.5px] font-semibold uppercase text-slate-500">
                  {tr('Absolviert')}</div>
                <div className="mt-0.5 text-base font-extrabold text-slate-900">
                  {proof.summary.totalUnits} {tr('Einh.')}</div>
                <div className="text-[11px] text-slate-500">
                  {proof.summary.totalRides} {tr('Fahrten (')}{proof.summary.totalMinutes} {tr('Min.)')}</div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
                <div className="text-[10.5px] font-semibold uppercase text-emerald-800">
                  {tr('Digital quittiert')}</div>
                <div className="mt-0.5 text-base font-extrabold text-emerald-900">
                  {proof.summary.signedRidesCount}
                </div>
                <div className="text-[11px] text-emerald-700">{tr('inkl. Unterschrift/Portal')}</div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
                <div className="text-[10.5px] font-semibold uppercase text-amber-800">
                  {tr('Noch offen')}</div>
                <div className="mt-0.5 text-base font-extrabold text-amber-900">
                  {proof.summary.unsignedRidesCount}
                </div>
                <div className="text-[11px] text-amber-700">{tr('ohne Quittung')}</div>
              </div>
            </div>

            {proof.b197ManualProof.applicable && (
              <div
                className={`space-y-2 rounded-xl border p-3 text-xs ${
                  proof.b197ManualProof.readyForPracticalExam
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="h-4 w-4 shrink-0" />
                    <span>
                      <strong>{tr('B197-Schaltwagen-Zähler (§ 17a FeV):')}</strong>{' '}
                      {proof.b197ManualProof.completedManualUnits} /{' '}
                      {proof.b197ManualProof.requiredUnits} {tr('Einheiten (')}{' '}{proof.b197ManualProof.completedManualMinutes ??
                        Math.round(proof.b197ManualProof.completedManualUnits * 45)}{' '}
                      /{' '}
                      {proof.b197ManualProof.requiredMinutes ??
                        proof.b197ManualProof.requiredUnits * 45}{' '}
                      {tr('Min., davon')}{' '}{proof.b197ManualProof.signedManualUnits} {tr('Einh. quittiert)')}</span>
                  </div>
                  {proof.b197ManualProof.readyForPracticalExam && (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-current/15 pt-2 text-[11px]">
                  <span>
                    {tr('15-Min.-Testfahrt:')}{' '}
                    <strong>
                      {proof.b197ManualProof.testDriveStatus === 'passed'
                        ? tr('Bestanden{{v0}}', { v0: proof.b197ManualProof.testDrivePassedAt
                              ? ` am ${formatDateDe(proof.b197ManualProof.testDrivePassedAt.slice(0, 10))}`
                              : '' })
                        : tr('Noch offen')}
                    </strong>
                    {' · '}
                    {tr('Anlage 7 FeV:')}{' '}
                    <strong>
                      {proof.b197ManualProof.certificateStatus === 'issued'
                        ? tr('Ausgestellt{{v0}}', { v0: proof.b197ManualProof.certificateNumber
                              ? ` (${proof.b197ManualProof.certificateNumber})`
                              : '' })
                        : proof.b197ManualProof.readyForPracticalExam
                          ? 'Bereit zum Druck'
                          : 'Offen'}
                    </strong>
                  </span>
                  {proof.b197ManualProof.readyForPracticalExam && (
                    <button
                      type="button"
                      disabled={issuingB197}
                      onClick={() => void handleIssueAndPrintB197()}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {issuingB197 ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Award className="h-3.5 w-3.5" />
                      )}
                      <span>{tr('Anlage 7 FeV ausstellen / drucken')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-[11px] text-slate-600">
              {tr('Sonderfahrten Ist / Soll: ÜL')}{' '}
              <strong>
                {proof.summary.categories.overland.completedUnits}/
                {proof.summary.categories.overland.requiredUnits ?? '—'}
              </strong>{' '}
              {tr('· AB')}{' '}
              <strong>
                {proof.summary.categories.highway.completedUnits}/
                {proof.summary.categories.highway.requiredUnits ?? '—'}
              </strong>{' '}
              {tr('· NF')}{' '}
              <strong>
                {proof.summary.categories.night.completedUnits}/
                {proof.summary.categories.night.requiredUnits ?? '—'}
              </strong>
              {startDate || endDate
                ? tr('· Zeitraum {{v0}} – {{v1}}', { v0: startDate ? formatDateDe(startDate) : 'Beginn', v1: endDate ? formatDateDe(endDate) : 'Heute' })
                : ''}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
          >
            {tr('Schließen')}</button>
          <button
            type="button"
            disabled={loading || !proof}
            onClick={handleDownloadHtml}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>{tr('HTML speichern')}</span>
          </button>
          <button
            type="button"
            disabled={loading || !proof}
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <Printer className="h-4 w-4" />
            <span>{tr('Ausbildungsnachweis drucken / als PDF speichern')}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
