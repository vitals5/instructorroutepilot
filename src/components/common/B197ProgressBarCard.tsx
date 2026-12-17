import React from 'react';
import { Award, CheckCircle2, Clock, FileCheck2, Printer, WifiOff } from 'lucide-react';
import type { B197ProgressSummaryDto } from '../../types/api';
import { useI18n } from '../../store/I18nContext';

interface B197ProgressBarCardProps {
  progress: B197ProgressSummaryDto;
  compact?: boolean;
  isOfflineCached?: boolean;
  canIssueOrPrint?: boolean;
  issuing?: boolean;
  onIssueAndPrint?: () => void;
}

export const B197ProgressBarCard: React.FC<B197ProgressBarCardProps> = ({
  progress,
  compact = false,
  isOfflineCached = false,
  canIssueOrPrint = false,
  issuing = false,
  onIssueAndPrint,
}) => {
  const { t, formatDateLocalized, tr } = useI18n();
  if (!progress.applicable) return null;

  const pct = Math.max(
    0,
    Math.min(
      100,
      Math.round((progress.completedManualMinutes / Math.max(1, progress.requiredMinutes)) * 100),
    ),
  );

  const tdPassed = progress.testDriveStatus === 'passed';
  const tdDateLabel = progress.testDrivePassedAt
    ? formatDateLocalized(progress.testDrivePassedAt.slice(0, 10))
    : null;
  const certIssuedLabel = progress.certificateIssuedAt
    ? formatDateLocalized(progress.certificateIssuedAt.slice(0, 10))
    : null;

  return (
    <div
      className={`rounded-2xl border ${
        progress.readyForPracticalExam
          ? 'border-emerald-200 bg-emerald-50/60'
          : 'border-indigo-200 bg-indigo-50/50'
      } ${compact ? 'p-3' : 'p-4'} space-y-2.5`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Award
            className={`h-4 w-4 ${
              progress.readyForPracticalExam ? 'text-emerald-700' : 'text-indigo-700'
            }`}
          />
          <span className="text-xs font-extrabold uppercase tracking-wide text-slate-900">
            {t('progress.b197CardTitle')}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isOfflineCached && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800">
              <WifiOff className="h-3 w-3" />
              {tr('Offline')}</span>
          )}
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              progress.certificateStatus === 'issued'
                ? 'bg-emerald-700 text-white'
                : progress.readyForPracticalExam
                  ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                  : 'bg-amber-100 text-amber-900 border border-amber-300'
            }`}
          >
            {progress.certificateStatus === 'issued'
              ? `${t('progress.b197CertIssued')}${progress.certificateNumber ? ` (${progress.certificateNumber})` : ''}`
              : progress.readyForPracticalExam
                ? t('progress.b197CertReady')
                : t('progress.b197Open')}
          </span>
        </div>
      </div>

      {/* Schaltwagen-Fortschritt */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
          <span className="font-semibold text-slate-700">
            {t('progress.b197ShiftUnits')}: <strong>{progress.completedManualUnits}</strong> /{' '}
            {progress.requiredUnits} {t('common.unitsShort')} (<strong>{progress.completedManualMinutes}</strong> /{' '}
            {progress.requiredMinutes} {t('common.minShort')})
          </span>
          <span className="text-[11px] font-bold text-slate-600">
            {progress.manualRequirementFulfilled
              ? `${pct}%`
              : `${progress.missingManualMinutes} ${t('common.minShort')} (${progress.missingManualUnits} ${t('common.unitsShort')})`}
          </span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/90 border border-slate-200/80">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              progress.manualRequirementFulfilled ? 'bg-emerald-600' : 'bg-indigo-600'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        {progress.signedManualMinutes > 0 && (
          <div className="text-[11px] text-slate-600">
            {tr('Davon digital quittiert:')}{' '}<strong>{progress.signedManualUnits}</strong> {tr('Einheiten (')}{' '}{progress.signedManualMinutes} {tr('Min.)')}</div>
        )}
      </div>

      {/* 15-Min.-Testfahrt & Anlage 7 Status */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div
          className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
            tdPassed
              ? 'border-emerald-200 bg-white/90 text-emerald-950'
              : 'border-slate-200 bg-white/80 text-slate-700'
          }`}
        >
          {tdPassed ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          )}
          <div className="min-w-0">
            <div className="font-bold">{t('progress.b197TestDrive')}</div>
            {tdPassed ? (
              <div className="text-[11px] text-emerald-800">
                {t('progress.b197PassedOn', { date: tdDateLabel ?? '' })}
                {progress.testDriveDurationMin
                  ? ` (${progress.testDriveDurationMin} ${t('common.minShort')})`
                  : ''}
                {progress.testDriveVehicleCode ? ` · ${progress.testDriveVehicleCode}` : ''}
              </div>
            ) : (
              <div className="text-[11px] text-slate-600">{t('progress.b197Open')}</div>
            )}
          </div>
        </div>

        <div
          className={`flex items-start justify-between gap-2 rounded-xl border p-2.5 text-xs ${
            progress.certificateStatus === 'issued'
              ? 'border-emerald-200 bg-white/90 text-emerald-950'
              : 'border-slate-200 bg-white/80 text-slate-700'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            <FileCheck2
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                progress.readyForPracticalExam ? 'text-emerald-600' : 'text-slate-400'
              }`}
            />
            <div className="min-w-0">
              <div className="font-bold">{t('progress.b197Certificate')}</div>
              {progress.certificateStatus === 'issued' ? (
                <div className="text-[11px] text-emerald-800">
                  {t('progress.b197CertIssued')}
                  {certIssuedLabel ? ` (${certIssuedLabel})` : ''}
                  {progress.certificateNumber ? tr('· Nr. {{v0}}', { v0: progress.certificateNumber }) : ''}
                </div>
              ) : progress.readyForPracticalExam ? (
                <div className="text-[11px] text-emerald-800">{t('progress.b197CertReady')}</div>
              ) : (
                <div className="text-[11px] text-slate-600">
                  {t('progress.b197CertMissing', { units: progress.requiredUnits })}
                </div>
              )}
            </div>
          </div>
          {canIssueOrPrint && onIssueAndPrint && (
            <button
              type="button"
              disabled={issuing}
              onClick={onIssueAndPrint}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{progress.certificateStatus === 'issued' ? tr('Anlage 7') : tr('Ausstellen')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
