import React, { useCallback, useEffect, useState } from 'react';
import { CarFront, Coins, Loader2, Save, Users } from 'lucide-react';
import {
  apiGetSchoolFinancialSettings,
  apiUpdateSchoolFinancialSettings,
} from '../../services/apiClient';
import { useToast } from '../../store/ToastContext';
import type {
  InstructorCostProfileDto,
  SchoolTariffRateDto,
  VehicleCostProfileDto,
} from '../../types/api';
import { Modal } from '../common/Modal';

interface FinancialSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export const FinancialSettingsModal: React.FC<FinancialSettingsModalProps> = ({
  isOpen,
  onClose,
  onSaved,
}) => {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<'tariffs' | 'vehicles' | 'instructors'>('tariffs');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [tariffRates, setTariffRates] = useState<SchoolTariffRateDto[]>([]);
  const [vehicleProfiles, setVehicleProfiles] = useState<VehicleCostProfileDto[]>([]);
  const [instructorProfiles, setInstructorProfiles] = useState<InstructorCostProfileDto[]>([]);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGetSchoolFinancialSettings();
      setTariffRates(res.settings.tariffRates);
      setVehicleProfiles(res.settings.vehicleCostProfiles);
      setInstructorProfiles(res.settings.instructorCostProfiles);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Kosten- & Erlösparameter konnten nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    if (isOpen) {
      void loadSettings();
    }
  }, [isOpen, loadSettings]);

  const updateTariffField = (
    idx: number,
    field: keyof Omit<SchoolTariffRateDto, 'licenseClass'>,
    raw: string,
  ) => {
    const val = Math.max(0, Number(raw) || 0);
    setTariffRates((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row)),
    );
  };

  const updateVehicleField = (
    idx: number,
    field: keyof Omit<VehicleCostProfileDto, 'vehicleId' | 'vehicleCode' | 'vehicleLabel'>,
    raw: string,
  ) => {
    const val = Math.max(0, Number(raw) || 0);
    setVehicleProfiles((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row)),
    );
  };

  const updateInstructorField = (
    idx: number,
    field: keyof Omit<InstructorCostProfileDto, 'instructorId' | 'instructorName'>,
    raw: string,
  ) => {
    const val = Math.max(0, Number(raw) || 0);
    setInstructorProfiles((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row)),
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiUpdateSchoolFinancialSettings({
        tariffRates,
        vehicleCostProfiles: vehicleProfiles.map(
          ({ vehicleId, costPerKmEur, monthlyFixedCostEur, estimatedLessonKmPerUnit }) => ({
            vehicleId,
            costPerKmEur,
            monthlyFixedCostEur,
            estimatedLessonKmPerUnit,
          }),
        ),
        instructorCostProfiles: instructorProfiles.map(
          ({ instructorId, teachingHourlyCostEur, idleHourlyCostEur, monthlyFixedOverheadEur }) => ({
            instructorId,
            teachingHourlyCostEur,
            idleHourlyCostEur,
            monthlyFixedOverheadEur,
          }),
        ),
      });
      pushToast('success', 'Kosten- & Erlösparameter für Controlling (DB I/II) gespeichert.');
      onSaved();
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-5xl"
      title="Kosten- &amp; Erlösparameter (Deckungsbeitragsrechnung)"
      subtitle="Kalkulatorische Sätze je Fahrklasse, Fahrzeugkosten (€/km + Fixkosten) und Personalkosten (Unterricht vs. Leer-/Wartezeit). Ausschließlich für die Fahrschulleitung sichtbar."
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Abbrechen
          </button>
          <button
            type="button"
            disabled={loading || saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>Controlling-Sätze speichern</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
          <button
            type="button"
            onClick={() => setTab('tariffs')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
              tab === 'tariffs'
                ? 'bg-teal-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Coins className="h-3.5 w-3.5" />
            <span>Erlössätze (Klassen &amp; Gebühren)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('vehicles')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
              tab === 'vehicles'
                ? 'bg-sky-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <CarFront className="h-3.5 w-3.5" />
            <span>Fahrzeugkosten ({vehicleProfiles.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('instructors')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
              tab === 'instructors'
                ? 'bg-indigo-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Personalkosten ({instructorProfiles.length})</span>
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
            <span>Lade Parameter…</span>
          </div>
        ) : (
          <>
            {tab === 'tariffs' && (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-2.5 py-2 font-semibold">Klasse</th>
                      <th className="px-2.5 py-2 font-semibold">Übungsstd. (€)</th>
                      <th className="px-2.5 py-2 font-semibold">Überland (€)</th>
                      <th className="px-2.5 py-2 font-semibold">Autobahn (€)</th>
                      <th className="px-2.5 py-2 font-semibold">Nacht (€)</th>
                      <th className="px-2.5 py-2 font-semibold">Klassen-SF (€)</th>
                      <th className="px-2.5 py-2 font-semibold">Prüfung (€)</th>
                      <th className="px-2.5 py-2 font-semibold">Ausfall/45m (€)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {tariffRates.map((tr, idx) => (
                      <tr key={tr.licenseClass}>
                        <td className="px-2.5 py-1.5 font-bold text-slate-800">
                          {tr.licenseClass === 'DEFAULT' ? 'Standard' : tr.licenseClass}
                        </td>
                        {(
                          [
                            'regularUnitEur',
                            'specialOverlandUnitEur',
                            'specialHighwayUnitEur',
                            'specialNightUnitEur',
                            'specialClassUnitEur',
                            'practicalExamFeeEur',
                            'cancellationFeeUnitEur',
                          ] as const
                        ).map((field) => (
                          <td key={field} className="px-1.5 py-1">
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              value={tr[field]}
                              onChange={(e) => updateTariffField(idx, field, e.target.value)}
                              className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'vehicles' && (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Fahrzeug</th>
                      <th className="px-3 py-2 font-semibold">Vollkostensatz (€/km)</th>
                      <th className="px-3 py-2 font-semibold">Monatl. Fixkosten (€/Monat)</th>
                      <th className="px-3 py-2 font-semibold">Ø Ausbildungs-km / 45 Min.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {vehicleProfiles.map((vp, idx) => (
                      <tr key={vp.vehicleId}>
                        <td className="px-3 py-2 font-semibold text-slate-800">
                          {vp.vehicleCode ? `${vp.vehicleCode} · ` : ''}
                          {vp.vehicleLabel || vp.vehicleId}
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={vp.costPerKmEur}
                            onChange={(e) => updateVehicleField(idx, 'costPerKmEur', e.target.value)}
                            className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            min={0}
                            step="10"
                            value={vp.monthlyFixedCostEur}
                            onChange={(e) =>
                              updateVehicleField(idx, 'monthlyFixedCostEur', e.target.value)
                            }
                            className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={vp.estimatedLessonKmPerUnit}
                            onChange={(e) =>
                              updateVehicleField(idx, 'estimatedLessonKmPerUnit', e.target.value)
                            }
                            className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'instructors' && (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Fahrlehrer</th>
                      <th className="px-3 py-2 font-semibold">Unterrichtszeit (€/Std.)</th>
                      <th className="px-3 py-2 font-semibold">Leer-/Wartezeit (€/Std.)</th>
                      <th className="px-3 py-2 font-semibold">Fixanteil / Overhead (€/Monat)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {instructorProfiles.map((ip, idx) => (
                      <tr key={ip.instructorId}>
                        <td className="px-3 py-2 font-semibold text-slate-800">
                          {ip.instructorName || ip.instructorId}
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={ip.teachingHourlyCostEur}
                            onChange={(e) =>
                              updateInstructorField(idx, 'teachingHourlyCostEur', e.target.value)
                            }
                            className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={ip.idleHourlyCostEur}
                            onChange={(e) =>
                              updateInstructorField(idx, 'idleHourlyCostEur', e.target.value)
                            }
                            className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            min={0}
                            step="50"
                            value={ip.monthlyFixedOverheadEur}
                            onChange={(e) =>
                              updateInstructorField(idx, 'monthlyFixedOverheadEur', e.target.value)
                            }
                            className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-right text-xs"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};
