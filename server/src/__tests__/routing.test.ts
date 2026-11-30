import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearGeocodeCacheForTests,
  collectPlannableCoordinates,
  geocodeAddressServer,
  resolveAvailabilityOverrideCoords,
} from '../services/routing.js';
import type { BranchDto, StudentDto } from '../types.js';

const originalFetch = globalThis.fetch;

describe('Server OSM geocoding & coordinate collection', () => {
  beforeEach(() => {
    clearGeocodeCacheForTests();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('uses Photon as primary geocoder, rounds to 6 decimals, and caches hits', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          features: [{ geometry: { coordinates: [12.56965349, 48.87803481] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const first = await geocodeAddressServer(
      { street: 'Ob. Bachstraße 14', postalCode: '94315', city: 'Straubing' },
      'address',
    );
    const second = await geocodeAddressServer(
      { street: 'Ob. Bachstraße 14', postalCode: '94315', city: 'Straubing' },
      'address',
    );

    expect(first).toEqual({ lat: 48.878035, lng: 12.569653 });
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('photon.komoot.io');
  });

  it('falls back to Nominatim when Photon returns no features', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ features: [] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ lat: '48.8788124', lon: '12.6018378' }]),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const coords = await geocodeAddressServer(
      { street: 'Rotkehlchenweg 10', postalCode: '94315', city: 'Straubing' },
      'address',
    );

    expect(coords).toEqual({ lat: 48.878812, lng: 12.601838 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('nominatim.openstreetmap.org');
  });

  it('retries without house number when full address lookup fails on both providers', async () => {
    const fetchMock = vi
      .fn()
      // 1. Photon full address miss
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ features: [] }), { status: 200 }),
      )
      // 2. Nominatim full address miss
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      // 3. Photon street-without-number hit
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            features: [{ geometry: { coordinates: [12.5696, 48.878] } }],
          }),
          { status: 200 },
        ),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const coords = await geocodeAddressServer(
      { street: 'Ob. Bachstraße 14a', postalCode: '94315', city: 'Straubing' },
      'address',
    );

    expect(coords).toEqual({ lat: 48.878, lng: 12.5696 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const thirdUrl = decodeURIComponent(String(fetchMock.mock.calls[2]?.[0]));
    expect(thirdUrl).toContain('Ob. Bachstraße, 94315 Straubing');
    expect(thirdUrl).not.toContain('14a');
  });

  it('strips street names in postal_only mode (DSGVO)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          features: [{ geometry: { coordinates: [12.575, 48.881] } }],
        }),
        { status: 200 },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const coords = await geocodeAddressServer(
      { street: 'Geheime Hausnummer 99', postalCode: '94315', city: 'Straubing' },
      'postal_only',
    );

    expect(coords).toEqual({ lat: 48.881, lng: 12.575 });
    const calledUrl = decodeURIComponent(String(fetchMock.mock.calls[0]?.[0]));
    expect(calledUrl).not.toContain('Geheime');
    expect(calledUrl).not.toContain('99');
    expect(calledUrl).toContain('94315 Straubing');
  });

  it('collectPlannableCoordinates deduplicates coordinates and skips null values', () => {
    const branches: BranchDto[] = [
      {
        id: 'br-1',
        instructorId: 'inst-1',
        name: 'Zentrum',
        street: 'Stadtplatz 1',
        postalCode: '94315',
        city: 'Straubing',
        lat: 48.881,
        lng: 12.575,
        color: '#0f766e',
        isDefaultStart: true,
        isDefaultEnd: true,
        isActive: true,
      },
      {
        id: 'br-inactive',
        instructorId: 'inst-1',
        name: 'Alt',
        street: 'Weg 2',
        postalCode: '94315',
        city: 'Straubing',
        lat: 48.89,
        lng: 12.59,
        color: '#0f766e',
        isDefaultStart: false,
        isDefaultEnd: false,
        isActive: false,
      },
    ];

    const makeStudent = (
      id: string,
      homeLat: number | null,
      homeLng: number | null,
    ): StudentDto => ({
      id,
      instructorId: 'inst-1',
      email: null,
      hasLogin: false,
      fullName: `Schüler ${id}`,
      shortCode: null,
      phone: null,
      homeStreet: 'Str 1',
      homePostalCode: '94315',
      homeCity: 'Straubing',
      homeLat,
      homeLng,
      defaultBranchId: 'br-1',
      licenseClass: 'B197',
      completedLessonsCount: 0,
      completedRegularUnits: 0,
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
      notes: null,
      isActive: true,
      availabilities: [],
      nextLessonVehicle: {
        transmission: 'automatic',
        vehicleId: 'veh-2',
        vehicleCode: 'RMB 833',
        vehicleLabel: 'Automatik',
        reason: 'B197',
        source: 'class_rule',
      },
      requiredSpecialUnits: { overland: 5, highway: 4, night: 3, specialClass: 0 },
    });

    const pts = collectPlannableCoordinates(branches, [
      makeStudent('s-null', null, null),
      makeStudent('s-dup', 48.88101, 12.57501),
      makeStudent('s-unique', 48.878035, 12.569653),
    ]);

    expect(pts).toEqual([
      { lat: 48.881, lng: 12.575 },
      { lat: 48.878035, lng: 12.569653 },
    ]);
  });

  it('resolves GPS coordinates for newly entered pickup override addresses on save and reuses unchanged ones', async () => {
    const geocodedCalls: string[] = [];
    const mockGeocoder = async (addr: string) => {
      geocodedCalls.push(addr);
      if (addr.includes('Bogen')) return { lat: 48.912, lng: 12.689 };
      return null;
    };

    const result = await resolveAvailabilityOverrideCoords(
      [
        { pickupOverrideAddress: 'Weiherbachstr 38, 94327 Bogen', isExclusion: false },
        { pickupOverrideAddress: 'Weiherbachstr 38, 94327 Bogen', isExclusion: false },
        { pickupOverrideAddress: 'Alte Adresse 1, 94315 Straubing', isExclusion: false },
        { pickupOverrideAddress: 'Ignorieren 99', isExclusion: true },
        { pickupOverrideAddress: null, isExclusion: false },
      ],
      [{ address: 'alte adresse 1, 94315 straubing', lat: 48.881, lng: 12.575 }],
      'address',
      mockGeocoder,
    );

    expect(geocodedCalls).toEqual(['Weiherbachstr 38, 94327 Bogen']);
    expect(result).toEqual([
      { lat: 48.912, lng: 12.689 },
      { lat: 48.912, lng: 12.689 },
      { lat: 48.881, lng: 12.575 },
      { lat: null, lng: null },
      { lat: null, lng: null },
    ]);
  });
});
