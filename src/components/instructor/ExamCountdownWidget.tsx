import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  GraduationCap,
  Mail,
  Moon,
  Pencil,
} from 'lucide-react';
import { formatDateDe } from '../../domain/dateUtils';
import { formatExamCountdownLabel } from '../../domain/examCountdown';
import { getRequiredSpecialUnits } from '../../domain/trainingRules';
import type { ExamReadinessStatus, StudentDto } from '../../types/api';
import { MiniProgressBar } from '../common/UiChrome';
import { useI18n } from '../../store/I18nContext';

interface ExamCountdownWidgetProps {
  students: StudentDto[];
  compact?: boolean;
  onJumpToDate?: (isoDate: string) => void;
  onEditStudent?: (student: StudentDto) => void;
  onOpenExamSessionWizard?: (prefill?: { date?: string; studentId?: string }) => void;
  onRequestAvailability: (student: StudentDto) => Promise<void> | void;
  requestingStudentId?: string | null;
}

const READINESS_RANK: Record<ExamReadinessStatus, number> = {
  critical_bottleneck: 0,
  tight: 1,
  on_track: 2,
};

export const ExamCountdownWidget: React.FC<ExamCountdownWidgetProps> = ({
  students,
  compact = false,
  onJumpToDate,
  onEditStudent,
  onOpenExamSessionWizard,
  onRequestAvailability,
  requestingStudentId = null,
}) => {
  const { tr } = useI18n();
  const [expanded, setExpanded] = useState(!compact);

  const candidates = useMemo(() => {
    return students
      .filter((s) => {
        if (!s.isActive || s.studentStatus !== 'active') return false;
        const cd = s.examCountdown;
        if (!cd) return false;
        if (cd.examStatus === 'failed') return true;
        if (cd.examStatus !== 'scheduled') return false;
        if (cd.daysUntilExam === null) return false;
        return cd.daysUntilExam <= 42;
      })
      .sort((a, b) => {
        const ca = a.examCountdown!;
        const cb = b.examCountdown!;
        const rankDiff = READINESS_RANK[ca.readinessStatus] - READINESS_RANK[cb.readinessStatus];
        if (rankDiff !== 0) return rankDiff;
        const dayA = ca.daysUntilExam ?? 9999;
        const dayB = cb.daysUntilExam ?? 9999;
        if (dayA !== dayB) return dayA - dayB;
        return a.fullName.localeCompare(b.fullName, 'de');
      });
  }, [students]);

  if (candidates.length === 0) {
    return null;
  }

  const redCount = candidates.filter(
    (s) => s.examCountdown?.readinessStatus === 'critical_bottleneck',
  ).length;
  const yellowCount = candidates.filter(
    (s) => s.examCountdown?.readinessStatus === 'tight',
  ).length;
  const greenCount = candidates.filter(
    (s) => s.examCountdown?.readinessStatus === 'on_track',
  ).length;

  const visibleItems = expanded ? candidates : candidates.slice(0, compact ? 3 : 6);

  return (
    <div className="no-print overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-amber-50/40 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <GraduationCap className="h-4.5 w-4.5 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">
            {tr('Anstehende Prüfungen (nächste 6 Wochen)')}</h3>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
            {candidates.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          {redCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-rose-800">
              <span className="h-2 w-2 rounded-full bg-rose-600" /> {redCount} {tr('Engpass')}</span>
          )}
          {yellowCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-900">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> {yellowCount} {tr('Erhöhter Takt')}</span>
          )}
          {greenCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> {greenCount} {tr('Im Plan')}</span>
          )}
          {onOpenExamSessionWizard && (
            <button
              type="button"
              onClick={() => onOpenExamSessionWizard({ date: candidates[0]?.examCountdown?.examDateIso ?? undefined })}
              className="ml-1 inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-900 hover:bg-indigo-100"
            >
              <GraduationCap className="h-3.5 w-3.5" />
              <span>{tr('Prüfungstag bündeln')}</span>
            </button>
          )}
          {(compact || candidates.length > 6) && (
            <button
              type="button"
              onClick={() => setExpanded((p) => !p)}
              className="ml-1 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              {expanded ? (
                <>
                  <span>{tr('Einklappen')}</span>
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  <span>{tr('Alle (')}{candidates.length})</span>
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <div className="divide-y divide-slate-100">
        {visibleItems.map((stu) => {
          const cd = stu.examCountdown!;
          const req = stu.requiredSpecialUnits ?? getRequiredSpecialUnits(stu.licenseClass);
          const isRed = cd.readinessStatus === 'critical_bottleneck';
          const isYellow = cd.readinessStatus === 'tight';
          const badgeStyle =
            cd.examStatus === 'failed'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : isRed
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : isYellow
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800';
          const dotColor =
            isRed || cd.examStatus === 'failed'
              ? 'bg-rose-600'
              : isYellow
                ? 'bg-amber-500'
                : 'bg-emerald-500';
          const statusLabel =
            cd.examStatus === 'failed'
              ? 'Sperrfrist (14 T.)'
              : isRed
                ? 'Kritischer Engpass'
                : isYellow
                  ? 'Erhöhter Takt'
                  : 'Im Plan';
          const isSending = requestingStudentId === stu.id;

          return (
            <div
              key={stu.id}
              className={`flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                isRed ? 'bg-rose-50/25' : isYellow ? 'bg-amber-50/20' : ''
              }`}
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold ${badgeStyle}`}
                  >
                    <span className={`h-2 w-2 rounded-full ${dotColor}`} />
                    {statusLabel}
                  </span>
                  <span className="text-sm font-bold text-slate-900">{stu.fullName}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                    {tr('Klasse')}{' '}{stu.licenseClass}
                  </span>
                  {cd.examDateIso && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                      <CalendarClock className="h-3 w-3" />
                      {formatExamCountdownLabel(cd.daysUntilExam)} ({formatDateDe(cd.examDateIso)}
                      {cd.examTime ? ` · ${cd.examTime}` : ''})
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                      cd.paceExceedsDesired
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-slate-100 text-slate-800'
                    }`}
                  >
                    <Clock className="h-3 w-3" />
                    {tr('Soll:')}{' '}{cd.requiredUnitsPerWeek.toFixed(1).replace('.', ',')} {tr('Std./Wo. (Rest:')}{' '}
                    {cd.totalRemainingUnits} {tr('Std.)')}</span>
                </div>

                {(req.overland > 0 || req.highway > 0 || req.night > 0) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {req.overland > 0 && (
                      <MiniProgressBar
                        label={tr('ÜL')}
                        current={stu.completedOverlandUnits ?? 0}
                        target={req.overland}
                        tone="emerald"
                      />
                    )}
                    {req.highway > 0 && (
                      <MiniProgressBar
                        label={tr('AB')}
                        current={stu.completedHighwayUnits ?? 0}
                        target={req.highway}
                        tone="sky"
                      />
                    )}
                    {req.night > 0 && (
                      <MiniProgressBar
                        label={tr('Nacht')}
                        current={stu.completedNightUnits ?? 0}
                        target={req.night}
                        tone="indigo"
                      />
                    )}
                  </div>
                )}

                {cd.nightDriveWarning && (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-900">
                    <Moon className="h-3.5 w-3.5 shrink-0" />
                    <span>{cd.nightDriveWarning}</span>
                  </div>
                )}

                {cd.reasons.length > 0 && !isRed && !isYellow && cd.examStatus === 'scheduled' ? (
                  <p className="inline-flex items-center gap-1 text-[11px] text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{cd.reasons[0]}</span>
                  </p>
                ) : (
                  cd.reasons.length > 0 && (
                    <p className="flex items-start gap-1 text-[11px] text-slate-700">
                      <AlertTriangle
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                          isRed ? 'text-rose-600' : 'text-amber-600'
                        }`}
                      />
                      <span>{cd.reasons[0]}</span>
                    </p>
                  )
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {(isRed || isYellow) && cd.examStatus === 'scheduled' && (
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => void onRequestAvailability(stu)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    <span>
                      {isSending
                        ? tr('Sende…')
                        : stu.email?.trim()
                          ? 'Zeitfenster anfragen'
                          : 'Hinweistext kopieren'}
                    </span>
                  </button>
                )}
                {onJumpToDate && cd.examDateIso && (
                  <button
                    type="button"
                    onClick={() => onJumpToDate(cd.examDateIso!)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {tr('Kalender')}</button>
                )}
                {onOpenExamSessionWizard && cd.examStatus === 'scheduled' && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenExamSessionWizard({
                        date: cd.examDateIso ?? undefined,
                        studentId: stu.id,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-900 hover:bg-indigo-100"
                  >
                    <GraduationCap className="h-3.5 w-3.5" />
                    <span>{tr('Prüfungsblock')}</span>
                  </button>
                )}
                {onEditStudent && (
                  <button
                    type="button"
                    onClick={() => onEditStudent(stu)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>{tr('Prüfungsdaten')}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
