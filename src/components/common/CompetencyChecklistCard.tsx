import React from 'react';
import { Award, CheckCircle2, ClipboardCheck, Sparkles } from 'lucide-react';
import {
  COMPETENCY_STATUS_META,
  DEFAULT_COMPETENCY_AREAS,
  evaluateStudentCompetencySummary,
} from '../../domain/competencies';
import { useI18n } from '../../store/I18nContext';
import type {
  CompetencyAreaConfigDto,
  CompetencyStatus,
  StudentCompetencyCheckDto,
  StudentDto,
  StudentPortalProfile,
} from '../../types/api';

interface CompetencyChecklistCardProps {
  student: StudentDto | StudentPortalProfile;
  areas?: CompetencyAreaConfigDto[];
  checksOverride?: StudentCompetencyCheckDto[];
  editable?: boolean;
  compact?: boolean;
  saving?: boolean;
  onChangeStatus?: (competencyKey: string, status: CompetencyStatus) => void;
  onApproveExamReadiness?: () => void;
}

export const CompetencyChecklistCard: React.FC<CompetencyChecklistCardProps> = ({
  student,
  areas,
  checksOverride,
  editable = false,
  compact = false,
  saving = false,
  onChangeStatus,
  onApproveExamReadiness,
}) => {
  const { tr } = useI18n();
  const effectiveAreas =
    areas && areas.length > 0 ? areas : [...DEFAULT_COMPETENCY_AREAS];
  const effectiveChecks = checksOverride ?? student.competencyChecks ?? [];
  const statusMap = new Map<string, CompetencyStatus>();
  for (const c of effectiveChecks) {
    statusMap.set(c.competencyKey, c.status);
  }

  const summary = evaluateStudentCompetencySummary(
    student,
    effectiveAreas,
    effectiveChecks,
  );
  const pct =
    summary.totalCount > 0
      ? Math.round((summary.greenCount / summary.totalCount) * 100)
      : 0;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
          <ClipboardCheck className="h-4 w-4 text-teal-700" />
          <span>{tr('Prüfungsreife-Checkliste (Kompetenz-Ampel)')}</span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            summary.allCompetenciesGreen
              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
              : 'bg-slate-100 text-slate-700'
          }`}
        >
          {tr('Kompetenz-Check:')}{' '}{summary.greenCount} von {summary.totalCount} {tr('Bereichen auf Grün')}</span>
      </div>

      {/* Gesamt-Fortschrittsbalken */}
      <div className="space-y-1">
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full transition-all duration-300 ${
              summary.allCompetenciesGreen ? 'bg-emerald-500' : 'bg-teal-600'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        {!editable && !summary.allCompetenciesGreen && (
          <p className="text-[11px] text-slate-500">
            {tr('Offene Schwerpunkte bis zur Prüfungsreife:')}{' '}
            <strong>
              {effectiveAreas
                .filter((a) => (statusMap.get(a.key) ?? 'red') !== 'green')
                .map((a) => tr(a.label))
                .slice(0, 3)
                .join(' · ')}
            </strong>
          </p>
        )}
      </div>

      {summary.suggestExamReadinessApproval && editable && onApproveExamReadiness && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-950">
          <div className="flex items-start gap-2">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <div>
              <strong>{tr('Alle Voraussetzungen erfüllt!')}</strong> {tr('Pflicht-Sonderfahrten')}{' '}{student.licenseClass === 'B197' ? tr(', B197-Schaltanteil') : ''} {tr('und alle')}{' '}
              {summary.totalCount} {tr('Kompetenzbereiche stehen auf Grün.')}</div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onApproveExamReadiness}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <Award className="h-3.5 w-3.5" />
            <span>{tr('Schüler jetzt als prüfungsreif freigeben')}</span>
          </button>
        </div>
      )}

      {Boolean(student.examReadinessApproved) && (
        <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
          <span>{tr('Prüfungsreife freigegeben')}</span>
        </div>
      )}

      <div className={`grid gap-2 ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
        {effectiveAreas.map((area, idx) => {
          const currentStatus: CompetencyStatus = statusMap.get(area.key) ?? 'red';
          const meta = COMPETENCY_STATUS_META[currentStatus];
          return (
            <div
              key={area.key}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/75 px-3 py-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${meta.dotClass}`} />
                  <span className="truncate">
                    {idx + 1}. {tr(area.label)}
                  </span>
                </div>
                {area.description && !compact && (
                  <p className="mt-0.5 pl-4 text-[11px] text-slate-500">{tr(area.description)}</p>
                )}
              </div>

              {editable && onChangeStatus ? (
                <div className="flex items-center gap-1">
                  {(['red', 'yellow', 'green'] as CompetencyStatus[]).map((st) => {
                    const stMeta = COMPETENCY_STATUS_META[st];
                    const active = currentStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={saving}
                        title={tr(stMeta.label)}
                        onClick={() => onChangeStatus(area.key, st)}
                        className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                          active
                            ? stMeta.activeButtonClass
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        } disabled:opacity-50`}
                      >
                        {tr(stMeta.shortLabel)}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span
                  className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                >
                  {tr(meta.label)}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
