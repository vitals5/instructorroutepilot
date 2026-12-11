import { describe, expect, it } from 'vitest';
import {
  TRAFFIC_PRESET_LABELS,
  buildTrafficPresetProfile,
  calculateRealisticTravelTime,
  estimateCoordsDistanceTravel,
  evaluateTransitionTrafficLight,
  inferSegmentsFromDistanceDuration,
  resolveDateHolidayStatus,
  resolveWindowForMoment,
} from '../domain/trafficProfiles';
import { MANUAL_ENTRIES } from '../help/manualEntries';

describe('LH-IRP-TRAFFIC-001 Frontend Domain Engine', () => {
  it('computes neutral 1.0x preset with zero extra delay or buffer', () => {
    const neutral = buildTrafficPresetProfile('neutral', { schoolId: 'sch-1' });
    expect(neutral.presetKey).toBe('neutral');
    expect(TRAFFIC_PRESET_LABELS.neutral).toContain('1.0x');

    const seg = inferSegmentsFromDistanceDuration(5_000, 600); // 10 min base
    const res = calculateRealisticTravelTime({
      segments: seg,
      profile: neutral,
      departureDate: '2026-11-04', // regular Wednesday
      departureTime: '07:30',
      contextType: 'transfer',
      isVehicleSwitch: true,
      includeHandoverBuffer: true,
    });

    expect(res.baseMin).toBe(10);
    expect(res.driveWithTrafficMin).toBe(10);
    expect(res.trafficDelayMin).toBe(0);
    expect(res.bufferMin).toBe(0);
    expect(res.realTotalMin).toBe(10);
    expect(res.trafficRegime).toBe('NEUTRAL');
  });

  it('transitions transition traffic light from green to yellow/red under peak traffic', () => {
    const metro = buildTrafficPresetProfile('metro', {
      schoolId: 'sch-1',
      federalState: 'DE-BY',
    });
    const neutral = buildTrafficPresetProfile('neutral', { schoolId: 'sch-1' });
    const seg = inferSegmentsFromDistanceDuration(5_200, 600); // 10 min base urban

    // Base (neutral): 10 min transfer in a 15-min gap -> slack = 5 -> GREEN
    const baseEst = calculateRealisticTravelTime({
      segments: seg,
      profile: neutral,
      departureDate: '2026-11-04',
      departureTime: '16:30',
      contextType: 'transfer',
    });
    const baseLight = evaluateTransitionTrafficLight({
      gapMin: 15,
      realDriveMin: baseEst.driveWithTrafficMin + baseEst.fixedBufferMin,
      extraBufferMin: baseEst.handoverBufferMin + baseEst.vehicleSwitchBufferMin,
    });
    expect(baseLight.light).toBe('green');
    expect(baseLight.slackMin).toBe(5);

    // Metro afternoon peak (16:30 urban 1.50x + 5 min fixed buffer): > 15 min gap -> RED
    const peakEst = calculateRealisticTravelTime({
      segments: seg,
      profile: metro,
      departureDate: '2026-11-04',
      departureTime: '16:30',
      contextType: 'transfer',
      includeHandoverBuffer: true,
    });
    expect(peakEst.trafficDelayMin).toBeGreaterThanOrEqual(4);
    expect(peakEst.fixedBufferMin).toBeGreaterThan(0);

    const peakLight = evaluateTransitionTrafficLight({
      gapMin: 15,
      realDriveMin: peakEst.driveWithTrafficMin + peakEst.fixedBufferMin,
      extraBufferMin: peakEst.handoverBufferMin + peakEst.vehicleSwitchBufferMin,
    });
    expect(peakLight.light).toBe('red');
    expect(peakLight.slackMin).toBeLessThan(0);
  });

  it('downgrades isSchoolTraffic windows on federal public & school holidays', () => {
    const midCity = buildTrafficPresetProfile('mid_city', {
      schoolId: 'sch-1',
      federalState: 'DE-BY',
    });

    // Regular school morning Wednesday 2026-11-11 at 07:30 -> PEAK_SCHOOL
    const schoolMorning = resolveWindowForMoment({
      profile: midCity,
      isoDate: '2026-11-11',
      minuteOfDay: 7 * 60 + 30,
    });
    expect(schoolMorning.regime).toBe('PEAK_SCHOOL');
    expect(schoolMorning.urbanFactor).toBeGreaterThan(1.2);

    // Bavaria Autumn school holiday week 2026-11-04 at 07:30 -> HOLIDAY_REDUCED
    const holidayMorning = resolveWindowForMoment({
      profile: midCity,
      isoDate: '2026-11-04',
      minuteOfDay: 7 * 60 + 30,
      holidayPeriods: [
        {
          federalState: 'BY',
          year: 2026,
          name: 'Herbstferien',
          startDate: '2026-11-02',
          endDate: '2026-11-06',
        },
      ],
    });
    expect(holidayMorning.holidayStatus.isSchoolHoliday).toBe(true);
    expect(holidayMorning.regime).toBe('HOLIDAY_REDUCED');
    expect(holidayMorning.urbanFactor).toBeLessThanOrEqual(1.05);

    // Tag der Deutschen Einheit (2026-10-03, Sat)
    const oct3 = resolveDateHolidayStatus('2026-10-03', 'DE-BY');
    expect(oct3.isPublicHoliday).toBe(true);
  });

  it('infers urban/rural/highway segments and computes sync coords distance', () => {
    const urbanSeg = inferSegmentsFromDistanceDuration(3_000, 360); // 30 km/h urban
    expect(urbanSeg.urbanSec).toBe(360);
    expect(urbanSeg.highwaySec).toBe(0);

    const hwySeg = inferSegmentsFromDistanceDuration(30_000, 1_100); // ~98 km/h highway-heavy
    expect(hwySeg.highwaySec).toBeGreaterThan(0);

    const dist = estimateCoordsDistanceTravel(
      { lat: 48.8812, lng: 12.5736 },
      { lat: 48.921, lng: 12.632 },
    );
    expect(dist).not.toBeNull();
    expect(dist!.baseMin).toBeGreaterThanOrEqual(5);

    const entry = MANUAL_ENTRIES.find((e) => e.id === 'traffic-profiles-realistic-travel');
    expect(entry).toBeDefined();
    expect(entry?.keywords).toContain('Verkehr');
  });
});
