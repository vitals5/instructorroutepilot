import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  History,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Printer,
  X,
} from 'lucide-react';
import {
  COMPETENCY_STATUS_META,
  DEFAULT_COMPETENCY_AREAS,
  evaluateStudentCompetencySummary,
} from '../../domain/competencies';
import {
  formatDateDe,
  todayIso,
  WEEKDAY_LABELS_SHORT,
  NUM_TO_WEEKDAY,
} from '../../domain/dateUtils';
import { isRideActiveStatus, RIDE_CATEGORY_SHORT_LABELS } from '../../domain/trainingRules';
import { useI18n } from '../../store/I18nContext';
import type { DrivingSchoolDto, PlannedRideDto, StudentDto } from '../../types/api';

type DrawerTabId = 'overview' | 'lessons' | 'availability' | 'actions';

interface StudentQuickDrawerProps {
  student: StudentDto | null;
  lessons: PlannedRideDto[];
  school?: DrivingSchoolDto | null;
  onClose: () => void;
  onOpenSlotFinder?: (studentId: string) => void;
  onNewLesson?: (studentId: string) => void;
  onEditStudent: (student: StudentDto) => void;
  onOpenHistory: (student: StudentDto) => void;
  onOpenProof: (student: StudentDto) => void;
}

/**
 * Right-hand slide-over detail panel ("Kurzansicht") showing a student's training
 * milestones, competencies, upcoming rides, availability slots, and 1-click actions.
 */
export const StudentQuickDrawer: React.FC<StudentQuickDrawerProps> = ({
  student,
  lessons,
  school,
  onClose,
  onOpenSlotFinder,
  onNewLesson,
  onEditStudent,
  onOpenHistory,
  onOpenProof,
}) => {
  const { tr } = useI18n();
  const [tab, setTab] = useState<DrawerTabId>('overview');

  useEffect(() => {
    setTab('overview');
  }, [student?.id]);

  useEffect(() => {
    if (!student) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [student, onClose]);

  const studentRides = useMemo(() => {
    if (!student) return [];
    const today = todayIso();
    return lessons
      .filter((r) => r.studentId === student.id && isRideActiveStatus(r.status))
      .slice()
      .sort((a, b) => {
        const aFuture = a.date >= today ? 0 : 1;
        const bFuture = b.date >= today ? 0 : 1;
        if (aFuture !== bFuture) return aFuture - bFuture;
        if (aFuture === 0) {
          return a.date !== b.date
            ? a.date.localeCompare(b.date)
            : a.startTime.localeCompare(b.startTime);
        }
        return a.date !== b.date
          ? b.date.localeCompare(a.date)
          : b.startTime.localeCompare(a.startTime);
      });
  }, [student, lessons]);

  if (!student) return null;

  const today = todayIso();
  const upcomingRides = studentRides.filter((r) => r.date >= today);
  const recentRides = studentRides.filter((r) => r.date < today).slice(0, 6);
  const areas =
    school?.competencyAreas && school.competencyAreas.length > 0
      ? school.competencyAreas
      : DEFAULT_COMPETENCY_AREAS;
  const compSummary = evaluateStudentCompetencySummary(student, areas);
  const activeAvailabilities = (student.availabilities ?? []).filter((a) => !a.isExclusion);

  return (
    <div
      className="no-print fixed inset-0 z-[1120] flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Kurzansicht ${student.fullName}`}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-s border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-bold text-slate-900">
                {student.fullName}
              </h2>
              <span className="rounded-md bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-800 ring-1 ring-teal-200">
                {tr('Klasse')}{' '}{student.licenseClass}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {student.homeStreet ? `${student.homeStreet}, ` : ''}
              {student.homePostalCode} {student.homeCity || 'Keine Adresse'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Schließen')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1 border-b border-slate-100 bg-slate-50/40 px-3 py-2 text-xs font-semibold">
          {(
            [
              { id: 'overview', label: 'Übersicht' },
              { id: 'lessons', label: `Termine (${upcomingRides.length})` },
              { id: 'availability', label: `Zeiten (${activeAvailabilities.length})` },
              { id: 'actions', label: 'Aktionen' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-2 py-1.5 transition-colors ${
                tab === t.id
                  ? 'bg-teal-700 text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'overview' && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                  <div className="text-[11px] font-medium text-slate-500">{tr('Übungsstunden')}</div>
                  <div className="mt-0.5 text-base font-bold text-slate-900">
                    {student.completedRegularUnits} {tr('Einh.')}</div>
                  {(student.estimatedRemainingRegularUnits ?? 0) > 0 && (
                    <div className="text-[11px] text-slate-500">
                      {tr('noch ca.')}{' '}{student.estimatedRemainingRegularUnits} {tr('geschätzt')}</div>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                  <div className="text-[11px] font-medium text-slate-500">{tr('Prüfungsreife')}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs font-bold">
                    {student.examReadinessApproved ? (
                      <span className="text-emerald-700">{tr('✓ Freigegeben')}</span>
                    ) : (
                      <span className="text-slate-700">{tr('In Ausbildung')}</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {tr('Theorie:')}{' '}{student.theoryExamPassed ? tr('✓ Bestanden') : tr('Noch offen')}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                  <span>{tr('Sonderfahrten & Fortschritt')}</span>
                  {student.practicalExamDate && (
                    <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200">
                      {tr('Prüfung:')}{' '}{formatDateDe(student.practicalExamDate)}
                    </span>
                  )}
                </div>
                {[
                  {
                    label: 'Überland',
                    done: student.completedOverlandUnits,
                    target: student.requiredSpecialUnits?.overland ?? 0,
                  },
                  {
                    label: 'Autobahn',
                    done: student.completedHighwayUnits,
                    target: student.requiredSpecialUnits?.highway ?? 0,
                  },
                  {
                    label: 'Nachtfahrt',
                    done: student.completedNightUnits,
                    target: student.requiredSpecialUnits?.night ?? 0,
                  },
                ]
                  .filter((row) => row.target > 0)
                  .map((row) => {
                    const pct = Math.min(100, Math.round((row.done / row.target) * 100));
                    return (
                      <div key={row.label} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-slate-700">{row.label}</span>
                          <span className="font-mono font-semibold text-slate-800">
                            {row.done} / {row.target}
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full ${
                              pct >= 100 ? 'bg-emerald-600' : 'bg-teal-600'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}

                {student.b197Progress?.applicable && (
                  <div className="mt-2 rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-950">
                    <strong>{tr('B197 Schaltwagen:')}</strong> {student.b197Progress.completedManualUnits}/
                    {student.b197Progress.requiredUnits} {tr('Std. · Testfahrt')}{' '}
                    {student.b197Progress.testDriveStatus === 'passed' ? tr('bestanden ✓') : 'offen'}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                  <span>{tr('Kompetenz-Ampel')}</span>
                  <span className="text-[11px] font-semibold text-emerald-700">
                    {compSummary.greenCount} / {areas.length} {tr('Grün')}</span>
                </div>
                <div className="space-y-1.5">
                  {areas.map((area) => {
                    const st =
                      student.competencyChecks?.find((c) => c.competencyKey === area.key)
                        ?.status ?? 'red';
                    const meta = COMPETENCY_STATUS_META[st];
                    return (
                      <div
                        key={area.key}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="truncate text-slate-700">{tr(area.label)}</span>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                          {tr(meta.shortLabel)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {tab === 'lessons' && (
            <div className="space-y-4">
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  {tr('Kommende Termine (')}{upcomingRides.length})
                </h3>
                {upcomingRides.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    {tr('Aktuell keine zukünftigen Fahrstunden eingetragen.')}</p>
                ) : (
                  <div className="space-y-2">
                    {upcomingRides.map((r) => (
                      <div
                        key={r.id}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-slate-900">
                            {formatDateDe(r.date)} · {r.startTime}–{r.endTime}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            {tr(RIDE_CATEGORY_SHORT_LABELS[r.category] ?? r.category)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1 text-slate-600">
                          <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="truncate">{r.pickupLabel || r.pickupAddress}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {recentRides.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                    {tr('Letzte Fahrten')}</h3>
                  <div className="space-y-1.5">
                    {recentRides.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                      >
                        <span className="font-mono text-slate-700">
                          {formatDateDe(r.date)} · {r.startTime}
                        </span>
                        <span className="text-slate-600">
                          {r.lessonTopic || RIDE_CATEGORY_SHORT_LABELS[r.category] || r.category}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'availability' && (
            <div className="space-y-4">
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  {tr('Verfügbare Zeitfenster')}</h3>
                {activeAvailabilities.length === 0 ? (
                  <p className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
                    {tr('Noch keine Zeitfenster eingetragen. Über „Bearbeiten → Zeitfenster“ ergänzen oder den Schüler per E-Mail erinnern.')}</p>
                ) : (
                  <div className="space-y-1.5">
                    {activeAvailabilities.map((slot) => (
                      <div
                        key={slot.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-slate-800">
                          {slot.specificDate
                            ? formatDateDe(slot.specificDate)
                            : slot.dayOfWeek != null && NUM_TO_WEEKDAY[slot.dayOfWeek]
                              ? WEEKDAY_LABELS_SHORT[NUM_TO_WEEKDAY[slot.dayOfWeek]]
                              : `Tag ${slot.dayOfWeek ?? '-'}`}
                        </span>
                        <span className="font-mono text-slate-700">
                          {slot.startTime} – {slot.endTime}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  {tr('Hinterlegte Orte')}</h3>
                <div className="space-y-1.5 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2">
                    <div className="font-semibold text-slate-800">{tr('Wohnort (Standard)')}</div>
                    <div className="text-slate-600">
                      {student.homeStreet}, {student.homePostalCode} {student.homeCity}
                    </div>
                  </div>
                  {(student.savedLocations ?? []).map((loc) => (
                    <div
                      key={loc.id}
                      className="rounded-xl border border-slate-200 px-3 py-2"
                    >
                      <div className="font-semibold text-slate-800">{loc.label}</div>
                      <div className="text-slate-600">
                        {loc.street}, {loc.postalCode} {loc.city}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'actions' && (
            <div className="space-y-2.5">
              {onOpenSlotFinder && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSlotFinder(student.id);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl bg-emerald-600 px-4 py-3 text-start text-sm font-bold text-white shadow-xs hover:bg-emerald-700"
                >
                  <CalendarClock className="h-5 w-5 shrink-0" />
                  <div>
                    <div>{tr('Freien Termin suchen (Terminfinder)')}</div>
                    <div className="text-[11px] font-normal text-emerald-100">
                      {tr('Findet beste Slots passend zu Fahrzeug & Route')}</div>
                  </div>
                </button>
              )}

              {onNewLesson && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNewLesson(student.id);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl bg-teal-700 px-4 py-3 text-start text-sm font-bold text-white shadow-xs hover:bg-teal-800"
                >
                  <Plus className="h-5 w-5 shrink-0" />
                  <div>
                    <div>{tr('Neue Fahrstunde anlegen')}</div>
                    <div className="text-[11px] font-normal text-teal-100">
                      {tr('Termin-Dialog vorausgefüllt mit')}{' '}{student.fullName} {tr('öffnen')}</div>
                  </div>
                </button>
              )}

              {student.phone && (
                <a
                  href={`tel:${student.phone.replace(/[^+\d]/g, '')}`}
                  className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Phone className="h-4 w-4 text-slate-600" />
                  <span>{tr('Anrufen (')}{student.phone})</span>
                </a>
              )}

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditStudent(student);
                }}
                className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Pencil className="h-4 w-4 text-slate-600" />
                <span>{tr('Vollständige Schülerkartei bearbeiten')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenHistory(student);
                }}
                className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <History className="h-4 w-4 text-teal-700" />
                <span>{tr('Ausbildungshistorie anzeigen')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProof(student);
                }}
                className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4 text-indigo-700" />
                <span>{tr('Ausbildungsnachweis (A4 / PDF)')}</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-5 py-3 text-xs">
          {onNewLesson ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNewLesson(student.id);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{tr('Fahrt anlegen')}</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-slate-500">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              {student.desiredLessonsPerWeek} {tr('Std./Woche Ziel')}</span>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              onEditStudent(student);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-100"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>{tr('Kartei öffnen')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
