import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarSync,
  Check,
  Clock,
  Copy,
  ExternalLink,
  EyeOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  GOOGLE_CALENDAR_REFRESH_NOTICE,
  buildCalendarSubscribeLinks,
  detectCalendarPlatform,
  formatCalendarFeedLastAccessedDe,
  getCalendarFeedClientGuides,
  toWebcalUrl,
} from '../../domain/calendarFeed';
import {
  apiGetCalendarFeedSettings,
  apiRotateCalendarFeedToken,
  apiUpdateCalendarFeedSettings,
} from '../../services/apiClient';
import { useToast } from '../../store/ToastContext';
import type {
  CalendarFeedSettingsDto,
  IcalFeedScope,
  IcalPrivacyMode,
  UpdateCalendarFeedSettingsPayload,
} from '../../types/api';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';
import { SectionCard, ToggleOptionCard } from './UiChrome';
import { useI18n } from '../../store/I18nContext';

interface CalendarFeedCardProps {
  embedded?: boolean;
}

export interface CalendarSubscribeActionsProps {
  httpsUrl: string;
  webcalUrl?: string | null;
  compact?: boolean;
  calendarName?: string;
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const input = document.createElement('textarea');
  input.value = text;
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(input);
  if (!ok) {
    throw new Error('Clipboard copy failed');
  }
}

export const CalendarSubscribeActions: React.FC<CalendarSubscribeActionsProps> = ({
  httpsUrl,
  webcalUrl,
  compact = false,
  calendarName = 'Fahrschulen RoutePilot',
}) => {
  const { tr } = useI18n();
  const { pushToast } = useToast();
  const [copiedHttps, setCopiedHttps] = useState(false);
  const [webcalFallbackVisible, setWebcalFallbackVisible] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const platform = useMemo(() => detectCalendarPlatform(), []);
  const links = useMemo(
    () => buildCalendarSubscribeLinks(httpsUrl, webcalUrl, calendarName),
    [httpsUrl, webcalUrl, calendarName],
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
      }
      if (cleanupListenersRef.current) {
        cleanupListenersRef.current();
      }
    };
  }, []);

  const handleCopyHttps = async (toastMsg = 'HTTPS-Kalender-Link in die Zwischenablage kopiert.') => {
    if (!links.httpsUrl) return;
    try {
      await copyTextToClipboard(links.httpsUrl);
      setCopiedHttps(true);
      pushToast('success', toastMsg);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedHttps(false), 2500);
    } catch {
      pushToast('error', 'Link konnte nicht kopiert werden. Bitte manuell aus dem Feld kopieren.');
    }
  };

  const handleWebcalClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (platform === 'android') {
      e.preventDefault();
      setWebcalFallbackVisible(true);
      void copyTextToClipboard(links.httpsUrl)
        .then(() => {
          setCopiedHttps(true);
          if (copyTimerRef.current !== null) {
            window.clearTimeout(copyTimerRef.current);
          }
          copyTimerRef.current = window.setTimeout(() => setCopiedHttps(false), 2500);
        })
        .catch(() => {});
      pushToast(
        'info',
        'Android unterstützt webcal:// oft nicht direkt — nutze Google Calendar oder den kopierten HTTPS-Link.',
      );
      return;
    }

    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
    }
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
    }

    let appOpened = false;
    const markOpened = () => {
      appOpened = true;
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        appOpened = true;
      }
    };

    window.addEventListener('blur', markOpened, { once: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    const cleanup = () => {
      window.removeEventListener('blur', markOpened);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      cleanupListenersRef.current = null;
    };
    cleanupListenersRef.current = cleanup;

    fallbackTimerRef.current = window.setTimeout(() => {
      cleanup();
      if (!appOpened && document.visibilityState !== 'hidden' && document.hasFocus()) {
        setWebcalFallbackVisible(true);
      }
    }, 1400);
  };

  const padCls = compact ? 'px-3 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs';
  const primaryCls = `inline-flex items-center gap-1.5 rounded-xl bg-teal-700 ${padCls} font-semibold text-white shadow-xs transition-colors hover:bg-teal-800`;
  const secondaryCls = `inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white ${padCls} font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50`;

  const webcalButton = (isPrimary: boolean, label: string) => (
    <a
      key="webcal"
      href={links.webcalUrl}
      onClick={handleWebcalClick}
      className={isPrimary ? primaryCls : secondaryCls}
    >
      <ExternalLink className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
      <span>{label}</span>
    </a>
  );

  const googleButton = (isPrimary: boolean, label = 'Google Calendar') => (
    <a
      key="google"
      href={links.googleUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={isPrimary ? primaryCls : secondaryCls}
    >
      <Calendar className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
      <span>{label}</span>
    </a>
  );

  const outlookLiveButton = (
    <a
      key="outlook-live"
      href={links.outlookLiveUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={secondaryCls}
    >
      <ExternalLink className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
      <span>{tr('Outlook Web')}</span>
    </a>
  );

  const outlookOfficeButton = !compact ? (
    <a
      key="outlook-office"
      href={links.outlookOfficeUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={secondaryCls}
    >
      <ExternalLink className="h-3.5 w-3.5" />
      <span>{tr('Microsoft 365')}</span>
    </a>
  ) : null;

  const copyButton = (
    <button
      key="copy-https"
      type="button"
      onClick={() => void handleCopyHttps()}
      className={secondaryCls}
    >
      {copiedHttps ? (
        <Check className={`${compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} text-emerald-600`} />
      ) : (
        <Copy className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
      )}
      <span>{copiedHttps ? tr('Link kopiert') : tr('Link kopieren (HTTPS)')}</span>
    </button>
  );

  const orderedButtons =
    platform === 'ios' || platform === 'macos'
      ? [
          webcalButton(true, compact ? 'Apple Kalender (webcal://)' : 'Direkt in Apple Kalender öffnen (webcal://)'),
          googleButton(false),
          outlookLiveButton,
          outlookOfficeButton,
          copyButton,
        ]
      : platform === 'android'
        ? [
            googleButton(true, compact ? 'Google Calendar öffnen' : 'In Google Calendar öffnen'),
            copyButton,
            outlookLiveButton,
            outlookOfficeButton,
            webcalButton(false, 'webcal:// testen'),
          ]
        : [
            googleButton(true),
            outlookLiveButton,
            outlookOfficeButton,
            webcalButton(false, compact ? 'Kalender-App (webcal://)' : 'Lokale Kalender-App (webcal://)'),
            copyButton,
          ];

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">{orderedButtons}</div>

      {webcalFallbackVisible && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50/95 p-3 text-xs text-amber-950 space-y-2"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <div className="font-semibold">
                  {tr('Keine lokale Kalender-App für')}{' '}<code className="font-mono">webcal://</code> {tr('verknüpft?')}</div>
                <p className="mt-0.5 text-[11px] leading-snug text-amber-900">
                  {tr('Auf Android, Windows/Linux ohne lokal verknüpftes Outlook/Thunderbird oder in In-App-Browsern reagiert')}{' '}
                  <code className="font-mono">webcal://</code> {tr('häufig nicht. Wähle einfach direkt deinen Web-Kalender oder nutze den HTTPS-Link:')}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setWebcalFallbackVisible(false)}
              aria-label={tr('Hinweis schließen')}
              className="rounded-md p-0.5 text-amber-800 hover:bg-amber-200/60"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <a
              href={links.googleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-950"
            >
              <Calendar className="h-3 w-3" />
              <span>{tr('Google Calendar öffnen')}</span>
            </a>
            <a
              href={links.outlookLiveUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-100/60"
            >
              <ExternalLink className="h-3 w-3" />
              <span>{tr('Outlook.com')}</span>
            </a>
            <a
              href={links.outlookOfficeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-100/60"
            >
              <ExternalLink className="h-3 w-3" />
              <span>{tr('Microsoft 365')}</span>
            </a>
            <button
              type="button"
              onClick={() => void handleCopyHttps()}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-100/60"
            >
              {copiedHttps ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
              <span>{copiedHttps ? tr('HTTPS-Link kopiert') : tr('HTTPS-Link kopieren')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const CalendarFeedCard: React.FC<CalendarFeedCardProps> = ({ embedded = false }) => {
  const { tr } = useI18n();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [copiedWebcal, setCopiedWebcal] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [confirmDisableOpen, setConfirmDisableOpen] = useState(false);
  const [settings, setSettings] = useState<CalendarFeedSettingsDto | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiGetCalendarFeedSettings();
      setSettings(data);
    } catch {
      // keep silent during offline background mount
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const applyUpdate = async (
    payload: UpdateCalendarFeedSettingsPayload,
    successMsg?: string,
  ) => {
    setSaving(true);
    try {
      const updated = await apiUpdateCalendarFeedSettings(payload);
      setSettings(updated);
      if (successMsg) {
        pushToast('success', successMsg);
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Kalender-Abo konnte nicht aktualisiert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = (nextEnabled: boolean) => {
    if (!nextEnabled && settings?.enabled) {
      setConfirmDisableOpen(true);
      return;
    }
    void applyUpdate(
      { enabled: nextEnabled },
      'Live-Kalender-Abo aktiviert — persönlicher Token-Link erzeugt.',
    );
  };

  const handleConfirmDisable = async () => {
    setConfirmDisableOpen(false);
    await applyUpdate(
      { enabled: false },
      'Live-Kalender-Abo deaktiviert. Der bisherige Link ist ab sofort ungültig.',
    );
  };

  const handleRotateToken = async () => {
    setConfirmRotateOpen(false);
    setRotating(true);
    try {
      const updated = await apiRotateCalendarFeedToken();
      setSettings(updated);
      pushToast(
        'success',
        'Neuer Kalender-Link erzeugt. Der alte Link ist ab sofort ungültig.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Link konnte nicht neu generiert werden.',
      );
    } finally {
      setRotating(false);
    }
  };

  const handleCopyWebcalUrl = async () => {
    if (!webcalUrl) return;
    try {
      await copyTextToClipboard(webcalUrl);
      setCopiedWebcal(true);
      pushToast('success', 'WebCal-Link in die Zwischenablage kopiert.');
      setTimeout(() => setCopiedWebcal(false), 2500);
    } catch {
      pushToast('error', 'WebCal-Link konnte nicht kopiert werden. Bitte manuell markieren.');
    }
  };

  const handleScopeChange = (nextScope: IcalFeedScope) => {
    if (!settings) return;
    if (nextScope === 'instructor') {
      const fallbackInstructorId =
        settings.filterInstructorId || settings.availableInstructors[0]?.id || null;
      if (!fallbackInstructorId) {
        pushToast('warning', 'Kein aktiver Fahrlehrer zum Filtern vorhanden.');
        return;
      }
      void applyUpdate(
        { scope: 'instructor', filterInstructorId: fallbackInstructorId, filterBranchId: null },
        'Feed-Filter auf Fahrlehrer umgestellt.',
      );
      return;
    }
    if (nextScope === 'branch') {
      const fallbackBranchId =
        settings.filterBranchId || settings.availableBranches[0]?.id || null;
      if (!fallbackBranchId) {
        pushToast('warning', 'Keine aktive Filiale zum Filtern vorhanden.');
        return;
      }
      void applyUpdate(
        { scope: 'branch', filterBranchId: fallbackBranchId, filterInstructorId: null },
        'Feed-Filter auf Filiale umgestellt.',
      );
      return;
    }
    void applyUpdate(
      { scope: nextScope, filterInstructorId: null, filterBranchId: null },
      'Feed-Umfang aktualisiert.',
    );
  };

  const webcalUrl = settings?.webcalUrl || (settings?.httpsUrl ? toWebcalUrl(settings.httpsUrl) : null);
  const guides = getCalendarFeedClientGuides();

  const innerContent = (
    <div className="space-y-4">
      {loading && !settings ? (
        <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{tr('Lade Kalender-Abo-Einstellungen…')}</span>
        </div>
      ) : !settings ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <span>{tr('Kalender-Abo-Status konnte gerade nicht geladen werden.')}</span>
          <button
            type="button"
            onClick={() => void loadSettings()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{tr('Neu laden')}</span>
          </button>
        </div>
      ) : (
        <>
          {settings.archivedStudentWarning && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                <strong>{tr('Konto abgeschlossen / archiviert:')}</strong> {tr('Es werden keine zukünftigen Termine mehr im Feed ausgeliefert. Bestehende Abos werden nach einer Übergangsfrist automatisch beendet.')}</span>
            </div>
          )}

          <ToggleOptionCard
            tone="teal"
            checked={settings.enabled}
            disabled={saving || rotating || (settings.archivedStudentWarning && !settings.enabled)}
            onChange={handleToggleEnabled}
            title={tr('Live-Kalender-Abo aktivieren')}
            description={tr('Synchronisiert Fahrstunden, Abholorte, Prüfungstage und Änderungen automatisch per iCal/WebCal in Apple Kalender, Google Calendar, Samsung Calendar und Microsoft Outlook — ohne manuelle .ics-Downloads.')}
          />

          {settings.enabled && settings.httpsUrl && webcalUrl && (
            <div className="space-y-4 rounded-xl border border-teal-200/80 bg-teal-50/35 p-3.5 sm:p-4">
              <CalendarSubscribeActions httpsUrl={settings.httpsUrl} webcalUrl={webcalUrl} />

              <div className="space-y-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {tr('HTTPS-Feed-URL (z. B. für Google Calendar → „Per URL hinzufügen“)')}</label>
                  <input
                    type="text"
                    readOnly
                    value={settings.httpsUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    aria-label={tr('HTTPS Kalender-Feed URL')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-[11px] text-slate-800 select-all"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {tr('WebCal-Link (Apple Kalender / macOS / Outlook Desktop)')}</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={webcalUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label={tr('WebCal Kalender-Feed URL')}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[11px] text-slate-600 select-all"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyWebcalUrl()}
                      title={tr('WebCal-Link kopieren')}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      {copiedWebcal ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedWebcal ? tr('Kopiert') : tr('WebCal')}</span>
                    </button>
                  </div>
                </div>
              </div>

              <p className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/90 px-3 py-2 text-[11px] text-sky-900">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" />
                <span>{GOOGLE_CALENDAR_REFRESH_NOTICE}</span>
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {guides.map((g) => (
                  <div
                    key={g.id}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px]"
                  >
                    <div className="font-semibold text-slate-800">{g.title}</div>
                    <p className="mt-0.5 leading-snug text-slate-500">{g.steps}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {settings.canConfigurePrivacyMode && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <EyeOff className="h-4 w-4 text-teal-700" />
                <span>{tr('Datenschutz-Modus für externe Kalender-Clients')}</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      id: 'full' as IcalPrivacyMode,
                      title: 'Vollständig (Standard fürs eigene Handy)',
                      desc: 'Zeigt Schülername, Kategorie, Thema, Fahrzeug sowie Abhol- und Zielort.',
                    },
                    {
                      id: 'anonymized' as IcalPrivacyMode,
                      title: 'Anonymisiert (empfohlen für geteilte Kalender)',
                      desc: 'Blendet Schüler-Klarnamen & Privatadressen komplett aus („Fahrstunde (Überland) – Fahrzeug V1“).',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = settings.privacyMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        if (settings.privacyMode === opt.id) return;
                        void applyUpdate(
                          { privacyMode: opt.id },
                          opt.id === 'anonymized'
                            ? 'Datenschutzmodus auf „Anonymisiert“ umgestellt.'
                            : 'Datenschutzmodus auf „Vollständig“ umgestellt.',
                        );
                      }}
                      className={`rounded-xl border p-2.5 text-left text-xs transition-all ${
                        selected
                          ? 'border-teal-500 bg-teal-50/80 ring-1 ring-teal-300'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-semibold text-slate-900">{opt.title}</div>
                      <p className="mt-0.5 text-[11px] text-slate-600">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {settings.canConfigureOfficeScope && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/45 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-indigo-950">
                <Users className="h-4 w-4 text-indigo-700" />
                <span>{tr('Büro- & Team-Umfang (Zuteiler / Fahrschulleitung)')}</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    {tr('Angezeigte Termine im Feed')}</label>
                  <select
                    value={settings.scope}
                    disabled={saving}
                    onChange={(e) => handleScopeChange(e.target.value as IcalFeedScope)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  >
                    {settings.role === 'school_admin' && (
                      <option value="own">{tr('Nur meine eigenen Termine & Blöcke')}</option>
                    )}
                    <option value="school">{tr('Gesamte Fahrschule (alle Fahrlehrer)')}</option>
                    {settings.availableInstructors.length > 0 && (
                      <option value="instructor">{tr('Einzelner Fahrlehrer')}</option>
                    )}
                    {settings.availableBranches.length > 0 && (
                      <option value="branch">{tr('Bestimmte Filiale')}</option>
                    )}
                  </select>
                </div>

                {settings.scope === 'instructor' && (
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {tr('Ausgewählter Fahrlehrer')}</label>
                    <select
                      value={settings.filterInstructorId ?? ''}
                      disabled={saving}
                      onChange={(e) =>
                        void applyUpdate(
                          { scope: 'instructor', filterInstructorId: e.target.value },
                          'Fahrlehrer-Filter gespeichert.',
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      {settings.availableInstructors.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {settings.scope === 'branch' && (
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {tr('Ausgewählte Filiale')}</label>
                    <select
                      value={settings.filterBranchId ?? ''}
                      disabled={saving}
                      onChange={(e) =>
                        void applyUpdate(
                          { scope: 'branch', filterBranchId: e.target.value },
                          'Filial-Filter gespeichert.',
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      {settings.availableBranches.map((br) => (
                        <option key={br.id} value={br.id}>
                          {br.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
                <span>
                  {tr('Zeitraum: heute −')}{' '}{settings.windowDaysPast} {tr('bis +')}{settings.windowDaysFuture} {tr('Tage')}</span>
              </span>
              <span>
                {tr('Stornos')}{' '}{settings.cancelledGraceHours} {tr('Std. als [ABGESAGT]')}</span>
              <span>
                {tr('Letzter Abruf:')}{' '}
                <strong>{formatCalendarFeedLastAccessedDe(settings.lastAccessedAt)}</strong>
              </span>
            </div>

            {settings.enabled && (
              <button
                type="button"
                disabled={rotating || saving || settings.archivedStudentWarning}
                onClick={() => setConfirmRotateOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-45"
              >
                {rotating ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                <span>{tr('Link neu generieren (alten Link ungültig machen)')}</span>
              </button>
            )}
          </div>
        </>
      )}

      <ConfirmDialog
        isOpen={confirmRotateOpen}
        title={tr('Kalender-Link wirklich neu generieren?')}
        message="Der bisherige geheime Kalender-Link wird sofort ungültig (HTTP 404). Bereits abonnierte Geräte müssen anschließend mit dem neuen Link neu verknüpft werden."
        confirmLabel={tr('Neuen Link erzeugen')}
        destructive
        onConfirm={() => void handleRotateToken()}
        onCancel={() => setConfirmRotateOpen(false)}
      />

      <ConfirmDialog
        isOpen={confirmDisableOpen}
        title={tr('Live-Kalender-Abo deaktivieren?')}
        message="Beim Ausschalten wird dein persönlicher Token sofort widerrufen. Abonnierte Kalender-Apps erhalten keinen Zugriff mehr, bis du das Abo wieder aktivierst."
        confirmLabel={tr('Abo deaktivieren')}
        destructive
        onConfirm={() => void handleConfirmDisable()}
        onCancel={() => setConfirmDisableOpen(false)}
      />
    </div>
  );

  if (embedded) {
    return innerContent;
  }

  return (
    <SectionCard
      tone="teal"
      icon={<CalendarSync className="h-4.5 w-4.5" />}
      title={tr('Kalender-Abo (iCal / WebCal)')}
      subtitle={tr('Automatisch aktualisierender Live-Feed für Apple Kalender, Google Calendar, Samsung & Outlook.')}
    >
      {innerContent}
    </SectionCard>
  );
};

export const CalendarFeedModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
}> = ({ isOpen, onClose }) => {
  const { tr } = useI18n();
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={tr('Kalender-Abo (iCal / WebCal)')}
      subtitle={tr('Abonniere deinen aktuellen Fahrstunden-Plan einmalig auf Smartphone oder PC.')}
      maxWidthClass="max-w-2xl"
    >
      <CalendarFeedCard embedded />
    </Modal>
  );
};
