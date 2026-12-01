import React, { useState } from 'react';
import { Building2, Lock, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  formatSingleLineAddress,
  parseSingleLineAddress,
} from '../../domain/address';
import { resolveFormCoordsOnSave } from '../../services/routing';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type { BranchDto } from '../../types/api';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState } from '../common/EmptyState';
import { Modal } from '../common/Modal';
import { ContextHelpLink } from '../help/ContextHelpLink';

const COLOR_PRESETS = ['#0f766e', '#2563eb', '#d97706', '#7c3aed', '#dc2626', '#059669'];

export const BranchesView: React.FC = () => {
  const { workspace, canManageSchool, createBranch, updateBranch, deleteBranch } = useInstructor();
  const { pushToast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BranchDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BranchDto | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [initialAddress, setInitialAddress] = useState('');
  const [color, setColor] = useState('#0f766e');
  const [isDefaultStart, setIsDefaultStart] = useState(false);
  const [isActive, setIsActive] = useState(true);

  if (!workspace) return null;

  const openCreate = () => {
    setEditing(null);
    setName('');
    setAddress('');
    setInitialAddress('');
    setColor(COLOR_PRESETS[workspace.branches.length % COLOR_PRESETS.length]);
    setIsDefaultStart(workspace.branches.length === 0);
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (b: BranchDto) => {
    setEditing(b);
    setName(b.name);
    const formattedAddr = formatSingleLineAddress({
      street: b.street,
      postalCode: b.postalCode,
      city: b.city,
    });
    setAddress(formattedAddr);
    setInitialAddress(formattedAddr);
    setColor(b.color);
    setIsDefaultStart(b.isDefaultStart);
    setIsActive(b.isActive);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedAddr = parseSingleLineAddress(address);
      const resolvedCoords = await resolveFormCoordsOnSave({
        address: parsedAddr,
        latText: editing?.lat != null ? String(editing.lat) : '',
        lngText: editing?.lng != null ? String(editing.lng) : '',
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
        street: parsedAddr.street,
        postalCode: parsedAddr.postalCode,
        city: parsedAddr.city,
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
        <div className="flex flex-wrap items-center gap-2">
          <ContextHelpLink category="locations-map" />
          {canManageSchool && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              <span>Neue Filiale</span>
            </button>
          )}
        </div>
      </div>

      {!canManageSchool && (
        <div className="flex items-center gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900">
          <Lock className="h-4 w-4 shrink-0 text-sky-700" />
          <span>
            Leseansicht: Filialen gehören zur gesamten Fahrschule und werden zentral durch die
            Fahrschulleitung angelegt oder bearbeitet.
          </span>
        </div>
      )}

      {workspace.branches.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title="Noch keine Filiale angelegt"
          description="Legen Sie mindestens eine Filiale (z. B. Hauptstelle oder Filiale Nord) als Bezugspunkt für Routenketten an."
          action={
            canManageSchool ? (
              <button
                type="button"
                onClick={openCreate}
                className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
              >
                Erste Filiale anlegen
              </button>
            ) : undefined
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
                    {formatSingleLineAddress({
                      street: branch.street,
                      postalCode: branch.postalCode,
                      city: branch.city,
                    })}
                  </span>
                </div>
                <div className="mt-2">
                  {branch.lat !== null && branch.lng !== null ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      GPS aktiv
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      Noch ohne GPS-Koordinaten
                    </span>
                  )}
                </div>
              </div>

              {canManageSchool && (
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
              )}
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
                Adresse *
              </label>
              <input
                type="text"
                required
                placeholder="Straße Hausnummer, PLZ Ort (z. B. Theresienplatz 1, 94315 Straubing)"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="mt-1.5 font-mono text-[11px] text-slate-500">
                {!address.trim()
                  ? 'GPS-Koordinaten werden beim Speichern automatisch ermittelt.'
                  : editing && address.trim() !== initialAddress.trim()
                    ? 'Adresse geändert — GPS-Koordinaten werden beim Speichern automatisch neu bestimmt.'
                    : editing && editing.lat !== null && editing.lng !== null
                      ? 'GPS-Koordinaten aktiv (werden bei Adressänderung automatisch aktualisiert).'
                      : 'GPS-Koordinaten werden beim Speichern automatisch bestimmt.'}
              </div>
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
