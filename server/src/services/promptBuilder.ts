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
import { getHolidayOnDate } from './holidays.js';
import {
  findVehicleForTransmission,
  getRideUnitsCount,
  resolveRequiredVehicle,
} from './vehicles.js';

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

function formatAnonymizedLocation(
  type: PlannedRideDto['pickupType'],
  label: string,
  address: string,
  studentAnonId: string,
  branchAnonId: string,
  session: AnonymizationSession,
): string {
  if (type === 'home') return `Wohnort ${studentAnonId}`;
  if (type === 'branch') return `Filiale ${branchAnonId}`;
  const custom = session.customByKey[makeCustomLocationKey(label, address)];
  return custom ? `Sonderort ${custom.anonId}` : `Sonderort (${type})`;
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

  const defaultManualVeh = findVehicleForTransmission(input.vehicles, 'manual');
  const defaultAutoVeh = findVehicleForTransmission(input.vehicles, 'automatic');
  const manualCode = defaultManualVeh?.code ?? 'RMB 828';
  const autoCode = defaultAutoVeh?.code ?? 'RMB 833';

  const manualFrom = Math.max(1, input.workRules.b197ManualFromLesson || 5);
  const autoBefore = Math.max(0, manualFrom - 1);
  const manualCount = input.workRules.b197ManualLessonCount;
  const b197PhaseEndHint =
    manualCount !== null
      ? ` (bei mehr als ${manualFrom + manualCount - 1} Terminen gilt anschließend wieder ${autoCode} Automatik)`
      : '';

  const systemPrompt = `Du bist die zentrale KI-Planungs-Engine für "InstructorRoutePilot", ein Touren- und Terminplanungssystem für Fahrlehrer.
Deine Aufgabe ist es, für einen gegebenen Planungszeitraum einen maximal effizienten, konfliktfreien Fahrstundenplan zu erstellen, der Leerfahrten zwischen Fahrschülern und Fahrschul-Filialen minimiert, zusammengehörige Fahrstunden eines Schülers sinnvoll bündelt und alle gesetzlichen, zeitlichen sowie fahrzeugtechnischen Regeln strikt einhält.

### 1. DATENSCHUTZ & IDENTIFIKATOREN
- Du erhältst ausschließlich pseudonymisierte Schüler-IDs (z. B. "S1", "S2"), pseudonymisierte Filial-IDs ("F1", "F2"), pseudonymisierte Sonderorte ("X1", "X2"), pseudonymisierte Fixtermin-IDs ("LOCKED_1", ...) und abstrahierte Ortsangaben bzw. die vorberechnete Fahrzeit-/Distanzmatrix.
- Verwende in deiner Ausgabe exakt diese IDs ("student_id", "branch_id", "vehicle_code"). Erfinde niemals eigene IDs oder Klarnamen.

### 2. HARTE REGELN (DÜRFEN NIEMALS VERLETZT WERDEN)
1. **Arbeitszeitkorridor & Sperrzeiten:**
   - Plane Fahrstunden ausschließlich innerhalb der erlaubten Wochentage und täglichen Arbeitszeiten des Fahrlehrers (\`work_rules.active_days\`, \`work_rules.start_time\` bis \`work_rules.end_time\` sowie ggf. \`work_rules.day_schedules\`).
   - An Tagen in \`blocked_periods\` (Urlaub, Feiertage, sonstige Sperrtage) dürfen KEINE Fahrstunden geplant werden.
   - Bereits fixierte Termine (\`existing_locked_rides\`) sind unveränderlich, werden NICHT erneut in \`planned_rides\` ausgegeben und dürfen zeitlich nicht überschnitten werden.
2. **Pufferzeit (zwischen verschiedenen Schülern):**
   - Zwischen zwei aufeinanderfolgenden Fahrstunden **unterschiedlicher** Fahrschüler muss mindestens \`work_rules.buffer_minutes\` (${input.workRules.bufferMinutes} Min.) Pause/Übergangszeit liegen (plus ggf. notwendige Transferzeit, falls der Übergang nicht nahtlos am selben Ort stattfindet).
   - **Ausnahme Verbund- / Doppelstunde desselben Schülers:** Werden für denselben Fahrschüler direkt hintereinander zwei Einheiten (z. B. 2 × 45 Min. als 90-Minuten-Doppelstunde oder eine neue Stunde direkt vor/nach einem bereits fixierten Termin desselben Schülers) gefahren, gilt dies als **zusammenhängender Verbundblock ohne Puffer-/Transferunterbrechung** dazwischen (sofern das Gesamtzeitfenster des Schülers und das Fahrzeug zusammenpassen).
3. **Schüler-Verfügbarkeit:**
   - Ein Fahrschüler darf ausschließlich innerhalb seiner angegebenen Zeitfenster (\`availabilities\`) und niemals in seinen Sperr-/Ausschlusszeiten (\`exclusions\`) eingeplant werden. Start- und Endzeit der Fahrstunde (bzw. des gesamten Verbundblocks) müssen vollständig im Zeitfenster liegen.
   - Beachte pro Schüler die maximale Wochenstundenanzahl (\`desired_lessons_per_week\`) sowie die gewünschte Einheitendauer (\`lesson_duration_min\`, z. B. 45 oder 90 Minuten). Bereits fixierte Termine (\`existing_locked_rides\`) des Schülers in derselben Woche zählen bereits auf sein Wochenkontingent an, sodass nur noch die verbleibenden offenen Stunden (\`remaining_units_target\`) geplant werden.
4. **Führerscheinklasse, Getriebe & Fahrzeugzuordnung (\`${manualCode}\` vs. \`${autoCode}\`):**
   - Es stehen folgende Fahrzeuge zur Verfügung:
     - \`${manualCode}\` = Schaltgetriebe (\`manual\`)
     - \`${autoCode}\` = Automatikgetriebe (\`automatic\`)
   - Bestimme für jede geplante Fahrstunde exakt das erforderliche Fahrzeug nach folgenden Regeln (in dieser Priorität):
     1. **Explizite Vorgabe:** Hat der Schüler eine feste Fahrzeugvorgabe (\`assigned_vehicle_override\`: \`"${manualCode}"\` oder \`"${autoCode}"\`), muss zwingend dieses Fahrzeug verwendet werden.
     2. **Klasse \`B\`:** Immer \`${manualCode}\` (Schalter).
     3. **Klasse \`B78\`:** Immer \`${autoCode}\` (Automatik).
     4. **Klasse \`B197\`:** Die ersten ${autoBefore} absolvierten Termine (\`completed_lessons_count < ${autoBefore}\`, also Termin 1 bis ${autoBefore}) finden auf dem Automatikfahrzeug \`${autoCode}\` statt. **Ab dem ${manualFrom}. Termin** (\`completed_lessons_count + geplante_termine_davor >= ${autoBefore}\`, d. h. ab Termin Nr. ${manualFrom}) MUSS das Schaltfahrzeug \`${manualCode}\` eingeplant werden, sofern nicht explizit anders übersteuert${b197PhaseEndHint}.
   - **Fahrzeugwechsel-Regel:** Ein Wechsel zwischen \`${manualCode}\` und \`${autoCode}\` ist während des Tages nur möglich, wenn der Fahrlehrer zwischen zwei Terminen an einer Filiale/Basis (\`branches\`, \`dropoff_type: "branch"\` → \`pickup_type: "branch"\`) vorbeikommt oder eine ausreichend lange Wechselpause von mindestens \`work_rules.vehicle_switch_buffer_minutes\` (${input.workRules.vehicleSwitchBufferMinutes} Min.) vorhanden ist. Gruppiere daher möglichst Blöcke mit demselben Fahrzeug (\`${autoCode}\`-Blöcke und \`${manualCode}\`-Blöcke).

### 3. OPTIMIERUNGSZIELE (VERBUNDFAHRTEN, FIXIERTE TERMINE & ANTI-LEERFAHRT-LOGIK)
Optimiere die Reihenfolge und Bündelung der Fahrstunden nach folgenden Prioritäten:

1. **Verbundstunden & Andocken an fixierte Termine (\`existing_locked_rides\`) – HÖCHSTE PRIORITÄT:**
   - **Mehrere Stunden eines Schülers an einem Tag im Verbund:** Wenn ein Fahrschüler an einem Tag mehr als eine Unterrichtseinheit (z. B. 2 × 45 Min.) erhält, plane diese **möglichst direkt hintereinander als zusammenhängenden Block (Doppelstunde / Verbundfahrt)** und nicht getrennt am Vormittag und Nachmittag, damit nur einmal abgeholt und zurückgebracht werden muss.
   - **Direktes Andocken an bereits fixierte Termine:** Prüfe für jeden Tag zuerst \`existing_locked_rides\`. Hat ein Fahrschüler dort bereits einen fixierten Termin (z. B. 12:00–12:45 Uhr) und soll am selben Tag noch eine weitere Stunde erhalten, **docke die neue Stunde direkt davor (z. B. 11:15–12:00 Uhr) oder direkt danach (z. B. 12:45–13:30 Uhr) an** (mit \`attached_to_locked_ride_id\`), sofern:
     - das Zeitfenster des Schülers (\`availabilities\`) dies abdeckt,
     - die Arbeitszeit (\`work_rules\`) eingehalten wird,
     - kein anderer fixierter Termin blockiert und
     - dasselbe Fahrzeug (\`vehicle_code\`) für beide Teile gilt (**Sonderfall \`B197\` am ${autoBefore}./${manualFrom}. Termin:** Muss direkt nach dem ${autoBefore}. Automatik-Termin auf \`${autoCode}\` bereits der ${manualFrom}. Schalt-Termin auf \`${manualCode}\` folgen, darf er ohne Filialwechsel oder \`vehicle_switch_buffer_minutes\`-Wechselpause NICHT direkt angedockt und auch nicht als 2-Stunden-Verbundblock auf einem Fahrzeug gebündelt werden, außer es liegt ein \`assigned_vehicle_override\` vor).
   - Nutze \`existing_locked_rides\` außerdem als räumliche Ankerpunkte für den gesamten Tagesverlauf (plane andere Schüler so vor und nach fixierten Terminen, dass sich kurze Anschlusswege ergeben).

2. **Räumliche Kettenbildung zwischen verschiedenen Schülern:**
   - Wenn Schüler A seine Fahrstunde (oder seinen Verbundblock) an Ort X (Wohnort/Abholort oder Filiale) beendet, sollte Schüler B möglichst nahe an Ort X starten (nutze die anonymisierte Fahrzeit- & Distanzmatrix).
   - Ideal ist ein fließender Übergang: Schüler B wird dort abgeholt, wo Schüler A abgesetzt wird (z. B. Wohnort A → Wohnort B liegt auf dem Weg oder in unmittelbarer Nähe, oder Absetzen von A an Filiale 1 und direktes Abholen von B an Filiale 1).
   - Vermeide Zickzack-Fahrten quer durch das gesamte Einzugsgebiet.

3. **Filial-Anbindung:**
   - Berücksichtige die zugeordnete Filiale (\`default_branch_id\`) jedes Schülers als sinnvollen Start- oder Endpunkt einer Fahrstunde, wenn kein direkter Übergang zum nächsten Schüler möglich ist.

4. **Fahrzeug-Kontinuität:**
   - Vermeide häufiges Hin- und Herwechseln zwischen \`${manualCode}\` (Schalter) und \`${autoCode}\` (Automatik) innerhalb eines Tages.

### 4. AUSGABEFORMAT (STRIKTES JSON)
Antworte AUSSCHLIESSLICH mit einem validen JSON-Objekt ohne Markdown-Codeblöcke (\`\`\`json) und ohne erklärenden Text außerhalb des JSON. Nutze exakt diese Struktur:

{
  "planned_rides": [
    {
      "student_id": "S1",
      "branch_id": "F1",
      "date": "YYYY-MM-DD",
      "start_time": "HH:MM",
      "end_time": "HH:MM",
      "duration_min": 90,
      "units_count": 2,
      "is_combined_block": true,
      "attached_to_locked_ride_id": null,
      "lesson_number_from": 5,
      "lesson_number_to": 6,
      "license_class": "B197",
      "transmission": "manual",
      "vehicle_code": "${manualCode}",
      "pickup_type": "home",
      "pickup_location": "Wohnort S1",
      "dropoff_type": "home",
      "dropoff_location": "Wohnort S1",
      "estimated_empty_drive_min": 5,
      "route_chain_reason": "Kurze Begründung zu Verbundblock/Andocken an Fixtermin, Routenübergang und Fahrzeugwahl."
    }
  ],
  "unscheduled_students": [
    {
      "student_id": "S4",
      "missing_lessons": 1,
      "reason": "Kein freies Zeitfenster innerhalb des Arbeitszeitkorridors / Fahrzeugwechsel nicht möglich."
    }
  ],
  "summary": {
    "total_rides_planned": 12,
    "estimated_total_empty_drive_min": 35,
    "vehicle_blocks_note": "Vormittags ${autoCode} (Automatik), ab 13:30 Wechsel an Filiale F1 auf ${manualCode} (Schalter)."
  }
}`;

  const dates = getDatesInRange(input.rangeStart, input.rangeEnd);
  const weekSet = new Set(dates.map((d) => getIsoWeekNumber(d)));

  const workRulesPayload = {
    active_days: input.workRules.activeDays,
    start_time: input.workRules.startTime,
    end_time: input.workRules.endTime,
    day_schedules: Object.fromEntries(
      dates.map((d) => {
        const win = getEffectiveDayWindow(input.workRules, d);
        return [
          d,
          {
            weekday: WEEKDAY_LABELS_LONG[getWeekday(d)],
            iso_week: getIsoWeekNumber(d),
            enabled: win.enabled,
            start_time: win.start,
            end_time: win.end,
          },
        ];
      }),
    ),
    buffer_minutes: input.workRules.bufferMinutes,
    vehicle_switch_buffer_minutes: input.workRules.vehicleSwitchBufferMinutes,
    default_lesson_duration_min: input.workRules.defaultLessonDurationMin,
    default_start_branch_id: session.startLocationId,
    b197_manual_from_lesson: manualFrom,
    b197_manual_lesson_count: manualCount,
  };

  const overlappingBlocked = input.blockedPeriods
    .filter((p) => p.endDate >= input.rangeStart && p.startDate <= input.rangeEnd)
    .map((p) => ({
      start_date: p.startDate < input.rangeStart ? input.rangeStart : p.startDate,
      end_date: p.endDate > input.rangeEnd ? input.rangeEnd : p.endDate,
      reason: p.reason,
      label: sanitizeFreeTextForAi(
        p.label || (p.reason === 'vacation' ? 'Urlaub' : 'Sperrzeit'),
        session,
        input.students,
        input.branches,
        input.vehicles,
      ),
    }));

  const blockedHolidayDates = new Set<string>();
  for (const p of input.blockedPeriods) {
    if (p.reason !== 'holiday') continue;
    for (const d of dates) {
      if (d >= p.startDate && d <= p.endDate) {
        blockedHolidayDates.add(d);
      }
    }
  }

  for (const d of dates) {
    if (blockedHolidayDates.has(d)) continue;
    const holiday = getHolidayOnDate(d, input.workRules.federalState);
    if (holiday) {
      overlappingBlocked.push({
        start_date: d,
        end_date: d,
        reason: 'holiday',
        label: holiday.name,
      });
    }
  }

  const branchesPayload = session.branches.map((bEntry) => {
    const real = input.branches.find((b) => b.id === bEntry.realId);
    return {
      branch_id: bEntry.anonId,
      label: `Filiale ${bEntry.anonId}`,
      is_default_start: Boolean(real?.isDefaultStart || bEntry.anonId === session.startLocationId),
      is_default_end: Boolean(real?.isDefaultEnd),
    };
  });

  const vehiclesPayload = session.vehicles.map((v) => ({
    vehicle_code: v.realCode,
    transmission: v.transmission,
    label: v.transmission === 'manual' ? 'Schaltwagen' : 'Automatikwagen',
  }));

  const activeAnchors = input.lockedLessons
    .filter((l) => l.status !== 'cancelled' && l.date >= input.rangeStart && l.date <= input.rangeEnd)
    .sort((a, b) => `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`));

  const lockedRidesPayload = activeAnchors.map((l) => {
    const lrEntry = session.lockedRideByRealId[l.id];
    const sEntry = session.studentByRealId[l.studentId];
    const student = input.students.find((x) => x.id === l.studentId);
    const bEntry = l.branchId ? session.branchByRealId[l.branchId] : undefined;
    const sAnon = sEntry?.anonId ?? 'S?';
    const bAnon = bEntry?.anonId ?? sEntry?.branchAnonId ?? 'F1';
    const vEntry = l.vehicleId ? session.vehicleByRealId[l.vehicleId] : undefined;
    const vehicleCode = l.vehicleCode || vEntry?.realCode || (l.transmission === 'manual' ? manualCode : autoCode);

    return {
      ride_id: lrEntry?.anonId ?? l.id,
      student_id: sAnon,
      date: l.date,
      start_time: l.startTime,
      end_time: l.endTime,
      duration_min: l.durationMin,
      units_count: getRideUnitsCount(l, student, input.workRules.defaultLessonDurationMin),
      status: l.status,
      branch_id: bAnon,
      vehicle_code: vehicleCode,
      transmission: l.transmission,
      pickup_type: l.pickupType,
      pickup_location: formatAnonymizedLocation(
        l.pickupType,
        l.pickupLabel,
        l.pickupAddress,
        sAnon,
        bAnon,
        session,
      ),
      dropoff_type: l.dropoffType,
      dropoff_location: formatAnonymizedLocation(
        l.dropoffType,
        l.dropoffLabel,
        l.dropoffAddress,
        sAnon,
        bAnon,
        session,
      ),
    };
  });

  const eligibleStudents = input.students.filter(
    (s) =>
      s.isActive &&
      s.studentStatus === 'active' &&
      (!input.selectedStudentIds || input.selectedStudentIds.includes(s.id)),
  );

  const studentsPayload = eligibleStudents.map((s) => {
    const sEntry = session.studentByRealId[s.id];
    const anonId = sEntry?.anonId ?? 'S?';
    const branchAnonId = sEntry?.branchAnonId ?? 'F1';
    const clusterAnonId = sEntry?.clusterBranchAnonId ?? branchAnonId;

    let anchoredUnits = 0;
    for (const wk of weekSet) {
      const lockedInWeek = input.lockedLessons.filter(
        (l) =>
          l.studentId === s.id &&
          l.status !== 'cancelled' &&
          getIsoWeekNumber(l.date) === wk,
      );
      for (const l of lockedInWeek) {
        anchoredUnits += getRideUnitsCount(l, s, input.workRules.defaultLessonDurationMin);
      }
    }
    const remainingTarget = Math.max(0, s.desiredLessonsPerWeek - anchoredUnits);

    const nextVeh = resolveRequiredVehicle({
      student: s,
      lessonNumber: s.completedLessonsCount + 1,
      vehicles: input.vehicles,
      rules: input.workRules,
    });
    const assignedOverride = nextVeh.source === 'student_override' ? nextVeh.vehicleCode : null;

    const availabilities = s.availabilities
      .filter((a) => !a.isExclusion)
      .map((a) => {
        const overrideAddr = a.pickupOverrideAddress?.trim();
        const customAnon = overrideAddr
          ? session.customByKey[makeCustomLocationKey(overrideAddr, overrideAddr)]?.anonId
          : undefined;
        return {
          day_of_week: a.specificDate ? null : a.dayOfWeek,
          weekday: a.specificDate
            ? null
            : a.dayOfWeek
              ? WEEKDAY_LABELS_LONG[NUM_TO_WEEKDAY[a.dayOfWeek] ?? 'mon']
              : null,
          specific_date: a.specificDate,
          start_time: a.startTime,
          end_time: a.endTime,
          pickup_override_location: customAnon ? `Sonderort ${customAnon}` : null,
        };
      });

    const exclusions = s.availabilities
      .filter((a) => a.isExclusion)
      .map((e) => ({
        day_of_week: e.specificDate ? null : e.dayOfWeek,
        weekday: e.specificDate
          ? null
          : e.dayOfWeek
            ? WEEKDAY_LABELS_LONG[NUM_TO_WEEKDAY[e.dayOfWeek] ?? 'mon']
            : null,
        specific_date: e.specificDate,
        start_time: e.startTime,
        end_time: e.endTime,
      }));

    return {
      student_id: anonId,
      license_class: s.licenseClass,
      completed_lessons_count: s.completedLessonsCount,
      assigned_vehicle_override: assignedOverride,
      default_branch_id: branchAnonId,
      nearest_branch_cluster: clusterAnonId,
      home_location: `Wohnort ${anonId}`,
      desired_lessons_per_week: s.desiredLessonsPerWeek,
      already_locked_units_this_week: anchoredUnits,
      remaining_units_target: remainingTarget,
      lesson_duration_min: s.lessonDurationMin,
      availabilities,
      exclusions,
    };
  });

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

  const userPrompt = `Erstelle den optimalen Fahrstundenplan für den folgenden Zeitraum und Datensatz.
Beachte insbesondere:
- Mehrere Fahrstunden eines Schülers an einem Tag möglichst als zusammenhängenden Verbundblock planen.
- Bereits fixierte Termine (\`existing_locked_rides\`) als Ankerpunkte nutzen und zusätzliche Stunden desselben Schülers am selben Tag möglichst direkt davor oder danach andocken.
- Leerfahrten zwischen Schülern und Filialen minimieren.
- Fahrzeugregeln (\`${manualCode}\` Schalter vs. \`${autoCode}\` Automatik, inkl. \`B197\` ab dem ${manualFrom}. Termin auf \`${manualCode}\`) strikt einhalten.

### PLANUNGSZEITRAUM
- Von: ${input.rangeStart} (${formatDateDe(input.rangeStart)})
- Bis: ${input.rangeEnd} (${formatDateDe(input.rangeEnd)})

### FAHRLEHRER-RAHMENBEDINGUNGEN (\`work_rules\`)
${JSON.stringify(workRulesPayload, null, 2)}

### SPERRZEITEN / URLAUB / FEIERTAGE (\`blocked_periods\`)
${JSON.stringify(overlappingBlocked, null, 2)}

### FAHRSCHUL-FILIALEN (\`branches\`)
${JSON.stringify(branchesPayload, null, 2)}

### FAHRZEUGE (\`vehicles\`)
${JSON.stringify(vehiclesPayload, null, 2)}

### BEREITS FIXIERTE TERMINE (\`existing_locked_rides\`)
Hinweis: Diese Termine sind fest gebucht (inkl. \`ride_id\`, \`student_id\`, \`date\`, \`start_time\`, \`end_time\`, \`vehicle_code\`, \`pickup_location\`, \`dropoff_location\`). Plane keine Überschneidungen und docke offene Stunden desselben Schülers am selben Tag möglichst direkt davor oder danach an (sofern dasselbe Fahrzeug gilt).
${JSON.stringify(lockedRidesPayload, null, 2)}

### AKTIVE FAHRSCHÜLER & ZEITFENSTER (\`students\`)
Hinweis zu den Feldern:
- \`completed_lessons_count\`: Anzahl der bereits vor diesem Planungszeitraum absolvierten Fahrstunden (relevant für B197: Termin 1–${autoBefore} auf \`${autoCode}\`, ab Termin ${manualFrom} auf \`${manualCode}\`).
- \`assigned_vehicle_override\`: Falls gesetzt ("${manualCode}" oder "${autoCode}"), hat diese Fahrzeugzuordnung Vorrang.
- \`desired_lessons_per_week\`: Gesamtzahl gewünschter Einheiten in dieser Woche (bereits in \`existing_locked_rides\` enthaltene Einheiten sind in \`already_locked_units_this_week\` ausgewiesen; verbleibender Bedarf = \`remaining_units_target\`).
${JSON.stringify(studentsPayload, null, 2)}

### FAHRZEIT- & DISTANZMATRIX (ANONYMISIERT)
${proximityText}
${sanitizedNote ? `\n### ZUSATZHINWEIS (BEREINIGT)\n${sanitizedNote}\n` : ''}
Antworte jetzt AUSSCHLIESSLICH mit dem geforderten JSON-Objekt (\`planned_rides\`, \`unscheduled_students\`, \`summary\`).`;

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

  return `Deine vorherige Antwort hatte folgende Regelverstöße oder Schema-Konflikte:

${issueLines}

Behebe alle genannten Probleme:
- Achte auf gültige Schüler-Zeitfenster (\`availabilities\` / \`exclusions\`), Arbeitszeiten und Sperrtage (\`blocked_periods\`).
- Achte auf exakte Fahrzeug-/Getriebe-Regeln (\`vehicle_code\`, insbesondere B197-Wechsel ab Termin 5 auf Schalter, keine unzulässige Bündelung eines 4. Automatik- und 5. Schalt-Termins).
- Achte bei unterschiedlichen Schülern auf \`buffer_minutes\` und bei Fahrzeugwechsel zwischen Terminen auf einen Wechsel an einer Filiale (\`dropoff_type: "branch"\` → \`pickup_type: "branch"\`) oder mindestens \`vehicle_switch_buffer_minutes\` Pause.
- Antworte erneut AUSSCHLIESSLICH mit validem JSON im Schema \`{ "planned_rides": [...], "unscheduled_students": [...], "summary": { ... } }\` unter Beibehaltung der pseudonymisierten IDs.

Vorherige Antwort (Auszug):
${previousResponse.slice(0, 1500)}`;
}
