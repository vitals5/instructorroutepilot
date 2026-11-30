import React, { useState } from 'react';
import { Building2, MapPin, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  geocodeAddressOsm,
  resolveFormCoordsOnSave,
} from '../../services/routing';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { BranchDto } from '../../types/api';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState } from '../common/EmptyState';
import { Modal } from '../common/Modal';

const COLOR_PRESETS = ['#0f766e', '#2563eb', '#d97706', '#7c3aed', '#dc2626', '#059669'];

export const BranchesView: React.FC = () => {
  const { workspace, createBranch, updateBranch, deleteBranch } = useInstructor();
  const { pushToast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BranchDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BranchDto | null>(null);
  const [geocoding, setGeocoding] = useState(false);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [street, setStreet] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [city, setCity] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [color, setColor] = useState('#0f766e');
  const [isDefaultStart, setIsDefaultStart] = useState(false);
  const [isActive, setIsActive] = useState(true);

  if (!workspace) return null;

  const openCreate = () => {
    setEditing(null);
    setName('');
    setStreet('');
    setPostalCode('');
    setCity('');
    setLat('');
    setLng('');
    setColor(COLOR_PRESETS[workspace.branches.length % COLOR_PRESETS.length]);
    setIsDefaultStart(workspace.branches.length === 0);
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (b: BranchDto) => {
    setEditing(b);
    setName(b.name);
    setStreet(b.street);
    setPostalCode(b.postalCode);
    setCity(b.city);
    setLat(b.lat !== null ? String(b.lat) : '');
    setLng(b.lng !== null ? String(b.lng) : '');
    setColor(b.color);
    setIsDefaultStart(b.isDefaultStart);
    setIsActive(b.isActive);
    setModalOpen(true);
  };

  const handleGeocode = async () => {
    setGeocoding(true);
    try {
      const res = await geocodeAddressOsm(
        { street, postalCode, city },
        workspace.workRules.routingSettings.geocodingMode,
      );
      if (!res) {
        pushToast('warning', 'Keine Koordinaten für diese Adresse gefunden.');
      } else {
        setLat(String(res.lat));
        setLng(String(res.lng));
        pushToast('success', `Koordinaten über ${res.provider} ermittelt.`);
      }
    } finally {
      setGeocoding(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const resolvedCoords = await resolveFormCoordsOnSave({
        address: { street, postalCode, city },
        latText: lat,
        lngText: lng,
        previous: editing
          ? {
              street: editing.street,
              postalCode: editing.postalCode,
              city: editing.city,
              lat: editing.lat,
              lng: editing.lng,
            }
          : null,
        mode: workspace.workRules.routingSettings.geocodingMode,
      });

      const payload = {
        name: name.trim(),
        street: street.trim(),
        postalCode: postalCode.trim(),
        city: city.trim(),
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        color,
        isDefaultStart,
        isDefaultEnd: isDefaultStart,
        isActive,
      };
      if (editing) {
        await updateBranch(editing.id, payload);
        pushToast('success', 'Filiale aktualisiert.');
      } else {
        await createBranch(payload);
        pushToast('success', 'Filiale angelegt.');
      }
      setModalOpen(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Filiale konnte nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteBranch(deleteTarget.id);
      pushToast('info', `Filiale „${deleteTarget.name}“ gelöscht.`);
      setDeleteTarget(null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Verwalten Sie alle Fahrschul-Filialen als Start-/Endpunkte und Sammelorte.
        </p>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
        >
          <Plus className="h-4 w-4" />
          <span>Neue Filiale</span>
        </button>
      </div>

      {workspace.branches.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title="Noch keine Filiale angelegt"
          description="Legen Sie mindestens eine Filiale (z. B. Hauptstelle oder Filiale Nord) als Bezugspunkt für Routenketten an."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
            >
              Erste Filiale anlegen
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {workspace.branches.map((branch) => (
            <div
              key={branch.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-3.5 w-3.5 rounded-full"
                      style={{ backgroundColor: branch.color }}
                    />
                    <h3 className="text-base font-bold text-slate-900">{branch.name}</h3>
                  </div>
                  <div className="flex gap-1">
                    {branch.isDefaultStart && (
                      <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
                        Standard
                      </span>
                    )}
                    {!branch.isActive && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                        Inaktiv
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex items-start gap-1.5 text-xs text-slate-600">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>
                    {branch.street}, {branch.postalCode} {branch.city}
                  </span>
                </div>
                <div className="mt-1.5 font-mono text-[11px] text-slate-400">
                  {branch.lat !== null && branch.lng !== null
                    ? `${branch.lat.toFixed(4)}, ${branch.lng.toFixed(4)}`
                    : 'Noch ohne GPS-Koordinaten'}
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => openEdit(branch)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Bearbeiten</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(branch)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Löschen</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        title={editing ? 'Filiale bearbeiten' : 'Neue Filiale anlegen'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Bezeichnung *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="z. B. Filiale Zentrum"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Straße &amp; Hausnummer *
              </label>
              <input
                type="text"
                required
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">PLZ *</label>
              <input
                type="text"
                required
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Ort *</label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                GPS-Koordinaten (für OSRM-Routing &amp; Karte)
              </span>
              <button
                type="button"
                onClick={() => void handleGeocode()}
                disabled={geocoding}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 ring-1 ring-slate-200 hover:bg-teal-50 disabled:opacity-50"
              >
                <Search className="h-3 w-3" />
                <span>{geocoding ? 'Suche…' : 'Koordinaten über OSM ermitteln'}</span>
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input
                type="number"
                step="any"
                placeholder="Breitengrad (Lat)"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                step="any"
                placeholder="Längengrad (Lng)"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-700">Farbe:</span>
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`h-6 w-6 rounded-full border-2 ${
                    color === c ? 'border-slate-900 scale-110' : 'border-white'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="flex items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isDefaultStart}
                  onChange={(e) => setIsDefaultStart(e.target.checked)}
                />
                Standard-Startpunkt
              </label>
              <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                Aktiv
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? 'Speichere…' : 'Speichern'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Filiale löschen?"
        message={`Möchten Sie die Filiale „${deleteTarget?.name ?? ''}“ wirklich löschen?`}
        confirmLabel="Löschen"
        destructive
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
