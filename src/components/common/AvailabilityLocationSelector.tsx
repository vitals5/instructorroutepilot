import React from 'react';
import { AlertTriangle, Navigation, Route } from 'lucide-react';
import { SINGLE_LINE_ADDRESS_PLACEHOLDER } from '../../domain/address';
import {
  buildQuickRouteChips,
  resolveSlotLocationsForDisplay,
  STUDENT_LOCATION_CATEGORY_LABELS,
  type MinimalBranchLocation,
} from '../../domain/locationHelpers';
import type {
  AvailabilityDropoffLocationType,
  AvailabilityPickupLocationType,
  AvailabilitySlotDto,
  SpecialLocationDto,
  StudentSavedLocationDto,
} from '../../types/api';
import { useI18n } from '../../store/I18nContext';

export interface AvailabilityLocationSelectorProps {
  slot: AvailabilitySlotDto;
  onChange: (next: AvailabilitySlotDto) => void;
  homeAddress: string;
  homeCoords?: { lat: number; lng: number } | null;
  savedLocations: StudentSavedLocationDto[];
  branches: MinimalBranchLocation[];
  specialLocations: SpecialLocationDto[];
  compact?: boolean;
}

function encodePickupValue(slot: AvailabilitySlotDto): string {
  const pType: AvailabilityPickupLocationType =
    slot.pickupLocationType ??
    (slot.pickupOverrideAddress?.trim() ? 'custom_adhoc' : 'student_location');
  if (pType === 'custom_adhoc') return 'custom_adhoc';
  if (pType === 'student_location') {
    return slot.pickupLocationId ? `student_location:${slot.pickupLocationId}` : 'default_home';
  }
  if (pType === 'branch' && slot.pickupLocationId) {
    return `branch:${slot.pickupLocationId}`;
  }
  if (pType === 'special_location' && slot.pickupLocationId) {
    return `special_location:${slot.pickupLocationId}`;
  }
  return 'default_home';
}

function encodeDropoffValue(slot: AvailabilitySlotDto): string {
  const dType: AvailabilityDropoffLocationType = slot.dropoffLocationType ?? 'same_as_pickup';
  if (dType === 'same_as_pickup') return 'same_as_pickup';
  if (dType === 'flexible') return 'flexible';
  if (dType === 'custom_adhoc') return 'custom_adhoc';
  if (dType === 'student_location') {
    return slot.dropoffLocationId ? `student_location:${slot.dropoffLocationId}` : 'default_home';
  }
  if (dType === 'branch' && slot.dropoffLocationId) {
    return `branch:${slot.dropoffLocationId}`;
  }
  if (dType === 'special_location' && slot.dropoffLocationId) {
    return `special_location:${slot.dropoffLocationId}`;
  }
  return 'same_as_pickup';
}

/**
 * Reusable 2-click pickup and dropoff selector with quick route chips for a time window.
 */
export const AvailabilityLocationSelector: React.FC<AvailabilityLocationSelectorProps> = ({
  slot,
  onChange,
  homeAddress,
  homeCoords,
  savedLocations,
  branches,
  specialLocations,
  compact = false,
}) => {
  const { tr } = useI18n();
  const defaultHome =
    savedLocations.find((l) => l.isDefaultHome) ??
    savedLocations.find((l) => l.locationCategory === 'home') ??
    null;

  const chips = buildQuickRouteChips(savedLocations, branches, specialLocations);
  const resolved = resolveSlotLocationsForDisplay(slot, {
    homeAddress,
    homeCoords,
    savedLocations,
    branches,
    specialLocations,
  });

  const pickupValue = encodePickupValue(slot);
  const dropoffValue = encodeDropoffValue(slot);

  const visibleSpecials = specialLocations.filter(
    (sl) =>
      sl.isActive ||
      slot.pickupLocationId === sl.id ||
      slot.dropoffLocationId === sl.id,
  );

  const pickupAdhocAddr = slot.pickupAdhocAddress ?? slot.pickupOverrideAddress ?? '';
  const dropoffAdhocAddr = slot.dropoffAdhocAddress ?? '';
  const pickupHasCoords =
    slot.pickupAdhocLat != null && slot.pickupAdhocLng != null
      ? true
      : slot.pickupOverrideLat != null && slot.pickupOverrideLng != null;
  const dropoffHasCoords =
    slot.dropoffAdhocLat != null && slot.dropoffAdhocLng != null;

  const handlePickupSelect = (val: string) => {
    if (val === 'default_home') {
      onChange({
        ...slot,
        pickupLocationType: 'student_location',
        pickupLocationId: defaultHome?.id ?? null,
        pickupAdhocAddress: null,
        pickupAdhocLat: null,
        pickupAdhocLng: null,
        pickupOverrideAddress: null,
        pickupOverrideLat: null,
        pickupOverrideLng: null,
      });
      return;
    }
    if (val === 'custom_adhoc') {
      const existing = pickupAdhocAddr;
      onChange({
        ...slot,
        pickupLocationType: 'custom_adhoc',
        pickupLocationId: null,
        pickupAdhocAddress: existing,
        pickupOverrideAddress: existing || null,
      });
      return;
    }
    const [kind, id] = val.split(':');
    if (
      (kind === 'student_location' || kind === 'branch' || kind === 'special_location') &&
      id
    ) {
      onChange({
        ...slot,
        pickupLocationType: kind,
        pickupLocationId: id,
        pickupAdhocAddress: null,
        pickupAdhocLat: null,
        pickupAdhocLng: null,
        pickupOverrideAddress: null,
        pickupOverrideLat: null,
        pickupOverrideLng: null,
      });
    }
  };

  const handleDropoffSelect = (val: string) => {
    if (val === 'same_as_pickup' || val === 'flexible') {
      onChange({
        ...slot,
        dropoffLocationType: val,
        dropoffLocationId: null,
        dropoffAdhocAddress: null,
        dropoffAdhocLat: null,
        dropoffAdhocLng: null,
      });
      return;
    }
    if (val === 'default_home') {
      onChange({
        ...slot,
        dropoffLocationType: 'student_location',
        dropoffLocationId: defaultHome?.id ?? null,
        dropoffAdhocAddress: null,
        dropoffAdhocLat: null,
        dropoffAdhocLng: null,
      });
      return;
    }
    if (val === 'custom_adhoc') {
      onChange({
        ...slot,
        dropoffLocationType: 'custom_adhoc',
        dropoffLocationId: null,
        dropoffAdhocAddress: dropoffAdhocAddr,
      });
      return;
    }
    const [kind, id] = val.split(':');
    if (
      (kind === 'student_location' || kind === 'branch' || kind === 'special_location') &&
      id
    ) {
      onChange({
        ...slot,
        dropoffLocationType: kind,
        dropoffLocationId: id,
        dropoffAdhocAddress: null,
        dropoffAdhocLat: null,
        dropoffAdhocLng: null,
      });
    }
  };

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-slate-50/75 ${
        compact ? 'p-2.5' : 'p-3'
      } space-y-2`}
    >
      {/* Quick route preset chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
          {tr('Schnellwahl:')}</span>
        {chips.map((chip) => {
          const curPickupType = slot.pickupLocationType ?? 'student_location';
          const curPickupId = slot.pickupLocationId ?? (defaultHome?.id ?? null);
          const curDropoffType = slot.dropoffLocationType ?? 'same_as_pickup';
          const curDropoffId = slot.dropoffLocationId ?? null;
          const isMatch =
            curPickupType === chip.pickupLocationType &&
            (curPickupId ?? null) === (chip.pickupLocationId ?? (defaultHome?.id ?? null)) &&
            curDropoffType === chip.dropoffLocationType &&
            (curDropoffId ?? null) === (chip.dropoffLocationId ?? null);

          return (
            <button
              key={chip.id}
              type="button"
              onClick={() =>
                onChange({
                  ...slot,
                  pickupLocationType: chip.pickupLocationType,
                  pickupLocationId: chip.pickupLocationId,
                  pickupAdhocAddress: null,
                  pickupAdhocLat: null,
                  pickupAdhocLng: null,
                  pickupOverrideAddress: null,
                  pickupOverrideLat: null,
                  pickupOverrideLng: null,
                  dropoffLocationType: chip.dropoffLocationType,
                  dropoffLocationId: chip.dropoffLocationId,
                  dropoffAdhocAddress: null,
                  dropoffAdhocLat: null,
                  dropoffAdhocLng: null,
                })
              }
              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                isMatch
                  ? 'border-teal-600 bg-teal-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50/60'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Pickup & Dropoff selectors */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
            {tr('Abholort')}</label>
          <select
            value={pickupValue}
            onChange={(e) => handlePickupSelect(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value={defaultHome ? `student_location:${defaultHome.id}` : 'default_home'}>
              {defaultHome ? tr('{{v0}} (Wohnort Standard)', { v0: defaultHome.label }) : tr('Wohnort (Standard)')}
            </option>
            {savedLocations.filter((l) => l.id !== defaultHome?.id).length > 0 && (
              <optgroup label={tr('Gespeicherte Orte')}>
                {savedLocations
                  .filter((l) => l.id !== defaultHome?.id)
                  .map((loc) => (
                    <option key={loc.id} value={`student_location:${loc.id}`}>
                      {loc.label} ({tr(STUDENT_LOCATION_CATEGORY_LABELS[loc.locationCategory])})
                    </option>
                  ))}
              </optgroup>
            )}
            {branches.length > 0 && (
              <optgroup label={tr('Filialen')}>
                {branches.map((b) => (
                  <option key={b.id} value={`branch:${b.id}`}>
                    {tr('Filiale:')}{' '}{b.name}
                  </option>
                ))}
              </optgroup>
            )}
            {visibleSpecials.length > 0 && (
              <optgroup label={tr('Sonder-Treffpunkte')}>
                {visibleSpecials.map((sl) => (
                  <option key={sl.id} value={`special_location:${sl.id}`}>
                    {tr('Treffpunkt:')}{' '}{sl.label}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label={tr('Sonstiges')}>
              <option value="custom_adhoc">{tr('Einmalige Sonderadresse…')}</option>
            </optgroup>
          </select>

          {pickupValue === 'custom_adhoc' && (
            <div className="mt-1.5 space-y-1">
              <input
                type="text"
                value={pickupAdhocAddr}
                onChange={(e) =>
                  onChange({
                    ...slot,
                    pickupLocationType: 'custom_adhoc',
                    pickupLocationId: null,
                    pickupAdhocAddress: e.target.value,
                    pickupAdhocLat: null,
                    pickupAdhocLng: null,
                    pickupOverrideAddress: e.target.value || null,
                    pickupOverrideLat: null,
                    pickupOverrideLng: null,
                  })
                }
                placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              {pickupAdhocAddr.trim() && !pickupHasCoords && (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-amber-800">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span>
                    {slot.id
                      ? tr('Ohne GPS-Treffer – bitte Straße/PLZ prüfen')
                      : tr('GPS wird beim Speichern geprüft')}
                  </span>
                </span>
              )}
            </div>
          )}
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
            {tr('Zielort / Absetzen')}</label>
          <select
            value={dropoffValue}
            onChange={(e) => handleDropoffSelect(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="same_as_pickup">{tr('Wie Abholort')}</option>
            <option value="flexible">{tr('Flexibel (KI wählt optimalen Zielort)')}</option>
            {savedLocations.length > 0 ? (
              <optgroup label={tr('Gespeicherte Orte')}>
                {savedLocations.map((loc) => (
                  <option key={loc.id} value={`student_location:${loc.id}`}>
                    {loc.label} ({tr(STUDENT_LOCATION_CATEGORY_LABELS[loc.locationCategory])})
                  </option>
                ))}
              </optgroup>
            ) : (
              <option value="default_home">{tr('Wohnort')}</option>
            )}
            {branches.length > 0 && (
              <optgroup label={tr('Filialen')}>
                {branches.map((b) => (
                  <option key={b.id} value={`branch:${b.id}`}>
                    {tr('Filiale:')}{' '}{b.name}
                  </option>
                ))}
              </optgroup>
            )}
            {visibleSpecials.length > 0 && (
              <optgroup label={tr('Sonder-Treffpunkte')}>
                {visibleSpecials.map((sl) => (
                  <option key={sl.id} value={`special_location:${sl.id}`}>
                    {tr('Treffpunkt:')}{' '}{sl.label}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label={tr('Sonstiges')}>
              <option value="custom_adhoc">{tr('Einmalige Zieladresse…')}</option>
            </optgroup>
          </select>

          {dropoffValue === 'custom_adhoc' && (
            <div className="mt-1.5 space-y-1">
              <input
                type="text"
                value={dropoffAdhocAddr}
                onChange={(e) =>
                  onChange({
                    ...slot,
                    dropoffLocationType: 'custom_adhoc',
                    dropoffLocationId: null,
                    dropoffAdhocAddress: e.target.value,
                    dropoffAdhocLat: null,
                    dropoffAdhocLng: null,
                  })
                }
                placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              {dropoffAdhocAddr.trim() && !dropoffHasCoords && (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-amber-800">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span>
                    {slot.id
                      ? tr('Ohne GPS-Treffer – bitte Straße/PLZ prüfen')
                      : tr('GPS wird beim Speichern geprüft')}
                  </span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Compact route summary for one-way / flexible selections */}
      {(resolved.isOneWay || resolved.isFlexibleDropoff) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
              resolved.isFlexibleDropoff
                ? 'bg-sky-100 text-sky-900'
                : 'bg-indigo-100 text-indigo-900'
            }`}
          >
            {resolved.isFlexibleDropoff ? (
              <Navigation className="h-3 w-3 shrink-0" />
            ) : (
              <Route className="h-3 w-3 shrink-0" />
            )}
            <span>
              {resolved.isFlexibleDropoff
                ? tr('Flexibles Ziel: {{v0}} → KI wählt Ziel', { v0: resolved.pickupLabel })
                : tr('Einwegfahrt: {{v0}} → {{v1}}', { v0: resolved.pickupLabel, v1: resolved.dropoffLabel })}
            </span>
          </span>
        </div>
      )}
    </div>
  );
};
