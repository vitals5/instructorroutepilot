import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Euro,
  Loader2,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  API_BASE_URL,
  apiGetNotificationLogs,
  apiGetSchoolMessagingIntegrations,
  apiTestSchoolMessagingIntegration,
  apiUpdateSchoolMessagingIntegration,
} from '../../services/apiClient';
import { useInstructor } from '../../store/InstructorContext';
import { useToast } from '../../store/ToastContext';
import type {
  ExternalMessagingChannel,
  ExternalMessagingProvider,
  MessagingChannel,
  NotificationLogDto,
  NotificationLogStatus,
  SchoolIntegrationConfigDto,
  SchoolIntegrationSummaryDto,
} from '../../types/api';
import { SectionCard, ToggleOptionCard } from '../common/UiChrome';
import { useI18n } from '../../store/I18nContext';

const STATUS_BADGE_MAP: Record<NotificationLogStatus, { label: string; cls: string }> = {
  queued: { label: 'Warteschlange', cls: 'bg-slate-100 text-slate-700' },
  sent: { label: 'Gesendet', cls: 'bg-sky-100 text-sky-800' },
  delivered: { label: 'Zugestellt', cls: 'bg-teal-100 text-teal-800' },
  read: { label: 'Gelesen', cls: 'bg-emerald-100 text-emerald-800' },
  failed: { label: 'Fehlgeschlagen', cls: 'bg-rose-100 text-rose-800' },
  skipped_budget: { label: 'Monatslimit', cls: 'bg-amber-100 text-amber-900' },
  skipped_opt_out: { label: 'Kein Opt-In / STOP', cls: 'bg-slate-200 text-slate-700' },
};

export const MessagingIntegrationsCard: React.FC = () => {
  const { tr } = useI18n();
  const { workspace, canManageSchool } = useInstructor();
  const { pushToast } = useToast();

  const [activePanel, setActivePanel] = useState<'whatsapp' | 'sms' | 'logs'>('whatsapp');
  const [loading, setLoading] = useState(true);
  const [integrations, setIntegrations] = useState<SchoolIntegrationSummaryDto[]>([]);
  const [logs, setLogs] = useState<NotificationLogDto[]>([]);
  const [monthlySummary, setMonthlySummary] = useState<{
    totalSent: number;
    totalDelivered: number;
    totalRead: number;
    totalFailed: number;
    whatsappCount: number;
    smsCount: number;
    webPushCount: number;
    emailCount: number;
    estimatedCostEur: number;
  }>({
    totalSent: 0,
    totalDelivered: 0,
    totalRead: 0,
    totalFailed: 0,
    whatsappCount: 0,
    smsCount: 0,
    webPushCount: 0,
    emailCount: 0,
    estimatedCostEur: 0,
  });

  // Draft states for WhatsApp
  const [waEnabled, setWaEnabled] = useState(false);
  const [waConfig, setWaConfig] = useState<SchoolIntegrationConfigDto>({});
  const [waAccessToken, setWaAccessToken] = useState('');
  const [waAppSecret, setWaAppSecret] = useState('');
  const [waVerifyToken, setWaVerifyToken] = useState('');
  const [waMsgLimit, setWaMsgLimit] = useState(1000);
  const [waCostLimit, setWaCostLimit] = useState(60);
  const [waCostPerMsg, setWaCostPerMsg] = useState(0.055);
  const [waTestPhone, setWaTestPhone] = useState('');

  // Draft states for SMS
  const [smsProvider, setSmsProvider] = useState<ExternalMessagingProvider>('seven_io');
  const [smsEnabled, setSmsEnabled] = useState(false);
  const [smsConfig, setSmsConfig] = useState<SchoolIntegrationConfigDto>({});
  const [smsApiKey, setSmsApiKey] = useState('');
  const [smsAccountSid, setSmsAccountSid] = useState('');
  const [smsAuthToken, setSmsAuthToken] = useState('');
  const [smsTokenId, setSmsTokenId] = useState('');
  const [smsTokenSecret, setSmsTokenSecret] = useState('');
  const [smsMsgLimit, setSmsMsgLimit] = useState(800);
  const [smsCostLimit, setSmsCostLimit] = useState(60);
  const [smsCostPerMsg, setSmsCostPerMsg] = useState(0.075);
  const [smsTestPhone, setSmsTestPhone] = useState('');

  const [savingChannel, setSavingChannel] = useState<ExternalMessagingChannel | null>(null);
  const [testingChannel, setTestingChannel] = useState<ExternalMessagingChannel | null>(null);

  // Logs filters
  const [logChannelFilter, setLogChannelFilter] = useState<MessagingChannel | ''>('');
  const [logStatusFilter, setLogStatusFilter] = useState<NotificationLogStatus | ''>('');
  const [loadingLogs, setLoadingLogs] = useState(false);

  const hydrateDraftsFromSummary = useCallback((items: SchoolIntegrationSummaryDto[]) => {
    const wa = items.find((i) => i.channel === 'whatsapp');
    if (wa) {
      setWaEnabled(wa.isEnabled);
      setWaConfig(wa.config ?? {});
      setWaMsgLimit(wa.monthlyMessageLimit);
      setWaCostLimit(wa.monthlyCostLimitEur);
      setWaCostPerMsg(wa.estimatedCostPerMessageEur);
    }
    const sms = items.find((i) => i.channel === 'sms');
    if (sms) {
      setSmsProvider(sms.provider);
      setSmsEnabled(sms.isEnabled);
      setSmsConfig(sms.config ?? {});
      setSmsMsgLimit(sms.monthlyMessageLimit);
      setSmsCostLimit(sms.monthlyCostLimitEur);
      setSmsCostPerMsg(sms.estimatedCostPerMessageEur);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [intRes, logRes] = await Promise.all([
        apiGetSchoolMessagingIntegrations(),
        apiGetNotificationLogs({
          channel: logChannelFilter || undefined,
          status: logStatusFilter || undefined,
          limit: 50,
        }),
      ]);
      setIntegrations(intRes.integrations);
      hydrateDraftsFromSummary(intRes.integrations);
      setLogs(logRes.logs);
      setMonthlySummary(logRes.monthlySummary);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Messaging-Integrationen konnten nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [hydrateDraftsFromSummary, logChannelFilter, logStatusFilter, pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const refreshLogsOnly = async (
    nextCh: MessagingChannel | '' = logChannelFilter,
    nextSt: NotificationLogStatus | '' = logStatusFilter,
  ) => {
    setLoadingLogs(true);
    try {
      const res = await apiGetNotificationLogs({
        channel: nextCh || undefined,
        status: nextSt || undefined,
        limit: 50,
      });
      setLogs(res.logs);
      setMonthlySummary(res.monthlySummary);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Protokoll konnte nicht aktualisiert werden.',
      );
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleSaveWhatsApp = async (clearCredentials = false) => {
    setSavingChannel('whatsapp');
    try {
      const res = await apiUpdateSchoolMessagingIntegration('whatsapp', {
        provider: 'meta_whatsapp_cloud',
        isEnabled: clearCredentials ? false : waEnabled,
        clearCredentials,
        credentials: clearCredentials
          ? undefined
          : {
              ...(waAccessToken.trim() ? { accessToken: waAccessToken.trim() } : {}),
              ...(waAppSecret.trim() ? { appSecret: waAppSecret.trim() } : {}),
              ...(waVerifyToken.trim() ? { webhookVerifyToken: waVerifyToken.trim() } : {}),
            },
        config: waConfig,
        monthlyMessageLimit: waMsgLimit,
        monthlyCostLimitEur: waCostLimit,
        estimatedCostPerMessageEur: waCostPerMsg,
      });
      setIntegrations((prev) => {
        const next = prev.map((item) => (item.channel === 'whatsapp' ? res.integration : item));
        hydrateDraftsFromSummary(next);
        return next;
      });
      setWaAccessToken('');
      setWaAppSecret('');
      setWaVerifyToken('');
      pushToast(
        'success',
        clearCredentials
          ? 'WhatsApp-Zugangsdaten gelöscht.'
          : 'WhatsApp-Cloud-API-Einstellungen verschlüsselt gespeichert.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'WhatsApp-Speicherung fehlgeschlagen.',
      );
    } finally {
      setSavingChannel(null);
    }
  };

  const handleSaveSms = async (clearCredentials = false) => {
    setSavingChannel('sms');
    try {
      const res = await apiUpdateSchoolMessagingIntegration('sms', {
        provider: smsProvider === 'meta_whatsapp_cloud' ? 'seven_io' : smsProvider,
        isEnabled: clearCredentials ? false : smsEnabled,
        clearCredentials,
        credentials: clearCredentials
          ? undefined
          : {
              ...(smsApiKey.trim() ? { apiKey: smsApiKey.trim() } : {}),
              ...(smsAccountSid.trim() ? { accountSid: smsAccountSid.trim() } : {}),
              ...(smsAuthToken.trim() ? { authToken: smsAuthToken.trim() } : {}),
              ...(smsTokenId.trim() ? { tokenId: smsTokenId.trim() } : {}),
              ...(smsTokenSecret.trim() ? { tokenSecret: smsTokenSecret.trim() } : {}),
            },
        config: smsConfig,
        monthlyMessageLimit: smsMsgLimit,
        monthlyCostLimitEur: smsCostLimit,
        estimatedCostPerMessageEur: smsCostPerMsg,
      });
      setIntegrations((prev) => {
        const next = prev.map((item) => (item.channel === 'sms' ? res.integration : item));
        hydrateDraftsFromSummary(next);
        return next;
      });
      setSmsApiKey('');
      setSmsAccountSid('');
      setSmsAuthToken('');
      setSmsTokenId('');
      setSmsTokenSecret('');
      pushToast(
        'success',
        clearCredentials
          ? 'SMS-Gateway-Zugangsdaten gelöscht.'
          : 'EU-SMS-Gateway-Einstellungen verschlüsselt gespeichert.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'SMS-Gateway-Speicherung fehlgeschlagen.',
      );
    } finally {
      setSavingChannel(null);
    }
  };

  const handleTestChannel = async (channel: ExternalMessagingChannel) => {
    const toPhone = (channel === 'whatsapp' ? waTestPhone : smsTestPhone).trim();
    if (!toPhone) {
      pushToast('warning', 'Bitte eine Test-Mobilnummer angeben.');
      return;
    }
    setTestingChannel(channel);
    try {
      const res = await apiTestSchoolMessagingIntegration(channel, {
        toPhone,
      });
      pushToast(
        'success',
        tr('Testnachricht über {{v0}} versendet{{v1}}.', { v0: channel === 'whatsapp' ? 'WhatsApp' : 'SMS', v1: res.providerMessageId ? ` (ID: ${res.providerMessageId})` : '' }),
      );
      await refreshLogsOnly();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Testversand fehlgeschlagen.',
      );
      await refreshLogsOnly();
    } finally {
      setTestingChannel(null);
    }
  };

  const schoolId = workspace?.school?.id || 'school-id';

  const handleCopyWebhook = async (channel: ExternalMessagingChannel) => {
    const url = `${API_BASE_URL}/api/webhooks/messaging/${schoolId}/${channel}`;
    try {
      await navigator.clipboard?.writeText(url);
      pushToast('success', 'Webhook-URL in die Zwischenablage kopiert.');
    } catch {
      pushToast('warning', 'Zwischenablage nicht verfügbar.');
    }
  };

  const waSummary = integrations.find((i) => i.channel === 'whatsapp');
  const smsSummary = integrations.find((i) => i.channel === 'sms');

  return (
    <SectionCard
      tone="teal"
      icon={<MessageCircle className="h-4.5 w-4.5" />}
      title={tr('WhatsApp Business Cloud API, EU-SMS-Gateway & Kostenkontrolle')}
      subtitle={tr('Multi-Channel-Versand für Terminerinnerungen (Prioritäts-Kaskade), spontane Nachrücker-Links und +10-Min.-Verspätungspings. Zugangsdaten werden AES-256-GCM verschlüsselt gespeichert.')}
      action={
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{tr('Aktualisieren')}</span>
        </button>
      }
    >
      <div className="space-y-4">
        {/* Monthly Summary KPIs */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/75 px-3 py-2 text-xs">
            <div className="text-[11px] font-medium text-slate-500">{tr('Gesendet (Monat)')}</div>
            <div className="mt-0.5 text-base font-bold text-slate-900">
              {monthlySummary.totalSent}
            </div>
            <div className="text-[10.5px] text-slate-500">
              {tr('WA')}{' '}{monthlySummary.whatsappCount} {tr('· SMS')}{' '}{monthlySummary.smsCount} {tr('· Push')}{' '}
              {monthlySummary.webPushCount}
            </div>
          </div>
          <div className="rounded-xl border border-teal-200 bg-teal-50/60 px-3 py-2 text-xs">
            <div className="text-[11px] font-medium text-teal-800">{tr('Zugestellt / Gelesen')}</div>
            <div className="mt-0.5 text-base font-bold text-teal-950">
              {monthlySummary.totalDelivered} / {monthlySummary.totalRead}
            </div>
            <div className="text-[10.5px] text-teal-700">{tr('Webhook-Status')}</div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs">
            <div className="flex items-center gap-1 text-[11px] font-medium text-amber-900">
              <Euro className="h-3 w-3" />
              <span>{tr('Geschätzte Kosten')}</span>
            </div>
            <div className="mt-0.5 text-base font-bold text-amber-950">
              {monthlySummary.estimatedCostEur.toFixed(2)} €
            </div>
            <div className="text-[10.5px] text-amber-800">{tr('Laufender Kalendermonat')}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
            <div className="text-[11px] font-medium text-slate-500">{tr('Fehler / Blockiert')}</div>
            <div className="mt-0.5 text-base font-bold text-slate-900">
              {monthlySummary.totalFailed}
            </div>
            <div className="text-[10.5px] text-slate-500">{tr('Fehlversuche im Monat')}</div>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
          <button
            type="button"
            onClick={() => setActivePanel('whatsapp')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              activePanel === 'whatsapp'
                ? 'bg-emerald-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>{tr('WhatsApp Cloud API')}</span>
            {waSummary?.isEnabled && waSummary?.configured && (
              <span className="rounded-full bg-emerald-200/90 px-1.5 py-0.5 text-[10px] font-bold text-emerald-950">
                {tr('Aktiv')}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActivePanel('sms')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              activePanel === 'sms'
                ? 'bg-sky-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>{tr('EU SMS-Gateway')}</span>
            {smsSummary?.isEnabled && smsSummary?.configured && (
              <span className="rounded-full bg-sky-200/90 px-1.5 py-0.5 text-[10px] font-bold text-sky-950">
                {tr('Aktiv')}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActivePanel('logs')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
              activePanel === 'logs'
                ? 'bg-slate-800 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{tr('Versandprotokoll (')}{logs.length})</span>
          </button>
        </div>

        {!canManageSchool && activePanel !== 'logs' && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {tr('Hinweis: Nur die Fahrschulleitung (Admin) darf API-Schlüssel und Monatslimits ändern.')}</div>
        )}

        {/* WhatsApp Panel */}
        {activePanel === 'whatsapp' && (
          <div className="space-y-4">
            <ToggleOptionCard
              tone="teal"
              checked={waEnabled}
              disabled={!canManageSchool}
              onChange={setWaEnabled}
              title={tr('WhatsApp Business Cloud API (Meta) für diese Fahrschule aktivieren')}
              description={tr('Nutzt genehmigte Meta Message Templates in der bevorzugten Sprache jedes Schülers (Double-Opt-In erforderlich).')}
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Phone Number ID *')}</label>
                <input
                  type="text"
                  disabled={!canManageSchool}
                  value={waConfig.phoneNumberId ?? ''}
                  onChange={(e) =>
                    setWaConfig((p) => ({ ...p, phoneNumberId: e.target.value }))
                  }
                  placeholder="z. B. 109283746501"
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('WABA ID (optional)')}</label>
                <input
                  type="text"
                  disabled={!canManageSchool}
                  value={waConfig.wabaId ?? ''}
                  onChange={(e) => setWaConfig((p) => ({ ...p, wabaId: e.target.value }))}
                  placeholder={tr('WhatsApp Business Account ID')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Graph API Version')}</label>
                <input
                  type="text"
                  disabled={!canManageSchool}
                  value={waConfig.apiVersion ?? 'v21.0'}
                  onChange={(e) =>
                    setWaConfig((p) => ({ ...p, apiVersion: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Permanent Access Token *')}</label>
                <input
                  type="password"
                  disabled={!canManageSchool}
                  value={waAccessToken}
                  onChange={(e) => setWaAccessToken(e.target.value)}
                  placeholder={
                    waSummary?.credentialsMasked?.accessToken
                      ? tr('Gespeichert ({{v0}})', { v0: waSummary.credentialsMasked.accessToken })
                      : tr('Meta Cloud API Token')
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('App Secret (Signaturprüfung)')}</label>
                <input
                  type="password"
                  disabled={!canManageSchool}
                  value={waAppSecret}
                  onChange={(e) => setWaAppSecret(e.target.value)}
                  placeholder={
                    waSummary?.credentialsMasked?.appSecret
                      ? tr('Gespeichert ({{v0}})', { v0: waSummary.credentialsMasked.appSecret })
                      : tr('Optional')
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Webhook Verify Token')}</label>
                <input
                  type="password"
                  disabled={!canManageSchool}
                  value={waVerifyToken}
                  onChange={(e) => setWaVerifyToken(e.target.value)}
                  placeholder={
                    waSummary?.credentialsMasked?.webhookVerifyToken
                      ? tr('Gespeichert ({{v0}})', { v0: waSummary.credentialsMasked.webhookVerifyToken })
                      : tr('Für Webhook-Challenge')
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Monatslimit (Nachrichten)')}</label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  disabled={!canManageSchool}
                  value={waMsgLimit}
                  onChange={(e) => setWaMsgLimit(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Monatslimit (EUR)')}</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  disabled={!canManageSchool}
                  value={waCostLimit}
                  onChange={(e) => setWaCostLimit(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Kalk. Kosten / Nachricht (€)')}</label>
                <input
                  type="number"
                  min={0}
                  step="0.005"
                  disabled={!canManageSchool}
                  value={waCostPerMsg}
                  onChange={(e) => setWaCostPerMsg(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{tr('Meta Webhook-URL (Status & STOP-Antworten):')}</strong>{' '}
                  <code className="break-all font-mono text-slate-900">
                    {`${API_BASE_URL}/api/webhooks/messaging/${schoolId}/whatsapp`}
                  </code>
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyWebhook('whatsapp')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Copy className="h-3 w-3" />
                  <span>{tr('Kopieren')}</span>
                </button>
              </div>
            </div>

            {canManageSchool && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingChannel === 'whatsapp'}
                    onClick={() => void handleSaveWhatsApp(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {savingChannel === 'whatsapp' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span>{tr('WhatsApp speichern')}</span>
                  </button>
                  {waSummary?.configured && (
                    <button
                      type="button"
                      disabled={savingChannel === 'whatsapp'}
                      onClick={() => void handleSaveWhatsApp(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{tr('Token löschen')}</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="tel"
                    value={waTestPhone}
                    onChange={(e) => setWaTestPhone(e.target.value)}
                    placeholder={tr('Test-Nr. (+49170…)')}
                    className="w-40 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={!waSummary?.configured || testingChannel === 'whatsapp'}
                    onClick={() => void handleTestChannel('whatsapp')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {testingChannel === 'whatsapp' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>{tr('Test senden')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SMS Panel */}
        {activePanel === 'sms' && (
          <div className="space-y-4">
            <ToggleOptionCard
              tone="sky"
              checked={smsEnabled}
              disabled={!canManageSchool}
              onChange={setSmsEnabled}
              title={tr('DSGVO-konformes EU-SMS-Gateway aktivieren (seven.io / Twilio EU / Sipgate)')}
              description={tr('Dient als direkter Fallback-Kanal oder für spontane Nachrücker-Anfragen ohne WhatsApp.')}
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('EU-Provider')}</label>
                <select
                  disabled={!canManageSchool}
                  value={smsProvider === 'meta_whatsapp_cloud' ? 'seven_io' : smsProvider}
                  onChange={(e) =>
                    setSmsProvider(e.target.value as ExternalMessagingProvider)
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="seven_io">{tr('seven.io (Deutschland / DSGVO)')}</option>
                  <option value="twilio_eu">{tr('Twilio EU (Dublin / Frankfurt)')}</option>
                  <option value="sipgate">{tr('sipgate (Deutschland)')}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Absenderkennung (Sender ID)')}</label>
                <input
                  type="text"
                  maxLength={11}
                  disabled={!canManageSchool}
                  value={smsConfig.senderId ?? 'RoutePilot'}
                  onChange={(e) =>
                    setSmsConfig((p) => ({ ...p, senderId: e.target.value }))
                  }
                  placeholder={tr('max. 11 Zeichen')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              {smsProvider === 'twilio_eu' && (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {tr('Twilio Edge / Region')}</label>
                  <input
                    type="text"
                    disabled={!canManageSchool}
                    value={smsConfig.region ?? 'dublin'}
                    onChange={(e) =>
                      setSmsConfig((p) => ({ ...p, region: e.target.value }))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              )}
            </div>

            {smsProvider === 'seven_io' && (
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('seven.io API-Key *')}</label>
                <input
                  type="password"
                  disabled={!canManageSchool}
                  value={smsApiKey}
                  onChange={(e) => setSmsApiKey(e.target.value)}
                  placeholder={
                    smsSummary?.credentialsMasked?.apiKey
                      ? tr('Gespeichert ({{v0}})', { v0: smsSummary.credentialsMasked.apiKey })
                      : tr('X-Api-Key von seven.io')
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            )}

            {smsProvider === 'twilio_eu' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {tr('Account SID *')}</label>
                  <input
                    type="text"
                    disabled={!canManageSchool}
                    value={smsAccountSid}
                    onChange={(e) => setSmsAccountSid(e.target.value)}
                    placeholder={
                      smsSummary?.credentialsMasked?.accountSid
                        ? tr('Gespeichert ({{v0}})', { v0: smsSummary.credentialsMasked.accountSid })
                        : tr('AC...')
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {tr('Auth Token *')}</label>
                  <input
                    type="password"
                    disabled={!canManageSchool}
                    value={smsAuthToken}
                    onChange={(e) => setSmsAuthToken(e.target.value)}
                    placeholder={
                      smsSummary?.credentialsMasked?.authToken
                        ? tr('Gespeichert ({{v0}})', { v0: smsSummary.credentialsMasked.authToken })
                        : tr('Auth Token')
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            )}

            {smsProvider === 'sipgate' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {tr('Personal Access Token ID *')}</label>
                  <input
                    type="text"
                    disabled={!canManageSchool}
                    value={smsTokenId}
                    onChange={(e) => setSmsTokenId(e.target.value)}
                    placeholder={
                      smsSummary?.credentialsMasked?.tokenId
                        ? tr('Gespeichert ({{v0}})', { v0: smsSummary.credentialsMasked.tokenId })
                        : 'token-...'
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {tr('Token Secret *')}</label>
                  <input
                    type="password"
                    disabled={!canManageSchool}
                    value={smsTokenSecret}
                    onChange={(e) => setSmsTokenSecret(e.target.value)}
                    placeholder={
                      smsSummary?.credentialsMasked?.tokenSecret
                        ? tr('Gespeichert ({{v0}})', { v0: smsSummary.credentialsMasked.tokenSecret })
                        : tr('Token Secret')
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {tr('Sipgate SMS-ID (z. B. s0)')}</label>
                  <input
                    type="text"
                    disabled={!canManageSchool}
                    value={smsConfig.phoneNumberId ?? 's0'}
                    onChange={(e) =>
                      setSmsConfig((p) => ({ ...p, phoneNumberId: e.target.value }))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Monatslimit (SMS)')}</label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  disabled={!canManageSchool}
                  value={smsMsgLimit}
                  onChange={(e) => setSmsMsgLimit(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Monatslimit (EUR)')}</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  disabled={!canManageSchool}
                  value={smsCostLimit}
                  onChange={(e) => setSmsCostLimit(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {tr('Kalk. Kosten / SMS (€)')}</label>
                <input
                  type="number"
                  min={0}
                  step="0.005"
                  disabled={!canManageSchool}
                  value={smsCostPerMsg}
                  onChange={(e) => setSmsCostPerMsg(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{tr('SMS-Status- & STOP-Webhook:')}</strong>{' '}
                  <code className="break-all font-mono text-slate-900">
                    {`${API_BASE_URL}/api/webhooks/messaging/${schoolId}/sms`}
                  </code>
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyWebhook('sms')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Copy className="h-3 w-3" />
                  <span>{tr('Kopieren')}</span>
                </button>
              </div>
            </div>

            {canManageSchool && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingChannel === 'sms'}
                    onClick={() => void handleSaveSms(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                  >
                    {savingChannel === 'sms' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span>{tr('SMS-Gateway speichern')}</span>
                  </button>
                  {smsSummary?.configured && (
                    <button
                      type="button"
                      disabled={savingChannel === 'sms'}
                      onClick={() => void handleSaveSms(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{tr('Keys löschen')}</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="tel"
                    value={smsTestPhone}
                    onChange={(e) => setSmsTestPhone(e.target.value)}
                    placeholder={tr('Test-Nr. (+49170…)')}
                    className="w-40 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={!smsSummary?.configured || testingChannel === 'sms'}
                    onClick={() => void handleTestChannel('sms')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                  >
                    {testingChannel === 'sms' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>{tr('Test-SMS senden')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Logs Panel */}
        {activePanel === 'logs' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={logChannelFilter}
                onChange={(e) => {
                  const val = e.target.value as MessagingChannel | '';
                  setLogChannelFilter(val);
                  void refreshLogsOnly(val, logStatusFilter);
                }}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">{tr('Alle Kanäle')}</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="sms">SMS</option>
                <option value="web_push">{tr('Web-Push')}</option>
                <option value="email">{tr('E-Mail')}</option>
              </select>
              <select
                value={logStatusFilter}
                onChange={(e) => {
                  const val = e.target.value as NotificationLogStatus | '';
                  setLogStatusFilter(val);
                  void refreshLogsOnly(logChannelFilter, val);
                }}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">{tr('Alle Status')}</option>
                <option value="sent">{tr('Gesendet')}</option>
                <option value="delivered">{tr('Zugestellt')}</option>
                <option value="read">{tr('Gelesen')}</option>
                <option value="failed">{tr('Fehlgeschlagen')}</option>
                <option value="skipped_budget">{tr('Monatslimit')}</option>
                <option value="skipped_opt_out">{tr('Opt-Out / STOP')}</option>
              </select>
              <button
                type="button"
                disabled={loadingLogs}
                onClick={() => void refreshLogsOnly()}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
                <span>{tr('Filter laden')}</span>
              </button>
            </div>

            {logs.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                {tr('Noch keine protokollierten Multi-Channel-Nachrichten für diesen Filter.')}</div>
            ) : (
              <div className="max-h-80 overflow-x-auto overflow-y-auto rounded-xl border border-slate-200 bg-white">
                <table className="min-w-full divide-y divide-slate-200 text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">{tr('Zeit')}</th>
                      <th className="px-3 py-2 font-semibold">{tr('Kanal / Provider')}</th>
                      <th className="px-3 py-2 font-semibold">{tr('Anlass')}</th>
                      <th className="px-3 py-2 font-semibold">{tr('Empfänger (Hash)')}</th>
                      <th className="px-3 py-2 font-semibold">{tr('Status')}</th>
                      <th className="px-3 py-2 font-semibold">{tr('Kosten')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((entry) => {
                      const st = STATUS_BADGE_MAP[entry.status] ?? {
                        label: entry.status,
                        cls: 'bg-slate-100 text-slate-700',
                      };
                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/60">
                          <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                            {new Date(entry.createdAt).toLocaleString('de-DE', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-800">
                            {entry.channel} <span className="text-slate-400">({entry.provider})</span>
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {entry.eventType} ({entry.language.toUpperCase()})
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {entry.userName ? `${entry.userName} · ` : ''}
                            <code className="text-[10px] text-slate-400">
                              {entry.recipientHash ? entry.recipientHash.slice(0, 10) : '—'}
                            </code>
                          </td>
                          <td className="px-3 py-2">
                            <span
                              title={entry.errorMessage || undefined}
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${st.cls}`}
                            >
                              {entry.status === 'read' && <CheckCircle2 className="h-3 w-3" />}
                              {st.label}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono text-slate-700">
                            {entry.estimatedCostEur.toFixed(3)} €
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </SectionCard>
  );
};
