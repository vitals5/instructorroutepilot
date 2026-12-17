import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Loader2,
  Monitor,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { formatDateDe } from '../../domain/dateUtils';
import {
  apiDeletePushSubscription,
  apiGetPushSubscriptions,
  apiSendTestPush,
  apiSubscribePush,
  apiUnsubscribePushEndpoint,
  apiUpdatePushPreferences,
} from '../../services/apiClient';
import { detectIosDevice, isStandaloneDisplayMode } from '../../services/pwa';
import { isElectronEnvironment } from '../../services/routing';
import {
  getCurrentBrowserPushSubscription,
  getNotificationPermissionState,
  isWebPushSupported,
  subscribeBrowserPush,
  unsubscribeBrowserPush,
} from '../../services/webPush';
import { useAuth } from '../../store/AuthContext';
import { useToast } from '../../store/ToastContext';
import type { PushOverviewDto, PushSubscriptionDto } from '../../types/api';
import { SectionCard, ToggleOptionCard } from '../common/UiChrome';
import { useI18n } from '../../store/I18nContext';

function formatIsoTimestampDateDe(iso: string): string {
  const datePart = iso.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return formatDateDe(datePart);
  }
  return new Date(iso).toLocaleDateString('de-DE');
}

function formatIsoTimestampDateTimeDe(iso: string): string {
  try {
    return new Date(iso).toLocaleString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return formatIsoTimestampDateDe(iso);
  }
}

function DeviceIcon({ label }: { label: string }) {
  if (/Android|iOS|iPhone|iPad/i.test(label)) {
    return <Smartphone className="h-4 w-4 shrink-0 text-teal-700" />;
  }
  return <Monitor className="h-4 w-4 shrink-0 text-sky-700" />;
}

/**
 * Settings card allowing instructors, dispatchers, and school admins to manage
 * multi-device Web Push subscriptions and cancellation push preferences.
 */
export const PushNotificationsCard: React.FC = () => {
  const { tr } = useI18n();
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<PushOverviewDto | null>(null);
  const [localEndpoint, setLocalEndpoint] = useState<string | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState(),
  );
  const [togglingDevice, setTogglingDevice] = useState(false);
  const [togglingPref, setTogglingPref] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const isElectron = isElectronEnvironment();
  const supported = isWebPushSupported();
  const isIosNonStandalone =
    !isElectron &&
    typeof window !== 'undefined' &&
    detectIosDevice(navigator.userAgent ?? '', navigator.maxTouchPoints ?? 0) &&
    !isStandaloneDisplayMode();

  const loadPushState = useCallback(async () => {
    setLoading(true);
    try {
      const [remote, localSub] = await Promise.all([
        apiGetPushSubscriptions(),
        getCurrentBrowserPushSubscription().catch(() => null),
      ]);
      setOverview(remote);
      setLocalEndpoint(localSub?.endpoint ?? null);
      setPermission(getNotificationPermissionState());
    } catch {
      // Non-fatal if push service metadata fails during transient network loss
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPushState();
  }, [loadPushState]);

  const currentDeviceSubscribed = Boolean(
    localEndpoint &&
      overview?.subscriptions.some((s) => s.endpoint === localEndpoint && s.isActive),
  );

  const handleToggleThisDevice = async (enable: boolean) => {
    if (togglingDevice) return;
    setTogglingDevice(true);
    try {
      if (enable) {
        if (!overview?.configured || !overview.publicKey) {
          pushToast(
            'error',
            'Web-Push ist auf dem Server noch nicht konfiguriert (VAPID-Schlüssel fehlen).',
          );
          return;
        }
        const payload = await subscribeBrowserPush(overview.publicKey);
        const res = await apiSubscribePush(payload);
        setLocalEndpoint(payload.endpoint);
        setPermission(getNotificationPermissionState());
        setOverview((prev) =>
          prev ? { ...prev, subscriptions: res.subscriptions } : prev,
        );
        pushToast(
          'success',
          tr('Push-Benachrichtigungen für „{{v0}}“ aktiviert.', { v0: payload.deviceLabel }),
        );
      } else {
        const endpoint = await unsubscribeBrowserPush();
        const effectiveEndpoint = endpoint || localEndpoint;
        if (effectiveEndpoint) {
          const res = await apiUnsubscribePushEndpoint(effectiveEndpoint);
          setOverview((prev) =>
            prev ? { ...prev, subscriptions: res.subscriptions } : prev,
          );
        }
        setLocalEndpoint(null);
        pushToast('info', 'Push-Benachrichtigungen auf diesem Gerät deaktiviert.');
      }
    } catch (err) {
      setPermission(getNotificationPermissionState());
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Push-Aktivierung fehlgeschlagen.',
      );
    } finally {
      setTogglingDevice(false);
    }
  };

  const handleTogglePreference = async (nextVal: boolean) => {
    if (togglingPref) return;
    setTogglingPref(true);
    try {
      const res = await apiUpdatePushPreferences(nextVal);
      setOverview((prev) =>
        prev ? { ...prev, pushOnStudentCancel: res.pushOnStudentCancel } : prev,
      );
      pushToast(
        'success',
        res.pushOnStudentCancel
          ? 'Storno-Push-Benachrichtigungen aktiviert.'
          : 'Storno-Push-Benachrichtigungen pausiert.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Push-Präferenz konnte nicht gespeichert werden.',
      );
    } finally {
      setTogglingPref(false);
    }
  };

  const handleSendTestPush = async (subscriptionId?: string) => {
    const key = subscriptionId ?? 'all';
    setTestingId(key);
    try {
      const res = await apiSendTestPush(subscriptionId);
      setOverview((prev) =>
        prev ? { ...prev, subscriptions: res.subscriptions } : prev,
      );
      pushToast(res.ok ? 'success' : 'warning', res.message);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Test-Push konnte nicht gesendet werden.',
      );
    } finally {
      setTestingId(null);
    }
  };

  const handleRemoveDevice = async (sub: PushSubscriptionDto) => {
    setRemovingId(sub.id);
    try {
      const res = await apiDeletePushSubscription(sub.id);
      if (localEndpoint && sub.endpoint === localEndpoint) {
        await unsubscribeBrowserPush().catch(() => null);
        setLocalEndpoint(null);
      }
      setOverview((prev) =>
        prev ? { ...prev, subscriptions: res.subscriptions } : prev,
      );
      pushToast('info', tr('Gerät „{{v0}}“ entfernt.', { v0: sub.deviceLabel }));
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Gerät konnte nicht entfernt werden.',
      );
    } finally {
      setRemovingId(null);
    }
  };

  const isSchoolWideRole =
    user?.role === 'dispatcher' || user?.role === 'school_admin';

  return (
    <SectionCard
      tone="teal"
      icon={<Bell className="h-4.5 w-4.5" />}
      title={tr('Echtzeit-Push-Benachrichtigungen (PWA & Browser)')}
      subtitle={tr('Sofortige System-Benachrichtigung bei Schüler-Absagen – inkl. Direkt-Sprung ins Nachrücker-Radar (auch bei geschlossenem Browser-Tab).')}
    >
      {loading ? (
        <div className="flex items-center gap-2 py-3 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{tr('Lade Push-Status & registrierte Geräte…')}</span>
        </div>
      ) : (
        <div className="space-y-4">
          {overview && !overview.configured && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                {tr('VAPID-Schlüssel sind auf dem Server aktuell noch nicht hinterlegt. Sobald sie konfiguriert sind, kannst du Geräte hier aktivieren.')}</span>
            </div>
          )}

          {isElectron && (
            <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
              <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <span>
                {tr('In der Desktop-App stehen Web-Push-Abos nicht direkt zur Verfügung – öffne Fahrschulen RoutePilot im Browser oder auf Android (PWA), um dieses Gerät zu registrieren.')}</span>
            </div>
          )}

          {!isElectron && isIosNonStandalone && (
            <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
              <span>
                {tr('Hinweis für iPhone / iPad: Bitte füge RoutePilot über das Teilen-Menü zum')}{' '}
                <strong>{tr('Home-Bildschirm')}</strong> {tr('hinzu und öffne die App von dort, um Web-Push-Benachrichtigungen unter iOS zu nutzen.')}</span>
            </div>
          )}

          {!isElectron && permission === 'denied' && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
              <BellOff className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
              <span>
                {tr('Browser-Berechtigung ist derzeit blockiert. Klicke links neben der URL-Leiste auf das Schloss-/Einstellungs-Symbol und erlaube „Benachrichtigungen“ für diese Seite.')}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ToggleOptionCard
              tone="teal"
              disabled={!supported || togglingDevice || (!currentDeviceSubscribed && !overview?.configured)}
              checked={currentDeviceSubscribed}
              onChange={(next) => void handleToggleThisDevice(next)}
              title={tr('Push-Benachrichtigungen auf diesem Gerät aktivieren')}
              description={
                currentDeviceSubscribed
                  ? tr('Dieses Gerät empfängt sofortige Storno-Meldungen über den Service Worker.')
                  : tr('Fragt die Browser-Berechtigung an und registriert dieses Gerät (Multi-Device fähig).')
              }
            />

            <ToggleOptionCard
              tone="sky"
              disabled={togglingPref}
              checked={overview?.pushOnStudentCancel ?? true}
              onChange={(next) => void handleTogglePreference(next)}
              title={
                isSchoolWideRole
                  ? tr('Push bei Schüler-Stornos in der Fahrschule erhalten')
                  : tr('Push bei Schüler-Stornos meiner Termine erhalten')
              }
              description={
                isSchoolWideRole
                  ? tr('Informiert dich zusätzlich zur optionalen E-Mail auf allen deinen aktiven Geräten über jede Schüler-Absage in deiner Fahrschule.')
                  : tr('Informiert dich zusätzlich zur optionalen E-Mail sofort, sobald einer deiner Schüler einen Termin absagt.')
              }
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/75 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  {tr('Registrierte Geräte (')}{overview?.subscriptions.length ?? 0})
                </h4>
                <p className="text-[11px] text-slate-500">
                  {tr('Du kannst mehrere Geräte parallel nutzen (z. B. Büro-PC und Android-Smartphone im Fahrschulwagen).')}</p>
              </div>
              {(overview?.subscriptions.length ?? 0) > 0 && (
                <button
                  type="button"
                  disabled={testingId !== null || !overview?.configured}
                  onClick={() => void handleSendTestPush()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                >
                  {testingId === 'all' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>{tr('Test-Push senden')}</span>
                </button>
              )}
            </div>

            {!overview?.subscriptions.length ? (
              <p className="mt-2.5 text-xs text-slate-500">
                {tr('Noch kein Gerät für Push-Benachrichtigungen registriert.')}</p>
            ) : (
              <div className="mt-3 space-y-2">
                {overview.subscriptions.map((sub) => {
                  const isThisDevice = Boolean(localEndpoint && sub.endpoint === localEndpoint);
                  return (
                    <div
                      key={sub.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <DeviceIcon label={sub.deviceLabel} />
                          <span className="font-semibold text-slate-900">
                            {sub.deviceLabel}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {tr('– aktiviert am')}{' '}{formatIsoTimestampDateDe(sub.createdAt)}
                          </span>
                          {isThisDevice && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800 ring-1 ring-teal-200">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              <span>{tr('Dieses Gerät')}</span>
                            </span>
                          )}
                        </div>
                        {sub.lastUsedAt && (
                          <div className="mt-0.5 text-[10.5px] text-slate-400">
                            {tr('Letzter Push:')}{' '}{formatIsoTimestampDateTimeDe(sub.lastUsedAt)}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={testingId !== null || !overview.configured}
                          onClick={() => void handleSendTestPush(sub.id)}
                          title={tr('Test-Push an dieses Gerät senden')}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          {testingId === sub.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Send className="h-3 w-3" />
                          )}
                          <span>{tr('Test-Push')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={removingId === sub.id}
                          onClick={() => void handleRemoveDevice(sub)}
                          title={tr('Gerät entfernen')}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>{tr('Entfernen')}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
            <span>
              <strong>{tr('Datenschutz auf dem Sperrbildschirm:')}</strong> {tr('Push-Meldungen enthalten niemals Schüler-Klarnamen oder Adressen („Termin-Storno in RoutePilot“). Volle Termindetails werden erst nach dem Öffnen der angemeldeten App geladen.')}</span>
          </div>
        </div>
      )}
    </SectionCard>
  );
};
