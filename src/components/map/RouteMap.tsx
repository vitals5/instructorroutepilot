import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Loader2, Map as MapIcon, Navigation } from 'lucide-react';
import { timeToMinutes } from '../../domain/dateUtils';
import { coordKey, fetchOsrmRouteSegment, type LatLng } from '../../services/routing';
import type {
  BranchDto,
  PlannedRideDto,
  RoutingSettings,
  StudentDto,
} from '../../types/api';

interface RouteMapProps {
  date: string;
  lessons: PlannedRideDto[];
  branches: BranchDto[];
  students: StudentDto[];
  routingSettings: RoutingSettings;
  showAllStudents?: boolean;
  heightClass?: string;
  onSelectLesson?: (lesson: PlannedRideDto) => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveCoords(
  lat: number | null,
  lng: number | null,
  fallbackType: PlannedRideDto['pickupType'],
  student: StudentDto | undefined,
  branch: BranchDto | undefined,
): LatLng | null {
  if (typeof lat === 'number' && typeof lng === 'number') {
    return { lat, lng };
  }
  if (fallbackType === 'home' && student && student.homeLat !== null && student.homeLng !== null) {
    return { lat: student.homeLat, lng: student.homeLng };
  }
  if (fallbackType === 'branch' && branch && branch.lat !== null && branch.lng !== null) {
    return { lat: branch.lat, lng: branch.lng };
  }
  return null;
}

export const RouteMap: React.FC<RouteMapProps> = ({
  date,
  lessons,
  branches,
  students,
  routingSettings,
  showAllStudents = false,
  heightClass = 'h-80',
  onSelectLesson,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectLesson);
  onSelectRef.current = onSelectLesson;

  const [isLoadingRoutes, setIsLoadingRoutes] = useState(false);
  const [routeSource, setRouteSource] = useState<'osrm' | 'straight' | 'none'>('none');

  const dayLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.date === date && l.status !== 'cancelled')
        .slice()
        .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)),
    [lessons, date],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [48.1351, 11.582],
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap-Mitwirkende',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(el);

    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    let cancelled = false;
    group.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];
    const seenPins = new Map<string, number>();

    const offsetIfDup = (pt: LatLng): [number, number] => {
      const k = coordKey(pt);
      const c = seenPins.get(k) ?? 0;
      seenPins.set(k, c + 1);
      if (c === 0) return [pt.lat, pt.lng];
      const angle = c * 1.4;
      return [pt.lat + Math.sin(angle) * 0.00045, pt.lng + Math.cos(angle) * 0.00045];
    };

    for (const branch of branches) {
      if (!branch.isActive || branch.lat === null || branch.lng === null) continue;
      const pos = offsetIfDup({ lat: branch.lat, lng: branch.lng });
      boundsPoints.push(pos);
      const icon = L.divIcon({
        className: 'irp-map-branch',
        html: `<div style="width:26px;height:26px;border-radius:8px;background:${escapeHtml(branch.color)};border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.35);display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700;">F</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      L.marker(pos, { icon })
        .bindPopup(
          `<div style="font-size:12px"><strong>${escapeHtml(branch.name)}</strong><br/>${escapeHtml(branch.street)}, ${escapeHtml(branch.postalCode)} ${escapeHtml(branch.city)}</div>`,
        )
        .addTo(group);
    }

    if (showAllStudents) {
      for (const s of students) {
        if (!s.isActive || s.studentStatus !== 'active' || s.homeLat === null || s.homeLng === null) continue;
        const pos = offsetIfDup({ lat: s.homeLat, lng: s.homeLng });
        boundsPoints.push(pos);
        const icon = L.divIcon({
          className: 'irp-map-stu',
          html: `<div style="width:20px;height:20px;border-radius:9999px;background:#475569;border:2px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,.3);color:#fff;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;">${escapeHtml(s.shortCode || s.fullName.slice(0, 2).toUpperCase())}</div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        });
        L.marker(pos, { icon })
          .bindPopup(`<div style="font-size:12px"><strong>${escapeHtml(s.fullName)}</strong><br/>Klasse ${escapeHtml(s.licenseClass)}</div>`)
          .addTo(group);
      }
    }

    dayLessons.forEach((l, idx) => {
      const stu = students.find((s) => s.id === l.studentId);
      const br = l.branchId ? branches.find((b) => b.id === l.branchId) : undefined;
      const pCoords = resolveCoords(l.pickupLat, l.pickupLng, l.pickupType, stu, br);
      if (pCoords) {
        const pos = offsetIfDup(pCoords);
        boundsPoints.push(pos);
        const badgeColor = l.transmission === 'manual' ? '#0f766e' : '#2563eb';
        const icon = L.divIcon({
          className: 'irp-map-stop',
          html: `<div style="width:24px;height:24px;border-radius:9999px;background:${badgeColor};border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.35);color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;">${idx + 1}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12],
        });
        const marker = L.marker(pos, { icon }).bindPopup(
          `<div style="font-size:12px"><strong>#${idx + 1} ${escapeHtml(l.startTime)}–${escapeHtml(l.endTime)} · ${escapeHtml(stu?.fullName ?? 'Schüler')}</strong><br/>Fahrzeug: <strong>${escapeHtml(l.vehicleCode)}</strong> (${l.transmission === 'manual' ? 'Schalter' : 'Automatik'})<br/>Abholung: ${escapeHtml(l.pickupLabel)}<br/>Ziel: ${escapeHtml(l.dropoffLabel)}</div>`,
        );
        marker.on('click', () => onSelectRef.current?.(l));
        marker.addTo(group);
      }
    });

    if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 13);
    } else if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36], maxZoom: 14 });
    }

    const segments: Array<{
      kind: 'deadhead' | 'lesson';
      transmission: PlannedRideDto['transmission'];
      from: LatLng;
      to: LatLng;
    }> = [];

    const defBranch = branches.find((b) => b.isDefaultStart && b.isActive) ?? branches.find((b) => b.isActive);
    let prevLoc: LatLng | null =
      defBranch && defBranch.lat !== null && defBranch.lng !== null
        ? { lat: defBranch.lat, lng: defBranch.lng }
        : null;

    for (const l of dayLessons) {
      const stu = students.find((s) => s.id === l.studentId);
      const br = l.branchId ? branches.find((b) => b.id === l.branchId) : undefined;
      const pCoords = resolveCoords(l.pickupLat, l.pickupLng, l.pickupType, stu, br);
      const dCoords = resolveCoords(l.dropoffLat, l.dropoffLng, l.dropoffType, stu, br);
      if (prevLoc && pCoords) {
        segments.push({ kind: 'deadhead', transmission: l.transmission, from: prevLoc, to: pCoords });
      }
      if (pCoords && dCoords) {
        segments.push({ kind: 'lesson', transmission: l.transmission, from: pCoords, to: dCoords });
      }
      prevLoc = dCoords ?? pCoords ?? prevLoc;
    }

    if (segments.length === 0) {
      setRouteSource('none');
      setIsLoadingRoutes(false);
      return;
    }

    setIsLoadingRoutes(true);
    void Promise.all(
      segments.map(async (seg) => ({
        seg,
        res: await fetchOsrmRouteSegment(seg.from, seg.to, routingSettings),
      })),
    ).then((results) => {
      if (cancelled || !layerGroupRef.current) return;
      let anyOsrm = false;
      for (const { seg, res } of results) {
        if (res.source === 'osrm') anyOsrm = true;
        if (res.coordinates.length < 2) continue;
        const lessonColor = seg.transmission === 'manual' ? '#0f766e' : '#2563eb';
        L.polyline(res.coordinates, {
          color: seg.kind === 'deadhead' ? '#f59e0b' : lessonColor,
          weight: seg.kind === 'deadhead' ? 3 : 4,
          opacity: 0.85,
          dashArray: seg.kind === 'deadhead' ? '6 6' : undefined,
        }).addTo(layerGroupRef.current);
      }
      setRouteSource(anyOsrm ? 'osrm' : 'straight');
      setIsLoadingRoutes(false);
    });

    return () => {
      cancelled = true;
    };
  }, [branches, students, dayLessons, routingSettings, showAllStudents]);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-600">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
            <MapIcon className="h-3.5 w-3.5 text-teal-700" />
            OpenStreetMap &amp; Fahrzeug-Routen
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-700" /> Schalter
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Automatik
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-500" /> Leerfahrt
          </span>
        </div>
        <div className="flex items-center gap-2 text-slate-500">
          {isLoadingRoutes && (
            <span className="inline-flex items-center gap-1 text-teal-700">
              <Loader2 className="h-3 w-3 animate-spin" />
              Lade OSRM…
            </span>
          )}
          {!isLoadingRoutes && routeSource === 'osrm' && (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <Navigation className="h-3 w-3" /> Echte Straßenrouten
            </span>
          )}
        </div>
      </div>
      <div ref={containerRef} className={`w-full ${heightClass}`} />
    </div>
  );
};
