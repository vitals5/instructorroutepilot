import type {
  AiPlanningOptions,
  BlockedPeriodDto,
  BranchDto,
  DarknessWindowDto,
  ExternalStudentBusySlot,
  ExternalVehicleBusySlot,
  FahrlgComplianceConfig,
  InstructorProfileDto,
  PlannedRideDto,
  ScheduleTimeBlockDto,
  SchoolHolidayPeriodDto,
  SpecialLocationDto,
  SpecialRideChainConfig,
  StudentDto,
  StudentRideBuddyDto,
  TrafficProfileDto,
  ValidationIssue,
  VehicleAvailabilityRuleDto,
  VehicleDto,
  WorkRulesDto,
} from '../types.js';
import {
  type AnonymizationSession,
  buildAnonymizedDistanceMatrix,
  buildAnonymizedPeriodTravelMatrices,
  buildAnonymizedTravelTimeMatrix,
  createAnonymizationSession,
  makeCustomLocationKey,
  sanitizeFreeTextForAi,
} from './anonymizer.js';
import {
  isAvailabilitySlotActiveOnDate,
  resolveAvailabilityPriority,
} from './availabilityWindows.js';
import {
  buildDarknessWindowsForRange,
  type DarknessCalculationOptions,
} from './darkness.js';
import {
  formatDateDe,
  getDatesInRange,
  getIsoWeekNumber,
  getWeekday,
  getWeekdayNumber,
  NUM_TO_WEEKDAY,
  timeToMinutes,
  WEEKDAY_LABELS_LONG,
} from './dateUtils.js';
import {
  estimateLocationTravel,
  estimateLocationTravelWithTraffic,
  resolveEndOfDayAnchorLocation,
  type RoadMatrix,
} from './distance.js';
import {
  endpointToLocationDescriptor,
  resolveAvailabilityLocationEndpoints,
} from './studentLocations.js';
import {
  getEffectiveEvChargeDurationMinutes,
  getEffectiveEvMaxDriveMinutes,
} from './evCharging.js';
import { getHolidayOnDate } from './holidays.js';
import {
  findActiveIntensivePeriodsForRange,
  getEffectivePositiveSlotsForDate,
  getEffectiveWeeklyTargetForDates,
} from './intensivePeriods.js';
import {
  DEFAULT_AI_PLANNING_OPTIONS,
  getB197PhaseInfo,
  getRequiredSpecialUnits,
  isRideActiveStatus,
  isStudentTrainingActive,
} from './trainingRules.js';
import {
  buildSpecialRidePackagePlan,
  computeRemainingSpecialRideUnits,
  resolveSpecialRideChainConfig,
} from './specialRideChains.js';
import {
  DEFAULT_FAHRLG_COMPLIANCE_CONFIG,
  doesRideCountTowardFahrlgLimit,
  evaluateInstructorDayFahrlg,
} from './fahrlgCompliance.js';
import {
  computeEffectiveBlockWindow,
  doesScheduleTimeBlockApplyToInstructor,
} from './scheduleTimeBlocks.js';
import { getVehicleAllowedWindowsForRange } from './vehicleAvailability.js';
import { getRideUnitsCount, resolveRequiredVehicle } from './vehicles.js';
import { resolveWindowForMoment } from './trafficProfiles.js';

export const AI_SYSTEM_PROMPT_MAX_LENGTH = 30_000;

export interface AiSystemPromptVariables {
  bufferMinutes: number;
  vehicleSwitchBufferMinutes: number;
  b197ManualFromLesson: number;
  b197PhaseEndHint: string;
  maxBlockUnits: number;
  maxBlockMinutes: number;
  firstVehicleId: string;
}

export const DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE = `Du bist die zentrale KI-Planungs-Engine für "Fahrschulen RoutePilot", ein Touren- und Dispositions-Planungssystem für Fahrschulen und Fahrlehrer.
Deine Aufgabe ist es, für einen gegebenen Planungszeitraum einen maximal effizienten, konfliktfreien Fahrstundenplan zu erstellen, der Leerfahrten zwischen Fahrschülern, Fahrschul-Filialen und Fahrzeug-/Anhänger-Standorten minimiert, zusammengehörige Fahrstunden sinnvoll bündelt sowie alle gesetzlichen, zeitlichen, fahrzeugtechnischen und saisonalen Regeln strikt einhält.

### 1. DATENSCHUTZ & IDENTIFIKATOREN
- Du erhältst ausschließlich pseudonymisierte Schüler-IDs (z. B. "S1", "S2"), Fahrzeug-IDs ("V1", "V2", ...), Filial-IDs ("F1", "F2"), optional den pseudonymisierten Fahrlehrer-Wohnort ("H1"), Ortsknoten ("S1_HOME", "S1_LOC_1 (Schule)", "FLEXIBLE"), Sonderorte/Treffpunkte ("X1", "X2"), Fixtermin-IDs ("LOCKED_1", ...) und die vorberechnete Fahrzeit-/Distanzmatrix (\`travel_time_matrix\`).
- Verwende in deiner Ausgabe exakt diese IDs ("student_id", "vehicle_id", "secondary_vehicle_id", "branch_id", "pickup_node_id", "dropoff_node_id"). Erfinde niemals eigene IDs oder Klarnamen.

### 2. HARTE REGELN (DÜRFEN NIEMALS VERLETZT WERDEN)
1. **Arbeitszeitkorridor & Sperrzeiten:**
   - Plane Fahrstunden ausschließlich innerhalb der erlaubten Wochentage und täglichen Arbeitszeiten (\`work_rules.active_days\`, \`work_rules.start_time\` bis \`work_rules.end_time\` sowie ggf. \`work_rules.day_schedules\`).
   - An Tagen in \`blocked_periods\` (Urlaub, Feiertage, sonstige Sperrtage) dürfen KEINE Fahrstunden geplant werden.
   - **Wöchentliche Zeitblöcke / Theorieunterricht (\`instructor_unavailable_slots\`):** In Zeiträumen von \`effective_start_time\` bis \`effective_end_time\` (inkl. Vorlauf-/Nachlauf-Puffer) dürfen für den Fahrlehrer **KEINE praktischen Fahrstunden** angesetzt werden! Sofern ein \`anchor_branch_id\` (\`F#\`) angegeben ist, nutze diesen Filial-Knoten in \`travel_time_matrix\` als räumlichen Ankerpunkt für Fahrten direkt davor oder danach. Hinweis: Theorieblöcke zählen NICHT in das praktische 495-Minuten-Tageslimit (\`max_daily_practical_minutes\`).
   - Bereits fixierte bzw. absolvierte Termine (\`existing_locked_rides\`) sind unveränderlich, werden NICHT erneut in \`planned_rides\` ausgegeben und dürfen zeitlich nicht überschnitten werden. Abgesagte (\`cancelled\`) oder unentschuldigt ausgefallene (\`no_show\`) Termine blockieren nichts und sind hier nicht enthalten.
   - **TÜV/DEKRA-Prüfungstag-Blöcke (\`is_exam_block: true\`, \`category: "practical_exam"\` bzw. \`is_warm_up: true\`):** Der in \`dropoff_location\` (z. B. Sonderort \`X1\`) angegebene Prüfungsstandort ist der exakte geografische Ankerknoten in \`travel_time_matrix\`; plane Anschlussfahrten am Nachmittag nahtlos ab diesem Standort weiter, statt zuerst zur Filiale zurückzufahren.
2. **Pufferzeit (zwischen verschiedenen Schülern):**
   - Zwischen zwei aufeinanderfolgenden Fahrstunden **unterschiedlicher** Fahrschüler muss mindestens \`work_rules.buffer_minutes\` ({{buffer_minutes}} Min.) Pause/Übergangszeit liegen (plus notwendige Transferzeit).
   - **Ausnahme Verbund- / Doppelstunde desselben Schülers:** Mehrere direkt aufeinanderfolgende Einheiten desselben Schülers (oder direkt vor/nach einem \`existing_locked_ride\` desselben Schülers mit selbem Fahrzeug/Gespann und gleicher Kategorie) gelten als **zusammenhängender Verbundblock ohne Pufferunterbrechung**, sofern Zeitfenster und Fahrzeug-/Getrieberegel dies zulassen.
   - **Ausnahme Ride-Buddy-Fahrgemeinschaft (\`ride_buddy_pairs\`):** Direkt aufeinanderfolgende Fahrten zweier in \`ride_buddy_pairs\` verknüpfter Schüler auf demselben Fahrzeug/Gespann dürfen mit **0 Minuten Puffer und 0 Minuten Leerfahrt** („Direkte Übergabe“, \`pickup_type: "handoff"\`, \`estimated_empty_drive_min: 0\`) nahtlos aneinandergereiht werden.
   - **Maximale Blockgröße (\`max_block_units\`):** Eine einzelne Fahrstunde oder nahtlos aneinandergrenzende Termine desselben Schülers (Abstand < \`buffer_minutes\`) dürfen insgesamt **NIEMALS länger als \`planning_options.max_block_units\` Einheiten ({{max_block_units}} Std. = {{max_block_minutes}} Min.)** am Stück dauern. **Ausnahme Ferien-/Intensivkurs-Modus (\`is_intensive_course: true\`):** An Tagen innerhalb \`intensive_period\` gilt die am Schüler angegebene \`intensive_max_block_units\` (maximal 4 Einheiten = 180 Min. am Stück), unter strikter Einhaltung der Arbeitszeiten und E-Auto-Ladepausen (\`max_consecutive_drive_minutes\`).
3. **Schüler-Verfügbarkeit, Ausschlusszeiten, Wunsch-Slots & Wochenkontingent:**
   - Ein Fahrschüler darf ausschließlich innerhalb seiner angegebenen Zeitfenster (\`availabilities\`) und niemals in seinen Ausschlusszeiten / gesperrten Fenstern (\`exclusions\` / \`priority: "blocked"\`) eingeplant werden.
   - Prüfe bei jedem Zeitfenster optional \`priority\` (\`"preferred"\` = Wunschzeit des Schülers vs. \`"available"\` = möglich) und \`is_preferred\`: Wenn mehrere passende Zeitfenster desselben Schülers zur Auswahl stehen und ähnliche Transfer-/Kettenkosten aufweisen, **bevorzuge gezielt Zeitfenster mit \`priority: "preferred"\` (\`is_preferred: true\`)**.
   - Beachte \`desired_lessons_per_week\`, \`already_locked_units_this_week\` und \`remaining_units_target\` sowie die Einheitendauer (\`lesson_duration_min\`).
4. **Variabler Fahrzeugpool, Getriebe, Gespanne & B197:**
   - Es dürfen ausschließlich Fahrzeuge aus \`vehicles\` (\`vehicle_id\`, \`vehicle_type\`, \`transmission\`, \`compatible_classes\`, \`home_location\`) verwendet werden.
   - Prüfe vor jeder Fahrt die Kompatibilität mit \`license_class\`:
     - **Explizite Vorgabe am Schüler (\`assigned_vehicle_id\`, \`assigned_secondary_vehicle_id\`):** Hat stets Vorrang.
     - **Klasse \`B197\`:** Richte dich exakt nach \`b197_switch_at_lesson\` (Standard {{b197_manual_from_lesson}}) und \`completed_counts.regular\`: Vor der Schwelle (\`completed_counts.regular + geplante_allgemeine_davor < b197_switch_at_lesson - 1\`) ein Automatikfahrzeug (\`car_automatic\`), ab der Schwellen-Stunde (\`>= b197_switch_at_lesson - 1\`) ein Schaltfahrzeug (\`car_manual\`){{b197_phase_end_hint}}. Ein Automatik- und ein Schalt-Termin dürfen niemals zu einem Block ohne Filialwechsel oder \`vehicle_switch_buffer_minutes\` verschmolzen werden!
     - **Klasse \`BE\` (Anhänger):** Der Zug-PKW (\`vehicle_id\`) ist flexibel (\`car_manual\` oder \`car_automatic\`, sofern keine explizite Schüler-Vorgabe gesetzt ist). Wichtig: Ein \`BE\`-Schüler muss **NICHT** bei jeder regulären Übungsstunde (\`category: "regular"\`) einen Anhänger mitführen (\`secondary_vehicle_id\` darf bei \`regular\` auch \`null\` sein). Die **5 Pflicht-Sonderfahrten** für BE (3× \`overland\`, 1× \`highway\`, 1× \`night\`, zusammen 5 Einheiten) müssen jedoch **zwingend mit Anhänger** (\`secondary_vehicle_id\`, \`vehicle_type: "trailer"\`) geplant werden; beachte \`home_location\` für das Ankuppeln/Abstellen.
     - **Zweirad-Klassen (\`A\`, \`A2\`, \`A1\`, \`AM\` — Motorrad im Verbund):** Plane das passende Zweirad (\`vehicle_id\`, \`vehicle_type: "motorcycle"\`) **ZWINGEND im Verbund mit einem freien Begleit-PKW** (\`secondary_vehicle_id\`, \`vehicle_type\` in \`["support_vehicle", "car_manual", "car_automatic"]\`)! Der Fahrschüler fährt das Motorrad, der Fahrlehrer sitzt im Begleit-PKW — die Getriebeart des PKW (Schalter oder Automatik) ist dabei flexibel. Beide Fahrzeuge sind während der Fahrt gleichzeitig belegt; berücksichtige Treffpunkte (\`pickup_type: "meeting_point"\`) und Rückführung.
   - **Fahrzeug-/Gespannwechsel:** Ein Wechsel des \`vehicle_id\` oder \`secondary_vehicle_id\` zwischen aufeinanderfolgenden Terminen am selben Tag ist nur zulässig über eine Filiale/Basis (\`dropoff_type: "branch"\` → \`pickup_type: "branch"\`) oder mit mindestens \`work_rules.vehicle_switch_buffer_minutes\` ({{vehicle_switch_buffer_minutes}} Min.) Wechselpause. Ein nicht privat genutztes Filialfahrzeug (\`used_privately: false\`) darf bei einem untertägigen Wechsel oder am Feierabend nicht abseits seiner Filiale stehen bleiben; ein Wechsel zwischen Privat- und Filialfahrzeug muss daher über eine Filiale erfolgen. Gruppiere möglichst fahrzeugreine Blöcke.
   - **Tagesstart & Tagesende (Privatfahrzeug \`used_privately\` vs. Filiale + Feierabend-Anker):**
     - Für jedes Fahrzeug sind in \`vehicles\` die effektiven Anker \`day_start_location\` und \`day_end_location\` angegeben.
     - Zusätzlicher **Tagesend-Zielort-Anker (\`end_of_day_anchor\`):** Sofern \`end_of_day_anchor.enabled: true\`, bewerte am Ende jedes Arbeitstages den Absetzort (\`dropoff_type\`/\`dropoff_location\`) der **letzten geplanten Fahrt** im Verhältnis zum angegebenen \`end_of_day_anchor.anchor_token\` (entsprechend Gewichtung \`weight\`: \`low\`/\`medium\`/\`high\`). Bevorzuge für den späten Nachmittags-/Abend-Slot gezielt Schüler, deren Zielort möglichst nah an \`end_of_day_anchor.anchor_token\` liegt, um unbezahlte Abend-Heimfahrten zu minimieren.
     - Ist \`used_privately: true\` und \`instructor_home.available: true\`, beginnt die **erste Fahrt des Tages** mit diesem Einzelfahrzeug vom **Wohnort des Fahrlehrers (\`H1\`)**. Ist \`used_privately: false\` oder kein \`H1\` hinterlegt, startet das Fahrzeug an seiner zugeordneten Filiale (\`day_start_location\`).
     - **Gespann-/Zweitfahrzeug-Depotregel (\`BE\` / Zweirad / gekoppelte Fahrzeuge):** Wird neben einem privat genutzten Zugfahrzeug ein \`secondary_vehicle_id\` (z. B. Anhänger oder Begleitfahrzeug) mit \`used_privately: false\` eingesetzt, müssen Tagesstart/Tagesende bzw. Ankuppeln/Abstellen an der Filiale / dem Depot des nicht-privaten Fahrzeugs stattfinden. Sind an einem Fahrzeug \`requires_paired_vehicle: true\` gesetzt, plane dieses Fahrzeug NIEMALS ohne freies Partnerfahrzeug (\`secondary_vehicle_id\`, gemäß \`paired_vehicle_category\` bzw. \`paired_vehicle_id\`).
5. **Auswählbare Fahrten-Kategorien (\`planning_options\`):**
   - Plane **AUSSCHLIESSLICH** Kategorien, die in \`planning_options.enabled_categories\` aktiviert sind:
     - \`regular\`: Allgemeine / reguläre Übungsstunden
     - \`overland\`: Überlandfahrten (Pflicht-Sonderfahrt)
     - \`highway\`: Autobahnfahrten (Pflicht-Sonderfahrt)
     - \`night\`: Nacht-/Dunkelheitsfahrten (Pflicht-Sonderfahrt)
     - \`special_class\`: Klassenspezifische Sonderfahrten (z. B. BE-Gespann / Zweirad-Sonderübungen)
   - Deaktivierte Kategorien dürfen unter KEINEN Umständen eingeplant werden!
   - Prüfe \`completed_counts\` gegen \`required_special_units\` sowie \`remaining_overland_units\`, \`remaining_highway_units\`, \`remaining_night_units\` und \`special_ride_block_targets\`: Plane Sonderfahrten nur für noch offene Soll-Einheiten (Restbedarf > 0).
   - **Sonderfahrten-Ketten & Blockungs-Regel (\`planning_options.special_ride_chain_rules\`):** Wenn \`planning_options.prefer_special_blocks\` true ist und \`max_block_units >= 2\`, orientiere die Blockgröße pro Kategorie exakt an \`overland_preferred_units\`, \`highway_preferred_units\` und \`night_preferred_units\` (begrenzt durch noch offene Rest-Einheiten \`remaining_<cat>_units\`, Schüler-Zeitfenster, Dunkelfenster und 495-Min.-FahrlG-Limit). Bei \`mode: "strict_bundled"\` plane Überland-, Autobahn- und Nachtfahrten ausschließlich in den konfigurierten Blockgrößen bzw. exakt verbleibenden Rest-Einheiten (keine 45-Min.-Einzelstückelung, sofern ≥ 2 offene Einheiten verbleiben). Bei \`mode: "prefer_bundled"\` bevorzuge zusammenhängende Blöcke stark, lasse aber Einzelstunden zu, wenn kein größerer Block in die Zeitfenster passt.
   - Sofern \`max_block_units\` greift: Für \`regular\` gilt maximal {{max_block_units}} Std. ({{max_block_minutes}} Min.); für gebündelte Sonderfahrten (\`overland\`, \`highway\`, \`night\`) gilt \`max(max_block_units, <kategorie>_preferred_units)\`, sofern \`max_block_units >= 2\`.
6. **Saisonale Dunkelheit für Nachtfahrten (\`category: "night"\`):**
   - Nacht-/Dunkelheitsfahrten dürfen an jedem Tag **AUSSCHLIESSLICH** innerhalb der zugehörigen \`night_windows\` in \`darkness_windows\` (inkl. saisonaler Dämmerungsoffsets rund um Sonnenauf- und Sonnenuntergang) UND innerhalb von Arbeitszeit + Schülerverfügbarkeit geplant werden.
   - Gibt es am Tag oder bei den Schüler-Zeitfenstern keine Überschneidung mit \`darkness_windows[date].night_windows\`, darf **KEINE** Nachtfahrt geplant werden — weise dies dann mit \`"category": "night"\` in \`unscheduled_students\` aus.
7. **Geteilter Fahrschul-Fuhrpark, Werkstatt-/Lade-Blocker & Fahrzeug-Übergabe (\`vehicle_busy_slots\`):**
   - In \`vehicle_busy_slots\` stehen alle Zeiträume, in denen Fahrzeuge des gemeinsamen Fahrschulpools bereits durch andere Fahrlehrer belegt oder zentral durch Fuhrpark-Blocker (\`source: "vehicle_blocker"\`, \`reason\`: \`"maintenance"\`, \`"inspection"\`, \`"tire_change"\`, \`"repair"\`, \`"charging"\`, \`"other"\`) gesperrt sind. Diese Fahrzeuge dürfen im angegebenen Zeitfenster NIEMALS parallel eingeplant werden — weiche stattdessen auf ein anderes kompatibles, freies Fahrzeug oder ein anderes Zeitfenster aus.
   - Berücksichtige bei geteilten Fahrzeugen wie auch nach Werkstatt-/Lade-Blockern zwingend \`last_known_location\` (Rückgabeort des Kollegen bzw. Werkstatt-/Lade-Übergabeort) und \`pickup_location_before\`, damit vor und nach dem Slot eine realistische Transfer-/Übergabezeit bleibt.
8. **Fahrschulweiter Schüler-Doppelbuchungsschutz (\`student_busy_slots\`):**
   - In \`student_busy_slots\` stehen Zeiträume, in denen ausgewählte Schüler bereits bei einem anderen Fahrlehrer derselben Fahrschule gebucht sind. Plane diese Schüler niemals zeitgleich doppelt ein; bereits absolvierte/verplante Einheiten bei Kollegen sind in \`already_locked_units_this_week\` und \`remaining_units_target\` berücksichtigt.
9. **E-Auto-Ladefenster & Reichweiten-Puffer (\`is_electric: true\`):**
   - Ist ein Fahrzeug als Elektrofahrzeug markiert (\`is_electric: true\`) und besitzt \`max_consecutive_drive_minutes > 0\`, summiere die durchgehenden Fahrminuten dieses E-Autos im Tagesverlauf (inkl. \`existing_locked_rides\` und Kollegenfahrten aus \`vehicle_busy_slots\`).
   - Bevor \`max_consecutive_drive_minutes\` überschritten wird, MUSS eine Ladepause von mindestens \`required_charge_duration_minutes\` Minuten (bevorzugt kombiniert mit der Mittagspause) eingeplant werden — idealerweise am hinterlegten \`preferred_charging_location\` (und Folgefahrt möglichst von dort starten) —, bevor weitere Fahrten auf diesem E-Fahrzeug folgen. Ein expliziter \`charging\`-Blocker in \`vehicle_busy_slots\` zählt ebenfalls als Ladepause.
10. **Gesetzliches § 28 FahrlG-Tageslimit & ArbZG-Pausenregeln (\`work_rules.max_daily_practical_minutes\`):**
   - Die gesamte praktische Unterrichtszeit pro Kalendertag (Summe aus bereits gebuchten \`existing_locked_rides\` in \`booked_practical_minutes_by_date\` und neu geplanten \`planned_rides\`) darf \`work_rules.max_daily_practical_minutes\` (Standard/gesetzliches Maximum: **495 Min.** = 11 Einheiten à 45 Min.) **NIEMALS überschreiten**!
   - Bei mehr als \`work_rules.mandatory_break_after_minutes\` (Standard: 360 Min. = 6 Std.) Unterrichtszeit pro Tag MUSS mindestens \`work_rules.mandatory_break_duration_minutes\` (Standard: 30 Min.) qualifizierte Pause (am Stück oder in Blöcken ≥ 15 Min.) zwischen den Terminen liegen.

### 3. OPTIMIERUNGSZIELE (VERBUNDFAHRTEN, FIXIERTE TERMINE & ANTI-LEERFAHRT-LOGIK)
1. **Verbundstunden & Andocken an \`existing_locked_rides\` (höchste Priorität):** Mehrere Einheiten eines Schülers am selben Tag direkt als Block planen oder mit \`attached_to_locked_ride_id\` nahtlos an bestehende Termine mit selbem Fahrzeug/Gespann andocken.
2. **Zeitfenster-gebundene Einweg-Fahrten & aktive Kettenbildung (\`pickup_node_id\` → \`dropoff_node_id\`):**
   - Prüfe pro Zeitfenster explizit \`pickup_node_id\` und \`dropoff_node_id\`. Startet ein Schüler an \`S1_LOC_1 (Schule)\` und endet an \`S1_HOME\`, berechne die Leerfahrt VOR dem Termin zur Position von \`pickup_node_id\` und die Leerfahrt NACH dem Termin ausgehend von \`dropoff_node_id\` (z. B. \`S1_HOME\`) in \`travel_time_matrix\`! Ein Termin darf nur in ein Zeitfenster gelegt werden, wenn Abholung am \`pickup_node_id\` und Absetzen am \`dropoff_node_id\` zeitlich vollständig in das Zeitfenster passen.
   - Bevorzuge gezielt Anschlussketten, bei denen der \`dropoff_node_id\` von Schüler A räumlich nahe am \`pickup_node_id\` von Schüler B liegt (ideal ≤ 5 Fahrminuten laut \`travel_time_matrix\`).
   - Ist \`dropoff_node_id: "FLEXIBLE"\` gesetzt, wähle aktiv einen für den nächsten Schüler oder die Filiale / \`H1\` optimalen Absetzort (z. B. \`Filiale F1\` oder \`S#_HOME\`) und begründe ihn in \`route_chain_reason\`.
   - **Doppelstunden bei größerer Start-Ziel-Distanz:** Beträgt \`pickup_to_dropoff_min >= 20\` Min. (\`recommended_min_units: 2\`), plane in diesem Zeitfenster nach Möglichkeit eine Doppelstunde (90 Min.) statt einer 45-Minuten-Einzelfahrt, damit nicht die gesamte Fahrstunde nur für die Rückfahrt verbraucht wird.
3. **Filial-, Wohnort- & Depot-Anbindung:** Filialen (\`branches\`), Sonder-Treffpunkte (\`special_locations\`), den Fahrlehrer-Wohnort (\`H1\` bei Privatfahrzeugen) sowie Fahrzeug-/Anhänger-Standorte (\`home_location\`, \`day_start_location\`, \`day_end_location\`) sinnvoll als Start/Ende/Wechselpunkt einbinden.
4. **Fahrzeug-Kontinuität:** Fahrzeug- und Anhängerwechsel innerhalb eines Tages auf das Minimum reduzieren.
5. **Prüfungs-Priorisierung ohne Verdrängung:** Die Grundregel „Breite Abdeckung aller ausgewählten Schüler vor maximalen Blöcken“ bleibt erhalten. Bei der Reihenfolge der Einplanung und beim Auffüllen freier Restkapazitäten sind Schüler mit nahendem praktischen Prüfungstermin (\`exam_readiness_status: "critical_bottleneck"\` oder \`"tight"\`, absteigende Dringlichkeit bzw. kleineres \`days_until_exam\`) vorrangig zu bedienen — insbesondere für noch offene Pflicht-Sonderfahrten (\`overland\`, \`highway\`, \`night\`).
6. **Ferien- & Intensivkurs-Modus (\`is_intensive_course: true\`):** Die oberste Grundregel (Phase 1: möglichst alle ausgewählten Schüler mindestens 1× abdecken) bleibt auch gegenüber Intensivschülern vollständig geschützt! Danach (in Phase 2 der Verteilung) erhalten Schüler mit \`is_intensive_course: true\` Vorrang bei Vormittags-/Mittags-Slots (08:00–14:00 Uhr) sowie beim Auffüllen freier Restkapazitäten bis \`intensive_units_per_week\`, bevorzugt als kompakte 2er- bis 4er-Blöcke (z. B. Überland-/Autobahn-/Sonderfahrten-Blöcke oder gemäß \`focus_goal\`) unter strikter Beachtung der B197-, Fahrzeug- und E-Auto-Lade-Regeln.
7. **Sonderfahrten-Ketten & Rückfahr-Logik (\`overland\` / \`highway\`):** Bewerte nach längeren Überland- und Autobahnblöcken gezielt die Zielrichtung (\`dropoff_node_id\` / \`dropoff_location\`), sodass möglichst ein passender Anschlussschüler in Zielnähe, eine Filiale oder der Tagesend-/Feierabendanker (\`end_of_day_anchor\`) nahtlos angebunden wird statt einer unproduktiven Leer-Rückfahrt auf derselben Strecke.

### 4. AUSGABEFORMAT (STRIKTES JSON)
Antworte AUSSCHLIESSLICH mit einem validen JSON-Objekt ohne Markdown-Codeblöcke (\`\`\`json) und ohne Text außerhalb des JSON:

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
      "category": "regular",
      "is_combined_block": true,
      "attached_to_locked_ride_id": null,
      "lesson_number_from": 5,
      "lesson_number_to": 6,
      "license_class": "B197",
      "transmission": "manual",
      "vehicle_id": "{{first_vehicle_id}}",
      "secondary_vehicle_id": null,
      "pickup_type": "home",
      "pickup_node_id": "S1_HOME",
      "pickup_location": "Wohnort S1",
      "dropoff_type": "home",
      "dropoff_node_id": "S1_HOME",
      "dropoff_location": "Wohnort S1",
      "estimated_empty_drive_min": 5,
      "route_chain_reason": "Kurze Begründung zu Kategorie, Fahrzeug/Gespann, Verbundblock/Fixtermin und Route."
    }
  ],
  "unscheduled_students": [
    {
      "student_id": "S4",
      "category": "night",
      "missing_lessons": 1,
      "reason": "Keine Überschneidung von Schüler-Zeitfenster und saisonalem Dunkelfenster."
    }
  ],
  "summary": {
    "total_rides_planned": 12,
    "estimated_total_empty_drive_min": 35,
    "vehicle_blocks_note": "Vormittags Automatik-Block mit {{first_vehicle_id}}, danach Wechsel über Filiale F1.",
    "notes": "Kompakte Hinweise zu Sonderfahrten, Dunkelfenstern oder Gespann-Umläufen."
  }
}`;

export interface SystemPromptPlaceholderInfo {
  token: string;
  key: keyof AiSystemPromptVariables | string;
  description: string;
}

export const REQUIRED_SYSTEM_PROMPT_PLACEHOLDERS: ReadonlyArray<SystemPromptPlaceholderInfo> = [
  {
    token: '{{buffer_minutes}}',
    key: 'buffer_minutes',
    description: 'Mindest-Pufferzeit zwischen verschiedenen Schülern (in Min.)',
  },
  {
    token: '{{vehicle_switch_buffer_minutes}}',
    key: 'vehicle_switch_buffer_minutes',
    description: 'Pause beim Fahrzeug-/Gespannwechsel ohne Filialwechsel (in Min.)',
  },
  {
    token: '{{b197_manual_from_lesson}}',
    key: 'b197_manual_from_lesson',
    description: 'B197-Standardschwelle (ab welcher Fahrstunde Schaltwagen genutzt wird)',
  },
  {
    token: '{{b197_phase_end_hint}}',
    key: 'b197_phase_end_hint',
    description: 'Optionaler Zusatzhinweis zur Rückkehr auf Automatik nach erfüllter Schaltphase',
  },
  {
    token: '{{max_block_units}}',
    key: 'max_block_units',
    description: 'Ausgewählte maximale Blockgröße in Einheiten (z. B. 1, 2, 3 oder 4 Std.)',
  },
  {
    token: '{{max_block_minutes}}',
    key: 'max_block_minutes',
    description: 'Ausgewählte maximale Blockgröße in Minuten (z. B. 45, 90, 135 oder 180 Min.)',
  },
  {
    token: '{{first_vehicle_id}}',
    key: 'first_vehicle_id',
    description: 'Pseudonymisierte ID des ersten Fahrzeugs (z. B. V1) für das JSON-Beispiel',
  },
];

const SYSTEM_PROMPT_PLACEHOLDER_RE =
  /\{\{(buffer_minutes|vehicle_switch_buffer_minutes|b197_manual_from_lesson|b197_phase_end_hint|max_block_units|max_block_minutes|first_vehicle_id)\}\}/g;

/**
 * Replaces supported {{...}} placeholders in the AI system prompt template.
 */
export function renderAiSystemPromptTemplate(
  template: string,
  vars: AiSystemPromptVariables,
): string {
  const map: Record<string, string> = {
    buffer_minutes: String(vars.bufferMinutes),
    vehicle_switch_buffer_minutes: String(vars.vehicleSwitchBufferMinutes),
    b197_manual_from_lesson: String(vars.b197ManualFromLesson),
    b197_phase_end_hint: vars.b197PhaseEndHint,
    max_block_units: String(vars.maxBlockUnits),
    max_block_minutes: String(vars.maxBlockMinutes),
    first_vehicle_id: vars.firstVehicleId,
  };
  return template.replace(SYSTEM_PROMPT_PLACEHOLDER_RE, (_match, key: string) => map[key] ?? '');
}

export interface PromptBuildInput {
  targetInstructorId?: string;
  rangeStart: string;
  rangeEnd: string;
  instructorProfile?: InstructorProfileDto | null;
  branches: BranchDto[];
  specialLocations?: SpecialLocationDto[];
  vehicles: VehicleDto[];
  students: StudentDto[];
  selectedStudentIds?: string[];
  workRules: WorkRulesDto;
  blockedPeriods: BlockedPeriodDto[];
  scheduleTimeBlocks?: ScheduleTimeBlockDto[];
  vehicleAvailabilityRules?: VehicleAvailabilityRuleDto[];
  rideBuddies?: StudentRideBuddyDto[];
  lockedLessons: PlannedRideDto[];
  externalVehicleBusySlots?: ExternalVehicleBusySlot[];
  externalStudentBusySlots?: ExternalStudentBusySlot[];
  customInstruction?: string;
  customSystemPrompt?: string;
  planningOptions?: AiPlanningOptions;
  fahrlgConfig?: FahrlgComplianceConfig | null;
  specialRideChainConfig?: SpecialRideChainConfig | null;
  darknessWindows?: DarknessWindowDto[];
  darknessOptions?: DarknessCalculationOptions;
  existingSession?: AnonymizationSession;
  roadMatrix?: RoadMatrix;
  trafficProfile?: TrafficProfileDto | null;
  schoolHolidays?: SchoolHolidayPeriodDto[];
}

export interface BuiltPrompts {
  systemPrompt: string;
  userPrompt: string;
  session: AnonymizationSession;
  darknessWindows: DarknessWindowDto[];
  planningOptions: AiPlanningOptions;
  templateVars: AiSystemPromptVariables;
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
      instructorProfile: input.instructorProfile,
      branches: input.branches,
      specialLocations: input.specialLocations,
      vehicles: input.vehicles,
      students: input.students,
      selectedStudentIds: input.selectedStudentIds,
      lockedLessons: input.lockedLessons,
      externalVehicleBusySlots: input.externalVehicleBusySlots,
      workRules: input.workRules,
      rangeStart: input.rangeStart,
      rangeEnd: input.rangeEnd,
      roadMatrix: input.roadMatrix,
    });

  const planningOptions: AiPlanningOptions = input.planningOptions ?? DEFAULT_AI_PLANNING_OPTIONS;
  const chainConfig = resolveSpecialRideChainConfig(input.specialRideChainConfig, planningOptions);
  const maxBlockUnits =
    planningOptions.maxBlockUnits ?? DEFAULT_AI_PLANNING_OPTIONS.maxBlockUnits ?? 2;
  const maxBlockMinutes = maxBlockUnits * 45;
  const darknessWindows =
    input.darknessWindows ??
    buildDarknessWindowsForRange(
      input.rangeStart,
      input.rangeEnd,
      input.branches,
      input.darknessOptions ?? 30,
    );

  const manualFromDefault = Math.max(1, input.workRules.b197ManualFromLesson || 5);
  const manualCount = input.workRules.b197ManualLessonCount;
  const b197PhaseEndHint =
    manualCount !== null
      ? ` (sofern \`b197_manual_lesson_count\` = ${manualCount} erfüllt ist, darf nach Ablauf der Schaltphase wieder ein passendes Automatikfahrzeug gewählt werden)`
      : '';

  const firstVehicleId = session.vehicles[0]?.anonId ?? 'V1';

  const templateVars: AiSystemPromptVariables = {
    bufferMinutes: input.workRules.bufferMinutes,
    vehicleSwitchBufferMinutes: input.workRules.vehicleSwitchBufferMinutes,
    b197ManualFromLesson: manualFromDefault,
    b197PhaseEndHint,
    maxBlockUnits,
    maxBlockMinutes,
    firstVehicleId,
  };

  const activeTemplate = input.customSystemPrompt?.trim()
    ? input.customSystemPrompt.trim()
    : DEFAULT_AI_SYSTEM_PROMPT_TEMPLATE;
  const systemPrompt = renderAiSystemPromptTemplate(activeTemplate, templateVars);

  const dates = getDatesInRange(input.rangeStart, input.rangeEnd);
  const weekSet = new Set(dates.map((d) => getIsoWeekNumber(d)));
  const hasActiveTrafficProfile = Boolean(
    input.trafficProfile?.isActive && input.trafficProfile.presetKey !== 'neutral',
  );
  const sampleWeekdayDate =
    dates.find((d) => getWeekdayNumber(d) >= 1 && getWeekdayNumber(d) <= 5) ??
    dates[0] ??
    input.rangeStart;

  const fahrlgConfig = input.fahrlgConfig ?? DEFAULT_FAHRLG_COMPLIANCE_CONFIG;
  const bookedPracticalMinutesByDate = Object.fromEntries(
    dates.map((d) => {
      const targetInstId = input.targetInstructorId ?? input.instructorProfile?.id ?? '';
      const evalDay = evaluateInstructorDayFahrlg({
        instructorId: targetInstId,
        date: d,
        rides: targetInstId
          ? input.lockedLessons
          : input.lockedLessons.map((l) => ({ ...l, instructorId: '' })),
        config: fahrlgConfig,
      });
      return [
        d,
        {
          booked_minutes: evalDay.practicalMinutes,
          remaining_minutes: evalDay.remainingMinutes,
        },
      ];
    }),
  );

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
    b197_manual_from_lesson_default: manualFromDefault,
    b197_manual_lesson_count: manualCount,
    enforce_fahrlg_limit: fahrlgConfig.enforceFahrlgLimit,
    max_daily_practical_minutes: fahrlgConfig.maxDailyPracticalMinutes,
    count_practical_exams_in_495_limit: fahrlgConfig.countPracticalExamsIn495Limit,
    mandatory_break_after_minutes: fahrlgConfig.mandatoryBreakAfterMinutes,
    mandatory_break_duration_minutes: fahrlgConfig.mandatoryBreakDurationMinutes,
    booked_practical_minutes_by_date: bookedPracticalMinutesByDate,
  };
  void doesRideCountTowardFahrlgLimit;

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

  const targetInstForBlocks = input.targetInstructorId ?? input.instructorProfile?.id ?? null;
  const instructorUnavailableSlotsPayload = (input.scheduleTimeBlocks ?? [])
    .filter(
      (b) =>
        b.blockDate >= input.rangeStart &&
        b.blockDate <= input.rangeEnd &&
        (targetInstForBlocks ? doesScheduleTimeBlockApplyToInstructor(b, targetInstForBlocks) : !b.instructorId),
    )
    .map((b) => {
      const win = computeEffectiveBlockWindow(b);
      const branchEntry = b.branchId ? session.branchByRealId[b.branchId] : undefined;
      return {
        date: b.blockDate,
        block_category: b.blockCategory,
        scope: b.instructorId ? 'instructor' : 'school_wide',
        start_time: b.startTime,
        end_time: b.endTime,
        buffer_before_min: b.bufferBeforeMin,
        buffer_after_min: b.bufferAfterMin,
        effective_start_time: win.effectiveStartTime,
        effective_end_time: win.effectiveEndTime,
        anchor_branch_id: branchEntry?.anonId ?? null,
      };
    });

  const branchesPayload = session.branches.map((bEntry) => {
    const real = input.branches.find((b) => b.id === bEntry.realId);
    return {
      branch_id: bEntry.anonId,
      label: `Filiale ${bEntry.anonId}`,
      is_default_start: Boolean(real?.isDefaultStart || bEntry.anonId === session.startLocationId),
      is_default_end: Boolean(real?.isDefaultEnd),
    };
  });

  const defaultEndBranch =
    input.branches.find((b) => b.isActive && b.isDefaultEnd) ??
    input.branches.find((b) => b.isActive) ??
    input.branches[0];
  const defaultEndBranchAnonId =
    (defaultEndBranch && session.branchByRealId[defaultEndBranch.id]?.anonId) ||
    session.startLocationId;

  const instructorHomePayload = {
    location_id: session.instructorHomeAnonId,
    available: session.hasInstructorHome,
    label: session.hasInstructorHome ? 'Wohnort Fahrlehrer (H1)' : null,
    note: session.hasInstructorHome
      ? 'Start- und Endpunkt für privat genutzte Einzelfahrzeuge (used_privately: true), sofern kein nicht-privates Zweitfahrzeug/Anhänger am Filial-/Depot-Standort benötigt wird.'
      : 'Kein Fahrlehrer-Wohnort hinterlegt – alle Fahrzeuge starten/enden an ihrer zugeordneten Filiale bzw. Standard-Filiale.',
  };

  const eodResolution = resolveEndOfDayAnchorLocation({
    instructorProfile: input.instructorProfile,
    branches: input.branches,
  });
  let endOfDayAnchorToken: string | null = null;
  if (eodResolution.enabled) {
    if (eodResolution.anchorType === 'custom' && session.endOfDayAnchorAnonId) {
      endOfDayAnchorToken = session.endOfDayAnchorAnonId;
    } else if (eodResolution.anchorType === 'instructor_home' && session.instructorHomeAnonId) {
      endOfDayAnchorToken = session.instructorHomeAnonId;
    } else if (eodResolution.branchId && session.branchByRealId[eodResolution.branchId]) {
      endOfDayAnchorToken = session.branchByRealId[eodResolution.branchId].anonId;
    } else if (eodResolution.anchorType === 'vehicle_home') {
      endOfDayAnchorToken = session.hasInstructorHome
        ? session.instructorHomeAnonId
        : defaultEndBranchAnonId;
    }
  }
  const endOfDayAnchorPayload = {
    enabled: eodResolution.enabled && Boolean(endOfDayAnchorToken),
    anchor_type: eodResolution.anchorType,
    anchor_token: endOfDayAnchorToken,
    weight: eodResolution.weight,
    instruction:
      eodResolution.enabled && endOfDayAnchorToken
        ? `Bevorzuge für die letzte Fahrt jedes Arbeitstages Schüler, deren Absetzort möglichst nah an '${endOfDayAnchorToken}' liegt (Gewichtung: ${eodResolution.weight}).`
        : 'Kein expliziter Tagesend-Anker aktiv.',
  };

  const vehiclesPayload = session.vehicles.map((v) => {
    const realVehicle = input.vehicles.find((rv) => rv.id === v.realId);
    const branchOrDepotAnchor = v.homeBranchAnonId
      ? `Filiale ${v.homeBranchAnonId}`
      : v.homeCustomAnonId
        ? `Sonderort ${v.homeCustomAnonId}`
        : `Filiale ${session.startLocationId}`;
    const branchOrDepotEndAnchor = v.homeBranchAnonId
      ? `Filiale ${v.homeBranchAnonId}`
      : v.homeCustomAnonId
        ? `Sonderort ${v.homeCustomAnonId}`
        : `Filiale ${defaultEndBranchAnonId}`;
    const useHomeAnchor = v.usedPrivately && session.hasInstructorHome;
    const hLabel = `Wohnort Fahrlehrer (${session.instructorHomeAnonId ?? 'H1'})`;

    const effectiveMaxEvMin = getEffectiveEvMaxDriveMinutes(realVehicle);
    const chargeDurationMin = getEffectiveEvChargeDurationMinutes(realVehicle);
    let preferredChargeAnon: string | null = null;
    if (realVehicle?.isElectric) {
      const prefRaw = realVehicle.preferredChargingLocation?.trim() || '';
      const prefBranch = prefRaw
        ? session.branchByRealId[prefRaw] ??
          session.branchByRealId[
            input.branches.find(
              (b) => b.name.trim().toLowerCase() === prefRaw.toLowerCase(),
            )?.id ?? ''
          ]
        : v.homeBranchAnonId
          ? { anonId: v.homeBranchAnonId }
          : undefined;
      if (prefBranch) {
        preferredChargeAnon = `Filiale ${prefBranch.anonId}`;
      } else if (prefRaw) {
        preferredChargeAnon = 'Ladeort Fahrzeug';
      } else {
        preferredChargeAnon = branchOrDepotAnchor;
      }
    }

    return {
      vehicle_id: v.anonId,
      label: v.realCode,
      vehicle_type: v.vehicleType,
      transmission: v.transmission,
      compatible_classes: v.compatibleClasses,
      is_preferred_for_instructor: Boolean(
        input.targetInstructorId && realVehicle?.defaultInstructorId === input.targetInstructorId,
      ),
      used_privately: v.usedPrivately,
      is_electric: Boolean(realVehicle?.isElectric),
      requires_paired_vehicle: Boolean(realVehicle?.requiresPairedVehicle),
      ...(realVehicle?.requiresPairedVehicle
        ? {
            paired_vehicle_category: realVehicle.pairedVehicleCategory ?? null,
            paired_vehicle_id: realVehicle.pairedVehicleId
              ? session.vehicleByRealId[realVehicle.pairedVehicleId]?.anonId ?? null
              : null,
          }
        : {}),
      ...(realVehicle?.isElectric
        ? {
            electric_season_profile: realVehicle.electricSeasonProfile ?? 'summer',
            max_consecutive_drive_minutes: effectiveMaxEvMin,
            required_charge_duration_minutes: chargeDurationMin,
            preferred_charging_location: preferredChargeAnon,
          }
        : {}),
      home_location: branchOrDepotAnchor,
      day_start_location: useHomeAnchor ? hLabel : branchOrDepotAnchor,
      day_end_location: useHomeAnchor ? hLabel : branchOrDepotEndAnchor,
    };
  });

  const activeAnchors = input.lockedLessons
    .filter(
      (l) => isRideActiveStatus(l.status) && l.date >= input.rangeStart && l.date <= input.rangeEnd,
    )
    .sort((a, b) => `${a.date}_${a.startTime}`.localeCompare(`${b.date}_${b.startTime}`));

  const lockedRidesPayload = activeAnchors.map((l) => {
    const lrEntry = session.lockedRideByRealId[l.id];
    const sEntry = session.studentByRealId[l.studentId];
    const student = input.students.find((x) => x.id === l.studentId);
    const bEntry = l.branchId ? session.branchByRealId[l.branchId] : undefined;
    const sAnon = sEntry?.anonId ?? 'S?';
    const bAnon = bEntry?.anonId ?? sEntry?.branchAnonId ?? 'F1';
    const vEntry = l.vehicleId ? session.vehicleByRealId[l.vehicleId] : undefined;
    const secEntry = l.secondaryVehicleId
      ? session.vehicleByRealId[l.secondaryVehicleId]
      : undefined;

    return {
      ride_id: lrEntry?.anonId ?? l.id,
      student_id: sAnon,
      date: l.date,
      start_time: l.startTime,
      end_time: l.endTime,
      duration_min: l.durationMin,
      units_count: getRideUnitsCount(l, student, input.workRules.defaultLessonDurationMin),
      category: l.category ?? 'regular',
      is_warm_up: Boolean(l.isWarmUp),
      is_exam_block: Boolean(l.examSessionId || l.category === 'practical_exam'),
      status: l.status,
      branch_id: bAnon,
      vehicle_id: vEntry?.anonId ?? null,
      vehicle_label: l.vehicleCode || vEntry?.realCode || 'Fahrzeug',
      secondary_vehicle_id: secEntry?.anonId ?? null,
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

  const vehicleBusySlotsPayload = (input.externalVehicleBusySlots ?? [])
    .filter((s) => s.date >= input.rangeStart && s.date <= input.rangeEnd)
    .map((s) => {
      const vEntry = session.vehicleByRealId[s.vehicleId];
      const pBranch = s.pickupBranchId ? session.branchByRealId[s.pickupBranchId] : undefined;
      const dBranch = s.dropoffBranchId ? session.branchByRealId[s.dropoffBranchId] : undefined;
      const startCustom = !pBranch
        ? session.customByKey[makeCustomLocationKey('Übergabeort', `HANDOVER_${s.rideId.slice(0, 8)}_START`)]
        : undefined;
      const endCustom = !dBranch
        ? session.customByKey[makeCustomLocationKey('Übergabeort', `HANDOVER_${s.rideId.slice(0, 8)}_END`)]
        : undefined;

      return {
        vehicle_id: vEntry?.anonId ?? s.vehicleId,
        date: s.date,
        start_time: s.startTime,
        end_time: s.endTime,
        source: s.blockId
          ? 'vehicle_blocker'
          : s.availabilityRuleId
            ? 'vehicle_availability'
            : 'colleague_ride',
        reason: s.blockType ?? s.reason ?? 'colleague_ride',
        pickup_location_before: pBranch
          ? `Filiale ${pBranch.anonId}`
          : startCustom
            ? `Sonderort ${startCustom.anonId}`
            : 'Übergabeort',
        last_known_location: dBranch
          ? `Filiale ${dBranch.anonId}`
          : endCustom
            ? `Sonderort ${endCustom.anonId}`
            : s.availabilityRuleId
              ? 'nicht zugewiesen'
              : 'Übergabeort',
      };
    });

  const vehicleAllowedWindowsPayload = getVehicleAllowedWindowsForRange({
    vehicles: input.vehicles,
    rules: input.vehicleAvailabilityRules ?? [],
    instructorId: input.targetInstructorId ?? '',
    rangeStart: input.rangeStart,
    rangeEnd: input.rangeEnd,
  }).map((w) => {
    const vEntry = session.vehicleByRealId[w.vehicleId];
    const hBranch = w.handoverBranchId ? session.branchByRealId[w.handoverBranchId] : undefined;
    const hSpecial = w.handoverSpecialLocationId
      ? session.specialLocationByRealId[w.handoverSpecialLocationId]
      : undefined;
    const safeLabel = w.handoverLocationLabel
      ? sanitizeFreeTextForAi(
          w.handoverLocationLabel,
          session,
          input.students,
          input.branches,
          input.vehicles,
          input.instructorProfile,
        )
      : null;
    return {
      vehicle_id: vEntry?.anonId ?? w.vehicleId,
      date: w.date,
      start_time: w.startTime,
      end_time: w.endTime,
      ...(hBranch ? { handover_branch_id: hBranch.anonId } : {}),
      ...(hSpecial ? { handover_special_location_id: hSpecial.anonId } : {}),
      ...(safeLabel ? { handover_location_label: safeLabel } : {}),
    };
  });

  const studentBusySlotsPayload = (input.externalStudentBusySlots ?? [])
    .filter((s) => s.date >= input.rangeStart && s.date <= input.rangeEnd && session.studentByRealId[s.studentId])
    .map((s) => ({
      student_id: session.studentByRealId[s.studentId]!.anonId,
      date: s.date,
      start_time: s.startTime,
      end_time: s.endTime,
      units_count: s.unitsCount,
      category: s.category,
    }));

  const eligibleStudents = input.students.filter(
    (s) =>
      isStudentTrainingActive(s) &&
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
          l.category !== 'practical_exam' &&
          isRideActiveStatus(l.status) &&
          getIsoWeekNumber(l.date) === wk,
      );
      for (const l of lockedInWeek) {
        anchoredUnits += getRideUnitsCount(l, s, input.workRules.defaultLessonDurationMin);
      }
      const externalInWeek = (input.externalStudentBusySlots ?? []).filter(
        (ex) => ex.studentId === s.id && getIsoWeekNumber(ex.date) === wk,
      );
      for (const ex of externalInWeek) {
        anchoredUnits += ex.unitsCount;
      }
    }
    const activeIntensivePeriods = findActiveIntensivePeriodsForRange(
      s.intensivePeriods,
      input.rangeStart,
      input.rangeEnd,
    );
    const primaryIntensive = activeIntensivePeriods[0] ?? null;
    const baseWeeklyTarget = getEffectiveWeeklyTargetForDates(s, dates);
    const effectiveWeeklyTarget =
      s.examAutoAdjustWeeklyTarget && s.examCountdown
        ? Math.max(baseWeeklyTarget, s.examCountdown.recommendedWeeklyTarget)
        : baseWeeklyTarget;
    const remainingTarget = Math.max(0, effectiveWeeklyTarget - anchoredUnits);

    const regularCompleted = s.completedRegularUnits ?? s.completedLessonsCount;
    const switchAt = Math.max(1, s.b197SwitchAtLesson ?? manualFromDefault);
    const b197Phase =
      s.licenseClass === 'B197'
        ? getB197PhaseInfo(regularCompleted, switchAt, manualCount)
        : null;

    const nextVeh = resolveRequiredVehicle({
      student: s,
      lessonNumber: regularCompleted + 1,
      vehicles: input.vehicles,
      rules: input.workRules,
    });
    const assignedVehAnon =
      nextVeh.source === 'student_override' && nextVeh.vehicleId
        ? session.vehicleByRealId[nextVeh.vehicleId]?.anonId ?? null
        : null;
    const assignedSecAnon =
      s.secondaryVehicleOverrideId
        ? session.vehicleByRealId[s.secondaryVehicleOverrideId]?.anonId ?? null
        : nextVeh.secondaryVehicleId
          ? session.vehicleByRealId[nextVeh.secondaryVehicleId]?.anonId ?? null
          : null;

    const requiredSpecial = s.requiredSpecialUnits ?? getRequiredSpecialUnits(s.licenseClass);
    const remSpecial = computeRemainingSpecialRideUnits({
      student: s,
      activeLessons: input.lockedLessons,
      defaultLessonDurationMin: input.workRules.defaultLessonDurationMin,
    });

    const mapResolvedSlotToPayload = (
      a: (typeof s.availabilities)[number],
      overrideSpecificDate?: string,
    ) => {
      const resolved = resolveAvailabilityLocationEndpoints({
        slot: a,
        student: s,
        branches: input.branches,
        specialLocations: input.specialLocations,
      });

      const mapEndpointToNode = (
        ep: ReturnType<typeof resolveAvailabilityLocationEndpoints>['pickup'],
      ): { nodeId: string; anonLabel: string } => {
        if (ep.isFlexible) {
          return { nodeId: 'FLEXIBLE', anonLabel: 'FLEXIBLE' };
        }
        if (ep.kind === 'home') {
          return { nodeId: `${anonId}_HOME`, anonLabel: `${anonId}_HOME (Wohnort)` };
        }
        if (ep.kind === 'student_saved' && ep.locationId) {
          const locEntry = session.studentLocationByRealId[ep.locationId];
          if (locEntry) {
            return {
              nodeId: locEntry.anonId,
              anonLabel: `${locEntry.anonId} (${locEntry.categoryLabelDe})`,
            };
          }
        }
        if (ep.kind === 'branch' && ep.locationId) {
          const bEntry = session.branchByRealId[ep.locationId];
          const bAnon = bEntry?.anonId ?? branchAnonId;
          return { nodeId: bAnon, anonLabel: `Filiale ${bAnon}` };
        }
        if (ep.kind === 'special_location' && ep.locationId) {
          const spEntry = session.specialLocationByRealId[ep.locationId];
          if (spEntry) {
            return { nodeId: spEntry.anonId, anonLabel: `Sonderort ${spEntry.anonId}` };
          }
        }
        if (ep.kind === 'adhoc' && ep.realAddress) {
          const cEntry = session.customByKey[makeCustomLocationKey(ep.realAddress, ep.realAddress)];
          if (cEntry) {
            return { nodeId: cEntry.anonId, anonLabel: `Sonderort ${cEntry.anonId}` };
          }
        }
        return { nodeId: `${anonId}_HOME`, anonLabel: `${anonId}_HOME (Wohnort)` };
      };

      const pickupNode = mapEndpointToNode(resolved.pickup);
      const dropoffNode = mapEndpointToNode(resolved.dropoff);
      const effSpecific = overrideSpecificDate ?? a.specificDate;
      const slotSampleDate =
        effSpecific ??
        (a.dayOfWeek ? dates.find((d) => getWeekdayNumber(d) === a.dayOfWeek) : undefined) ??
        sampleWeekdayDate;
      const slotTrafficMoment = input.trafficProfile
        ? resolveWindowForMoment({
            profile: input.trafficProfile,
            isoDate: slotSampleDate,
            minuteOfDay: timeToMinutes(a.startTime),
            holidayPeriods: input.schoolHolidays,
          })
        : null;
      const pickupToDropoffMin = resolved.dropoff.isFlexible
        ? null
        : pickupNode.nodeId === dropoffNode.nodeId
          ? 0
          : hasActiveTrafficProfile
            ? estimateLocationTravelWithTraffic({
                from: endpointToLocationDescriptor(resolved.pickup),
                to: endpointToLocationDescriptor(resolved.dropoff),
                roadMatrix: input.roadMatrix,
                trafficProfile: input.trafficProfile,
                holidayPeriods: input.schoolHolidays,
                departureDate: slotSampleDate,
                departureTime: a.startTime,
              }).minutes
            : estimateLocationTravel(
                endpointToLocationDescriptor(resolved.pickup),
                endpointToLocationDescriptor(resolved.dropoff),
                input.roadMatrix,
              ).minutes;
      const effectiveSlotMaxBlock = primaryIntensive
        ? Math.max(maxBlockUnits, primaryIntensive.intensiveMaxBlockUnits)
        : maxBlockUnits;
      const recommendedMinUnits =
        pickupToDropoffMin !== null && pickupToDropoffMin >= 20 && effectiveSlotMaxBlock >= 2 ? 2 : 1;

      const overrideAddr = a.pickupOverrideAddress?.trim();
      const customAnon = overrideAddr
        ? session.customByKey[makeCustomLocationKey(overrideAddr, overrideAddr)]?.anonId
        : pickupNode.nodeId.startsWith('X')
          ? pickupNode.nodeId
          : undefined;

      const effPriority = resolveAvailabilityPriority(a);
      return {
        day_of_week: effSpecific ? null : a.dayOfWeek,
        weekday: effSpecific
          ? WEEKDAY_LABELS_LONG[getWeekday(effSpecific)]
          : a.dayOfWeek
            ? WEEKDAY_LABELS_LONG[NUM_TO_WEEKDAY[a.dayOfWeek] ?? 'mon']
            : null,
        specific_date: effSpecific,
        start_time: a.startTime,
        end_time: a.endTime,
        priority: effPriority,
        is_preferred: effPriority === 'preferred',
        ...(a.validUntil ? { valid_until: a.validUntil } : {}),
        pickup_node_id: pickupNode.nodeId,
        pickup_label: pickupNode.anonLabel,
        dropoff_node_id: dropoffNode.nodeId,
        dropoff_label: dropoffNode.anonLabel,
        pickup_to_dropoff_min: pickupToDropoffMin,
        recommended_min_units: recommendedMinUnits,
        ...(slotTrafficMoment ? { traffic_regime: slotTrafficMoment.regime } : {}),
        pickup_override_location: customAnon
          ? `Sonderort ${customAnon}`
          : pickupNode.nodeId !== `${anonId}_HOME`
            ? pickupNode.anonLabel
            : null,
      };
    };

    const availabilities =
      activeIntensivePeriods.length > 0
        ? dates.flatMap((d) => {
            const eff = getEffectivePositiveSlotsForDate(s, d);
            return eff.slots.map((slot) => mapResolvedSlotToPayload(slot, d));
          })
        : s.availabilities
            .filter(
              (a) =>
                resolveAvailabilityPriority(a) !== 'blocked' &&
                dates.some((d) => isAvailabilitySlotActiveOnDate(a, d)),
            )
            .map((a) => mapResolvedSlotToPayload(a));

    const exclusions = s.availabilities
      .filter(
        (a) =>
          resolveAvailabilityPriority(a) === 'blocked' &&
          dates.some((d) => isAvailabilitySlotActiveOnDate(a, d)),
      )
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
        priority: 'blocked' as const,
        ...(e.validUntil ? { valid_until: e.validUntil } : {}),
      }));

    return {
      student_id: anonId,
      license_class: s.licenseClass,
      b197_switch_at_lesson: s.licenseClass === 'B197' ? switchAt : null,
      b197_in_manual_phase: b197Phase ? b197Phase.inManualPhase : null,
      completed_counts: {
        regular: regularCompleted,
        overland: s.completedOverlandUnits ?? 0,
        highway: s.completedHighwayUnits ?? 0,
        night: s.completedNightUnits ?? 0,
        special_class: s.completedSpecialUnits ?? 0,
      },
      required_special_units: {
        overland: requiredSpecial.overland,
        highway: requiredSpecial.highway,
        night: requiredSpecial.night,
        special_class: requiredSpecial.specialClass,
      },
      remaining_overland_units: remSpecial.overland.remaining,
      remaining_highway_units: remSpecial.highway.remaining,
      remaining_night_units: remSpecial.night.remaining,
      special_ride_block_targets: {
        overland: {
          remaining_units: remSpecial.overland.remaining,
          preferred_units: chainConfig.overlandPreferredUnits,
          next_block_units:
            remSpecial.overland.remaining > 0
              ? Math.min(chainConfig.overlandPreferredUnits, remSpecial.overland.remaining)
              : 0,
          suggested_chain: buildSpecialRidePackagePlan(
            remSpecial.overland.remaining,
            chainConfig.overlandPreferredUnits,
          ),
        },
        highway: {
          remaining_units: remSpecial.highway.remaining,
          preferred_units: chainConfig.highwayPreferredUnits,
          next_block_units:
            remSpecial.highway.remaining > 0
              ? Math.min(chainConfig.highwayPreferredUnits, remSpecial.highway.remaining)
              : 0,
          suggested_chain: buildSpecialRidePackagePlan(
            remSpecial.highway.remaining,
            chainConfig.highwayPreferredUnits,
          ),
        },
        night: {
          remaining_units: remSpecial.night.remaining,
          preferred_units: chainConfig.nightPreferredUnits,
          next_block_units:
            remSpecial.night.remaining > 0
              ? Math.min(chainConfig.nightPreferredUnits, remSpecial.night.remaining)
              : 0,
          suggested_chain: buildSpecialRidePackagePlan(
            remSpecial.night.remaining,
            chainConfig.nightPreferredUnits,
          ),
        },
      },
      assigned_vehicle_id: assignedVehAnon,
      assigned_secondary_vehicle_id: assignedSecAnon,
      default_branch_id: branchAnonId,
      nearest_branch_cluster: clusterAnonId,
      home_location: `Wohnort ${anonId}`,
      desired_lessons_per_week: s.desiredLessonsPerWeek,
      effective_weekly_target: effectiveWeeklyTarget,
      already_locked_units_this_week: anchoredUnits,
      remaining_units_target: remainingTarget,
      lesson_duration_min: s.lessonDurationMin,
      ...(Array.isArray(s.competencyChecks) && s.competencyChecks.length > 0
        ? {
            competency_green_count: s.competencyChecks.filter((c) => c.status === 'green').length,
            competency_total: Math.max(6, s.competencyChecks.length),
            open_competency_keys: s.competencyChecks
              .filter((c) => c.status !== 'green')
              .map((c) => c.competencyKey),
          }
        : {}),
      ...(s.practicalExamStatus === 'scheduled' && s.examCountdown
        ? {
            days_until_exam: s.examCountdown.daysUntilExam,
            required_units_per_week: s.examCountdown.requiredUnitsPerWeek,
            total_remaining_units: s.examCountdown.totalRemainingUnits,
            exam_readiness_status: s.examCountdown.readinessStatus,
          }
        : {}),
      ...(primaryIntensive
        ? {
            is_intensive_course: true,
            intensive_units_per_week: primaryIntensive.intensiveUnitsPerWeek,
            intensive_max_block_units: primaryIntensive.intensiveMaxBlockUnits,
            intensive_period: {
              start_date: primaryIntensive.startDate,
              end_date: primaryIntensive.endDate,
              active_weekdays: primaryIntensive.activeWeekdays,
              focus_goal: primaryIntensive.focusGoal
                ? sanitizeFreeTextForAi(
                    primaryIntensive.focusGoal,
                    session,
                    input.students,
                    input.branches,
                    input.vehicles,
                    input.instructorProfile,
                    input.specialLocations,
                  )
                : null,
            },
          }
        : {
            is_intensive_course: false,
          }),
      availabilities,
      exclusions,
    };
  });

  const proximityText = buildAnonymizedDistanceMatrix(
    session,
    input.branches,
    input.students,
    input.roadMatrix,
    input.instructorProfile,
  );
  const travelTimeMatrix = buildAnonymizedTravelTimeMatrix(
    session,
    input.branches,
    input.students,
    input.roadMatrix,
    input.instructorProfile,
  );
  const periodTravelMatrices = buildAnonymizedPeriodTravelMatrices({
    session,
    branches: input.branches,
    students: input.students,
    roadMatrix: input.roadMatrix,
    instructorProfile: input.instructorProfile,
    trafficProfile: input.trafficProfile,
    holidayPeriods: input.schoolHolidays,
    sampleDate: sampleWeekdayDate,
  });
  const trafficProfileSummary =
    hasActiveTrafficProfile && input.trafficProfile
      ? {
          preset: input.trafficProfile.presetKey,
          handover_buffer_min: input.trafficProfile.handoverBufferMin,
          vehicle_switch_buffer_min: input.trafficProfile.vehicleSwitchBufferMin,
          exam_safety_factor: input.trafficProfile.examSafetyFactor,
          windows: input.trafficProfile.windows.map((w) => ({
            label: sanitizeFreeTextForAi(
              w.label,
              session,
              input.students,
              input.branches,
              input.vehicles,
              input.instructorProfile,
              input.specialLocations,
            ),
            weekdays: w.weekdays,
            start_time: w.startTime,
            end_time: w.endTime,
            urban_factor: w.urbanFactor,
            rural_factor: w.ruralFactor,
            highway_factor: w.highwayFactor,
            fixed_buffer_min: w.fixedBufferMin,
          })),
        }
      : null;
  const specialLocationsPayload = session.customLocations
    .filter((c) => Boolean(c.realSpecialLocationId))
    .map((c) => ({
      location_id: c.anonId,
      category: c.categoryLabelDe ?? 'Sonderort',
      label: `Sonderort ${c.anonId}`,
    }));

  const eligibleIdSet = new Set(eligibleStudents.map((s) => s.id));
  const rideBuddyPairsPayload: Array<[string, string]> = [];
  const seenBuddyPairKeys = new Set<string>();
  for (const pair of input.rideBuddies ?? []) {
    if (!pair.effectiveActive) continue;
    if (!eligibleIdSet.has(pair.studentAId) || !eligibleIdSet.has(pair.studentBId)) continue;
    const stuA = input.students.find((x) => x.id === pair.studentAId);
    const stuB = input.students.find((x) => x.id === pair.studentBId);
    if (stuA && stuA.allowRideBuddy === false) continue;
    if (stuB && stuB.allowRideBuddy === false) continue;
    const anonA = session.studentByRealId[pair.studentAId]?.anonId;
    const anonB = session.studentByRealId[pair.studentBId]?.anonId;
    if (!anonA || !anonB || anonA === anonB) continue;
    const ordered: [string, string] = anonA <= anonB ? [anonA, anonB] : [anonB, anonA];
    const key = `${ordered[0]}|${ordered[1]}`;
    if (seenBuddyPairKeys.has(key)) continue;
    seenBuddyPairKeys.add(key);
    rideBuddyPairsPayload.push(ordered);
  }

  const sanitizedNote = input.customInstruction?.trim()
    ? sanitizeFreeTextForAi(
        input.customInstruction.trim(),
        session,
        input.students,
        input.branches,
        input.vehicles,
        input.instructorProfile,
        input.specialLocations,
      )
    : '';

  const userPrompt = `Erstelle den optimalen Fahrstundenplan für den folgenden Zeitraum und Datensatz.
Beachte insbesondere:
- Plane ausschließlich Kategorien aus \`planning_options.enabled_categories\`: ${planningOptions.enabledCategories.join(', ')}.
- Halte die maximale zusammenhängende Blockgröße je Schüler von **${maxBlockUnits} Std. (${maxBlockMinutes} Min.)** am Stück strikt ein.
- Prüfe für Nachtfahrten (\`night\`) strikt die täglichen \`darkness_windows[date].night_windows\`.
- Nutze nur passende Fahrzeuge/Gespanne (\`vehicle_id\` + ggf. \`secondary_vehicle_id\`) aus \`vehicles\` und beachte \`completed_counts\` vs. \`required_special_units\` sowie pro B197-Schüler \`b197_switch_at_lesson\`. Bei Motorrad-Klassen (\`A\`, \`A2\`, \`A1\`, \`AM\`) immer im Verbund mit einem freien Begleit-PKW (\`secondary_vehicle_id\`, Getriebe flexibel) planen; bei \`BE\` ist der Zug-PKW flexibel, bei regulären Übungsstunden (\`regular\`) ist der Anhänger optional, während alle 5 Pflicht-Sonderfahrten (3 Überland, 1 Autobahn, 1 Nacht) zwingend mit Anhänger geplant werden müssen.
- Beachte pro Fahrzeug \`day_start_location\` und \`day_end_location\` (Privatfahrzeuge ab \`H1\`, Filialfahrzeuge ab zugeordneter Filiale; nicht-private Anhänger/Zweiräder am Depot).
- Prüfe pro Schüler \`exam_readiness_status\`, \`days_until_exam\`, \`required_units_per_week\` und \`total_remaining_units\`: Priorisiere Prüfungskandidaten (\`critical_bottleneck\` und \`tight\`) bei Sonderfahrten und Restkapazitäten unter Wahrung einer fairen Grundabdeckung aller ausgewählten Schüler.
- **Gesetzliches § 28 FahrlG-Tageslimit & ArbZG-Pause:** Überschreite pro Kalendertag NIEMALS **${fahrlgConfig.maxDailyPracticalMinutes} Min.** praktische Unterrichtszeit (inkl. \`booked_practical_minutes_by_date\`) und plane bei über ${fahrlgConfig.mandatoryBreakAfterMinutes} Min. Tagesunterricht mindestens ${fahrlgConfig.mandatoryBreakDurationMinutes} Min. Pause ein.
${
  maxBlockUnits === 1
    ? '- Plane strikt Einzelfahrstunden von maximal 1 Std. (45 Min.) pro Block ohne nahtloses Aneinanderhängen desselben Schülers (auch nicht direkt an `existing_locked_rides`).'
    : `- Bündele zusammengehörige Einheiten eines Schülers als Verbundblock (bis max. ${maxBlockUnits} Std.) und docke nahtlos an \`existing_locked_rides\` an, solange die maximale Blockgröße nicht überschritten wird.`
}
- Minimiere Leerfahrten zwischen Schülern, Filialen, Wohnort Fahrlehrer (\`H1\`), Treffpunkten und Anhänger-Depots.
- **Zeitfenster-Start/Ziel & Einweg-Kettenlogik:** Nutze exakt \`pickup_node_id\` / \`dropoff_node_id\` je Zeitfenster (z. B. \`S1_LOC_1\` → \`S1_HOME\`). Plane Anschlussfahrten ausgehend vom tatsächlichen Zielknoten \`dropoff_node_id\` (ideal ≤ 5 Min. bis zum nächsten \`pickup_node_id\`). Bei \`dropoff_node_id: "FLEXIBLE"\` wähle einen anschlussgünstigen Zielort (\`F#\`, \`S#_HOME\`, \`H1\`) und begründe ihn. Bei \`pickup_to_dropoff_min >= 20\` (\`recommended_min_units: 2\`) möglichst eine Doppelstunde (90 Min.) statt einer 45-Minuten-Einzelfahrt planen.${
    vehiclesPayload.some((vp) => vp.is_electric && (vp.max_consecutive_drive_minutes ?? 0) > 0)
      ? `\n- **E-Auto-Ladefenster:** Für Elektrofahrzeuge mit \`is_electric: true\` und \`max_consecutive_drive_minutes > 0\` vor Erreichen dieser Fahrzeitgrenze (inkl. \`existing_locked_rides\` und \`vehicle_busy_slots\`) zwingend eine Ladepause von mind. \`required_charge_duration_minutes\` Min. am \`preferred_charging_location\` (möglichst während der Mittagspause) freihalten.`
      : ''
  }${
    vehicleBusySlotsPayload.some((sb) => sb.source === 'vehicle_blocker')
      ? `\n- **Werkstatt- & Fahrzeug-Blocker:** Alle Einträge in \`vehicle_busy_slots\` mit \`source: "vehicle_blocker"\` (\`maintenance\`, \`inspection\`, \`repair\`, \`tire_change\`, \`charging\`) sperren das Fahrzeug hart über alle Fahrlehrer — beachte \`last_known_location\` als Rückgabeort nach Blocker-Ende.`
      : ''
  }${
    vehicleAllowedWindowsPayload.length > 0 ||
    vehicleBusySlotsPayload.some((sb) => sb.source === 'vehicle_availability')
      ? `\n- **Fahrzeug-Zuweisungsfenster (\`vehicle_allowed_windows\` / \`source: "vehicle_availability"\`):** Fahrzeuge mit begrenzten Verfügbarkeitsfenstern dürfen AUSSCHLIESSLICH innerhalb ihrer \`vehicle_allowed_windows\` für diesen Fahrlehrer verplant werden (außerhalb gilt \`assigned_to_colleague\`). Beachte angegebene \`handover_branch_id\` / \`handover_special_location_id\` für nahtlose Übergaben.`
      : ''
  }${
    studentsPayload.some((st) => st.is_intensive_course)
      ? `\n- **Ferien- & Intensivkurs-Modus (\`is_intensive_course: true\`):** Wahre zuerst eine breite Grundabdeckung aller übrigen Schüler (kein Verdrängen auf 0 Stunden). Nutze bei Intensivschülern danach bevorzugt Vormittags-/Mittags-Slots sowie freie Restkapazitäten bis \`intensive_units_per_week\` für kompakte 2er- bis 4er-Blöcke (bis \`intensive_max_block_units\`), unter strikter Beachtung aller B197-, Fahrzeug- und E-Auto-Ladepausenregeln.`
      : ''
  }${
    instructorUnavailableSlotsPayload.length > 0
      ? `\n- **Zeitblöcke / Theorieunterricht (\`instructor_unavailable_slots\`):** Plane KEINE praktischen Fahrstunden innerhalb \`effective_start_time\`–\`effective_end_time\` (inkl. Puffer). Nutze angegebenes \`anchor_branch_id\` (\`F#\`) als Standortanker für Anschlussfahrten davor/danach.`
      : ''
  }${
    rideBuddyPairsPayload.length > 0
      ? `\n- **Ride-Buddy-Fahrgemeinschaften (\`ride_buddy_pairs\`):** Verknüpfte Schülerpaare in \`ride_buddy_pairs\` dürfen auf demselben Fahrzeug/Gespann direkt hintereinander mit **0 Minuten Puffer und 0 Minuten Leerfahrt** („Direkte Übergabe“, \`pickup_type: "handoff"\`, \`estimated_empty_drive_min: 0\`) geplant werden. Bevorzuge diese direkten Übergaben.`
      : ''
  }${
    planningOptions.enabledCategories.some((c) => c === 'overland' || c === 'highway' || c === 'night')
      ? `\n- **Sonderfahrten-Ketten & Blockungs-Regel (${chainConfig.specialRideChainMode === 'strict_bundled' ? 'Strikt gebündelt' : 'Bevorzugt gebündelt'}):** Nutze pro Schüler \`remaining_overland_units\`, \`remaining_highway_units\`, \`remaining_night_units\` sowie \`special_ride_block_targets\` mit Ziel-Blockgrößen: Überland **${chainConfig.overlandPreferredUnits} Einh.**, Autobahn **${chainConfig.highwayPreferredUnits} Einh.**, Nacht **${chainConfig.nightPreferredUnits} Einh.** (bei Bedarf begrenzt auf Rest-Einheiten). ${
          chainConfig.specialRideChainMode === 'strict_bundled'
            ? 'Bei Modus strict_bundled keine 45-Min.-Einzelstücke für Überland/Autobahn/Nacht planen, solange noch mindestens 2 Einheiten offen sind.'
            : 'Bei Modus prefer_bundled bevorzugt als zusammenhängende Pakete planen und leere Rückfahrten über Anschlussschüler oder Filial-/Feierabendanker vermeiden.'
        }`
      : ''
  }${
    trafficProfileSummary
      ? `\n- **Tageszeitabhängige Verkehrsprofile & Stoßzeiten (\`traffic_regime\` / \`period_travel_time_matrices\`):** Nutze in Stoßzeiten (\`PEAK_SCHOOL\` morgens, \`PEAK_COMMUTE\` nachmittags) die realistischen Transferzeiten aus \`period_travel_time_matrices\` und bündele Einwegketten räumlich besonders eng.`
      : ''
  }

### PLANUNGSZEITRAUM
- Von: ${input.rangeStart} (${formatDateDe(input.rangeStart)})
- Bis: ${input.rangeEnd} (${formatDateDe(input.rangeEnd)})

### AKTIVE PLANUNGS-OPTIONEN (\`planning_options\`)
${JSON.stringify(
  {
    enabled_categories: planningOptions.enabledCategories,
    prefer_special_blocks: planningOptions.preferSpecialBlocks,
    max_block_units: maxBlockUnits,
    max_block_minutes: maxBlockMinutes,
    special_ride_chain_rules: {
      mode: chainConfig.specialRideChainMode,
      overland_preferred_units: chainConfig.overlandPreferredUnits,
      highway_preferred_units: chainConfig.highwayPreferredUnits,
      night_preferred_units: chainConfig.nightPreferredUnits,
    },
  },
  null,
  2,
)}

### SAISONALE DUNKELHEITS-FENSTER (\`darkness_windows\`)
Hinweis: Fahrten der Kategorie \`night\` sind ausschließlich innerhalb \`nightWindows\` zulässig!
${JSON.stringify(darknessWindows, null, 2)}

### FAHRLEHRER-RAHMENBEDINGUNGEN (\`work_rules\`)
${JSON.stringify(workRulesPayload, null, 2)}

### SPERRZEITEN / URLAUB / FEIERTAGE (\`blocked_periods\`)
${JSON.stringify(overlappingBlocked, null, 2)}

### FAHRLEHRER-ZEITBLÖCKE / THEORIEUNTERRICHT (\`instructor_unavailable_slots\`)
${JSON.stringify(instructorUnavailableSlotsPayload, null, 2)}

### FAHRLEHRER-WOHNORT (\`instructor_home\`)
${JSON.stringify(instructorHomePayload, null, 2)}

### TAGESEND-ZIELORT-ANKER (\`end_of_day_anchor\`)
${JSON.stringify(endOfDayAnchorPayload, null, 2)}

### FAHRSCHUL-FILIALEN (\`branches\`)
${JSON.stringify(branchesPayload, null, 2)}

### SONDER-TREFFPUNKTE (\`special_locations\`)
${JSON.stringify(specialLocationsPayload, null, 2)}

### VERFÜGBARER FAHRZEUGPOOL (\`vehicles\`)
${JSON.stringify(vehiclesPayload, null, 2)}

### BELEGTE ZEITFENSTER GETEILTER FAHRZEUGE DURCH KOLLEGEN (\`vehicle_busy_slots\`)
${JSON.stringify(vehicleBusySlotsPayload, null, 2)}${
  vehicleAllowedWindowsPayload.length > 0
    ? `\n\n### ZUGEWIESENE FAHRZEUG-VERFÜGBARKEITSFENSTER (\`vehicle_allowed_windows\`)\n${JSON.stringify(vehicleAllowedWindowsPayload, null, 2)}`
    : ''
}

### BEREITS FIXIERTE & ABSOLVIERTE TERMINE (\`existing_locked_rides\`)
${JSON.stringify(lockedRidesPayload, null, 2)}

### PARALLELTERMINE DER SCHÜLER BEI KOLLEGEN (\`student_busy_slots\`)
${JSON.stringify(studentBusySlotsPayload, null, 2)}

### AKTIVE FAHRSCHÜLER, ZÄHLER & ZEITFENSTER (\`students\`)
${JSON.stringify(studentsPayload, null, 2)}${
  rideBuddyPairsPayload.length > 0
    ? `\n\n### RIDE-BUDDY-FAHRGEMEINSCHAFTEN (\`ride_buddy_pairs\`, 0-MIN.-ÜBERGABE ERLAUBT)\n${JSON.stringify(rideBuddyPairsPayload, null, 2)}`
    : ''
}

### FAHRZEIT- & DISTANZMATRIX (ANONYMISIERT)
${proximityText}

### PAARWEISE FAHRZEIT-MATRIX IN MINUTEN (\`travel_time_matrix\`)
${JSON.stringify(travelTimeMatrix, null, 2)}${
  trafficProfileSummary && periodTravelMatrices
    ? `\n\n### AKTIVES VERKEHRSPROFIL & STOSSZEITEN (\`traffic_profile_summary\`)\n${JSON.stringify(trafficProfileSummary, null, 2)}\n\n### ZEITFENSTER-FAHRZEITMATRIZEN IN MINUTEN (\`period_travel_time_matrices\`)\n${JSON.stringify(periodTravelMatrices, null, 2)}`
    : ''
}
${sanitizedNote ? `\n### ZUSATZHINWEIS (BEREINIGT)\n${sanitizedNote}\n` : ''}
Antworte jetzt AUSSCHLIESSLICH mit dem geforderten JSON-Objekt (\`planned_rides\`, \`unscheduled_students\`, \`summary\`).`;

  return { systemPrompt, userPrompt, session, darknessWindows, planningOptions, templateVars };
}

export function buildRepairPrompt(
  previousResponse: string,
  issues: ValidationIssue[],
  session: AnonymizationSession,
  students: StudentDto[],
  branches: BranchDto[],
  vehicles: VehicleDto[],
  instructorProfile?: InstructorProfileDto | null,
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
              instructorProfile,
            );
            return `- [${i.severity.toUpperCase()}] ${i.code}${i.date ? ` (${i.date})` : ''}: ${safeMsg}`;
          })
          .join('\n')
      : '- Die Antwort war kein valides JSON entsprechend dem geforderten Schema.';

  return `Deine vorherige Antwort hatte folgende Regelverstöße oder Schema-Konflikte:

${issueLines}

Behebe alle genannten Probleme mit **minimalen, gezielten Änderungen**:
- Ändere nach Möglichkeit NUR die beanstandeten Einzeltermine (oder verschiebe einen nicht lösbaren Einzeltermin in \`unscheduled_students\`) und übernimm alle bereits konfliktfreien Fahrten aus deiner vorherigen Antwort unverändert – plane die Woche nicht unnötig komplett neu.
- Plane ausschließlich Kategorien (\`category\`), die in \`planning_options.enabled_categories\` aktiviert sind.
- Halte die maximale Blockgröße (\`planning_options.max_block_units\` / \`max_block_minutes\`) pro Einzel- oder Verbundtermin ein (Ausnahme: konfigurierte Sonderfahrten-Blöcke aus \`special_ride_chain_rules\` bei \`max_block_units >= 2\`).
- Achte auf \`special_ride_chain_rules\` (\`overland_preferred_units\`, \`highway_preferred_units\`, \`night_preferred_units\`, \`mode\`): bei \`strict_bundled\` keine zerstückelten Überland-/Autobahn-/Nacht-Einzelfahrten einplanen, sofern >= 2 Einheiten offen sind.
- Plane Fahrten mit \`category: "night"\` ausschließlich innerhalb der \`darkness_windows[date].nightWindows\`.
- Achte auf gültige Schüler-Zeitfenster (\`availabilities\` / \`exclusions\`), \`student_busy_slots\` (keine Parallelbuchung bei Kollegen), Arbeitszeiten und Sperrtage (\`blocked_periods\`).
- Achte auf belegte Zeiträume geteilter Fahrzeuge sowie Werkstatt-/Lade-Blocker (\`vehicle_busy_slots\`) inklusive Übergabe-Transferzeit (\`last_known_location\` / \`pickup_location_before\`) sowie exakte Fahrzeug-/Gespann-Regeln (\`vehicle_id\`, \`secondary_vehicle_id\`, \`compatible_classes\`, B197-Schwelle).
- Halte bei Elektrofahrzeugen (\`is_electric: true\`) vor Überschreiten von \`max_consecutive_drive_minutes\` die erforderliche Ladepause von \`required_charge_duration_minutes\` Min. am \`preferred_charging_location\` ein (\`EV_CHARGE_REQUIRED\`).
- Achte bei unterschiedlichen Schülern auf \`buffer_minutes\` und bei Fahrzeugwechsel zwischen Terminen auf einen Wechsel an einer Filiale (\`dropoff_type: "branch"\` → \`pickup_type: "branch"\`) oder mindestens \`vehicle_switch_buffer_minutes\` Pause.
- Antworte erneut AUSSCHLIESSLICH mit validem JSON im Schema \`{ "planned_rides": [...], "unscheduled_students": [...], "summary": { ... } }\` unter Beibehaltung der pseudonymisierten IDs.

Vorherige Antwort (Auszug):
${previousResponse.slice(0, 1500)}`;
}
