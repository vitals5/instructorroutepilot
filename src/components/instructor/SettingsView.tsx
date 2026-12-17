import React, { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  Calendar,
  CalendarSync,
  Cookie,
  Download,
  FileCheck2,
  MailCheck,
  Map as MapIcon,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserX,
} from 'lucide-react';
import { todayIso } from '../../domain/dateUtils';
import {
  deriveLegacyReminderOffsetHours,
  formatReminderSummaryLabel,
} from '../../domain/reminderSummary';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import {
  apiDeleteInstructorAccount,
  apiGetInactiveStudentRetention,
  apiGetInstructorDataExport,
  apiRunInactiveStudentCleanup,
} from '../../services/apiClient';
import { exportTextToFile, isElectronEnvironment } from '../../services/routing';
import { useAuth } from '../../store/AuthContext';
import { useInstructor } from '../../store/InstructorContext';
import { useLegal } from '../../store/LegalContext';
import { useToast } from '../../store/ToastContext';
import type { InactiveStudentRetentionOverview } from '../../types/api';
import { CalendarFeedCard } from '../common/CalendarFeedCard';
import { ChangePasswordCard } from '../common/ChangePasswordCard';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { DateRangeExportPanel } from '../common/DateRangeExportPanel';
import { Modal } from '../common/Modal';
import {
  SectionCard,
  SegmentedTabs,
  SummaryStrip,
  ToggleOptionCard,
} from '../common/UiChrome';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { AutoSlotSwapSettingsCard } from './AutoSlotSwapSettingsCard';
import { CancellationPolicySettingsCard } from './CancellationPolicySettingsCard';
import { AvailabilityReminderSettingsCard } from './AvailabilityReminderSettingsCard';
import { MessagingIntegrationsCard } from './MessagingIntegrationsCard';
import { PushNotificationsCard } from './PushNotificationsCard';
import { WeeklyBriefingSettingsCard } from './WeeklyBriefingSettingsCard';

export type SettingsEmbeddedMode = 'full' | 'messaging_only' | 'export_gdpr_only';

interface SettingsViewProps {
  embeddedMode?: SettingsEmbeddedMode;
  onOpenOnboarding?: () => void;
}

type SettingsTabId = 'notifications' | 'export' | 'maps_app' | 'security_gdpr';

export const SettingsView: React.FC<SettingsViewProps> = ({
  embeddedMode = 'full',
  onOpenOnboarding,
}) => {
  const {
    workspace,
    canManageSchool,
    updateWorkRules,
    updateNotificationSettings,
    updateSchoolReminderDefaults,
    reloadWorkspace,
  } = useInstructor();
  const { logout } = useAuth();
  const { myConsents, openLegalDocument, openConsentSettings } = useLegal();
  const { pushToast } = useToast();
  const pwa = usePwaInstall();
  const isElectron = isElectronEnvironment();

  const [settingsTab, setSettingsTab] = useState<SettingsTabId>(
    embeddedMode === 'export_gdpr_only' ? 'export' : 'notifications',
  );

  useEffect(() => {
    if (embeddedMode === 'messaging_only') {
      setSettingsTab('notifications');
    } else if (embeddedMode === 'export_gdpr_only') {
      setSettingsTab((prev) => (prev === 'notifications' ? 'export' : prev));
    }
  }, [embeddedMode]);
  const [exportingGdpr, setExportingGdpr] = useState(false);
  const [retentionMonthsDraft, setRetentionMonthsDraft] = useState<string>('');
  const [autoDeleteDraft, setAutoDeleteDraft] = useState(false);
  const [savingRetention, setSavingRetention] = useState(false);
  const [retentionOverview, setRetentionOverview] =
    useState<InactiveStudentRetentionOverview | null>(null);
  const [cleanupConfirmOpen, setCleanupConfirmOpen] = useState(false);
  const [runningCleanup, setRunningCleanup] = useState(false);

  const [deleteAccountModalOpen, setDeleteAccountModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [remindersMasterDraft, setRemindersMasterDraft] = useState(true);
  const [notifyOnCancelDraft, setNotifyOnCancelDraft] = useState(true);
  const [minCancelNoticeDraft, setMinCancelNoticeDraft] = useState(24);
  const [notifyOnLessonCreatedDraft, setNotifyOnLessonCreatedDraft] = useState(false);
  const [savingNotifications, setSavingNotifications] = useState(false);
  const [rem24hDefaultDraft, setRem24hDefaultDraft] = useState(true);
  const [rem2hDefaultDraft, setRem2hDefaultDraft] = useState(false);
  const [applyRemDefaultsExisting, setApplyRemDefaultsExisting] = useState(false);

  const loadRetentionOverview = useCallback(async () => {
    try {
      const overview = await apiGetInactiveStudentRetention();
      setRetentionOverview(overview);
    } catch {
      // ignore background overview load errors
    }
  }, []);

  useEffect(() => {
    if (!workspace) return;
    setRetentionMonthsDraft(
      workspace.workRules.inactiveStudentRetentionMonths != null
        ? String(workspace.workRules.inactiveStudentRetentionMonths)
        : '',
    );
    setAutoDeleteDraft(Boolean(workspace.workRules.autoDeleteInactiveStudents));
    setRemindersMasterDraft(workspace.instructorProfile.remindersMasterEnabled ?? true);
    setNotifyOnCancelDraft(workspace.instructorProfile.notifyOnStudentCancel ?? true);
    setMinCancelNoticeDraft(workspace.instructorProfile.minCancelNoticeHours ?? 24);
    setNotifyOnLessonCreatedDraft(
      workspace.instructorProfile.notifyStudentOnLessonCreated ?? false,
    );
    setRem24hDefaultDraft(workspace.school?.reminder24hDefaultEnabled ?? true);
    setRem2hDefaultDraft(workspace.school?.reminder2hDefaultEnabled ?? false);
    void loadRetentionOverview();
  }, [workspace, loadRetentionOverview]);

  if (!workspace) return null;

  const handleSaveNotificationSettings = async () => {
    setSavingNotifications(true);
    try {
      const prev24hDefault = workspace.school?.reminder24hDefaultEnabled ?? true;
      const prev2hDefault = workspace.school?.reminder2hDefaultEnabled ?? false;
      const schoolDefaultsChanged =
        rem24hDefaultDraft !== prev24hDefault || rem2hDefaultDraft !== prev2hDefault;

      await updateNotificationSettings({
        remindersMasterEnabled: remindersMasterDraft,
        reminderOffsetHours: deriveLegacyReminderOffsetHours(
          rem24hDefaultDraft,
          rem2hDefaultDraft,
        ),
        notifyOnStudentCancel: notifyOnCancelDraft,
        minCancelNoticeHours: minCancelNoticeDraft,
        notifyStudentOnLessonCreated: notifyOnLessonCreatedDraft,
      });

      const appliedExisting = Boolean(canManageSchool && workspace.school && applyRemDefaultsExisting);
      if (canManageSchool && workspace.school && (schoolDefaultsChanged || applyRemDefaultsExisting)) {
        await updateSchoolReminderDefaults({
          reminder24hDefaultEnabled: rem24hDefaultDraft,
          reminder2hDefaultEnabled: rem2hDefaultDraft,
          applyToExistingStudents: applyRemDefaultsExisting,
        });
        setApplyRemDefaultsExisting(false);
      }

      pushToast(
        'success',
        appliedExisting
          ? 'Benachrichtigungen & 24h-/2h-Standards gespeichert und auf aktive Schüler angewendet (kommende Erinnerungen neu geplant).'
          : 'Benachrichtigungen & Terminerinnerungen gespeichert (kommende Erinnerungen wurden neu geplant).',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einstellungen konnten nicht gespeichert werden.',
      );
    } finally {
      setSavingNotifications(false);
    }
  };

  const dpaConsent = myConsents?.consents.find((c) => c.consentType === 'dpa_avv');

  return (
    <div className="space-y-5">
      {embeddedMode === 'full' && (
        <SummaryStrip
          items={[
            {
              label: 'Terminerinnerungen',
              value: formatReminderSummaryLabel({
                remindersMasterEnabled: workspace.instructorProfile.remindersMasterEnabled ?? true,
                reminder24hDefaultEnabled: workspace.school?.reminder24hDefaultEnabled ?? true,
                reminder2hDefaultEnabled: workspace.school?.reminder2hDefaultEnabled ?? false,
              }),
              icon: <BellRing className="h-4 w-4" />,
              tone: 'sky',
            },
            {
              label: 'Sofort-E-Mail (.ics)',
              value: workspace.instructorProfile.notifyStudentOnLessonCreated
                ? 'Standard aktiv'
                : 'Optional pro Termin',
              icon: <MailCheck className="h-4 w-4" />,
              tone: 'teal',
            },
            {
              label: 'OSRM-Routing',
              value: workspace.workRules.routingSettings.enableExternalRouting
                ? 'Straßenrouten aktiv'
                : 'Nur Luftlinie',
              icon: <MapIcon className="h-4 w-4" />,
              tone: 'indigo',
            },
            {
              label: 'AVV (Art. 28 DSGVO)',
              value: dpaConsent ? `Bestätigt (v${dpaConsent.documentVersion})` : 'Ausstehend',
              icon: <ShieldCheck className="h-4 w-4" />,
              tone: dpaConsent ? 'emerald' : 'amber',
            },
          ]}
        />
      )}

      {embeddedMode !== 'messaging_only' && (
        <SegmentedTabs
          value={settingsTab}
          onChange={setSettingsTab}
          items={[
            ...(embeddedMode === 'full'
              ? [
                  {
                    id: 'notifications' as const,
                    label: 'Benachrichtigungen',
                    icon: <BellRing className="h-4 w-4" />,
                    tone: 'sky' as const,
                  },
                ]
              : []),
            {
              id: 'export',
              label: 'Kalender-Abo & Export',
              icon: <Calendar className="h-4 w-4" />,
              tone: 'amber',
            },
            {
              id: 'maps_app',
              label: 'Karten & App',
              icon: <MapIcon className="h-4 w-4" />,
              tone: 'teal',
            },
            {
              id: 'security_gdpr',
              label: 'Sicherheit & DSGVO',
              icon: <ShieldCheck className="h-4 w-4" />,
              tone: 'slate',
            },
          ]}
        />
      )}

      {settingsTab === 'notifications' && embeddedMode !== 'export_gdpr_only' && (
        <div className="space-y-5">
          <PushNotificationsCard />

          {embeddedMode === 'full' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50/60 px-4 py-3 text-xs">
              <div className="flex items-center gap-2.5 text-teal-950">
                <CalendarSync className="h-4.5 w-4.5 shrink-0 text-teal-700" />
                <div>
                  <div className="font-semibold">Live-Kalender-Abo (iCal / WebCal)</div>
                  <div className="text-[11px] text-teal-800">
                    Synchronisiert Termine &amp; Theorieblöcke automatisch mit Apple Kalender, Google
                    Calendar &amp; Outlook (inkl. Anonymisierungs- &amp; Büro-Feed-Schalter).
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSettingsTab('export')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800"
              >
                <CalendarSync className="h-3.5 w-3.5" />
                <span>Kalender-Abo einrichten</span>
              </button>
            </div>
          )}

          <AvailabilityReminderSettingsCard />

          {workspace.currentUserRole !== 'dispatcher' && <WeeklyBriefingSettingsCard />}

          {embeddedMode === 'full' && (
            <>
              <CancellationPolicySettingsCard />
              <AutoSlotSwapSettingsCard />
            </>
          )}

          <MessagingIntegrationsCard />

          <SectionCard
            tone="sky"
            icon={<BellRing className="h-4.5 w-4.5" />}
            title="Terminerinnerungen (24 Std. &amp; 2 Std.), Bestätigungen &amp; Absagen"
            subtitle="Automatische Erinnerungen vor Fahrstunden (E-Mail inkl. .ics &amp; Google-Maps-Treffpunktlink + Web-Push), Sofort-Bestätigungen beim Anlegen und Absage-Alarme."
            action={<ContextHelpLink category="students" />}
          >
            <div className="space-y-5">
              {/* Unterabschnitt A: Master-Schalter & schulweite Erinnerungszeitpunkte (24h & 2h) */}
              <div className="space-y-3">
                <ToggleOptionCard
                  tone="sky"
                  checked={remindersMasterDraft}
                  onChange={setRemindersMasterDraft}
                  title="Automatische Terminerinnerungen aktivieren (für meine Fahrstunden)"
                  description="Versendet vor bestätigten Fahrstunden Erinnerungen per E-Mail (inkl. .ics-Kalenderdatei, Google-Maps-Link zum Abholort &amp; 1-Klick-Abmeldelink) sowie optionalem Smartphone-Web-Push."
                />

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-800">
                        Erinnerungszeitpunkte (schulweiter Standard für neue Fahrschüler)
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Jede aktive Stufe nutzt denselben E-Mail- (.ics + Google Maps) und optionalen Web-Push-Kanal.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <ToggleOptionCard
                      tone="teal"
                      checked={rem24hDefaultDraft}
                      disabled={!canManageSchool}
                      onChange={setRem24hDefaultDraft}
                      title="24-Stunden-Erinnerung (Standard: EIN)"
                      description="Sendet am Vortag automatisch eine Erinnerung per E-Mail und Web-Push."
                    />
                    <ToggleOptionCard
                      tone="sky"
                      checked={rem2hDefaultDraft}
                      disabled={!canManageSchool}
                      onChange={setRem2hDefaultDraft}
                      title="2-Stunden-Kurz-Erinnerung (Standard: AUS)"
                      description="Sendet 2 Stunden vor Fahrbeginn einen kompakten Treffpunkt-Ping."
                    />
                  </div>

                  {!remindersMasterDraft && (
                    <p className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-600">
                      Hinweis: Für deine eigenen Fahrstunden sind automatische Erinnerungen aktuell pausiert – schulweite Standards bleiben unverändert.
                    </p>
                  )}

                  {remindersMasterDraft && !rem24hDefaultDraft && !rem2hDefaultDraft && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-900">
                      Aktuell ist keine Erinnerungsstufe als Schul-Standard aktiv; Fahrschüler können 24 Std. / 2 Std. aber weiterhin selbst im Portal aktivieren.
                    </p>
                  )}

                  {canManageSchool ? (
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 pt-1">
                      <input
                        type="checkbox"
                        checked={applyRemDefaultsExisting}
                        onChange={(e) => setApplyRemDefaultsExisting(e.target.checked)}
                        className="rounded border-slate-300 text-teal-700"
                      />
                      <span>
                        24h-/2h-Standards beim Speichern auch auf alle bestehenden aktiven Fahrschüler anwenden &amp; Erinnerungen neu planen{' '}
                        <span className="font-normal text-slate-500">
                          (ohne Häkchen gelten Änderungen für neu angelegte Schüler)
                        </span>
                      </span>
                    </label>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Schulweite 24h-/2h-Standards werden von der Fahrschulleitung verwaltet. Fahrschüler können ihre persönlichen Stufen zusätzlich im Schüler-Portal anpassen.
                    </p>
                  )}
                </div>
              </div>

              {/* Unterabschnitt B: Sofort-Bestätigung bei Neuanlage */}
              <div className="border-t border-slate-100 pt-4">
                <ToggleOptionCard
                  tone="sky"
                  checked={notifyOnLessonCreatedDraft}
                  onChange={setNotifyOnLessonCreatedDraft}
                  title="Sofortige Termin-E-Mail beim Anlegen neuer Fahrstunden (inkl. .ics-Kalenderdatei)"
                  description="Standardvorgabe für manuell angelegte Termine und verbindliche Übernahmen aus dem KI-Planer (direkt im jeweiligen Dialog an- oder abwählbar). Sendet sofort eine Bestätigungs-E-Mail samt passender .ics-Kalenderdatei an aktivierte Fahrschüler."
                />
              </div>

              {/* Unterabschnitt C: Schüler-Absagen & Hinweisfrist */}
              <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 lg:grid-cols-2">
                <ToggleOptionCard
                  tone="teal"
                  checked={notifyOnCancelDraft}
                  onChange={setNotifyOnCancelDraft}
                  title="E-Mail-Alarm bei Schüler-Absagen"
                  description={
                    <>
                      Benachrichtigt dich sofort an{' '}
                      <strong>{workspace.instructorProfile.email || 'deine Kontoadresse'}</strong>,
                      wenn ein Schüler eine Fahrstunde im Portal absagt.
                    </>
                  }
                />

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Hinweisfrist für kurzfristige Absagen (Schüler-Portal)
                  </label>
                  <select
                    value={minCancelNoticeDraft}
                    onChange={(e) => setMinCancelNoticeDraft(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value={0}>Kein Kurzfristig-Hinweis (0 Std.)</option>
                    <option value={12}>12 Stunden vor Fahrbeginn</option>
                    <option value={24}>24 Stunden vor Fahrbeginn (Standard)</option>
                    <option value={48}>48 Stunden vor Fahrbeginn</option>
                  </select>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Zeigt dem Fahrschüler vor der Absage einen deutlichen Hinweis und markiert
                    entsprechende Absagen in deiner E-Mail-Benachrichtigung.
                  </p>
                </div>
              </div>

              <div className="flex justify-end border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={savingNotifications}
                  onClick={() => void handleSaveNotificationSettings()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{savingNotifications ? 'Speichere…' : 'Einstellungen speichern'}</span>
                </button>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {settingsTab === 'export' && (
        <div className="space-y-5">
          <CalendarFeedCard />
          <DateRangeExportPanel mode="instructor" workspace={workspace} />
        </div>
      )}

      {settingsTab === 'maps_app' && (
        <div className="space-y-5">
          <SectionCard
            tone="teal"
            icon={<MapIcon className="h-4.5 w-4.5" />}
            title="Karten & Straßenrouting (OpenStreetMap / OSRM)"
            subtitle="An OSRM werden ausschließlich anonyme Koordinaten (Lat/Lng) übertragen."
          >
            <div className="space-y-4">
              <ToggleOptionCard
                tone="teal"
                checked={workspace.workRules.routingSettings.enableExternalRouting}
                onChange={(checked) => {
                  const { instructorId: _ignored, ...rest } = workspace.workRules;
                  void updateWorkRules({
                    ...rest,
                    routingSettings: {
                      ...rest.routingSettings,
                      enableExternalRouting: checked,
                    },
                  });
                }}
                title="Echte Straßenrouten über OSRM in Karte & KI-Planung nutzen"
                description="Berechnet realistische Fahrzeiten und Anfahrtskilometer zwischen Abholorten und Filialen statt reiner Luftlinien-Schätzung."
              />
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
          </SectionCard>

          <SectionCard
            tone="indigo"
            icon={<Smartphone className="h-4.5 w-4.5" />}
            title="App-Installation (Progressive Web App)"
            subtitle="Als eigenständige App auf Smartphone, Tablet oder Desktop nutzen."
            badge={
              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800">
                {isElectron
                  ? 'Electron Desktop-App'
                  : pwa.isStandalone || pwa.isInstalled
                    ? 'Installierte App (PWA)'
                    : pwa.canPromptInstall
                      ? 'Installierbar'
                      : 'Web-App'}
              </span>
            }
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs leading-relaxed text-slate-600">
                Im Browser installierte PWAs starten ohne Adresszeile im Vollbild und halten
                statische Oberflächenteile offlinebereit.
              </p>
              <div className="flex flex-wrap gap-2">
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
            </div>
          </SectionCard>
        </div>
      )}

      {settingsTab === 'security_gdpr' && (
        <div className="space-y-5">
          {onOpenOnboarding && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50/65 px-4 py-3 text-xs">
              <div>
                <div className="font-bold text-teal-950">
                  Start-Einrichtung (Onboarding-Assistent)
                </div>
                <div className="text-[11px] text-teal-800">
                  Alle wichtigen Basis-Einstellungen Schritt für Schritt überprüfen oder nachtragen.
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenOnboarding}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <span>Start-Einrichtung erneut öffnen</span>
              </button>
            </div>
          )}
          <ChangePasswordCard />

          <SectionCard
            tone="emerald"
            icon={<ShieldCheck className="h-4.5 w-4.5" />}
            title="Datenschutz, AVV (Art. 28 DSGVO) & Kontorechte"
            subtitle="Personalisierter Auftragsverarbeitungsvertrag, Art.-20-Datenexport, Löschfristen und Kontolöschung."
            action={<ContextHelpLink category="security-backup" entryId="legal-privacy-gdpr" />}
          >
            <div className="space-y-4">
              {/* AVV & Datenschutz-Einstellungen */}
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/35 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <FileCheck2 className="h-4 w-4 text-emerald-700" />
                      <span>Mein AVV (Art. 28 DSGVO)</span>
                    </div>
                    {dpaConsent ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Bestätigt (v{dpaConsent.documentVersion})
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        Ausstehend
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Personalisierte Ausfertigung mit Ihren Kontodaten, Zeitstempel der Bestätigung,
                    TOMs und allen Unterauftragsverarbeitern — jederzeit druck- oder als PDF
                    speicherbar.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openLegalDocument('personalized_dpa')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      AVV öffnen / als PDF drucken
                    </button>
                    <button
                      type="button"
                      onClick={openConsentSettings}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <Cookie className="h-3.5 w-3.5" />
                      Cookie-Einstellungen
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-sky-200/80 bg-sky-50/35 p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Download className="h-4 w-4 text-sky-700" />
                    <span>DSGVO-Datenexport (Art. 20)</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    Laden Sie alle zu Ihrem Fahrlehrer-Konto gespeicherten Daten inkl. Profildaten,
                    Einwilligungsprotokollen, Filialen, Fahrzeugen, Fahrschülern und Fahrten als
                    JSON-Datei herunter.
                  </p>
                  <button
                    type="button"
                    disabled={exportingGdpr}
                    onClick={async () => {
                      setExportingGdpr(true);
                      try {
                        const data = await apiGetInstructorDataExport();
                        await exportTextToFile(
                          `instructorroutepilot-dsgvo-export-${todayIso()}.json`,
                          JSON.stringify(data, null, 2),
                          'application/json;charset=utf-8',
                        );
                        pushToast('success', 'DSGVO-Datenexport (JSON) erstellt.');
                      } catch (err) {
                        pushToast(
                          'error',
                          err instanceof Error ? err.message : 'Datenexport fehlgeschlagen.',
                        );
                      } finally {
                        setExportingGdpr(false);
                      }
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-700 bg-white px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {exportingGdpr ? 'Exportiere…' : 'Alle Kontodaten exportieren (JSON)'}
                  </button>
                </div>
              </div>

              {/* Aufbewahrungsfrist für abgeschlossene / pausierte Fahrschüler */}
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/30 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      <UserX className="h-4 w-4 text-amber-700" />
                      Aufbewahrungsfrist &amp; Löschung inaktiver Fahrschüler
                    </h4>
                    <p className="mt-1 text-xs text-slate-500">
                      Konfigurieren Sie, nach wie vielen Monaten ohne Änderung Schüler mit Status
                      „Abgeschlossen“ oder „Pausiert“ bereinigt werden dürfen (Speicherbegrenzung,
                      Art. 5 Abs. 1 lit. e DSGVO).
                    </p>
                  </div>
                  {retentionOverview && (
                    <span className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900">
                      {retentionOverview.inactiveStudents.length} inaktive ·{' '}
                      {retentionOverview.inactiveStudents.filter((s) => s.eligibleForDeletion).length}{' '}
                      überfällig
                    </span>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Aufbewahrungsfrist
                    </label>
                    <select
                      value={retentionMonthsDraft}
                      onChange={(e) => setRetentionMonthsDraft(e.target.value)}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                    >
                      <option value="">Keine automatische Frist (manuell verwalten)</option>
                      <option value="6">Nach 6 Monaten</option>
                      <option value="12">Nach 12 Monaten</option>
                      <option value="24">Nach 24 Monaten</option>
                      <option value="36">Nach 36 Monaten</option>
                    </select>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 pb-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      disabled={!retentionMonthsDraft}
                      checked={Boolean(retentionMonthsDraft) && autoDeleteDraft}
                      onChange={(e) => setAutoDeleteDraft(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600 disabled:opacity-40"
                    />
                    <span>Automatisch durch täglichen Bereinigungsdienst löschen</span>
                  </label>

                  <button
                    type="button"
                    disabled={savingRetention}
                    onClick={async () => {
                      setSavingRetention(true);
                      try {
                        const { instructorId: _ignored, ...rest } = workspace.workRules;
                        await updateWorkRules({
                          ...rest,
                          inactiveStudentRetentionMonths: retentionMonthsDraft
                            ? Number(retentionMonthsDraft)
                            : null,
                          autoDeleteInactiveStudents:
                            Boolean(retentionMonthsDraft) && autoDeleteDraft,
                        });
                        await loadRetentionOverview();
                        pushToast('success', 'Aufbewahrungsregel gespeichert.');
                      } catch (err) {
                        pushToast(
                          'error',
                          err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
                        );
                      } finally {
                        setSavingRetention(false);
                      }
                    }}
                    className="rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {savingRetention ? 'Speichere…' : 'Frist speichern'}
                  </button>

                  <button
                    type="button"
                    disabled={!workspace.workRules.inactiveStudentRetentionMonths || runningCleanup}
                    onClick={() => setCleanupConfirmOpen(true)}
                    className="rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-50"
                  >
                    Überfällige Schüler jetzt bereinigen
                  </button>
                </div>
              </div>

              {/* Gefahrenzone: Konto selbst löschen */}
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="flex items-center gap-1.5 text-sm font-bold text-rose-900">
                      <ShieldAlert className="h-4 w-4 text-rose-700" />
                      Fahrlehrer-Konto unwiderruflich löschen (Art. 17 DSGVO)
                    </h4>
                    <p className="mt-1 text-xs text-rose-800">
                      Löscht Ihr Konto inklusive aller Filialen, Fahrzeuge, Fahrschüler und Fahrten
                      vollständig und kaskadierend aus der Datenbank.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDeletePassword('');
                      setDeleteConfirmText('');
                      setDeleteAccountModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Konto endgültig löschen…
                  </button>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      <ConfirmDialog
        isOpen={cleanupConfirmOpen}
        title="Überfällige inaktive Fahrschüler löschen?"
        message={`Es werden alle Fahrschüler mit Status „Abgeschlossen“ oder „Pausiert“ gelöscht, deren letzte Änderung länger als ${
          workspace.workRules.inactiveStudentRetentionMonths ?? 0
        } Monate zurückliegt (${
          retentionOverview?.inactiveStudents.filter((s) => s.eligibleForDeletion).length ?? 0
        } aktuell betroffen).`}
        confirmLabel="Jetzt bereinigen"
        destructive
        onConfirm={async () => {
          setRunningCleanup(true);
          try {
            const res = await apiRunInactiveStudentCleanup();
            setCleanupConfirmOpen(false);
            await reloadWorkspace();
            await loadRetentionOverview();
            pushToast(
              'info',
              `${res.deletedCount} abgelaufene(r) Fahrschüler-Datensatz/-sätze gelöscht.`,
            );
          } catch (err) {
            pushToast(
              'error',
              err instanceof Error ? err.message : 'Bereinigung fehlgeschlagen.',
            );
          } finally {
            setRunningCleanup(false);
          }
        }}
        onCancel={() => setCleanupConfirmOpen(false)}
      />

      <Modal
        isOpen={deleteAccountModalOpen}
        title="Fahrlehrer-Konto unwiderruflich löschen"
        subtitle="Diese Aktion kann nicht rückgängig gemacht werden."
        onClose={() => setDeleteAccountModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (deleteConfirmText.trim().toUpperCase() !== 'KONTO LÖSCHEN') {
              pushToast('error', 'Bitte exakt „KONTO LÖSCHEN“ zur Bestätigung eingeben.');
              return;
            }
            setDeletingAccount(true);
            try {
              const res = await apiDeleteInstructorAccount(deletePassword, deleteConfirmText);
              pushToast('info', res.message);
              setDeleteAccountModalOpen(false);
              logout();
            } catch (err) {
              pushToast(
                'error',
                err instanceof Error ? err.message : 'Kontolöschung fehlgeschlagen.',
              );
            } finally {
              setDeletingAccount(false);
            }
          }}
          className="space-y-4"
        >
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-relaxed text-rose-900">
            Alle Ihre Filialen, Fahrzeuge, gesperrte Tage, Fahrschüler-Zugänge und geplanten
            Fahrstunden werden endgültig gelöscht. Erstellen Sie bei Bedarf vorher oben einen
            DSGVO-JSON-Export.
          </p>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Aktuelles Passwort *
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Zur Bestätigung eingeben: <code>KONTO LÖSCHEN</code> *
            </label>
            <input
              type="text"
              required
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="KONTO LÖSCHEN"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDeleteAccountModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={deletingAccount}
              className="rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
            >
              {deletingAccount ? 'Lösche Konto…' : 'Endgültig löschen'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
