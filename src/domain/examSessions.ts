import type {
  ExamSessionDto,
  ExamVehicleWarningDto,
  LicenseClass,
  PlannedRideDto,
  StudentDto,
  VehicleDto,
} from '../types/api';
import { addDays, formatDateDe, minutesToTime, timeToMinutes } from './dateUtils';
import { downloadHtmlDocument, printHtmlDocument } from './printHtmlDocument';
import { isRideActiveStatus } from './trainingRules';

export const WARM_UP_DEFAULT_TOPIC = 'Aufwärmfahrt vor praktischer Prüfung';
export const EXAM_DEFAULT_TOPIC = 'Praktische Prüfung (TÜV/DEKRA)';

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function isMotorcycleClass(licenseClass: LicenseClass): boolean {
  return (
    licenseClass === 'A' ||
    licenseClass === 'A2' ||
    licenseClass === 'A1' ||
    licenseClass === 'AM'
  );
}

/**
 * Default practical exam duration in minutes per license class.
 */
export function getDefaultExamDurationMin(licenseClass: LicenseClass): number {
  switch (licenseClass) {
    case 'A':
    case 'A2':
      return 70;
    case 'AM':
      return 30;
    case 'B':
    case 'B197':
    case 'B78':
    case 'BE':
    case 'A1':
    default:
      return 55;
  }
}

/**
 * Computes completed + scheduled manual non-exam units up to `examDate` from workspace rides.
 */
export function countStudentManualUnitsUpToDate(params: {
  student: Pick<StudentDto, 'id' | 'lessonDurationMin'>;
  schoolLessons: PlannedRideDto[];
  examDate: string;
  defaultLessonDurationMin?: number;
}): number {
  const unitMin = Math.max(
    30,
    params.student.lessonDurationMin || params.defaultLessonDurationMin || 45,
  );
  let total = 0;
  for (const r of params.schoolLessons) {
    if (r.studentId !== params.student.id) continue;
    if (r.category === 'practical_exam') continue;
    if (r.transmission !== 'manual') continue;
    if (!isRideActiveStatus(r.status)) continue;
    if (r.status !== 'completed' && r.date > params.examDate) continue;
    total += Math.max(1, Math.round((r.durationMin || unitMin) / unitMin));
  }
  return total;
}

export interface ExamVehicleComplianceCandidateInput {
  student: Pick<
    StudentDto,
    | 'id'
    | 'fullName'
    | 'licenseClass'
    | 'practicalExamStatus'
    | 'practicalExamFailedAt'
    | 'completedRegularUnits'
  > &
    Partial<Pick<StudentDto, 'theoryExamPassed' | 'examReadinessApproved'>>;
  includeWarmUp: boolean;
  warmUpDurationMin?: number;
  existingManualUnitsCompletedAndPlanned?: number;
}

/**
 * Evaluates non-blocking milestone readiness warnings (theory exam, readiness approval)
 * when scheduling a practical exam.
 */
export function evaluateExamMilestoneWarnings(
  student: Pick<StudentDto, 'id' | 'fullName'> &
    Partial<Pick<StudentDto, 'theoryExamPassed' | 'examReadinessApproved'>>,
): ExamVehicleWarningDto[] {
  const warnings: ExamVehicleWarningDto[] = [];
  if (student.theoryExamPassed === false) {
    warnings.push({
      studentId: student.id,
      studentName: student.fullName,
      code: 'THEORY_EXAM_NOT_PASSED',
      severity: 'warning',
      message: `${student.fullName}: Theorieprüfung ist noch nicht als bestanden vermerkt.`,
    });
  }
  if (student.examReadinessApproved === false) {
    warnings.push({
      studentId: student.id,
      studentName: student.fullName,
      code: 'EXAM_READINESS_NOT_APPROVED',
      severity: 'warning',
      message: `${student.fullName}: Ausbildungsstand / Prüfungsreife noch nicht freigegeben.`,
    });
  }
  return warnings;
}

/**
 * Frontend counterpart to backend compliance validation for immediate inline warnings in the exam wizard.
 */
export function evaluateExamVehicleCompliance(params: {
  candidates: ExamVehicleComplianceCandidateInput[];
  vehicle: Pick<VehicleDto, 'id' | 'code' | 'label' | 'vehicleType' | 'transmission'>;
  secondaryVehicle?: Pick<VehicleDto, 'id' | 'code' | 'label' | 'vehicleType'> | null;
  examDate: string;
  b197RequiredManualUnits?: number;
  defaultLessonDurationMin?: number;
}): ExamVehicleWarningDto[] {
  const warnings: ExamVehicleWarningDto[] = [];
  const requiredB197Units = Math.max(1, params.b197RequiredManualUnits ?? 10);
  const unitMin = Math.max(30, params.defaultLessonDurationMin ?? 45);
  const isVehicleAutomatic =
    params.vehicle.transmission === 'automatic' || params.vehicle.vehicleType === 'car_automatic';
  const isVehicleManual =
    params.vehicle.transmission === 'manual' && params.vehicle.vehicleType !== 'car_automatic';
  const hasTrailer = params.secondaryVehicle?.vehicleType === 'trailer';

  for (const c of params.candidates) {
    const stu = c.student;

    if (stu.licenseClass === 'B' && isVehicleAutomatic) {
      warnings.push({
        studentId: stu.id,
        studentName: stu.fullName,
        code: 'B_ON_AUTOMATIC',
        severity: 'warning',
        message: `${stu.fullName} (Klasse B Schaltwagen) ist auf dem Automatikfahrzeug ${params.vehicle.code} eingetragen — bei Prüfung auf Automatik würde Schlüsselzahl B78 (Automatikbeschränkung) vermerkt.`,
      });
    }

    if (stu.licenseClass === 'B197') {
      const existingUnits = Math.max(0, c.existingManualUnitsCompletedAndPlanned ?? 0);
      const warmUpUnits =
        c.includeWarmUp && isVehicleManual
          ? Math.max(1, Math.round((c.warmUpDurationMin ?? 45) / unitMin))
          : 0;
      const totalManual = existingUnits + warmUpUnits;
      if (totalManual < requiredB197Units) {
        warnings.push({
          studentId: stu.id,
          studentName: stu.fullName,
          code: 'B197_MANUAL_UNITS_INSUFFICIENT',
          severity: 'warning',
          message: `${stu.fullName} (B197): Bisher nur ${totalManual} von ${requiredB197Units} vorgeschriebenen Schaltwagen-Einheiten absolviert bzw. bis zum Prüfungstag eingeplant (§ 17b FahrschAusbO).`,
        });
      }
    }

    if (stu.licenseClass === 'BE' && !hasTrailer) {
      warnings.push({
        studentId: stu.id,
        studentName: stu.fullName,
        code: 'BE_TRAILER_MISSING',
        severity: 'warning',
        message: `${stu.fullName} (Klasse BE): Es ist kein Anhänger als Zweitfahrzeug/Gespann für den Prüfungstag ausgewählt.`,
      });
    }

    if (isMotorcycleClass(stu.licenseClass) && params.vehicle.vehicleType !== 'motorcycle') {
      warnings.push({
        studentId: stu.id,
        studentName: stu.fullName,
        code: 'MOTORCYCLE_MISSING',
        severity: 'warning',
        message: `${stu.fullName} (Klasse ${stu.licenseClass}): Das gewählte Prüfungsfahrzeug ${params.vehicle.code} ist kein Kraftrad/Zweirad.`,
      });
    }

    if (stu.practicalExamStatus === 'failed' && stu.practicalExamFailedAt) {
      const failedIso = String(stu.practicalExamFailedAt).slice(0, 10);
      const earliestRetakeIso = addDays(failedIso, 14);
      if (params.examDate < earliestRetakeIso) {
        warnings.push({
          studentId: stu.id,
          studentName: stu.fullName,
          code: 'RETAKE_COOLDOWN_VIOLATION',
          severity: 'error',
          message: `${stu.fullName}: Gesetzliche 14-Tage-Sperrfrist nach nicht bestandener Prüfung (${formatDateDe(failedIso)}) — Wiederholung frühestens ab ${formatDateDe(earliestRetakeIso)}.`,
        });
      }
    }

    warnings.push(...evaluateExamMilestoneWarnings(stu));
  }

  return warnings;
}

export interface ExamBlockSlotScheduleInput {
  studentId: string;
  studentName?: string;
  examStartTime: string;
  examEndTime: string;
  includeWarmUp: boolean;
  warmUpDurationMin?: number;
  warmUpBufferMin?: number;
  warmUpStartTime?: string;
}

export interface ExamBlockSlotScheduleItem {
  studentId: string;
  examStartTime: string;
  examEndTime: string;
  includeWarmUp: boolean;
  warmUpStartTime: string | null;
  warmUpEndTime: string | null;
  warmUpDurationMin: number;
  warmUpBufferMin: number;
  hasConflict: boolean;
  conflictReason: string | null;
  suggestedWarmUpStartTime: string | null;
  wasRescheduled: boolean;
  rescheduleReason: string | null;
}

export interface ExamBlockScheduleResult {
  hasExamOverlap: boolean;
  hasWarmUpConflict: boolean;
  examOverlapMessages: string[];
  items: ExamBlockSlotScheduleItem[];
}

interface OccupiedInterval {
  start: number;
  end: number;
  label: string;
}

function findBackwardsFreeWarmUpStart(params: {
  latestStartMin: number;
  durationMin: number;
  minGapMin: number;
  occupied: OccupiedInterval[];
}): number | null {
  for (let candStart = params.latestStartMin; candStart >= 0; candStart -= 5) {
    const candEnd = candStart + params.durationMin;
    const collides = params.occupied.some(
      (occ) => candStart < occ.end + params.minGapMin && occ.start < candEnd + params.minGapMin,
    );
    if (!collides) {
      return candStart;
    }
  }
  return null;
}

/**
 * Plans all warm-up rides + exams chronologically without vehicle/instructor collisions.
 */
export function computeExamBlockSchedule(
  slots: ExamBlockSlotScheduleInput[],
): ExamBlockScheduleResult {
  const examIntervals = slots.map((s, idx) => ({
    idx,
    start: timeToMinutes(s.examStartTime),
    end: timeToMinutes(s.examEndTime),
    label: s.studentName?.trim() || `Prüfling ${idx + 1}`,
  }));

  const examOverlapMessages: string[] = [];
  for (let i = 0; i < examIntervals.length; i += 1) {
    for (let j = i + 1; j < examIntervals.length; j += 1) {
      const a = examIntervals[i];
      const b = examIntervals[j];
      if (rangesOverlap(a.start, a.end, b.start, b.end)) {
        examOverlapMessages.push(
          `Prüfungszeiten von ${a.label} (${slots[a.idx].examStartTime}–${slots[a.idx].examEndTime}) und ${b.label} (${slots[b.idx].examStartTime}–${slots[b.idx].examEndTime}) überschneiden sich.`,
        );
      }
    }
  }

  const occupied: OccupiedInterval[] = examIntervals.map((iv, i) => ({
    start: iv.start,
    end: iv.end,
    label: `Prüfung ${iv.label} (${slots[i].examStartTime}–${slots[i].examEndTime})`,
  }));

  const items: ExamBlockSlotScheduleItem[] = new Array(slots.length);
  const chronologicalOrder = slots
    .map((_, idx) => idx)
    .sort((a, b) => timeToMinutes(slots[a].examStartTime) - timeToMinutes(slots[b].examStartTime));

  let hasWarmUpConflict = false;

  for (const idx of chronologicalOrder) {
    const slot = slots[idx];
    const examStart = timeToMinutes(slot.examStartTime);
    const examEnd = timeToMinutes(slot.examEndTime);
    const dur = Math.max(15, Math.round(slot.warmUpDurationMin ?? 45));
    const buffer = Math.max(0, Math.round(slot.warmUpBufferMin ?? 10));
    const minGap = buffer > 0 ? Math.min(buffer, 10) : 5;

    if (!slot.includeWarmUp) {
      items[idx] = {
        studentId: slot.studentId,
        examStartTime: slot.examStartTime,
        examEndTime: slot.examEndTime,
        includeWarmUp: false,
        warmUpStartTime: null,
        warmUpEndTime: null,
        warmUpDurationMin: dur,
        warmUpBufferMin: buffer,
        hasConflict: false,
        conflictReason: null,
        suggestedWarmUpStartTime: null,
        wasRescheduled: false,
        rescheduleReason: null,
      };
      continue;
    }

    const preferredStart = Math.max(0, examStart - buffer - dur);
    const preferredEnd = preferredStart + dur;

    if (slot.warmUpStartTime?.trim()) {
      const explicitStart = timeToMinutes(slot.warmUpStartTime.trim());
      const explicitEnd = explicitStart + dur;
      const collision = occupied.find((occ) =>
        rangesOverlap(explicitStart, explicitEnd, occ.start, occ.end),
      );

      if (!collision && explicitEnd <= examEnd) {
        occupied.push({
          start: explicitStart,
          end: explicitEnd,
          label: `Aufwärmfahrt ${slot.studentName?.trim() || `Prüfling ${idx + 1}`}`,
        });
        items[idx] = {
          studentId: slot.studentId,
          examStartTime: slot.examStartTime,
          examEndTime: slot.examEndTime,
          includeWarmUp: true,
          warmUpStartTime: minutesToTime(explicitStart),
          warmUpEndTime: minutesToTime(explicitEnd),
          warmUpDurationMin: dur,
          warmUpBufferMin: buffer,
          hasConflict: false,
          conflictReason: null,
          suggestedWarmUpStartTime: null,
          wasRescheduled: explicitStart !== preferredStart,
          rescheduleReason: null,
        };
      } else {
        hasWarmUpConflict = true;
        const suggestedStart = findBackwardsFreeWarmUpStart({
          latestStartMin: preferredStart,
          durationMin: dur,
          minGapMin: minGap,
          occupied,
        });
        items[idx] = {
          studentId: slot.studentId,
          examStartTime: slot.examStartTime,
          examEndTime: slot.examEndTime,
          includeWarmUp: true,
          warmUpStartTime: minutesToTime(explicitStart),
          warmUpEndTime: minutesToTime(explicitEnd),
          warmUpDurationMin: dur,
          warmUpBufferMin: buffer,
          hasConflict: true,
          conflictReason: collision
            ? `Aufwärmfahrt (${minutesToTime(explicitStart)}–${minutesToTime(explicitEnd)}) überschneidet sich mit ${collision.label}.`
            : `Aufwärmfahrt liegt nach Prüfungsbeginn (${slot.examStartTime}).`,
          suggestedWarmUpStartTime:
            suggestedStart !== null ? minutesToTime(suggestedStart) : null,
          wasRescheduled: false,
          rescheduleReason: null,
        };
      }
      continue;
    }

    const directCollision = occupied.find(
      (occ) => preferredStart < occ.end + minGap && occ.start < preferredEnd + minGap,
    );

    if (!directCollision && preferredEnd <= examStart) {
      occupied.push({
        start: preferredStart,
        end: preferredEnd,
        label: `Aufwärmfahrt ${slot.studentName?.trim() || `Prüfling ${idx + 1}`}`,
      });
      items[idx] = {
        studentId: slot.studentId,
        examStartTime: slot.examStartTime,
        examEndTime: slot.examEndTime,
        includeWarmUp: true,
        warmUpStartTime: minutesToTime(preferredStart),
        warmUpEndTime: minutesToTime(preferredEnd),
        warmUpDurationMin: dur,
        warmUpBufferMin: buffer,
        hasConflict: false,
        conflictReason: null,
        suggestedWarmUpStartTime: null,
        wasRescheduled: false,
        rescheduleReason: null,
      };
    } else {
      const altStart = findBackwardsFreeWarmUpStart({
        latestStartMin: Math.max(0, preferredStart - 5),
        durationMin: dur,
        minGapMin: minGap,
        occupied,
      });

      if (altStart !== null) {
        const altEnd = altStart + dur;
        occupied.push({
          start: altStart,
          end: altEnd,
          label: `Aufwärmfahrt ${slot.studentName?.trim() || `Prüfling ${idx + 1}`}`,
        });
        items[idx] = {
          studentId: slot.studentId,
          examStartTime: slot.examStartTime,
          examEndTime: slot.examEndTime,
          includeWarmUp: true,
          warmUpStartTime: minutesToTime(altStart),
          warmUpEndTime: minutesToTime(altEnd),
          warmUpDurationMin: dur,
          warmUpBufferMin: buffer,
          hasConflict: false,
          conflictReason: null,
          suggestedWarmUpStartTime: minutesToTime(altStart),
          wasRescheduled: true,
          rescheduleReason:
            'Zeitlich vorgezogen wegen direkter Prüfungsfolge auf demselben Fahrzeug (Übergabe am Prüfungszentrum).',
        };
      } else {
        hasWarmUpConflict = true;
        items[idx] = {
          studentId: slot.studentId,
          examStartTime: slot.examStartTime,
          examEndTime: slot.examEndTime,
          includeWarmUp: true,
          warmUpStartTime: minutesToTime(preferredStart),
          warmUpEndTime: minutesToTime(preferredEnd),
          warmUpDurationMin: dur,
          warmUpBufferMin: buffer,
          hasConflict: true,
          conflictReason:
            'Kein konfliktfreies Zeitfenster für die Aufwärmfahrt am selben Tag gefunden.',
          suggestedWarmUpStartTime: null,
          wasRescheduled: false,
          rescheduleReason: null,
        };
      }
    }
  }

  return {
    hasExamOverlap: examOverlapMessages.length > 0,
    hasWarmUpConflict,
    examOverlapMessages,
    items,
  };
}

function formatExamOutcomeLabel(status: string): string {
  if (status === 'passed') return 'Bestanden ✓';
  if (status === 'failed') return 'Nicht bestanden ✗';
  if (status === 'scheduled') return 'Angemeldet';
  return 'Offen';
}

/**
 * Generates an A4 portrait printable TÜV/DEKRA Prüfungstag-Laufzettel HTML document.
 */
export function buildExamSessionRunSheetHtml(
  session: ExamSessionDto,
  schoolName: string,
): string {
  const dateLabel = formatDateDe(session.examDate);
  const vehicleDisplay = session.secondaryVehicleCode
    ? `${session.vehicleCode} (${session.vehicleLabel}) + ${session.secondaryVehicleCode}`
    : `${session.vehicleCode} (${session.vehicleLabel})`;

  const sortedSlots = session.slots
    .slice()
    .sort((a, b) => a.examStartTime.localeCompare(b.examStartTime));

  const rowsHtml = sortedSlots
    .map((slot, idx) => {
      const warmUpCell =
        slot.warmUpStartTime && slot.warmUpEndTime
          ? `<strong>${escapeHtml(slot.warmUpStartTime)}–${escapeHtml(slot.warmUpEndTime)}</strong><br/><span class="muted">${escapeHtml(slot.warmUpDurationMin ?? 45)} Min.</span>`
          : '<span class="muted">Keine</span>';
      const warmUpPickupCell = slot.warmUpStartTime
        ? `${escapeHtml(slot.warmUpPickupLabel || 'Prüfungszentrum')}${
            slot.warmUpPickupAddress
              ? `<br/><span class="muted">${escapeHtml(slot.warmUpPickupAddress)}</span>`
              : ''
          }`
        : '<span class="muted">—</span>';

      return `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>
          <strong>${escapeHtml(slot.studentName)}</strong><br/>
          <span class="badge">Kl. ${escapeHtml(slot.licenseClass)}</span>
        </td>
        <td>${warmUpCell}</td>
        <td>${warmUpPickupCell}</td>
        <td>
          <strong>${escapeHtml(slot.examStartTime)}–${escapeHtml(slot.examEndTime)}</strong><br/>
          <span class="muted">${escapeHtml(slot.examDurationMin)} Min.</span>
        </td>
        <td>
          ${escapeHtml(slot.postExamDropoffLabel || session.examLocationLabel)}${
            slot.postExamDropoffAddress
              ? `<br/><span class="muted">${escapeHtml(slot.postExamDropoffAddress)}</span>`
              : ''
          }
        </td>
        <td>${escapeHtml(formatExamOutcomeLabel(slot.practicalExamStatus))}</td>
        <td style="text-align:center;">☐</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <title>Prüfungstag-Laufzettel – ${escapeHtml(dateLabel)} – ${escapeHtml(session.examLocationLabel)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 10.5px;
      line-height: 1.4;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #0f766e;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .header h1 { margin: 0 0 2px; font-size: 17px; color: #0f172a; }
    .muted { color: #64748b; font-size: 9px; }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      margin-bottom: 12px;
    }
    .meta-label { font-size: 8.5px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .meta-val { font-size: 11px; font-weight: 700; color: #0f172a; margin-top: 1px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; break-inside: auto; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; vertical-align: middle; }
    th { background: #f1f5f9; font-size: 9.5px; font-weight: 700; color: #334155; }
    td.num, th.num { text-align: right; white-space: nowrap; }
    .badge {
      display: inline-block;
      border: 1px solid #0f766e;
      color: #0f766e;
      border-radius: 4px;
      padding: 1px 4px;
      font-weight: 700;
      font-size: 8.5px;
      margin-top: 2px;
    }
    .checklist {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      background: #fffbeb;
      padding: 8px 10px;
      margin-bottom: 10px;
      font-size: 9.5px;
      break-inside: avoid;
    }
    .notes-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      background: #f8fafc;
      padding: 8px 10px;
      font-size: 9.5px;
      break-inside: avoid;
    }
    @media print { .no-print { display: none !important; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>TÜV/DEKRA-Prüfungstag-Laufzettel</h1>
      <div><strong>${escapeHtml(schoolName)}</strong></div>
      <div class="muted">Prüfungsblock am ${escapeHtml(dateLabel)} · ${escapeHtml(sortedSlots.length)} Prüfling(e)</div>
    </div>
    <div class="muted" style="text-align:right">
      Fahrschulen RoutePilot<br/>
      Standort: ${escapeHtml(session.examLocationLabel)}
    </div>
  </div>

  <div class="meta-grid">
    <div>
      <div class="meta-label">Prüfungsort / Treffpunkt</div>
      <div class="meta-val">${escapeHtml(session.examLocationLabel)}</div>
      ${session.examLocationAddress ? `<div class="muted">${escapeHtml(session.examLocationAddress)}</div>` : ''}
    </div>
    <div>
      <div class="meta-label">Datum &amp; Fahrlehrer</div>
      <div class="meta-val">${escapeHtml(dateLabel)} · ${escapeHtml(session.instructorName || 'Fahrlehrer')}</div>
    </div>
    <div>
      <div class="meta-label">Prüfungsfahrzeug / Gespann</div>
      <div class="meta-val">${escapeHtml(vehicleDisplay)}</div>
    </div>
    <div>
      <div class="meta-label">Prüflinge gesamt</div>
      <div class="meta-val">${escapeHtml(sortedSlots.length)} Kandidat(en)</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="num">#</th>
        <th>Prüfling &amp; Klasse</th>
        <th>Aufwärmfahrt</th>
        <th>Abholort Aufwärmen</th>
        <th>Prüfungsslot</th>
        <th>Nach Prüfung / Übergabe</th>
        <th>Ergebnis</th>
        <th style="width:44px;text-align:center;">Check</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="8">Keine Prüflinge im Block eingetragen.</td></tr>'}
    </tbody>
  </table>

  <div class="checklist">
    <strong>Bord- &amp; Dokumentencheckliste vor Abfahrt:</strong>
    Personalausweis/Reisepass aller Prüflinge · ggf. Sehhilfe (Brille/Kontaktlinsen) · Ausbildungsbescheinigung / B197-Nachweis · Prüfungsfahrzeug-Papiere &amp; ggf. Zweirad-Schutzausrüstung / Funk.
  </div>

  ${
    session.notes
      ? `<div class="notes-box"><strong>Hinweise zum Prüfungstag:</strong> ${escapeHtml(session.notes)}</div>`
      : ''
  }
</body>
</html>`;
}

export function openExamSessionRunSheetPrintView(
  session: ExamSessionDto,
  schoolName: string,
): boolean {
  return printHtmlDocument(buildExamSessionRunSheetHtml(session, schoolName));
}

export function downloadExamSessionRunSheetHtml(
  session: ExamSessionDto,
  schoolName: string,
): boolean {
  const html = buildExamSessionRunSheetHtml(session, schoolName);
  const slug = session.examLocationLabel
    .replace(/ä/gi, 'ae')
    .replace(/ö/gi, 'oe')
    .replace(/ü/gi, 'ue')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'pruefungstag';
  return downloadHtmlDocument(html, `laufzettel-${session.examDate}-${slug}.html`);
}
