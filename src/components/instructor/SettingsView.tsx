import React from 'react';
import {
  Download,
  FileSpreadsheet,
  Map as MapIcon,
  Printer,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import { todayIso } from '../../domain/dateUtils';
import {
  exportLessonsToCsv,
  exportLessonsToIcs,
  exportWorkspaceJson,
} from '../../domain/exporters';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { exportTextToFile, isElectronEnvironment } from '../../services/routing';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import { ChangePasswordCard } from '../common/ChangePasswordCard';
import { ContextHelpLink } from '../help/ContextHelpLink';

export const SettingsView: React.FC = () => {
  const { workspace, updateWorkRules } = useInstructor();
  const { pushToast } = useToast();
  const pwa = usePwaInstall();
  const isElectron = isElectronEnvironment();

  if (!workspace) return null;

  const handleExportCsv = async () => {
    const csv = exportLessonsToCsv(
      workspace.lessons,
      workspace.students,
      workspace.branches,
    );
    await exportTextToFile(
      `instructorroutepilot-plan-${todayIso()}.csv`,
      csv,
      'text/csv;charset=utf-8',
    );
    pushToast('success', 'CSV-Export erstellt.');
  };

  const handleExportIcs = async () => {
    const ics = exportLessonsToIcs(workspace.lessons, workspace.students);
    await exportTextToFile(
      `instructorroutepilot-kalender-${todayIso()}.ics`,
      ics,
      'text/calendar;charset=utf-8',
    );
    pushToast('success', 'iCal (.ics)-Export erstellt.');
  };

  const handleExportJson = async () => {
    const json = exportWorkspaceJson(workspace);
    await exportTextToFile(
      `instructorroutepilot-export-${todayIso()}.json`,
      json,
      'application/json;charset=utf-8',
    );
    pushToast('success', 'JSON-Export erstellt.');
  };

  return (
    <div className="space-y-6">
      <ChangePasswordCard />

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Kalender- &amp; Daten-Exporte
              </h2>
              <p className="text-xs text-slate-500">
                Fahrstunden inklusive Fahrzeug- und Getriebeangabe als CSV, iCal (.ics), JSON
                oder Druckansicht ausgeben.
              </p>
            </div>
          </div>
          <ContextHelpLink category="security-backup" />
        </div>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            <span>CSV exportieren</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportIcs()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            <span>iCal (.ics)</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportJson()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            <span>JSON-Export</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
            <span>Drucken</span>
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <MapIcon className="h-5 w-5 text-teal-700" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Karten &amp; Straßenrouting (OpenStreetMap / OSRM)
            </h2>
            <p className="text-xs text-slate-500">
              An OSRM werden ausschließlich anonyme Koordinaten (Lat/Lng) übertragen.
            </p>
          </div>
        </div>
        <div className="mt-4 space-y-3 text-sm">
          <label className="flex items-center gap-2 text-slate-800">
            <input
              type="checkbox"
              checked={workspace.workRules.routingSettings.enableExternalRouting}
              onChange={(e) => {
                const { instructorId: _ignored, ...rest } = workspace.workRules;
                void updateWorkRules({
                  ...rest,
                  routingSettings: {
                    ...rest.routingSettings,
                    enableExternalRouting: e.target.checked,
                  },
                });
              }}
            />
            <span className="font-medium">
              Echte Straßenrouten über OSRM in Karte &amp; KI-Planung nutzen
            </span>
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Geocoding-Datenschutzmodus
              </label>
              <select
                value={workspace.workRules.routingSettings.geocodingMode}
                onChange={(e) => {
                  const { instructorId: _ignored, ...rest } = workspace.workRules;
                  void updateWorkRules({
                    ...rest,
                    routingSettings: {
                      ...rest.routingSettings,
                      geocodingMode: e.target.value as 'address' | 'postal_only',
                    },
                  });
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="address">Adresse ohne Namen (genauer Abholpunkt)</option>
                <option value="postal_only">Nur PLZ &amp; Ort (strenger Datenschutz)</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                App-Installation (Progressive Web App)
              </h2>
              <p className="text-xs text-slate-500">
                Als eigenständige App auf Smartphone, Tablet oder Desktop nutzen.
              </p>
            </div>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
            {isElectron
              ? 'Electron Desktop-App'
              : pwa.isStandalone || pwa.isInstalled
                ? 'Installierte App (PWA)'
                : pwa.canPromptInstall
                  ? 'Installierbar'
                  : 'Web-App'}
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {pwa.hasUpdate && (
            <button
              type="button"
              onClick={pwa.reloadForUpdate}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Update verfügbar · Neu laden</span>
            </button>
          )}
          {!isElectron && !pwa.isStandalone && !pwa.isInstalled && pwa.canPromptInstall && (
            <button
              type="button"
              onClick={() => void pwa.promptInstall()}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
            >
              <Download className="h-4 w-4" />
              <span>App jetzt installieren</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
