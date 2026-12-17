import React, { useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  GraduationCap,
  Home,
  Lock,
  MapPin,
  Pencil,
  Plus,
  TrainFront,
  Trash2,
  X,
} from 'lucide-react';
import { SINGLE_LINE_ADDRESS_PLACEHOLDER } from '../../domain/address';
import {
  formatSavedLocationAddress,
  STUDENT_LOCATION_CATEGORY_LABELS,
} from '../../domain/locationHelpers';
import type { UpsertStudentSavedLocationPayload } from '../../services/apiClient';
import type {
  StudentLocationCategory,
  StudentSavedLocationDto,
} from '../../types/api';
import { useI18n } from '../../store/I18nContext';

export interface SavedLocationsManagerProps {
  locations: StudentSavedLocationDto[];
  onCreate: (payload: UpsertStudentSavedLocationPayload) => Promise<{
    location: StudentSavedLocationDto | null;
    geocodingWarning: string | null;
  }>;
  onUpdate: (
    id: string,
    payload: UpsertStudentSavedLocationPayload,
  ) => Promise<{
    location: StudentSavedLocationDto | null;
    geocodingWarning: string | null;
  }>;
  onDelete: (id: string) => Promise<void>;
  compact?: boolean;
  title?: string;
}

const CATEGORY_ORDER: StudentLocationCategory[] = [
  'school',
  'work',
  'transit_hub',
  'custom',
  'home',
];

function CategoryIcon({
  category,
  className = 'h-3.5 w-3.5',
}: {
  category: StudentLocationCategory;
  className?: string;
}) {
  if (category === 'home') return <Home className={className} />;
  if (category === 'school') return <GraduationCap className={className} />;
  if (category === 'work') return <Briefcase className={className} />;
  if (category === 'transit_hub') return <TrainFront className={className} />;
  return <MapPin className={className} />;
}

/**
 * Reusable CRUD widget for saved pickup and dropoff locations belonging to a student.
 */
export const SavedLocationsManager: React.FC<SavedLocationsManagerProps> = ({
  locations,
  onCreate,
  onUpdate,
  onDelete,
  compact = false,
  title = 'Gespeicherte Abhol- & Zielorte',
}) => {
  const { tr } = useI18n();
  const [formOpen, setFormOpen] = useState(false);
  const [editingLoc, setEditingLoc] = useState<StudentSavedLocationDto | null>(null);
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<StudentLocationCategory>('school');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [geocodingWarning, setGeocodingWarning] = useState<string | null>(null);

  const openCreateForm = () => {
    setEditingLoc(null);
    setLabel('');
    setCategory('school');
    setAddress('');
    setErrorMsg(null);
    setFormOpen(true);
  };

  const openEditForm = (loc: StudentSavedLocationDto) => {
    setEditingLoc(loc);
    setLabel(loc.label);
    setCategory(loc.locationCategory);
    setAddress(formatSavedLocationAddress(loc));
    setErrorMsg(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingLoc(null);
    setErrorMsg(null);
  };

  const handleSave = async () => {
    if (!label.trim()) {
      setErrorMsg('Bitte eine Bezeichnung (z. B. Berufsschule oder Arbeitsplatz) angeben.');
      return;
    }
    if (!address.trim()) {
      setErrorMsg('Bitte eine vollständige Adresse (Straße Hausnr., PLZ Ort) angeben.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload: UpsertStudentSavedLocationPayload = {
        label: label.trim(),
        locationCategory: editingLoc?.isDefaultHome ? 'home' : category,
        address: address.trim(),
      };
      const res = editingLoc
        ? await onUpdate(editingLoc.id, payload)
        : await onCreate(payload);
      setGeocodingWarning(res.geocodingWarning ?? null);
      closeForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ort konnte nicht gespeichert werden.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (loc: StudentSavedLocationDto) => {
    if (loc.isDefaultHome) return;
    setDeletingId(loc.id);
    setErrorMsg(null);
    try {
      await onDelete(loc.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ort konnte nicht gelöscht werden.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-slate-50/70 ${
        compact ? 'p-3' : 'p-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
            <MapPin className="h-3.5 w-3.5 text-teal-700" />
            <span>{title}</span>
          </h4>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {tr('Schule, Arbeitsplatz oder Bahnhof einmal anlegen und in jedem Zeitfenster mit einem Klick wählen.')}</p>
        </div>
        {!formOpen && (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{tr('Ort hinzufügen')}</span>
          </button>
        )}
      </div>

      {geocodingWarning && (
        <div
          role="alert"
          className="mt-2.5 flex items-start justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">{tr('Adresse auf Karte nicht eindeutig verortet')}</p>
              <p>{geocodingWarning}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label={tr('Warnung schließen')}
            onClick={() => setGeocodingWarning(null)}
            className="rounded p-0.5 text-amber-700 hover:bg-amber-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {errorMsg}
        </div>
      )}

      {formOpen && (
        <div className="mt-3 space-y-2.5 rounded-xl border border-teal-200 bg-white p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800">
              {editingLoc ? tr('Ort bearbeiten: {{v0}}', { v0: editingLoc.label }) : tr('Neuen Ort anlegen')}
            </span>
            <button
              type="button"
              onClick={closeForm}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {!editingLoc?.isDefaultHome && (
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                {tr('Kategorie')}</label>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_ORDER.filter((c) => c !== 'home').map((cat) => {
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        active
                          ? 'border-teal-600 bg-teal-700 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <CategoryIcon category={cat} className="h-3 w-3" />
                      <span>{tr(STUDENT_LOCATION_CATEGORY_LABELS[cat])}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                {tr('Bezeichnung *')}</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={tr('z. B. Berufsschule, Bahnhof, Ausbildungsbetrieb')}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                {tr('Adresse *')}</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={SINGLE_LINE_ADDRESS_PLACEHOLDER}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={closeForm}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              {tr('Abbrechen')}</button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? tr('Speichere & prüfe GPS…') : tr('Ort speichern')}
            </button>
          </div>
        </div>
      )}

      {locations.length === 0 ? (
        <p className="mt-2.5 text-xs text-slate-500">
          {tr('Noch keine zusätzlichen Orte angelegt (Standard ist die hinterlegte Wohnadresse).')}</p>
      ) : (
        <div className="mt-2.5 space-y-1.5">
          {locations.map((loc) => {
            const hasGps = loc.latitude !== null && loc.longitude !== null;
            const addrLine = formatSavedLocationAddress(loc);
            return (
              <div
                key={loc.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-700">
                      <CategoryIcon category={loc.locationCategory} className="h-3 w-3 text-teal-700" />
                      <span>{tr(STUDENT_LOCATION_CATEGORY_LABELS[loc.locationCategory])}</span>
                    </span>
                    <span className="font-semibold text-slate-900">{loc.label}</span>
                    {loc.isDefaultHome && (
                      <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800 ring-1 ring-teal-200">
                        {tr('Standard')}</span>
                    )}
                    <span
                      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        hasGps
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {hasGps ? (
                        <>
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          <span>{tr('GPS OK')}</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="h-2.5 w-2.5" />
                          <span>{tr('Ohne GPS')}</span>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500">
                    {addrLine || 'Keine Adresse hinterlegt'}
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`${loc.label} bearbeiten`}
                    title={tr('Ort bearbeiten')}
                    onClick={() => openEditForm(loc)}
                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {loc.isDefaultHome ? (
                    <span
                      title={tr('Der primäre Wohnort kann nicht gelöscht werden')}
                      className="inline-flex items-center rounded-lg border border-slate-100 bg-slate-50 p-1.5 text-slate-400"
                    >
                      <Lock className="h-3.5 w-3.5" />
                    </span>
                  ) : (
                    <button
                      type="button"
                      aria-label={`${loc.label} löschen`}
                      title={tr('Ort löschen')}
                      disabled={deletingId === loc.id}
                      onClick={() => void handleDelete(loc)}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
