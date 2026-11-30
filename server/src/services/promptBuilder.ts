import type {
  BlockedPeriodDto,
  BranchDto,
  PlannedRideDto,
  StudentDto,
  ValidationIssue,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import {
  type AnonymizationSession,
  buildAnonymizedDistanceMatrix,
  createAnonymizationSession,
  makeCustomLocationKey,
  sanitizeFreeTextForAi,
} from './anonymizer.js';
import {
  formatDateDe,
  getDatesInRange,
  getIsoWeekNumber,
  getWeekday,
  getWeekdayNumber,
  NUM_TO_WEEKDAY,
  WEEKDAY_LABELS_LONG,
} from './dateUtils.js';
import type { RoadMatrix } from './distance.js';
import { isDateBlocked } from './holidays.js';
import { resolveRequiredVehicle } from './vehicles.js';

export interface PromptBuildInput {
  rangeStart: string;
  rangeEnd: string;
  branches: BranchDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  selectedStudentIds?: string[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  lockedLessons: PlannedRideDto[];
  customInstruction?: string;
  existingSession?: AnonymizationSession;
  roadMatrix?: RoadMatrix;
}

export interface BuiltPrompts {
  systemPrompt: string;
  userPrompt: string;
  session: AnonymizationSession;
}

function getEffectiveDayWindow(
  rules: WorkRulesDto,
  date: string,
): { enabled: boolean; start: string; end: string } {
  const weekday = getWeekday(date);
  const weekdayNum = getWeekdayNumber(date);
  const sched = rules.daySchedules?.[weekday];
  if (sched) return sched;
  return {
    enabled: rules.activeDays.includes(weekdayNum),
    start: rules.startTime,
    end: rules.endTime,
  };
}

function formatAnonymizedEndpoint(
  type: PlannedRideDto['pickupType'],
  label: string,
  address: string,
  studentAnonId: string,
  branchAnonId: string,
  session: AnonymizationSession,
): string {
  if (type === 'home') return `Wohnort ${studentAnonId} (home)`;
  if (type === 'branch') return `Filiale ${branchAnonId} (branch)`;
  const custom = session.customByKey[makeCustomLocationKey(label, address)];
  return custom ? `Sonderort ${custom.anonId} (${type})` : `Sonderort (${type})`;
}

export function buildSchedulingPrompts(input: PromptBuildInput): BuiltPrompts {
  const session =
    input.existingSession ??
    createAnonymizationSession({
      branches: input.branches,
      vehicles: input.vehicles,
      students: input.students,
      selectedStudentIds: input.selectedStudentIds,
      lockedLessons: input.lockedLessons,
      workRules: input.workRules,
      rangeStart: input.rangeStart,
      rangeEnd: input.rangeEnd,
      roadMatrix: input.roadMatrix,
    });

  const systemPrompt = `Du bist InstructorRoutePilot, ein spezialisierter KI-Disponent für deutsche Fahrlehrer.
Deine Hauptaufgabe ist die Erstellung eines konfliktfreien, räumlich optimierten Fahrplans nach dem Anti-Leerfahrt-Kettenprinzip unter strikter Beachtung der Getriebe- und Fahrzeugzuordnung (Schaltgetriebe vs. Automatik).

DATENSCHUTZ-HINWEIS:
Alle Fahrschüler-, Filial- und Fahrzeugdaten sind pseudonymisiert (Schüler: S1, S2...; Filialen: F1, F2...; Fahrzeuge: V1, V2...). Es werden keine Klarnamen, Kennzeichen oder Realadressen übertragen — nutze ausschließlich die IDs und die vorberechnete Fahrzeit-/Distanzmatrix.

HARTE REGELN:
1. Keine Terminüberschneidungen. Halte mindestens ${input.workRules.bufferMinutes} Minuten Puffer zwischen zwei gleichen Fahrzeugen ein.
2. Plane ausschließlich an freigegebenen Arbeitstagen innerhalb des Arbeitszeitkorridors und NIEMALS an Feiertagen oder Abwesenheiten.
3. Respektiere exakt die individuellen Zeitfenster (inkl. datumsbezogener Slots) und Ausschlusszeiten jedes Schülers.
4. GETRIEBE- & FAHRZEUGLOGIK:
   - Jeder Schüler hat eine festgelegte Ausbildungsvariante (Klasse B = Schalter, B78 = Automatik, B197 = Automatik/Schalter ab Schwelle oder manuelle Vorgabe) und ein benötigtes Fahrzeug V# mit Getriebe ("manual" oder "automatic").
   - Übernimm exakt das vorgegebene Getriebe ("manual" | "automatic") und Fahrzeug ("V1", "V2", ...) pro Fahrt!
   - Wenn direkt aufeinanderfolgende Fahrten ein UNTERSCHIEDLICHES Fahrzeug / Getriebe nutzen, halte mindestens ${input.workRules.vehicleSwitchBufferMinutes} Minuten Wechselpuffer ein und vermeide häufige Fahrzeugwechsel durch saubere Blockbildung (z. B. erst Automatik-Block, dann Schalter-Block).
5. Übernimm bestehende fixierte/bestätigte Anker-Termine NICHT erneut in "lessons" — baue neue Fahrten nahtlos davor und danach.
6. ANTI-LEERFAHRT-KETTENPRINZIP:
   - Verkette aufeinanderfolgende Fahrten anhand der Fahrzeitmatrix (Min / km) möglichst kurzwegig (falls ein Schüler einen Sonderort X# als Abholort hat, berücksichtige X#).

AUSGABEFORMAT:
Antworte AUSSCHLIESSLICH mit validem JSON ohne zusätzlichen Text:
{
  "summary": "Kurze deutsche Zusammenfassung mit S#/F#/V#-IDs",
  "lessons": [
    {
      "date": "YYYY-MM-DD",
      "startTime": "HH:MM",
      "endTime": "HH:MM",
      "studentId": "S1",
      "branchId": "F1",
      "vehicleId": "V1",
      "transmission": "manual",
      "pickupType": "home" | "branch" | "custom" | "handoff",
      "pickupLabel": "Wohnort S1" | "Filiale F1" | "Sonderort X1",
      "dropoffType": "home" | "branch" | "custom" | "handoff",
      "dropoffLabel": "Wohnort S1" | "Filiale F1",
      "estimatedDeadheadMinutes": 6,
      "estimatedDeadheadKm": 2.4,
      "optimizationNote": "Kurze Begründung zur Ketten- und Fahrzeugwahl"
    }
  ],
  "unscheduled": [
    {
      "studentId": "S1",
      "studentName": "S1",
      "requestedLessons": 2,
      "scheduledLessons": 1,
      "reason": "Grund auf Deutsch"
    }
  ]
}`;

  const dates = getDatesInRange(input.rangeStart, input.rangeEnd);
  const plannableDayLines: string[] = [];
  const blockedDayLines: string[] = [];

  for (const date of dates) {
    const weekday = getWeekday(date);
    const dayName = WEEKDAY_LABELS_LONG[weekday];
    const block = isDateBlocked(date, input.workRules.federalState, input.blockedPeriods);
    if (block.blocked) {
      blockedDayLines.push(`- ${date} (${dayName}): GESPERRT`);
      continue;
    }
    const win = getEffectiveDayWindow(input.workRules, date);
    if (!win.enabled) {
      blockedDayLines.push(`- ${date} (${dayName}): Arbeitsfrei`);
      continue;
    }
    plannableDayLines.push(
      `- ${date} (${dayName}, KW ${getIsoWeekNumber(date)}): Arbeitszeit ${win.start}–${win.end}`,
    );
  }

  const branchLines = session.branches.map((bEntry) => {
    const real = input.branches.find((b) => b.id === bEntry.realId);
    const isDef = real?.isDefaultStart || bEntry.anonId === session.startLocationId;
    return `- id="${bEntry.anonId}" | Filiale ${bEntry.anonId}${isDef ? ' [Standard-Start]' : ''}`;
  });

  const vehicleLines = session.vehicles.map(
    (v) =>
      `- id="${v.anonId}" | Fahrzeug ${v.anonId} | Getriebe: ${v.transmission} (${
        v.transmission === 'manual' ? 'Schalter' : 'Automatik'
      })`,
  );

  const eligibleStudents = input.students.filter(
    (s) =>
      s.isActive &&
      s.studentStatus === 'active' &&
      (!input.selectedStudentIds || input.selectedStudentIds.includes(s.id)),
  );

  const weekSet = new Set(dates.map((d) => getIsoWeekNumber(d)));
  const studentLines = eligibleStudents.map((s) => {
    const sEntry = session.studentByRealId[s.id];
    const anonId = sEntry?.anonId ?? 'S?';
    const branchAnonId = sEntry?.branchAnonId ?? 'F1';
    const clusterAnonId = sEntry?.clusterBranchAnonId ?? branchAnonId;

    let anchoredCount = 0;
    for (const wk of weekSet) {
      anchoredCount += input.lockedLessons.filter(
        (l) =>
          l.studentId === s.id &&
          l.status !== 'cancelled' &&
          getIsoWeekNumber(l.date) === wk,
      ).length;
    }
    const remainingTarget = Math.max(0, s.desiredLessonsPerWeek - anchoredCount);
    const reqVehicle = resolveRequiredVehicle({
      student: s,
      vehicles: input.vehicles,
      rules: input.workRules,
    });
    const reqVehicleAnon =
      (reqVehicle.vehicleId && session.vehicleByRealId[reqVehicle.vehicleId]?.anonId) ||
      session.vehicles.find((v) => v.transmission === reqVehicle.transmission)?.anonId ||
      'V1';

    const availSlots = s.availabilities.filter((a) => !a.isExclusion);
    const availText =
      availSlots.length > 0
        ? availSlots
            .map((a) => {
              const when = a.specificDate
                ? a.specificDate
                : a.dayOfWeek
                  ? WEEKDAY_LABELS_LONG[NUM_TO_WEEKDAY[a.dayOfWeek] ?? 'mon']
                  : 'Flexibel';
              const overrideAddr = a.pickupOverrideAddress?.trim();
              const customOverride = overrideAddr
                ? session.customByKey[
                    makeCustomLocationKey(overrideAddr, overrideAddr)
                  ]?.anonId
                : undefined;
              return `${when} ${a.startTime}-${a.endTime}${
                customOverride ? ` [Abholung: ${customOverride}]` : ''
              }`;
            })
            .join(', ')
        : 'Keine Einschränkung';

    const exclSlots = s.availabilities.filter((a) => a.isExclusion);
    const exclText =
      exclSlots.length > 0
        ? exclSlots
            .map(
              (e) =>
                `${
                  e.specificDate
                    ? e.specificDate
                    : e.dayOfWeek
                      ? WEEKDAY_LABELS_LONG[NUM_TO_WEEKDAY[e.dayOfWeek] ?? 'mon']
                      : ''
                } ${e.startTime}-${e.endTime}`,
            )
            .join(', ')
        : 'keine';

    return `- id="${anonId}" | Klasse: ${s.licenseClass} (bisher ${s.completedLessonsCount} Std.) | Fahrzeug: ${reqVehicleAnon} | Getriebe: ${reqVehicle.transmission} | Stammfiliale: ${branchAnonId} | Cluster: ${clusterAnonId} | Dauer: ${s.lessonDurationMin} Min | Wochenwunsch: ${s.desiredLessonsPerWeek} (bereits geplant/fixiert: ${anchoredCount}, offen: ${remainingTarget}) | Verfügbar: [${availText}] | Ausschlüsse: [${exclText}]`;
  });

  const activeAnchors = input.lockedLessons.filter(
    (l) => l.status !== 'cancelled' && l.date >= input.rangeStart && l.date <= input.rangeEnd,
  );
  const anchorLines =
    activeAnchors.length > 0
      ? activeAnchors.map((l) => {
          const sEntry = session.studentByRealId[l.studentId];
          const bEntry = l.branchId ? session.branchByRealId[l.branchId] : undefined;
          const vEntry = l.vehicleId ? session.vehicleByRealId[l.vehicleId] : undefined;
          const sAnon = sEntry?.anonId ?? 'S?';
          const bAnon = bEntry?.anonId ?? sEntry?.branchAnonId ?? 'F1';
          const vAnon = vEntry?.anonId ?? 'V?';
          const pDesc = formatAnonymizedEndpoint(
            l.pickupType,
            l.pickupLabel,
            l.pickupAddress,
            sAnon,
            bAnon,
            session,
          );
          const dDesc = formatAnonymizedEndpoint(
            l.dropoffType,
            l.dropoffLabel,
            l.dropoffAddress,
            sAnon,
            bAnon,
            session,
          );
          return `- ${l.date} ${l.startTime}–${l.endTime} | ${sAnon} | Fahrzeug: ${vAnon} (${l.transmission}) | Filiale: ${bAnon} | ${pDesc} -> ${dDesc} [FIXIERT]`;
        })
      : ['- Keine fixierten/bestätigten Anker-Termine im Zeitraum.'];

  const proximityText = buildAnonymizedDistanceMatrix(
    session,
    input.branches,
    input.students,
    input.roadMatrix,
  );

  const sanitizedNote = input.customInstruction?.trim()
    ? sanitizeFreeTextForAi(
        input.customInstruction.trim(),
        session,
        input.students,
        input.branches,
        input.vehicles,
      )
    : '';

  const userPrompt = `PLANE DEN ZEITRAUM: ${formatDateDe(input.rangeStart)} bis ${formatDateDe(
    input.rangeEnd,
  )} (${input.rangeStart} .. ${input.rangeEnd})

RAHMENBEDINGUNGEN:
- Standard-Startpunkt: ${session.startAnonLabel}
- Standardpuffer zwischen Fahrten: ${input.workRules.bufferMinutes} Minuten
- Wechselpuffer bei Fahrzeug-/Getriebewechsel: ${input.workRules.vehicleSwitchBufferMinutes} Minuten
- B197-Regel: Schaltgetriebe ab Termin ${input.workRules.b197ManualFromLesson}${
    input.workRules.b197ManualLessonCount
      ? ` für ${input.workRules.b197ManualLessonCount} Termine`
      : ''
  }

PLANBARE ARBEITSTAGE:
${plannableDayLines.length > 0 ? plannableDayLines.join('\n') : '- Keine'}

BLOCKIERTE TAGE:
${blockedDayLines.length > 0 ? blockedDayLines.join('\n') : '- Keine'}

FAHRZEUGE (PSEUDONYMISIERT):
${vehicleLines.join('\n')}

FILIALEN (PSEUDONYMISIERT):
${branchLines.join('\n')}

BEREITS BESTEHENDE / FIXIERTE TERMINE:
${anchorLines.join('\n')}

AKTIVE FAHRSCHÜLER & BEDARF (PSEUDONYMISIERT):
${studentLines.length > 0 ? studentLines.join('\n') : '- Keine aktiven Schüler'}

FAHRZEIT- & DISTANZMATRIX (ANONYMISIERT):
${proximityText}

${sanitizedNote ? `ZUSATZHINWEIS (BEREINIGT):\n${sanitizedNote}\n` : ''}Erstelle jetzt den optimierten Fahrplan im geforderten JSON-Format.`;

  return { systemPrompt, userPrompt, session };
}

export function buildRepairPrompt(
  previousResponse: string,
  issues: ValidationIssue[],
  session: AnonymizationSession,
  students: StudentDto[],
  branches: BranchDto[],
  vehicles: VehicleDto[],
): string {
  const issueLines =
    issues.length > 0
      ? issues
          .map((i) => {
            const safeMsg = sanitizeFreeTextForAi(
              i.message,
              session,
              students,
              branches,
              vehicles,
            );
            return `- [${i.severity.toUpperCase()}] ${i.code}${i.date ? ` (${i.date})` : ''}: ${safeMsg}`;
          })
          .join('\n')
      : '- Die Antwort war kein valides JSON entsprechend dem geforderten Schema.';

  return `Deine vorherige Antwort hatte folgende Konflikte:

${issueLines}

Behebe alle genannten Probleme (inkl. Zeitfenster, Getriebe/Fahrzeug V#, Wechselpuffer, blockierte Tage) und antworte erneut AUSSCHLIESSLICH mit validem JSON unter Beibehaltung der pseudonymisierten IDs.

Vorherige Antwort (Auszug):
${previousResponse.slice(0, 1500)}`;
}
