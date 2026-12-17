import React, { useEffect, useMemo, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Map as MapIcon,
  Navigation,
  Pencil,
  Play,
  Shield,
} from 'lucide-react';
import { formatSingleLineAddress } from '../../domain/address';
import { timeToMinutes } from '../../domain/dateUtils';
import { isOneWayRide } from '../../domain/locationHelpers';
import { RIDE_CATEGORY_LABELS, isRideActiveStatus } from '../../domain/trainingRules';
import {
  coordKey,
  fetchOsrmRouteSegment,
  geocodeFreeformAddressOsm,
  type LatLng,
} from '../../services/routing';
import { useLegal } from '../../store/LegalContext';
import type {
  BranchDto,
  InstructorProfileDto,
  PlannedRideDto,
  RoutingSettings,
  StudentDto,
  VehicleDto,
} from '../../types/api';
import {
  buildMapStopData,
  type MapStopGroup,
  normalizeAddressKey,
} from './mapHelpers';
import { useI18n } from '../../store/I18nContext';

interface RouteMapProps {
  date: string;
  lessons: PlannedRideDto[];
  branches: BranchDto[];
  students: StudentDto[];
  vehicles?: VehicleDto[];
  instructorProfile?: InstructorProfileDto | null;
  routingSettings: RoutingSettings;
  proposedLessonIds?: string[];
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

function buildStopPopupElement(
  group: MapStopGroup,
  hasProposalMode: boolean,
  onOpenLesson: ((lesson: PlannedRideDto) => void) | undefined,
): HTMLElement {
  const root = document.createElement('div');
  root.style.fontSize = '12px';
  root.style.minWidth = '210px';
  root.style.maxWidth = '290px';

  group.items.forEach((item, i) => {
    const row = document.createElement('div');
    if (i < group.items.length - 1) {
      row.style.borderBottom = '1px solid #e2e8f0';
      row.style.paddingBottom = '6px';
      row.style.marginBottom = '6px';
    }

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.justifyContent = 'space-between';
    header.style.gap = '6px';

    const title = document.createElement('strong');
    title.textContent = `#${item.index} ${item.lesson.startTime}–${item.lesson.endTime} · ${item.studentName}`;
    header.appendChild(title);

    if (hasProposalMode) {
      const badge = document.createElement('span');
      badge.textContent = item.isProposed ? 'KI-Vorschlag' : 'Bestand';
      badge.style.fontSize = '10px';
      badge.style.fontWeight = '700';
      badge.style.padding = '1px 5px';
      badge.style.borderRadius = '9999px';
      badge.style.whiteSpace = 'nowrap';
      badge.style.background = item.isProposed ? '#ccfbf1' : '#e2e8f0';
      badge.style.color = item.isProposed ? '#115e59' : '#334155';
      header.appendChild(badge);
    }
    row.appendChild(header);

    const vehLine = document.createElement('div');
    vehLine.style.marginTop = '2px';
    vehLine.style.display = 'flex';
    vehLine.style.alignItems = 'center';
    vehLine.style.flexWrap = 'wrap';
    vehLine.style.gap = '4px';

    const vehDot = document.createElement('span');
    vehDot.style.width = '8px';
    vehDot.style.height = '8px';
    vehDot.style.borderRadius = '9999px';
    vehDot.style.background = item.vehicleColor;
    vehDot.style.display = 'inline-block';
    vehDot.style.flexShrink = '0';
    vehLine.appendChild(vehDot);

    const vehCode = document.createElement('strong');
    vehCode.textContent = item.vehicleDisplayLabel;
    vehLine.appendChild(vehCode);

    const catSuffix =
      item.lesson.category && item.lesson.category !== 'regular'
        ? ` · ${RIDE_CATEGORY_LABELS[item.lesson.category]}`
        : '';
    vehLine.appendChild(
      document.createTextNode(` (${item.transmissionLabel}${catSuffix})`),
    );
    row.appendChild(vehLine);

    const routeLine = document.createElement('div');
    routeLine.style.color = '#475569';
    routeLine.textContent = `${item.lesson.pickupLabel} → ${item.lesson.dropoffLabel}${
      item.usedDropoffAsMarker ? ' (Marker am Zielort)' : ''
    }`;
    row.appendChild(routeLine);

    if (group.items.length > 1 && onOpenLesson) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Termin öffnen';
      btn.style.marginTop = '4px';
      btn.style.fontSize = '11px';
      btn.style.fontWeight = '600';
      btn.style.color = '#0f766e';
      btn.style.background = '#f0fdfa';
      btn.style.border = '1px solid #99f6e4';
      btn.style.borderRadius = '6px';
      btn.style.padding = '2px 8px';
      btn.style.cursor = 'pointer';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onOpenLesson(item.lesson);
      });
      row.appendChild(btn);
    }

    root.appendChild(row);
  });

  return root;
}

export const RouteMap: React.FC<RouteMapProps> = ({
  date,
  lessons,
  branches,
  students,
  vehicles,
  instructorProfile,
  routingSettings,
  proposedLessonIds,
  showAllStudents = false,
  heightClass = 'h-80',
  onSelectLesson,
}) => {
  const { tr } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectLesson);
  onSelectRef.current = onSelectLesson;
  const { consent, grantExternalMapsConsent, openConsentSettings, openLegalDocument } =
    useLegal();

  const [isLoadingRoutes, setIsLoadingRoutes] = useState(false);
  const [routeSource, setRouteSource] = useState<'osrm' | 'straight' | 'none'>('none');
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [resolvedGeoCoords, setResolvedGeoCoords] = useState<Record<string, LatLng>>({});
  const [hiddenLessonIds, setHiddenLessonIds] = useState<string[]>([]);
  const [simulatedLessonId, setSimulatedLessonId] = useState<string | null>(null);
  const attemptedGeoKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setHiddenLessonIds([]);
    setSimulatedLessonId(null);
  }, [date]);

  const dayLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.date === date && isRideActiveStatus(l.status))
        .slice()
        .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)),
    [lessons, date],
  );

  const activeSimLessonId = useMemo(
    () =>
      simulatedLessonId && dayLessons.some((l) => l.id === simulatedLessonId)
        ? simulatedLessonId
        : null,
    [dayLessons, simulatedLessonId],
  );

  const stopData = useMemo(
    () =>
      buildMapStopData({
        dayLessons,
        branches,
        students,
        vehicles,
        instructorProfile,
        geocodedMap: resolvedGeoCoords,
        proposedLessonIds,
        hiddenLessonIds,
        simulatedLessonId: activeSimLessonId,
      }),
    [
      dayLessons,
      branches,
      students,
      vehicles,
      instructorProfile,
      resolvedGeoCoords,
      proposedLessonIds,
      hiddenLessonIds,
      activeSimLessonId,
    ],
  );

  // On-the-fly geocoding fallback for any stop/branch missing stored coordinates
  useEffect(() => {
    if (!consent.externalMaps) return;
    const mode = routingSettings.geocodingMode;
    const pending = stopData.missingAddressesToGeocode.filter((addr) => {
      const attemptKey = `${mode}:${normalizeAddressKey(addr)}`;
      return !attemptedGeoKeysRef.current.has(attemptKey);
    });

    if (pending.length === 0) return;

    let cancelled = false;
    setIsGeocoding(true);

    void (async () => {
      const additions: Record<string, LatLng> = {};
      for (const addr of pending) {
        if (cancelled) break;
        const normKey = normalizeAddressKey(addr);
        attemptedGeoKeysRef.current.add(`${mode}:${normKey}`);
        const res = await geocodeFreeformAddressOsm(addr, mode);
        if (res && !cancelled) {
          additions[normKey] = { lat: res.lat, lng: res.lng };
        }
      }

      if (!cancelled) {
        if (Object.keys(additions).length > 0) {
          setResolvedGeoCoords((prev) => ({ ...prev, ...additions }));
        }
        setIsGeocoding(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [stopData.missingAddressesToGeocode, routingSettings.geocodingMode, consent.externalMaps]);

  useEffect(() => {
    if (!consent.externalMaps) return;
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
  }, [consent.externalMaps]);

  useEffect(() => {
    if (!consent.externalMaps) return;
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    let cancelled = false;
    group.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];
    const coveredPinKeys = new Set<string>();
    const isSimulating = activeSimLessonId !== null;

    if (showAllStudents && !isSimulating) {
      for (const s of students) {
        if (
          !s.isActive ||
          s.studentStatus !== 'active' ||
          s.homeLat === null ||
          s.homeLng === null
        ) {
          continue;
        }
        const pos: [number, number] = [s.homeLat, s.homeLng];
        boundsPoints.push(pos);
        const icon = L.divIcon({
          className: 'irp-map-stu',
          html: `<div style="width:20px;height:20px;border-radius:9999px;background:#475569;border:2px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,.3);color:#fff;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;">${escapeHtml(s.shortCode || s.fullName.slice(0, 2).toUpperCase())}</div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        });
        L.marker(pos, { icon, zIndexOffset: 100 })
          .bindPopup(
            `<div style="font-size:12px"><strong>${escapeHtml(s.fullName)}</strong><br/>Klasse ${escapeHtml(s.licenseClass)}</div>`,
          )
          .addTo(group);
      }
    }

    for (const branch of branches) {
      if (!branch.isActive || branch.lat === null || branch.lng === null) continue;
      const pos: [number, number] = [branch.lat, branch.lng];
      coveredPinKeys.add(coordKey({ lat: branch.lat, lng: branch.lng }));
      if (!isSimulating || stopData.visibleLocalizedItems.length === 0) {
        boundsPoints.push(pos);
      }
      const icon = L.divIcon({
        className: 'irp-map-branch',
        html: `<div style="width:26px;height:26px;border-radius:8px;background:${escapeHtml(branch.color)};border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.35);display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700;">F</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      L.marker(pos, { icon, zIndexOffset: 250 })
        .bindPopup(
          `<div style="font-size:12px"><strong>${escapeHtml(branch.name)}</strong><br/>${escapeHtml(formatSingleLineAddress(branch))}</div>`,
        )
        .addTo(group);
    }

    const showInstructorHomePin =
      Boolean(stopData.instructorHomeCoords) &&
      (stopData.dayStartSource === 'instructor_home' ||
        Boolean(vehicles?.some((v) => v.isActive && v.usedPrivately)));
    if (showInstructorHomePin && stopData.instructorHomeCoords) {
      const pos: [number, number] = [
        stopData.instructorHomeCoords.lat,
        stopData.instructorHomeCoords.lng,
      ];
      coveredPinKeys.add(coordKey(stopData.instructorHomeCoords));
      if (!isSimulating || stopData.visibleLocalizedItems.length === 0) {
        boundsPoints.push(pos);
      }
      const homeIcon = L.divIcon({
        className: 'irp-map-instructor-home',
        html: `<div style="width:26px;height:26px;border-radius:8px;background:#4f46e5;border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.35);display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700;">H</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      const homeAddr = instructorProfile
        ? formatSingleLineAddress({
            street: instructorProfile.homeStreet,
            postalCode: instructorProfile.homePostalCode,
            city: instructorProfile.homeCity,
          })
        : '';
      L.marker(pos, { icon: homeIcon, zIndexOffset: 260 })
        .bindPopup(
          `<div style="font-size:12px"><strong>Wohnort Fahrlehrer</strong>${homeAddr ? `<br/>${escapeHtml(homeAddr)}` : ''}</div>`,
        )
        .addTo(group);
    }

    const hasProposalMode = Boolean(proposedLessonIds && proposedLessonIds.length > 0);
    const openLessonSafely = (lesson: PlannedRideDto) => {
      mapRef.current?.closePopup();
      onSelectRef.current?.(lesson);
    };

    for (const stopGroup of stopData.groups) {
      const pos: [number, number] = [stopGroup.coords.lat, stopGroup.coords.lng];
      coveredPinKeys.add(stopGroup.key);
      boundsPoints.push(pos);

      const pillWidth =
        stopGroup.items.length === 1
          ? 26
          : Math.max(32, stopGroup.label.length * 7 + 14);
      const bgStyle = stopGroup.backgroundStyle;
      const borderColor =
        hasProposalMode && !stopGroup.hasProposed ? '#0f172a' : '#ffffff';
      const boxShadow =
        hasProposalMode && stopGroup.hasProposed
          ? '0 0 0 2px rgba(20,184,166,0.55), 0 2px 6px rgba(15,23,42,.35)'
          : '0 2px 6px rgba(15,23,42,.35)';
      const anchorY = stopGroup.overlapsBranch ? 34 : 13;

      const icon = L.divIcon({
        className: 'irp-map-stop',
        html: `<div style="min-width:${pillWidth}px;height:26px;padding:0 6px;border-radius:9999px;background:${bgStyle};border:2px solid ${borderColor};box-shadow:${boxShadow};color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;white-space:nowrap;">${escapeHtml(stopGroup.label)}</div>`,
        iconSize: [pillWidth, 26],
        iconAnchor: [Math.round(pillWidth / 2), anchorY],
      });

      const popupEl = buildStopPopupElement(
        stopGroup,
        hasProposalMode,
        onSelectRef.current ? openLessonSafely : undefined,
      );
      const marker = L.marker(pos, { icon, zIndexOffset: 600 }).bindPopup(popupEl);
      if (stopGroup.items.length === 1) {
        marker.on('click', () => openLessonSafely(stopGroup.items[0].lesson));
      }
      marker.addTo(group);
    }

    const addedDropoffDots = new Set<string>();
    const addedStartDots = new Set<string>();

    for (const item of stopData.visibleLocalizedItems) {
      if (item.dropoffCoords) {
        boundsPoints.push([item.dropoffCoords.lat, item.dropoffCoords.lng]);
        const dk = coordKey(item.dropoffCoords);
        if (
          dk !== coordKey(item.pickupCoords) &&
          !coveredPinKeys.has(dk) &&
          !addedDropoffDots.has(dk)
        ) {
          addedDropoffDots.add(dk);
          const dotColor = item.vehicleColor;
          const labelText = `Ziel #${item.index}`;
          const pillW = Math.max(48, labelText.length * 6.5 + 12);
          const dotIcon = L.divIcon({
            className: 'irp-map-dropoff',
            html: `<div style="min-width:${pillW}px;height:22px;padding:0 6px;border-radius:9999px;background:#ffffff;color:${dotColor};border:2px solid ${dotColor};box-shadow:0 2px 5px rgba(15,23,42,.3);font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;white-space:nowrap;">${labelText}</div>`,
            iconSize: [pillW, 22],
            iconAnchor: [Math.round(pillW / 2), 11],
          });
          const dropMarker = L.marker([item.dropoffCoords.lat, item.dropoffCoords.lng], {
            icon: dotIcon,
            zIndexOffset: 480,
          }).bindPopup(
            `<div style="font-size:12px;line-height:1.4"><strong>Zielort #${item.index} (${escapeHtml(item.lesson.startTime)}–${escapeHtml(item.lesson.endTime)})</strong><br/>${escapeHtml(item.studentName)}<br/>Start: ${escapeHtml(item.lesson.pickupLabel)}<br/>Ende: <strong>${escapeHtml(item.lesson.dropoffLabel)}</strong>${item.lesson.dropoffAddress ? `<br/><span style="color:#64748b">${escapeHtml(item.lesson.dropoffAddress)}</span>` : ''}</div>`,
          );
          if (onSelectRef.current) {
            dropMarker.on('click', () => openLessonSafely(item.lesson));
          }
          dropMarker.addTo(group);
        }
      }

      if (item.deadheadFromCoords) {
        const sk = coordKey(item.deadheadFromCoords);
        if (isSimulating) {
          boundsPoints.push([
            item.deadheadFromCoords.lat,
            item.deadheadFromCoords.lng,
          ]);
        }
        if (
          !coveredPinKeys.has(sk) &&
          !addedStartDots.has(sk) &&
          (isSimulating || stopData.visibleLocalizedItems.length < stopData.localizedItems.length)
        ) {
          addedStartDots.add(sk);
          const startIcon = L.divIcon({
            className: 'irp-map-start',
            html: `<div style="height:22px;padding:0 7px;border-radius:9999px;background:#f59e0b;border:2px solid #fff;box-shadow:0 2px 6px rgba(15,23,42,.3);color:#fff;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;white-space:nowrap;">Start</div>`,
            iconSize: [42, 22],
            iconAnchor: [21, 11],
          });
          L.marker([item.deadheadFromCoords.lat, item.deadheadFromCoords.lng], {
            icon: startIcon,
            zIndexOffset: 500,
          })
            .bindPopup(
              `<div style="font-size:12px"><strong>Anfahrt ab:</strong><br/>${escapeHtml(item.deadheadFromLabel)}</div>`,
            )
            .addTo(group);
        }
      }
    }

    if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 13);
    } else if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), {
        padding: [36, 36],
        maxZoom: 14,
      });
    }

    const segments: Array<{
      kind: 'deadhead' | 'lesson';
      color: string;
      from: LatLng;
      to: LatLng;
    }> = [];

    for (const item of stopData.visibleLocalizedItems) {
      const pCoords = item.pickupCoords;
      const dCoords = item.dropoffCoords;
      if (item.deadheadFromCoords && pCoords) {
        segments.push({
          kind: 'deadhead',
          color: '#f59e0b',
          from: item.deadheadFromCoords,
          to: pCoords,
        });
      }
      if (pCoords && dCoords) {
        segments.push({
          kind: 'lesson',
          color: item.vehicleColor,
          from: pCoords,
          to: dCoords,
        });
      }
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
        L.polyline(res.coordinates, {
          color: seg.kind === 'deadhead' ? '#f59e0b' : seg.color,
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
  }, [
    branches,
    students,
    vehicles,
    instructorProfile,
    stopData,
    routingSettings,
    showAllStudents,
    proposedLessonIds,
    activeSimLessonId,
    consent.externalMaps,
  ]);

  const showHomeLegend =
    Boolean(stopData.instructorHomeCoords) &&
    (stopData.dayStartSource === 'instructor_home' ||
      Boolean(vehicles?.some((v) => v.isActive && v.usedPrivately)));

  const hasProposalMode = Boolean(proposedLessonIds && proposedLessonIds.length > 0);
  const allLocalized =
    dayLessons.length > 0 && stopData.localizedItems.length === dayLessons.length;
  const simIndex = activeSimLessonId
    ? dayLessons.findIndex((l) => l.id === activeSimLessonId)
    : -1;
  const visibleLocalizedCount = stopData.visibleLocalizedItems.length;
  const hiddenSet = new Set(hiddenLessonIds);

  const toggleLessonVisibility = (lessonId: string) => {
    setSimulatedLessonId(null);
    setHiddenLessonIds((prev) =>
      prev.includes(lessonId)
        ? prev.filter((id) => id !== lessonId)
        : [...prev, lessonId],
    );
  };

  const stepSimulation = (dir: -1 | 1) => {
    if (dayLessons.length === 0) return;
    if (simIndex === -1) {
      setSimulatedLessonId(dayLessons[0].id);
      return;
    }
    const nextIdx = simIndex + dir;
    if (nextIdx >= 0 && nextIdx < dayLessons.length) {
      setSimulatedLessonId(dayLessons[nextIdx].id);
    }
  };

  const activeSimLegend =
    activeSimLessonId !== null
      ? stopData.allLegendItems.find((i) => i.lesson.id === activeSimLessonId) ?? null
      : null;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-600">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
            <MapIcon className="h-3.5 w-3.5 text-teal-700" />
            {tr('OpenStreetMap & Fahrzeug-Routen')}</span>
          {stopData.vehicleLegend.length > 0 ? (
            stopData.vehicleLegend.map((entry) => (
              <span key={entry.key} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: entry.color }}
                />
                <span className="font-medium text-slate-700">{entry.label}</span>
                <span className="text-[11px] text-slate-500">({entry.sublabel})</span>
              </span>
            ))
          ) : (
            <span className="text-[11px] text-slate-400">{tr('Keine Fahrten an diesem Tag')}</span>
          )}
          {dayLessons.length > 0 && (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-500" /> {tr('Leerfahrt')}</span>
              <span className="inline-flex items-center gap-1">
                <span className="rounded-full border-2 border-teal-700 bg-white px-1.5 py-0 text-[9.5px] font-bold text-teal-800">
                  {tr('Ziel')}</span>
                {tr('Zielort (Einweg)')}</span>
            </>
          )}
          {showHomeLegend && (
            <span className="inline-flex items-center gap-1">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-indigo-600 text-[9px] font-bold text-white">
                H
              </span>{' '}
              {tr('Wohnort')}</span>
          )}
          {hasProposalMode && (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-400 ring-2 ring-teal-400" />{' '}
                {tr('KI-Vorschlag')}</span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-600 ring-2 ring-slate-900" />{' '}
                {tr('Bestand')}</span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-slate-500">
          {dayLessons.length > 0 && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                allLocalized
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              {stopData.localizedItems.length}/{dayLessons.length} {tr('Fahrten auf Karte')}</span>
          )}
          {isGeocoding && (
            <span className="inline-flex items-center gap-1 text-teal-700">
              <Loader2 className="h-3 w-3 animate-spin" />
              {tr('Ermittle Adressen…')}</span>
          )}
          {isLoadingRoutes && (
            <span className="inline-flex items-center gap-1 text-teal-700">
              <Loader2 className="h-3 w-3 animate-spin" />
              {tr('Lade OSRM…')}</span>
          )}
          {!isLoadingRoutes && routeSource === 'osrm' && (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <Navigation className="h-3 w-3" /> {tr('Echte Straßenrouten')}</span>
          )}
        </div>
      </div>

      {!isGeocoding && stopData.unmappedLessons.length > 0 && (
        <div className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
          <div>
            <span className="font-semibold">
              {stopData.unmappedLessons.length}{' '}
              {stopData.unmappedLessons.length === 1 ? tr('Fahrt') : tr('Fahrten')} {tr('ohne lokalisierbare GPS-Koordinaten:')}</span>{' '}
            {stopData.unmappedLessons
              .map(
                (u) =>
                  `#${u.index} ${u.lesson.startTime}–${u.lesson.endTime} ${u.studentName}${
                    u.address ? ` (${u.address})` : ' (keine Adresse)'
                  }`,
              )
              .join(' · ')}
          </div>
        </div>
      )}

      <div className="relative z-0 isolate">
        {consent.externalMaps ? (
          <div ref={containerRef} className={`w-full ${heightClass}`} />
        ) : (
          <div
            className={`flex w-full flex-col items-center justify-center gap-3 bg-slate-50 px-6 py-8 text-center ${heightClass}`}
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
              <Shield className="h-5 w-5" />
            </div>
            <div className="max-w-md space-y-1">
              <h4 className="text-sm font-bold text-slate-900">
                {tr('Interaktive OpenStreetMap-Karte & OSRM-Routing pausiert')}</h4>
              <p className="text-xs leading-relaxed text-slate-600">
                {tr('Zum Schutz Ihrer Privatsphäre (TDDDG / DSGVO) werden externe Kartenkacheln und Routenberechnungen erst nach Ihrer Einwilligung geladen. Bei Aktivierung wird Ihre IP-Adresse an OpenStreetMap- bzw. OSRM-Server übermittelt.')}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={grantExternalMapsConsent}
                className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                {tr('Karten & OSRM-Routing aktivieren')}</button>
              <button
                type="button"
                onClick={openConsentSettings}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {tr('Cookie-Einstellungen')}</button>
              <button
                type="button"
                onClick={() => openLegalDocument('privacy')}
                className="rounded-xl px-2.5 py-2 text-xs font-medium text-teal-700 underline hover:text-teal-900"
              >
                {tr('Datenschutzerklärung')}</button>
            </div>
          </div>
        )}
      </div>

      {dayLessons.length > 0 && (
        <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {activeSimLessonId === null ? (
                <button
                  type="button"
                  onClick={() => setSimulatedLessonId(dayLessons[0].id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{tr('Tag simulieren')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSimulatedLessonId(null)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-600 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>{tr('Alle anzeigen')}</span>
                </button>
              )}

              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
                <button
                  type="button"
                  disabled={simIndex === 0}
                  onClick={() => stepSimulation(-1)}
                  title={tr('Vorherige Fahrt')}
                  className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{tr('Zurück')}</span>
                </button>
                <span className="px-2 font-mono text-[11px] font-semibold text-slate-700">
                  {activeSimLessonId !== null
                    ? tr('Fahrt {{v0}} / {{v1}}', { v0: simIndex + 1, v1: dayLessons.length })
                    : tr('Sichtbar: {{v0}} / {{v1}}', { v0: visibleLocalizedCount, v1: stopData.localizedItems.length })}
                </span>
                <button
                  type="button"
                  disabled={simIndex === dayLessons.length - 1}
                  onClick={() => stepSimulation(1)}
                  title={tr('Nächste Fahrt')}
                  className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  <span className="hidden sm:inline">{tr('Weiter')}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {activeSimLessonId === null && (
              <div className="flex items-center gap-1.5 text-xs">
                {hiddenLessonIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHiddenLessonIds([])}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
                  >
                    {tr('Alle ein')}</button>
                )}
                {dayLessons.some((l) => !hiddenSet.has(l.id)) && (
                  <button
                    type="button"
                    onClick={() =>
                      setHiddenLessonIds(dayLessons.map((l) => l.id))
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-100"
                  >
                    {tr('Alle aus')}</button>
                )}
              </div>
            )}
          </div>

          {activeSimLegend && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-slate-800">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  <span
                    className="inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold text-white"
                    style={{ backgroundColor: activeSimLegend.vehicleColor }}
                  >
                    {activeSimLegend.index}
                  </span>
                  <span className="font-mono">
                    {activeSimLegend.lesson.startTime}–{activeSimLegend.lesson.endTime}
                  </span>
                  <span>{activeSimLegend.studentName}</span>
                  <span className="rounded bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                    {activeSimLegend.vehicleDisplayLabel} ({activeSimLegend.transmissionLabel})
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  {tr('Anfahrt ab:')}{' '}<strong>{activeSimLegend.deadheadFromLabel}</strong> (~
                  {activeSimLegend.lesson.estimatedDeadheadMin} {tr('Min.) ·')}{' '}
                  {activeSimLegend.lesson.pickupLabel} →{' '}
                  {activeSimLegend.lesson.dropoffLabel}
                  {!activeSimLegend.isLocalized && (
                    <span className="ml-1 font-semibold text-amber-800">
                      {tr('· Keine GPS-Koordinaten')}</span>
                  )}
                </div>
              </div>
              {onSelectLesson && (
                <button
                  type="button"
                  onClick={() => {
                    mapRef.current?.closePopup();
                    onSelectLesson(activeSimLegend.lesson);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                >
                  <Pencil className="h-3 w-3" />
                  <span>{tr('Termin bearbeiten')}</span>
                </button>
              )}
            </div>
          )}

          <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {stopData.allLegendItems.map((item) => {
              return (
                <div
                  key={item.lesson.id}
                  className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition-colors ${
                    item.isSimulated
                      ? 'border-teal-500 bg-teal-50/80 ring-1 ring-teal-300'
                      : item.isVisible
                        ? 'border-slate-200 bg-white hover:border-teal-300'
                        : 'border-slate-200 bg-slate-100/80 opacity-60'
                  }`}
                >
                  <button
                    type="button"
                    aria-label={tr('Fahrt ein-/ausblenden')}
                    title={
                      item.isVisible
                        ? tr('Fahrt auf Karte ausblenden')
                        : tr('Fahrt auf Karte einblenden')
                    }
                    onClick={() => toggleLessonVisibility(item.lesson.id)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  >
                    {item.isVisible ? (
                      <Eye className="h-3.5 w-3.5 text-teal-700" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setSimulatedLessonId((cur) =>
                        cur === item.lesson.id ? null : item.lesson.id,
                      )
                    }
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    title={tr('Fahrt einzeln mit Leerfahrt simulieren')}
                  >
                    <span
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold text-white"
                      style={{ backgroundColor: item.vehicleColor }}
                    >
                      {item.index}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-slate-900">
                          {item.lesson.startTime}–{item.lesson.endTime}
                        </span>
                        <span className="truncate font-semibold text-slate-800">
                          {item.studentName}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-semibold text-slate-700">
                          {item.vehicleDisplayLabel}
                        </span>
                        {hasProposalMode && (
                          <span
                            className={`rounded px-1 py-0.2 text-[10px] font-semibold ${
                              item.isProposed
                                ? 'bg-teal-100 text-teal-800'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {item.isProposed ? tr('KI') : tr('Bestand')}
                          </span>
                        )}
                        {!item.isLocalized && (
                          <span className="rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">
                            {tr('Ohne GPS')}</span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        {item.lesson.pickupLabel} → {item.lesson.dropoffLabel}
                        {isOneWayRide(item.lesson) && (
                          <span className="ml-1.5 rounded bg-cyan-50 px-1 py-0.2 text-[9.5px] font-semibold text-cyan-800">
                            {tr('Einweg')}</span>
                        )}
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
