import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Download,
  FileJson,
  FileSpreadsheet,
  Printer,
  X,
} from 'lucide-react';
import { formatDateDe, formatWeekdayShortDe } from '../../domain/dateUtils';
import {
  exportFilteredLessonsJson,
  exportLessonsToCsv,
  exportLessonsToIcs,
  exportStudentLessonsJson,
  exportStudentLessonsToCsv,
  exportStudentLessonsToIcs,
  exportWorkspaceJson,
  filterLessonsForExport,
  resolveDateRangePreset,
  STATUS_LABELS,
  type DateRangePreset,
  type LessonExportFilter,
} from '../../domain/exporters';
import { RIDE_CATEGORY_LABELS } from '../../domain/trainingRules';
import { exportTextToFile } from '../../services/routing';
import { useToast } from '../../store/ToastContext';
import type {
  InstructorWorkspaceDto,
  LessonStatus,
  RideCategory,
  StudentPortalLesson,
  StudentPortalProfile,
} from '../../types/api';
import { BrandLogo } from './BrandLogo';
import { useI18n } from '../../store/I18nContext';

type Props =
  | {
      mode: 'instructor';
      workspace: InstructorWorkspaceDto;
    }
  | {
      mode: 'student';
      studentLessons: StudentPortalLesson[];
      studentProfile: StudentPortalProfile | null;
    };

interface PrintableLessonRow {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  durationMin: number;
  title: string;
  subtitle: string;
  category: RideCategory;
  lessonTopic: string | null;
  vehicleLabel: string;
  pickup: string;
  dropoff: string;
  status: LessonStatus;
  note: string | null;
}

export const DateRangeExportPanel: React.FC<Props> = (props) => {
  const { tr } = useI18n();
  const { pushToast } = useToast();
  const initialRange = useMemo(() => resolveDateRangePreset('this_week'), []);

  const [preset, setPreset] = useState<DateRangePreset>('this_week');
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [vehicleId, setVehicleId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);

  useEffect(() => {
    if (!printOpen || typeof document === 'undefined') return undefined;
    document.body.classList.add('tour-print-open');
    return () => {
      document.body.classList.remove('tour-print-open');
    };
  }, [printOpen]);

  const applyPreset = (nextPreset: Exclude<DateRangePreset, 'custom'>) => {
    const resolved = resolveDateRangePreset(nextPreset);
    setPreset(nextPreset);
    setStartDate(resolved.startDate);
    setEndDate(resolved.endDate);
  };

  const filter: LessonExportFilter = useMemo(
    () => ({
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      vehicleId: props.mode === 'instructor' ? vehicleId || undefined : undefined,
      branchId: props.mode === 'instructor' ? branchId || undefined : undefined,
      includeCancelled,
    }),
    [branchId, endDate, includeCancelled, props.mode, startDate, vehicleId],
  );

  const printableRows: PrintableLessonRow[] = useMemo(() => {
    if (props.mode === 'instructor') {
      const studentMap = new Map(props.workspace.students.map((s) => [s.id, s]));
      return filterLessonsForExport(props.workspace.lessons, filter).map((l) => {
        const stu = studentMap.get(l.studentId);
        const noteText =
          [l.cancellationReason?.trim(), l.internalNotes?.trim(), l.aiNote?.trim()]
            .filter((v): v is string => Boolean(v))
            .join(' · ') || null;
        return {
          id: l.id,
          date: l.date,
          startTime: l.startTime,
          endTime: l.endTime,
          durationMin: l.durationMin,
          title: stu?.fullName ?? 'Fahrschüler',
          subtitle: stu ? `Klasse ${stu.licenseClass}` : '',
          category: l.category,
          lessonTopic: l.lessonTopic?.trim() || null,
          vehicleLabel: l.secondaryVehicleCode
            ? `${l.vehicleCode} + ${l.secondaryVehicleCode}`
            : l.vehicleCode,
          pickup: l.pickupAddress ? `${l.pickupLabel} (${l.pickupAddress})` : l.pickupLabel,
          dropoff: l.dropoffAddress ? `${l.dropoffLabel} (${l.dropoffAddress})` : l.dropoffLabel,
          status: l.status,
          note: noteText,
        };
      });
    }
    return filterLessonsForExport(props.studentLessons, filter).map((l) => ({
      id: l.id,
      date: l.date,
      startTime: l.startTime,
      endTime: l.endTime,
      durationMin: l.durationMin,
      title: RIDE_CATEGORY_LABELS[l.category] ?? l.category,
      subtitle: props.studentProfile?.instructorName
        ? `Fahrlehrer: ${props.studentProfile.instructorName}`
        : '',
      category: l.category,
      lessonTopic: l.lessonTopic?.trim() || null,
      vehicleLabel: l.secondaryVehicleCode
        ? `${l.vehicleCode} + ${l.secondaryVehicleCode}`
        : `${l.vehicleCode} (${l.vehicleLabel})`,
      pickup: l.pickupAddress ? `${l.pickupLabel} (${l.pickupAddress})` : l.pickupLabel,
      dropoff: l.dropoffAddress ? `${l.dropoffLabel} (${l.dropoffAddress})` : l.dropoffLabel,
      status: l.status,
      note: l.cancellationReason || null,
    }));
  }, [filter, props]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, PrintableLessonRow[]>();
    for (const row of printableRows) {
      const arr = map.get(row.date) ?? [];
      arr.push(row);
      map.set(row.date, arr);
    }
    return Array.from(map.entries());
  }, [printableRows]);

  const fileRangeSlug = `${startDate || 'alle'}_${endDate || 'alle'}`;

  const handleExportIcs = async () => {
    const content =
      props.mode === 'instructor'
        ? exportLessonsToIcs(
            props.workspace.lessons,
            props.workspace.students,
            props.workspace.branches,
            filter,
          )
        : exportStudentLessonsToIcs(
            props.studentLessons,
            props.studentProfile?.fullName ?? 'Fahrschüler',
            filter,
          );
    await exportTextToFile(
      `fahrstunden-${fileRangeSlug}.ics`,
      content,
      'text/calendar;charset=utf-8',
    );
    pushToast('success', tr('.ics-Kalender exportiert ({{v0}} Termine).', { v0: printableRows.length }));
  };

  const handleExportCsv = async () => {
    const content =
      props.mode === 'instructor'
        ? exportLessonsToCsv(
            props.workspace.lessons,
            props.workspace.students,
            props.workspace.branches,
            filter,
          )
        : exportStudentLessonsToCsv(
            props.studentLessons,
            props.studentProfile?.fullName ?? 'Fahrschüler',
            filter,
          );
    await exportTextToFile(
      `fahrstunden-${fileRangeSlug}.csv`,
      content,
      'text/csv;charset=utf-8',
    );
    pushToast('success', tr('Excel-CSV exportiert ({{v0}} Termine).', { v0: printableRows.length }));
  };

  const handleExportJson = async () => {
    const content =
      props.mode === 'instructor'
        ? exportFilteredLessonsJson(props.workspace, filter)
        : exportStudentLessonsJson(props.studentProfile, props.studentLessons, filter);
    await exportTextToFile(
      `fahrstunden-${fileRangeSlug}.json`,
      content,
      'application/json',
    );
    pushToast('success', tr('JSON-Daten exportiert ({{v0}} Termine).', { v0: printableRows.length }));
  };

  const handleExportFullWorkspaceJson = async () => {
    if (props.mode !== 'instructor') return;
    await exportTextToFile(
      `instructorroutepilot-workspace-${startDate || 'gesamt'}.json`,
      exportWorkspaceJson(props.workspace),
      'application/json',
    );
    pushToast('success', 'Vollständiges Workspace-JSON gespeichert.');
  };

  const totalMinutes = printableRows.reduce((sum, r) => sum + r.durationMin, 0);

  return (
    <>
      <section className="no-print rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {tr('Zeitraum-Export & A4-Druckansicht')}</h2>
            <p className="mt-1 text-xs text-slate-500">
              {tr('Exportiere Termine gezielt für einen Tag, eine Woche, einen Monat oder einen freien Zeitraum als Kalenderdatei (`.ics` inkl. Zeitzone Europe/Berlin), Excel-CSV, JSON oder druckfertigen Tourenzettel (A4).')}</p>
          </div>
          <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
            {printableRows.length} {printableRows.length === 1 ? tr('Termin') : tr('Termine')}
          </span>
        </div>

        {/* Presets */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(
            [
              { id: 'today', label: 'Heute' },
              { id: 'this_week', label: 'Aktuelle Woche' },
              { id: 'next_week', label: 'Nächste Woche' },
              { id: 'this_month', label: 'Aktueller Monat' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => applyPreset(item.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                preset === item.id
                  ? 'bg-teal-700 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Date range + optional filters */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">{tr('Von')}</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setPreset('custom');
                setStartDate(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">{tr('Bis')}</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setPreset('custom');
                setEndDate(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          {props.mode === 'instructor' && (
            <>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Fahrzeug-Filter')}</label>
                <select
                  value={vehicleId}
                  onChange={(e) => setVehicleId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="">{tr('Alle Fahrzeuge')}</option>
                  {props.workspace.vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.code} · {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Filial-Filter')}</label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="">{tr('Alle Filialen')}</option>
                  {props.workspace.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>

        <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={includeCancelled}
            onChange={(e) => setIncludeCancelled(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
          />
          <span>{tr('Abgesagte / ausgefallene Termine im Export einschließen')}</span>
        </label>

        {/* Export actions */}
        <div className="mt-4 flex flex-wrap gap-2.5 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => void handleExportIcs()}
            className="inline-flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
          >
            <Calendar className="h-4 w-4" />
            <span>{tr('.ics Kalender')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
            <span>{tr('Excel-CSV')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportJson()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <FileJson className="h-4 w-4 text-slate-600" />
            <span>{tr('JSON (Zeitraum)')}</span>
          </button>
          <button
            type="button"
            onClick={() => setPrintOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Printer className="h-4 w-4" />
            <span>{tr('Druckansicht (A4)')}</span>
          </button>
          {props.mode === 'instructor' && (
            <button
              type="button"
              onClick={() => void handleExportFullWorkspaceJson()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{tr('Komplett-Backup (.json)')}</span>
            </button>
          )}
        </div>
      </section>

      {printOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="tour-print-overlay fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs">
            <div className="tour-print-sheet w-full max-w-5xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
              <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="text-xs font-semibold text-slate-600">
                  {tr('A4-Druckvorschau (Tourenzettel / Fahrstunden-Übersicht)')}</div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <Printer className="h-4 w-4" />
                    <span>{tr('Jetzt drucken / Als PDF speichern')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintOpen(false)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <X className="h-4 w-4" />
                    <span>{tr('Schließen')}</span>
                  </button>
                </div>
              </div>

              <div className="border-b border-slate-300 pb-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <BrandLogo variant="mark" className="h-8 w-8 shrink-0" />
                    <div>
                      <h1 className="text-lg font-bold text-slate-900">
                        {tr('Fahrschulen RoutePilot —')}{' '}
                        {props.mode === 'instructor' ? tr('Tourenzettel') : tr('Fahrstunden-Übersicht')}
                      </h1>
                      <p className="text-xs text-slate-600">
                        {props.mode === 'instructor'
                          ? tr('Fahrlehrer: {{v0}}', { v0: props.workspace.instructorProfile.fullName || '—' })
                          : tr('Fahrschüler: {{v0}} (Klasse {{v1}})', { v0: props.studentProfile?.fullName || '—', v1: props.studentProfile?.licenseClass ?? '' })}
                      </p>
                    </div>
                  </div>
                  <div className="text-right text-xs text-slate-700">
                    <div>
                      <strong>{tr('Zeitraum:')}</strong> {startDate ? formatDateDe(startDate) : tr('Beginn')} –{' '}
                      {endDate ? formatDateDe(endDate) : tr('Ende')}
                    </div>
                    <div>
                      <strong>{tr('Summe:')}</strong> {printableRows.length} {tr('Termine ·')}{' '}{totalMinutes} {tr('Min. (')}{' '}{(totalMinutes / 45).toFixed(1).replace('.', ',')} {tr('AE à 45 Min.)')}</div>
                  </div>
                </div>
              </div>

              {groupedByDate.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  {tr('Keine Termine im gewählten Zeitraum gefunden.')}</p>
              ) : (
                <div className="mt-4 space-y-5">
                  {groupedByDate.map(([dateIso, dayRows]) => {
                    const dayMin = dayRows.reduce((s, r) => s + r.durationMin, 0);
                    return (
                      <div key={dateIso} className="space-y-1.5">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-1 text-xs font-bold text-slate-800">
                          <span>
                            {formatWeekdayShortDe(dateIso)}, {formatDateDe(dateIso)}
                          </span>
                          <span className="font-normal text-slate-600">
                            {dayRows.length} {dayRows.length === 1 ? tr('Fahrt') : tr('Fahrten')} · {dayMin}{' '}
                            {tr('Min.')}</span>
                        </div>
                        <table className="w-full border-collapse text-left text-[11px]">
                          <thead>
                            <tr className="border-b border-slate-200 text-slate-600">
                              <th className="py-1.5 pr-2 font-semibold">{tr('Uhrzeit')}</th>
                              <th className="py-1.5 pr-2 font-semibold">
                                {props.mode === 'instructor' ? tr('Schüler / Art') : tr('Ausbildungsart')}
                              </th>
                              <th className="py-1.5 pr-2 font-semibold">{tr('Fahrzeug')}</th>
                              <th className="py-1.5 pr-2 font-semibold">{tr('Abholung → Ziel')}</th>
                              <th className="py-1.5 font-semibold">{tr('Status / Hinweis')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {dayRows.map((row) => (
                              <tr key={row.id} className="tour-print-row align-top">
                                <td className="py-1.5 pr-2 font-mono whitespace-nowrap font-semibold text-slate-900">
                                  {row.startTime}–{row.endTime}
                                  <div className="font-sans text-[10px] font-normal text-slate-500">
                                    {row.durationMin} {tr('Min.')}</div>
                                </td>
                                <td className="py-1.5 pr-2 text-slate-900">
                                  <div className="font-semibold">{row.title}</div>
                                  <div className="text-[10px] text-slate-600">
                                    {tr(RIDE_CATEGORY_LABELS[row.category] ?? row.category)}
                                    {row.subtitle ? ` · ${row.subtitle}` : ''}
                                  </div>
                                  {row.lessonTopic && (
                                    <div className="text-[10px] font-medium text-teal-800">
                                      {tr('Thema:')}{' '}{row.lessonTopic}
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 pr-2 whitespace-nowrap text-slate-800">
                                  {row.vehicleLabel}
                                </td>
                                <td className="py-1.5 pr-2 text-slate-700">
                                  <div>
                                    <span className="font-semibold">{tr('Ab:')}</span> {row.pickup}
                                  </div>
                                  <div>
                                    <span className="font-semibold">{tr('An:')}</span> {row.dropoff}
                                  </div>
                                </td>
                                <td className="py-1.5 text-slate-700">
                                  <div className="font-semibold">
                                    {tr(STATUS_LABELS[row.status] ?? row.status)}
                                  </div>
                                  {row.note && (
                                    <div className="text-[10px] text-slate-500 italic">
                                      {row.note}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
