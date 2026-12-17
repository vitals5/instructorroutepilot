import React from 'react';
import { Award, CheckCircle2, Clock3, Compass, FileCheck2 } from 'lucide-react';
import type { StudentDto, StudentPortalProfile, UpdateStudentMilestonesPayload } from '../../types/api';
import { computeStudentTrainingProgress } from '../../domain/trainingProgress';
import { useI18n } from '../../store/I18nContext';

interface TrainingProgressCardProps {
  student: StudentDto | StudentPortalProfile;
  title?: string;
  compact?: boolean;
  editable?: boolean;
  saving?: boolean;
  onUpdate?: (patch: UpdateStudentMilestonesPayload) => void;
}

export const TrainingProgressCard: React.FC<TrainingProgressCardProps> = ({
  student,
  title,
  compact = false,
  editable = false,
  saving = false,
  onUpdate,
}) => {
  const { t, tr } = useI18n();
  const summary = computeStudentTrainingProgress(student);
  const resolvedTitle = title ?? t('progress.title');

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
          <Award className="h-4 w-4 text-teal-700" />
          <span>{resolvedTitle}</span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            summary.examReadinessApproved
              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
              : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
          }`}
        >
          {summary.examReadinessApproved ? tr('Prüfungsreif') : tr('In Vorbereitung')}
        </span>
      </div>

      <div className={`grid gap-2 text-xs ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
        {/* Zeile 1: Theorieprüfung */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2">
          <div className="flex items-center gap-2">
            <FileCheck2
              className={`h-3.5 w-3.5 shrink-0 ${
                summary.theoryPassed ? 'text-emerald-600' : 'text-slate-400'
              }`}
            />
            <div>
              <div className="font-semibold text-slate-800">{tr('Theorieprüfung')}</div>
              <div className="text-[11px] text-slate-600">{summary.theoryRowText}</div>
            </div>
          </div>
          {editable && onUpdate && (
            <div className="flex items-center gap-2">
              {summary.theoryPassed && (
                <input
                  type="date"
                  disabled={saving}
                  value={student.theoryExamPassedDate ?? ''}
                  onChange={(e) =>
                    onUpdate({ theoryExamPassedDate: e.target.value.trim() || null })
                  }
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px]"
                />
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                <input
                  type="checkbox"
                  disabled={saving}
                  checked={summary.theoryPassed}
                  onChange={(e) =>
                    onUpdate({
                      theoryExamPassed: e.target.checked,
                      ...(e.target.checked ? {} : { theoryExamPassedDate: null }),
                    })
                  }
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>{tr('Bestanden')}</span>
              </label>
            </div>
          )}
        </div>

        {/* Zeile 2: Sonderfahrten */}
        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2">
          <div className="flex items-center gap-2">
            <Compass className="h-3.5 w-3.5 shrink-0 text-sky-600" />
            <div>
              <div className="font-semibold text-slate-800">{t('progress.mandatorySpecialDrives')}</div>
              <div className="text-[11px] text-slate-600">{summary.specialRowText}</div>
            </div>
          </div>
          {summary.specialTotalTarget > 0 && (
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                summary.specialTotalDone >= summary.specialTotalTarget
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-sky-50 text-sky-800'
              }`}
            >
              {summary.specialTotalDone}/{summary.specialTotalTarget}
            </span>
          )}
        </div>

        {/* Zeile 3: Grundausbildung / B197 */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2">
          <div className="flex items-center gap-2">
            <CheckCircle2
              className={`h-3.5 w-3.5 shrink-0 ${
                summary.basicTrainingCompleted ? 'text-emerald-600' : 'text-slate-400'
              }`}
            />
            <div>
              <div className="font-semibold text-slate-800">
                {summary.isB197 ? t('progress.b197Manual') : t('progress.regularLessons')}
              </div>
              <div className="text-[11px] text-slate-600">{summary.basicOrB197RowText}</div>
            </div>
          </div>
          {editable && onUpdate && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700">
              <input
                type="checkbox"
                disabled={saving}
                checked={summary.basicTrainingCompleted}
                onChange={(e) => onUpdate({ basicTrainingCompleted: e.target.checked })}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>{tr('Abgeschlossen')}</span>
            </label>
          )}
        </div>

        {/* Zeile 4: Prüfungsreife & geschätzte Rest-Übungsstunden */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2">
          <div className="flex items-center gap-2">
            <Clock3
              className={`h-3.5 w-3.5 shrink-0 ${
                summary.examReadinessApproved ? 'text-emerald-600' : 'text-amber-600'
              }`}
            />
            <div>
              <div className="font-semibold text-slate-800">{tr('Prüfungsreife & Rest-Übungsstunden')}</div>
              <div className="text-[11px] text-slate-600">{summary.readinessRowText}</div>
            </div>
          </div>
          {editable && onUpdate && (
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                <span>{tr('Rest:')}</span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  disabled={saving}
                  value={summary.estimatedRemainingRegularUnits}
                  onChange={(e) =>
                    onUpdate({
                      estimatedRemainingRegularUnits: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-14 rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                <input
                  type="checkbox"
                  disabled={saving}
                  checked={summary.examReadinessApproved}
                  onChange={(e) => onUpdate({ examReadinessApproved: e.target.checked })}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>{tr('Freigegeben')}</span>
              </label>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
