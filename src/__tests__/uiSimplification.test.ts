import { describe, expect, it } from 'vitest';
import { computeActionInboxPopoverRect } from '../components/layout/ActionInboxPopover';
import {
  SETTINGS_SEARCH_INDEX,
  computeInboxSummary,
  filterQuickStudents,
  searchCommandPalette,
  selectNextRideForCarMode,
  type CommandPaletteActionSpec,
} from '../domain/uiNavigation';
import type { ManualEntry } from '../help/manualTypes';
import type { PlannedRideDto, StudentDto, VehicleDto } from '../types/api';

function makeStudent(overrides: Partial<StudentDto> = {}): StudentDto {
  return {
    id: 'stu-1',
    instructorId: 'inst-1',
    email: 'max@example.de',
    hasLogin: true,
    fullName: 'Max Mustermann',
    shortCode: 'S1',
    phone: '+491701234567',
    homeStreet: 'Bahnhofstr. 1',
    homePostalCode: '94315',
    homeCity: 'Straubing',
    homeLat: 48.88,
    homeLng: 12.57,
    defaultBranchId: null,
    licenseClass: 'B',
    completedLessonsCount: 4,
    completedRegularUnits: 4,
    completedOverlandUnits: 0,
    completedHighwayUnits: 0,
    completedNightUnits: 0,
    completedSpecialUnits: 0,
    b197SwitchAtLesson: null,
    vehicleOverrideId: null,
    secondaryVehicleOverrideId: null,
    transmissionOverride: null,
    desiredLessonsPerWeek: 2,
    lessonDurationMin: 45,
    studentStatus: 'active',
    trainingStatus: 'active',
    notes: null,
    isActive: true,
    availabilities: [],
    nextLessonVehicle: {
      vehicleId: 'veh-1',
      vehicleCode: 'V1',
      vehicleLabel: 'Golf',
      vehicleType: 'car_manual',
      secondaryVehicleId: null,
      secondaryVehicleCode: null,
      secondaryVehicleLabel: null,
      secondaryVehicleType: null,
      transmission: 'manual',
      source: 'class_rule',
      reason: 'Standard',
    },
    requiredSpecialUnits: {
      overland: 5,
      highway: 4,
      night: 3,
      specialClass: 0,
    },
    ...overrides,
  };
}

function makeRide(overrides: Partial<PlannedRideDto> = {}): PlannedRideDto {
  return {
    id: 'ride-1',
    instructorId: 'inst-1',
    studentId: 'stu-1',
    branchId: null,
    vehicleId: 'veh-1',
    secondaryVehicleId: null,
    transmission: 'manual',
    vehicleCode: 'V1',
    vehicleLabel: 'Golf',
    secondaryVehicleCode: null,
    secondaryVehicleLabel: null,
    category: 'regular',
    date: '2026-12-17',
    startTime: '10:00',
    endTime: '11:30',
    durationMin: 90,
    pickupType: 'home',
    pickupLabel: 'Wohnort',
    pickupAddress: 'Bahnhofstr. 1, 94315 Straubing',
    pickupLat: 48.88,
    pickupLng: 12.57,
    dropoffType: 'home',
    dropoffLabel: 'Wohnort',
    dropoffAddress: 'Bahnhofstr. 1, 94315 Straubing',
    dropoffLat: 48.88,
    dropoffLng: 12.57,
    estimatedDeadheadMin: 0,
    estimatedDeadheadKm: 0,
    status: 'confirmed',
    aiNote: null,
    source: 'manual',
    signatureStatus: 'unsigned',
    ...overrides,
  };
}

function makeVehicle(overrides: Partial<VehicleDto> = {}): VehicleDto {
  return {
    id: 'veh-1',
    instructorId: 'inst-1',
    code: 'V1',
    label: 'VW Golf 8 Schaltwagen',
    vehicleType: 'car_manual',
    transmission: 'manual',
    compatibleClasses: ['B', 'B197'],
    homeLocation: 'Hauptfiliale',
    homeBranchId: null,
    usedPrivately: false,
    isDefaultForTransmission: true,
    isActive: true,
    color: '#0f766e',
    ...overrides,
  };
}

describe('computeInboxSummary', () => {
  it('returns empty array when no tasks are pending', () => {
    const items = computeInboxSummary({
      pendingSlotRequestsCount: 0,
      unpublishedRidesCount: 0,
      openCancelledStandbyCount: 0,
      pendingOfflineSignaturesCount: 0,
      hasStagedProposal: false,
      aiJobFailed: false,
      onboardingPending: false,
    });
    expect(items).toEqual([]);
  });

  it('orders active inbox tasks and sets accurate counts', () => {
    const items = computeInboxSummary({
      pendingSlotRequestsCount: 2,
      unpublishedRidesCount: 5,
      openCancelledStandbyCount: 1,
      pendingOfflineSignaturesCount: 1,
      hasStagedProposal: true,
      stagedProposalCount: 12,
      aiJobFailed: true,
      aiJobErrorLabel: 'Timeout',
      onboardingPending: true,
    });
    expect(items.map((i) => i.type)).toEqual([
      'slot_requests',
      'offline_signatures',
      'ai_proposal',
      'ai_error',
      'unpublished_drafts',
      'standby_radar',
      'onboarding',
    ]);
    expect(items[0].count).toBe(2);
    expect(items[2].title).toContain('12 Fahrstunden');
  });
});

describe('selectNextRideForCarMode', () => {
  const students = [makeStudent()];

  it('prioritizes currently active non-completed ride', () => {
    const rides = [
      makeRide({ id: 'r1', startTime: '08:00', endTime: '09:30', status: 'completed', signatureStatus: 'signed_in_car' }),
      makeRide({ id: 'r2', startTime: '10:00', endTime: '11:30', status: 'confirmed' }),
      makeRide({ id: 'r3', startTime: '13:00', endTime: '14:30', status: 'confirmed' }),
    ];
    const info = selectNextRideForCarMode(rides, students, '2026-12-17', 10 * 60 + 15);
    expect(info?.state).toBe('active');
    expect(info?.ride.id).toBe('r2');
    expect(info?.student?.fullName).toBe('Max Mustermann');
  });

  it('picks earliest upcoming ride before its start time and skips cancelled rides', () => {
    const rides = [
      makeRide({ id: 'r1', startTime: '09:00', endTime: '10:30', status: 'cancelled_by_student' }),
      makeRide({ id: 'r2', startTime: '11:00', endTime: '12:30', status: 'locked' }),
    ];
    const info = selectNextRideForCarMode(rides, students, '2026-12-17', 8 * 60 + 30);
    expect(info?.state).toBe('next');
    expect(info?.ride.id).toBe('r2');
  });

  it('surfaces last unsigned finished ride for quick signature after hours', () => {
    const rides = [
      makeRide({ id: 'r1', startTime: '09:00', endTime: '10:30', status: 'completed', signatureStatus: 'signed_in_car' }),
      makeRide({ id: 'r2', startTime: '14:00', endTime: '15:30', status: 'completed', signatureStatus: 'unsigned' }),
    ];
    const info = selectNextRideForCarMode(rides, students, '2026-12-17', 18 * 60);
    expect(info?.state).toBe('finished');
    expect(info?.ride.id).toBe('r2');
    expect(info?.unsignedNeedsSignature).toBe(true);
  });

  it('returns null when there are no non-cancelled rides today', () => {
    expect(
      selectNextRideForCarMode(
        [makeRide({ date: '2026-12-18' }), makeRide({ status: 'no_show' })],
        students,
        '2026-12-17',
        10 * 60,
      ),
    ).toBeNull();
  });
});

describe('filterQuickStudents', () => {
  const refDate = '2026-12-17';
  const students = [
    makeStudent({
      id: 's1',
      isFavorite: true,
      availabilities: [
        {
          id: 'a1',
          dayOfWeek: 1,
          specificDate: null,
          startTime: '15:00',
          endTime: '18:00',
          pickupOverrideAddress: null,
          isExclusion: false,
          note: null,
        },
      ],
    }),
    makeStudent({ id: 's2', practicalExamDate: '2026-12-28', practicalExamStatus: 'scheduled' }),
    makeStudent({ id: 's3', licenseClass: 'B197', b197ManualUnitsCompleted: 4, b197ManualUnitsTarget: 10 }),
    makeStudent({ id: 's4', trainingStatus: 'passed', licenseClass: 'B197', b197ManualUnitsCompleted: 10, b197ManualUnitsTarget: 10 }),
  ];

  it('filters favorites, exam_soon, missing_availability, and b197_open cleanly', () => {
    expect(filterQuickStudents(students, 'all', undefined, refDate)).toHaveLength(4);
    expect(filterQuickStudents(students, 'favorites', ['s2'], refDate).map((s) => s.id)).toEqual([
      's1',
      's2',
    ]);
    expect(filterQuickStudents(students, 'exam_soon', undefined, refDate).map((s) => s.id)).toEqual([
      's2',
    ]);
    expect(
      filterQuickStudents(students, 'missing_availability', undefined, refDate).map((s) => s.id),
    ).toEqual(['s2', 's3']);
    expect(filterQuickStudents(students, 'b197_open', undefined, refDate).map((s) => s.id)).toEqual([
      's3',
    ]);
  });
});

describe('SETTINGS_SEARCH_INDEX & searchCommandPalette', () => {
  it('covers all 5 unified settings sections with non-empty keywords', () => {
    const sections = new Set(SETTINGS_SEARCH_INDEX.map((i) => i.section));
    expect(Array.from(sections).sort()).toEqual([
      'export_gdpr',
      'messaging',
      'planning_rules',
      'profile_hours',
      'school_team',
    ]);
    for (const item of SETTINGS_SEARCH_INDEX) {
      expect(item.keywords.length).toBeGreaterThan(0);
    }
  });

  it('finds students, settings, actions, vehicles, and manual entries with umlaut folding', () => {
    const actions: CommandPaletteActionSpec[] = [
      {
        id: 'new-lesson',
        title: 'Neue Fahrstunde anlegen',
        subtitle: 'Direkt buchen',
        keywords: 'uebung termin',
        actionKey: 'new_lesson',
      },
    ];
    const students = [makeStudent({ fullName: 'Bärbel Müller', homeCity: 'Nürnberg' })];
    const vehicles = [makeVehicle({ code: 'V7', label: 'BMW Schaltwagen' })];
    const manualEntries: ManualEntry[] = [
      {
        id: 'm1',
        title: 'Nachtfahrten planen',
        roles: ['instructor'],
        category: 'ai-planner',
        keywords: ['dunkelheit', 'sonderfahrt'],
        summary: 'Astronomische Dämmerungszeiten',
        steps: ['Kategorie Nacht wählen'],
      },
    ];

    expect(
      searchCommandPalette({
        query: '',
        actions,
        students,
        vehicles,
        settings: SETTINGS_SEARCH_INDEX,
        manualEntries,
      }).length,
    ).toBeGreaterThan(0);

    const baerbel = searchCommandPalette({
      query: 'baerbel mueller',
      actions,
      students,
      vehicles,
      settings: SETTINGS_SEARCH_INDEX,
      manualEntries,
    });
    expect(baerbel[0]?.category).toBe('student');
    expect(baerbel[0]?.studentId).toBe('stu-1');

    const storno = searchCommandPalette({
      query: 'storno',
      actions,
      students,
      vehicles,
      settings: SETTINGS_SEARCH_INDEX,
      manualEntries,
    });
    expect(storno.some((r) => r.settingsSection === 'planning_rules')).toBe(true);

    const nacht = searchCommandPalette({
      query: 'nachtfahrten',
      actions,
      students,
      vehicles,
      settings: SETTINGS_SEARCH_INDEX,
      manualEntries,
    });
    expect(nacht.some((r) => r.category === 'manual' && r.manualEntryId === 'm1')).toBe(true);
  });
});

describe('computeActionInboxPopoverRect', () => {
  it('clamps centered mobile bell popover completely inside the viewport with margin', () => {
    const rect = computeActionInboxPopoverRect({
      anchorRect: { top: 88, bottom: 124, left: 170, right: 206 },
      viewportWidth: 390,
      viewportHeight: 844,
      isRtl: false,
    });
    expect(rect.left).toBe(12);
    expect(rect.width).toBe(352);
    expect(rect.left + rect.width).toBeLessThanOrEqual(378);
    expect(rect.top).toBe(132);
    expect(rect.maxListHeight).toBeGreaterThanOrEqual(140);
  });

  it('right-aligns popover to the bell on wide desktop LTR viewports', () => {
    const rect = computeActionInboxPopoverRect({
      anchorRect: { top: 18, bottom: 54, left: 1244, right: 1280 },
      viewportWidth: 1440,
      viewportHeight: 900,
      isRtl: false,
    });
    expect(rect.width).toBe(352);
    expect(rect.left + rect.width).toBe(1280);
    expect(rect.top).toBe(62);
  });

  it('handles RTL alignment on desktop and clamps within mobile portrait viewports', () => {
    const mobileRtl = computeActionInboxPopoverRect({
      anchorRect: { top: 88, bottom: 124, left: 170, right: 206 },
      viewportWidth: 390,
      viewportHeight: 844,
      isRtl: true,
    });
    expect(mobileRtl.left).toBeGreaterThanOrEqual(12);
    expect(mobileRtl.left + mobileRtl.width).toBeLessThanOrEqual(378);

    const desktopRtl = computeActionInboxPopoverRect({
      anchorRect: { top: 18, bottom: 54, left: 160, right: 196 },
      viewportWidth: 1440,
      viewportHeight: 900,
      isRtl: true,
    });
    expect(desktopRtl.left).toBe(160);
  });

  it('clamps top and list height on short viewports', () => {
    const rect = computeActionInboxPopoverRect({
      anchorRect: { top: 200, bottom: 236, left: 300, right: 336 },
      viewportWidth: 360,
      viewportHeight: 320,
      isRtl: false,
    });
    expect(rect.top).toBeLessThanOrEqual(100);
    expect(rect.maxListHeight).toBeGreaterThanOrEqual(140);
    expect(rect.left).toBe(12);
    expect(rect.width).toBe(336);
  });
});
