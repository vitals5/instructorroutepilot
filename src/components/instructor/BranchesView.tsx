import React, { useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Compass,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatSingleLineAddress,
  parseSingleLineAddress,
  SINGLE_LINE_ADDRESS_PLACEHOLDER,
} from '../../domain/address';
import {
  formatSavedLocationAddress,
  SPECIAL_LOCATION_CATEGORY_LABELS,
} from '../../domain/locationHelpers';
import { resolveFormCoordsOnSave } from '../../services/routing';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  BranchDto,
  SpecialLocationCategory,
  SpecialLocationDto,
} from '../../types/api';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { EmptyState } from '../common/EmptyState';
import { Modal } from '../common/Modal';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { useI18n } from '../../store/I18nContext';

const COLOR_PRESETS = ['#0f766e', '#2563eb', '#d97706', '#7c3aed', '#dc2626', '#059669'];

export const BranchesView: React.FC = () => {
  const { tr } = useI18n();
  const {
    workspace,
    canManageSchool,
    createBranch,
    updateBranch,
    deleteBranch,
    createSpecialLocation,
    updateSpecialLocation,
    deleteSpecialLocation,
  } = useInstructor();
  const { pushToast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BranchDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BranchDto | null>(null);
  const [saving, setSaving] = useState(false);

  const [specialModalOpen, setSpecialModalOpen] = useState(false);
  const [editingSpecial, setEditingSpecial] = useState<SpecialLocationDto | null>(null);
  const [deleteSpecialTarget, setDeleteSpecialTarget] = useState<SpecialLocationDto | null>(null);
  const [savingSpecial, setSavingSpecial] = useState(false);
  const [specialLabel, setSpecialLabel] = useState('');
  const [specialCategory, setSpecialCategory] =
    useState<SpecialLocationCategory>('meeting_point');
  const [specialAddress, setSpecialAddress] = useState('');
  const [specialNotes, setSpecialNotes] = useState('');
  const [specialIsActive, setSpecialIsActive] = useState(true);
  const [specialGeocodingWarning, setSpecialGeocodingWarning] = useState<string | null>(null);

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
      pushToast('info', tr('Filiale „{{v0}}“ gelöscht.', { v0: deleteTarget.name }));
      setDeleteTarget(null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    }
  };

  const openCreateSpecial = () => {
    setEditingSpecial(null);
    setSpecialLabel('');
    setSpecialCategory('meeting_point');
    setSpecialAddress('');
    setSpecialNotes('');
    setSpecialIsActive(true);
    setSpecialModalOpen(true);
  };

  const openEditSpecial = (sl: SpecialLocationDto) => {
    setEditingSpecial(sl);
    setSpecialLabel(sl.label);
    setSpecialCategory(sl.locationCategory);
    setSpecialAddress(formatSavedLocationAddress(sl));
    setSpecialNotes(sl.notes ?? '');
    setSpecialIsActive(sl.isActive);
    setSpecialModalOpen(true);
  };

  const handleSubmitSpecial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!specialLabel.trim() || !specialAddress.trim()) {
      pushToast('error', 'Bitte Bezeichnung und vollständige Adresse angeben.');
      return;
    }
    setSavingSpecial(true);
    try {
      const payload = {
        label: specialLabel.trim(),
        locationCategory: specialCategory,
        address: specialAddress.trim(),
        notes: specialNotes.trim() || null,
        isActive: specialIsActive,
      };
      const res = editingSpecial
        ? await updateSpecialLocation(editingSpecial.id, payload)
        : await createSpecialLocation(payload);
      setSpecialGeocodingWarning(res.geocodingWarning ?? null);
      if (res.geocodingWarning) {
        pushToast('info', res.geocodingWarning);
      } else {
        pushToast(
          'success',
          editingSpecial ? 'Sonder-Treffpunkt aktualisiert.' : 'Sonder-Treffpunkt angelegt.',
        );
      }
      setSpecialModalOpen(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Sonder-Treffpunkt konnte nicht gespeichert werden.',
      );
    } finally {
      setSavingSpecial(false);
    }
  };

  const handleConfirmDeleteSpecial = async () => {
    if (!deleteSpecialTarget) return;
    try {
      await deleteSpecialLocation(deleteSpecialTarget.id);
      pushToast('info', tr('Sonder-Treffpunkt „{{v0}}“ gelöscht.', { v0: deleteSpecialTarget.label }));
      setDeleteSpecialTarget(null);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Löschen fehlgeschlagen.');
    }
  };

  const specialLocations = workspace.specialLocations ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          {tr('Verwalten Sie alle Fahrschul-Filialen als Start-/Endpunkte und Sammelorte.')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <ContextHelpLink category="locations-map" />
          {canManageSchool && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              <span>{tr('Neue Filiale')}</span>
            </button>
          )}
        </div>
      </div>

      {!canManageSchool && (
        <div className="flex items-center gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900">
          <Lock className="h-4 w-4 shrink-0 text-sky-700" />
          <span>
            {tr('Leseansicht: Filialen gehören zur gesamten Fahrschule und werden zentral durch die Fahrschulleitung angelegt oder bearbeitet.')}</span>
        </div>
      )}

      {workspace.branches.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title={tr('Noch keine Filiale angelegt')}
          description={tr('Legen Sie mindestens eine Filiale (z. B. Hauptstelle oder Filiale Nord) als Bezugspunkt für Routenketten an.')}
          action={
            canManageSchool ? (
              <button
                type="button"
                onClick={openCreate}
                className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
              >
                {tr('Erste Filiale anlegen')}</button>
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
                        {tr('Standard')}</span>
                    )}
                    {!branch.isActive && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                        {tr('Inaktiv')}</span>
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
                      {tr('GPS aktiv')}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      {tr('Noch ohne GPS-Koordinaten')}</span>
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
                    <span>{tr('Bearbeiten')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(branch)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{tr('Löschen')}</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        title={editing ? tr('Filiale bearbeiten') : tr('Neue Filiale anlegen')}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Bezeichnung *')}</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tr('z. B. Filiale Zentrum')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Adresse *')}</label>
              <input
                type="text"
                required
                placeholder={tr('Straße Hausnummer, PLZ Ort (z. B. Theresienplatz 1, 94315 Straubing)')}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="mt-1.5 font-mono text-[11px] text-slate-500">
                {!address.trim()
                  ? tr('GPS-Koordinaten werden beim Speichern automatisch ermittelt.')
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
              <span className="text-xs font-semibold text-slate-700">{tr('Farbe:')}</span>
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
                {tr('Standard-Startpunkt')}</label>
              <label className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                {tr('Aktiv')}</label>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              {tr('Abbrechen')}</button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? tr('Speichere…') : tr('Speichern')}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={tr('Filiale löschen?')}
        message={`Möchten Sie die Filiale „${deleteTarget?.name ?? ''}“ wirklich löschen?`}
        confirmLabel={tr('Löschen')}
        destructive
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Fahrschulweite Sonder-Treffpunkte */}
      <section className="space-y-4 border-t border-slate-200 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Compass className="h-4.5 w-4.5 text-teal-700" />
              <span>{tr('Sonder-Treffpunkte der Fahrschule')}</span>
            </h2>
            <p className="text-xs text-slate-600">
              {tr('Gemeinsame Treffpunkte (z. B. Pendlerparkplatz, TÜV/Prüfstelle, Bahnhof oder Übungsplatz) für Schüler-Zeitfenster und KI-Anschlussketten (X1, X2, …).')}</p>
          </div>
          <button
            type="button"
            onClick={openCreateSpecial}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>{tr('Neuer Sonder-Treffpunkt')}</span>
          </button>
        </div>

        {specialGeocodingWarning && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">{tr('Adresse auf Karte nicht eindeutig verortet')}</p>
                <p>{specialGeocodingWarning}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSpecialGeocodingWarning(null)}
              className="rounded p-1 text-amber-700 hover:bg-amber-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {specialLocations.length === 0 ? (
          <EmptyState
            icon={<Compass className="h-6 w-6" />}
            title={tr('Noch kein Sonder-Treffpunkt angelegt')}
            description={tr('Hinterlegen Sie wiederkehrende Treffpunkte wie Bahnhöfe, Pendlerparkplätze oder Prüfstellen, damit Schüler sie direkt im Zeitfenster wählen können.')}
            action={
              <button
                type="button"
                onClick={openCreateSpecial}
                className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
              >
                {tr('Ersten Sonder-Treffpunkt anlegen')}</button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {specialLocations.map((sl, index) => {
              const hasGps = sl.latitude !== null && sl.longitude !== null;
              return (
                <div
                  key={sl.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-teal-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-teal-900">
                            X{index + 1}
                          </span>
                          <h3 className="font-semibold text-slate-900">{sl.label}</h3>
                        </div>
                        <span className="mt-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {tr(SPECIAL_LOCATION_CATEGORY_LABELS[sl.locationCategory])}
                        </span>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          sl.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {sl.isActive ? tr('Aktiv') : tr('Inaktiv')}
                      </span>
                    </div>

                    <p className="mt-2 text-xs text-slate-600">
                      {formatSavedLocationAddress(sl) || 'Keine Adresse hinterlegt'}
                    </p>
                    {sl.notes && (
                      <p className="mt-1 text-[11px] text-slate-500">{sl.notes}</p>
                    )}

                    <div className="mt-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          hasGps
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {hasGps ? (
                          <>
                            <CheckCircle2 className="h-3 w-3" />
                            <span>{tr('GPS aktiv')}</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="h-3 w-3" />
                            <span>{tr('Ohne GPS')}</span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => openEditSpecial(sl)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>{tr('Bearbeiten')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteSpecialTarget(sl)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{tr('Löschen')}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <Modal
        isOpen={specialModalOpen}
        title={
          editingSpecial ? tr('Sonder-Treffpunkt bearbeiten') : tr('Neuen Sonder-Treffpunkt anlegen')
        }
        onClose={() => setSpecialModalOpen(false)}
      >
        <form onSubmit={(e) => void handleSubmitSpecial(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Bezeichnung *')}</label>
              <input
                type="text"
                required
                value={specialLabel}
                onChange={(e) => setSpecialLabel(e.target.value)}
                placeholder={tr('z. B. P+R Autobahn-Pendlerparkplatz')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Kategorie')}</label>
              <select
                value={specialCategory}
                onChange={(e) => setSpecialCategory(e.target.value as SpecialLocationCategory)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {(
                  Object.keys(SPECIAL_LOCATION_CATEGORY_LABELS) as SpecialLocationCategory[]
                ).map((cat) => (
                  <option key={cat} value={cat}>
                    {tr(SPECIAL_LOCATION_CATEGORY_LABELS[cat])}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Adresse *')}</label>
              <input
                type="text"
                required
                value={specialAddress}
                onChange={(e) => setSpecialAddress(e.target.value)}
                placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {tr('Hinweis (optional)')}</label>
              <input
                type="text"
                value={specialNotes}
                onChange={(e) => setSpecialNotes(e.target.value)}
                placeholder={tr('z. B. Treffpunkt am Nordeingang neben der Bäckerei')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={specialIsActive}
              onChange={(e) => setSpecialIsActive(e.target.checked)}
            />
            {tr('Aktiv (im Schüler-Portal & Zeitfenstern auswählbar)')}</label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setSpecialModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              {tr('Abbrechen')}</button>
            <button
              type="submit"
              disabled={savingSpecial}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingSpecial ? tr('Speichere…') : tr('Speichern')}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteSpecialTarget)}
        title={tr('Sonder-Treffpunkt löschen?')}
        message={`Möchten Sie den Sonder-Treffpunkt „${deleteSpecialTarget?.label ?? ''}“ wirklich löschen? Betroffene Zeitfenster fallen automatisch auf Standard-Orte zurück.`}
        confirmLabel={tr('Löschen')}
        destructive
        onConfirm={() => void handleConfirmDeleteSpecial()}
        onCancel={() => setDeleteSpecialTarget(null)}
      />
    </div>
  );
};
