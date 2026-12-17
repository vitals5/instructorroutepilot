import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  HardDrive,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  evaluateAdminSetupChecklist,
  getOnboardingStepsForRole,
} from '../../domain/accountOnboarding';
import {
  apiCompleteAccountOnboarding,
  apiGetAdminBackups,
  apiGetAdminLegalOverview,
  apiGetAdminSettings,
  apiGetAdminSmtpSettings,
  apiTestAdminOpenRouter,
  apiTestAdminSmtp,
  apiUpdateAdminBackupConfig,
  apiUpdateAdminSettings,
  apiUpdateAdminSmtpSettings,
  apiUpdateLegalOperatorConfig,
} from '../../services/apiClient';
import { useAuth } from '../../store/AuthContext';
import { useToast } from '../../store/ToastContext';
import type {
  AdminBackupsOverviewDto,
  AdminSettingsDto,
  AdminSmtpSettingsDto,
  AdminStatsDto,
  LegalOperatorConfigDto,
  SmtpSecureMode,
} from '../../types/api';
import { Modal } from '../common/Modal';
import { useI18n } from '../../store/I18nContext';

export type AdminOnboardingTabTarget =
  | 'ai'
  | 'prompts'
  | 'smtp'
  | 'users'
  | 'backups'
  | 'legal';

interface AdminOnboardingWizardProps {
  isOpen: boolean;
  settings: AdminSettingsDto | null;
  stats: AdminStatsDto | null;
  pendingUsersCount?: number;
  onClose: () => void;
  onJumpToTab: (tab: AdminOnboardingTabTarget) => void;
  onRefreshAll: () => Promise<void>;
}

const DEFAULT_OPERATOR: LegalOperatorConfigDto = {
  name: '',
  company: '',
  street: '',
  postalCode: '',
  city: '',
  country: 'Deutschland',
  email: '',
  phone: '',
  vatId: '',
  responsiblePerson: '',
  supervisoryAuthority: '',
  updatedAt: null,
};

export const AdminOnboardingWizard: React.FC<AdminOnboardingWizardProps> = ({
  isOpen,
  settings,
  stats,
  pendingUsersCount = 0,
  onClose,
  onJumpToTab,
  onRefreshAll,
}) => {
  const { tr } = useI18n();
  const { user, markOnboardingCompleted } = useAuth();
  const { pushToast } = useToast();
  const steps = useMemo(() => getOnboardingStepsForRole(user?.role ?? 'admin'), [user?.role]);

  const [step, setStep] = useState(1);
  const [savingStep, setSavingStep] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(false);

  // Step 1: OpenRouter AI
  const [localSettings, setLocalSettings] = useState<AdminSettingsDto | null>(settings);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [modelDraft, setModelDraft] = useState('openai/gpt-4o-mini');
  const [tempDraft, setTempDraft] = useState(0.2);
  const [timeoutDraft, setTimeoutDraft] = useState(300);
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestFeedback, setAiTestFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Step 2: SMTP
  const [smtpInfo, setSmtpInfo] = useState<AdminSmtpSettingsDto | null>(null);
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpSecure, setSmtpSecure] = useState<SmtpSecureMode>('starttls');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [smtpFromName, setSmtpFromName] = useState('Fahrschulen RoutePilot');
  const [smtpFromEmail, setSmtpFromEmail] = useState('');
  const [testingSmtp, setTestingSmtp] = useState(false);

  // Step 3: Legal Operator
  const [operatorDraft, setOperatorDraft] = useState<LegalOperatorConfigDto>(DEFAULT_OPERATOR);

  // Step 4: Backups
  const [backupsOverview, setBackupsOverview] = useState<AdminBackupsOverviewDto | null>(null);
  const [backupEnabled, setBackupEnabled] = useState(true);
  const [backupIntervalHours, setBackupIntervalHours] = useState(24);
  const [backupRetentionCount, setBackupRetentionCount] = useState(14);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setAiTestFeedback(null);
    setLoadingInitial(true);

    const hydrateSettings = (s: AdminSettingsDto) => {
      setLocalSettings(s);
      setModelDraft(s.openrouterModel || 'openai/gpt-4o-mini');
      setTempDraft(s.openrouterTemperature ?? 0.2);
      setTimeoutDraft(s.openrouterTimeoutSeconds ?? 300);
      setApiKeyDraft('');
    };
    if (settings) {
      hydrateSettings(settings);
    }

    void Promise.all([
      settings ? Promise.resolve(settings) : apiGetAdminSettings().catch(() => null),
      apiGetAdminSmtpSettings().catch(() => null),
      apiGetAdminLegalOverview().catch(() => null),
      apiGetAdminBackups().catch(() => null),
    ])
      .then(([sRes, smtpRes, legalRes, backupsRes]) => {
        if (sRes) hydrateSettings(sRes);
        if (smtpRes) {
          setSmtpInfo(smtpRes);
          setSmtpHost(smtpRes.host || '');
          setSmtpPort(smtpRes.port || 587);
          setSmtpSecure(smtpRes.secure || 'starttls');
          setSmtpUser(smtpRes.user || '');
          setSmtpFromName(smtpRes.fromName || 'Fahrschulen RoutePilot');
          setSmtpFromEmail(smtpRes.fromEmail || '');
          setSmtpPassword('');
        }
        if (legalRes?.operator) {
          setOperatorDraft(legalRes.operator);
        }
        if (backupsRes) {
          setBackupsOverview(backupsRes);
          setBackupEnabled(backupsRes.config.enabled);
          setBackupIntervalHours(backupsRes.config.intervalHours || 24);
          setBackupRetentionCount(backupsRes.config.retentionCount || 14);
        }
      })
      .finally(() => setLoadingInitial(false));
  }, [isOpen, settings]);

  const checklist = evaluateAdminSetupChecklist({
    hasOpenRouterKey: Boolean(localSettings?.hasApiKey || apiKeyDraft.trim()),
    openrouterModel: modelDraft,
    smtpConfigured: Boolean(smtpInfo?.configured || smtpHost.trim()),
    operatorName: operatorDraft.name,
    operatorEmail: operatorDraft.email,
    backupEnabled,
  });

  const currentStepDef = steps[step - 1] ?? steps[0];

  const persistCurrentStep = async (): Promise<boolean> => {
    setSavingStep(true);
    try {
      if (step === 1) {
        const updated = await apiUpdateAdminSettings({
          ...(apiKeyDraft.trim() ? { openrouterApiKey: apiKeyDraft.trim() } : {}),
          openrouterModel: modelDraft.trim() || undefined,
          openrouterTemperature: tempDraft,
          openrouterTimeoutSeconds: timeoutDraft,
        });
        setLocalSettings(updated);
        setApiKeyDraft('');
      } else if (step === 2) {
        if (smtpHost.trim() || smtpFromEmail.trim()) {
          const updatedSmtp = await apiUpdateAdminSmtpSettings({
            host: smtpHost.trim(),
            port: smtpPort,
            secure: smtpSecure,
            user: smtpUser.trim(),
            ...(smtpPassword.trim() ? { password: smtpPassword } : {}),
            fromName: smtpFromName.trim(),
            fromEmail: smtpFromEmail.trim(),
          });
          setSmtpInfo(updatedSmtp);
          setSmtpPassword('');
        }
      } else if (step === 3) {
        if (operatorDraft.name.trim() || operatorDraft.email.trim()) {
          const legalRes = await apiUpdateLegalOperatorConfig(operatorDraft);
          if (legalRes.operator) setOperatorDraft(legalRes.operator);
        }
      } else if (step === 4) {
        await apiUpdateAdminBackupConfig({
          enabled: backupEnabled,
          intervalHours: Math.max(1, Math.min(168, backupIntervalHours)),
          retentionCount: Math.max(1, Math.min(365, backupRetentionCount)),
        });
      }
      return true;
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Einstellungen konnten nicht gespeichert werden.',
      );
      return false;
    } finally {
      setSavingStep(false);
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setAiTestFeedback(null);
    try {
      const res = await apiTestAdminOpenRouter({
        ...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}),
        model: modelDraft.trim() || undefined,
        temperature: tempDraft,
      });
      setAiTestFeedback({ ok: res.ok, msg: res.message });
    } catch (err) {
      setAiTestFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Verbindungstest fehlgeschlagen.',
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleTestSmtp = async () => {
    setTestingSmtp(true);
    try {
      const res = await apiTestAdminSmtp({
        host: smtpHost.trim() || undefined,
        port: smtpPort,
        secure: smtpSecure,
        user: smtpUser.trim() || undefined,
        ...(smtpPassword.trim() ? { password: smtpPassword } : {}),
        fromName: smtpFromName.trim() || undefined,
        fromEmail: smtpFromEmail.trim() || undefined,
        toEmail: user?.email,
      });
      pushToast(res.ok ? 'success' : 'error', res.message || 'SMTP-Test ausgeführt.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'SMTP-Testmail fehlgeschlagen.',
      );
    } finally {
      setTestingSmtp(false);
    }
  };

  const handleSaveAndNext = async () => {
    const ok = await persistCurrentStep();
    if (!ok) return;
    setStep((prev) => Math.min(steps.length, prev + 1));
  };

  const handleFinish = async () => {
    const ok = await persistCurrentStep();
    if (!ok) return;
    setCompleting(true);
    try {
      const res = await apiCompleteAccountOnboarding();
      markOnboardingCompleted(res.onboardingCompletedAt);
      await onRefreshAll();
      pushToast('success', 'Admin-Start-Einrichtung abgeschlossen.');
      onClose();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Abschluss konnte nicht gespeichert werden.',
      );
    } finally {
      setCompleting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={tr('Admin-Start-Einrichtung')}
      subtitle={tr('Schritt {{v0}} von {{v1}}: {{v2}}', { v0: step, v1: steps.length, v2: tr(currentStepDef.title) })}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {steps.map((s) => {
            const active = s.step === step;
            const done = s.step < step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.step)}
                className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[#072f53] bg-[#072f53] text-white'
                    : done
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <span>{s.step}.</span>
                )}
                <span>{tr(s.shortTitle)}</span>
              </button>
            );
          })}
          {loadingInitial && <Loader2 className="ml-auto h-4 w-4 animate-spin text-slate-400" />}
        </div>

        <p className="rounded-xl border border-slate-200 bg-slate-50/75 px-3 py-2 text-xs text-slate-600">
          <Sparkles className="mr-1 inline h-3.5 w-3.5 text-teal-700" />
          {tr(currentStepDef.description)}
        </p>

        {/* Step 1: OpenRouter AI */}
        {step === 1 && (
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Bot className="h-4 w-4 text-indigo-700" />
                <span>{tr('OpenRouter API & KI-Modell')}</span>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                  localSettings?.hasApiKey
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-800'
                }`}
              >
                {localSettings?.hasApiKey
                  ? tr('Key hinterlegt ({{v0}})', { v0: localSettings.apiKeyMasked })
                  : tr('Kein Key hinterlegt')}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('OpenRouter API-Key')}{' '}{localSettings?.hasApiKey ? tr('(leer lassen = behalten)') : ''}
                </label>
                <input
                  type="password"
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder="sk-or-v1-..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('KI-Modell-ID')}</label>
                <input
                  type="text"
                  value={modelDraft}
                  onChange={(e) => setModelDraft(e.target.value)}
                  placeholder={tr('z. B. openai/gpt-4o-mini')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Temperatur (0.0 – 2.0)')}</label>
                <input
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={tempDraft}
                  onChange={(e) => setTempDraft(Math.max(0, Math.min(2, Number(e.target.value) || 0)))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Timeout (Sekunden)')}</label>
                <input
                  type="number"
                  min={30}
                  max={900}
                  value={timeoutDraft}
                  onChange={(e) => setTimeoutDraft(Math.max(30, Number(e.target.value) || 300))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={testingAi}
                onClick={() => void handleTestAi()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
              >
                {testingAi && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{tr('OpenRouter-Verbindung testen')}</span>
              </button>
              {aiTestFeedback && (
                <span
                  className={`text-xs font-medium ${
                    aiTestFeedback.ok ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {aiTestFeedback.msg}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Step 2: SMTP */}
        {step === 2 && (
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Mail className="h-4 w-4 text-teal-700" />
                <span>{tr('SMTP-Postausgangsserver')}</span>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                  smtpInfo?.configured
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-amber-50 text-amber-800'
                }`}
              >
                {smtpInfo?.configured ? tr('Aktiv ({{v0}})', { v0: smtpInfo.source }) : tr('Noch nicht konfiguriert')}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('SMTP-Host')}</label>
                <input
                  type="text"
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="smtp.example.de"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Port & Verschlüsselung')}</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(Number(e.target.value) || 587)}
                    className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <select
                    value={smtpSecure}
                    onChange={(e) => setSmtpSecure(e.target.value as SmtpSecureMode)}
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="starttls">{tr('STARTTLS')}</option>
                    <option value="tls">{tr('TLS (465)')}</option>
                    <option value="none">{tr('Ohne')}</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Benutzername')}</label>
                <input
                  type="text"
                  value={smtpUser}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Passwort')}{' '}{smtpInfo?.hasPassword ? tr('(leer = unverändert)') : ''}
                </label>
                <input
                  type="password"
                  value={smtpPassword}
                  onChange={(e) => setSmtpPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Absender-Name')}</label>
                <input
                  type="text"
                  value={smtpFromName}
                  onChange={(e) => setSmtpFromName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Absender-E-Mail')}</label>
                <input
                  type="email"
                  value={smtpFromEmail}
                  onChange={(e) => setSmtpFromEmail(e.target.value)}
                  placeholder="noreply@fahrschule.de"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={testingSmtp}
                onClick={() => void handleTestSmtp()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
              >
                {testingSmtp ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>{tr('Test-E-Mail an')}{' '}{user?.email || 'Admin'} senden</span>
              </button>
              <button
                type="button"
                onClick={() => onJumpToTab('smtp')}
                className="text-[11px] font-semibold text-teal-700 hover:underline"
              >
                {tr('Erweiterte SMTP-Einstellungen →')}</button>
            </div>
          </div>
        )}

        {/* Step 3: Legal / § 5 DDG */}
        {step === 3 && (
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <ShieldCheck className="h-4 w-4 text-teal-700" />
                <span>{tr('Betreiberangaben für Impressum, Datenschutz & AVV')}</span>
              </span>
              <button
                type="button"
                onClick={() => onJumpToTab('legal')}
                className="text-[11px] font-semibold text-teal-700 hover:underline"
              >
                {tr('Rechtstexte bearbeiten →')}</button>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Name / Inhaber *')}</label>
                <input
                  type="text"
                  value={operatorDraft.name}
                  onChange={(e) => setOperatorDraft((p) => ({ ...p, name: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Firma / Fahrschul-Verbund')}</label>
                <input
                  type="text"
                  value={operatorDraft.company}
                  onChange={(e) => setOperatorDraft((p) => ({ ...p, company: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Straße & Hausnummer')}</label>
                <input
                  type="text"
                  value={operatorDraft.street}
                  onChange={(e) => setOperatorDraft((p) => ({ ...p, street: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="grid grid-cols-[100px_1fr] gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">{tr('PLZ')}</label>
                  <input
                    type="text"
                    value={operatorDraft.postalCode}
                    onChange={(e) =>
                      setOperatorDraft((p) => ({ ...p, postalCode: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">{tr('Ort')}</label>
                  <input
                    type="text"
                    value={operatorDraft.city}
                    onChange={(e) => setOperatorDraft((p) => ({ ...p, city: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Kontakt-E-Mail (§ 5 DDG) *')}</label>
                <input
                  type="email"
                  value={operatorDraft.email}
                  onChange={(e) => setOperatorDraft((p) => ({ ...p, email: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                  {tr('Telefon')}</label>
                <input
                  type="text"
                  value={operatorDraft.phone}
                  onChange={(e) => setOperatorDraft((p) => ({ ...p, phone: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 4: Backups, Approvals & Summary */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <HardDrive className="h-4 w-4 text-teal-700" />
                  <span>{tr('Automatische PostgreSQL-Datensicherung')}</span>
                </span>
                {backupsOverview && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-700">
                    {backupsOverview.backups.length} {tr('Sicherung(en) vorhanden')}</span>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={backupEnabled}
                  onChange={(e) => setBackupEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>{tr('Geplante automatische Backups aktivieren')}</span>
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    {tr('Intervall (Stunden)')}</label>
                  <input
                    type="number"
                    min={1}
                    max={168}
                    value={backupIntervalHours}
                    onChange={(e) =>
                      setBackupIntervalHours(Math.max(1, Number(e.target.value) || 24))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    {tr('Aufbewahrung (Anzahl Backups)')}</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={backupRetentionCount}
                    onChange={(e) =>
                      setBackupRetentionCount(Math.max(1, Number(e.target.value) || 14))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/75 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800">
                <span>
                  {tr('System-Bereitschaft (')}{checklist.completedCount} / {checklist.totalCount})
                </span>
                {pendingUsersCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onJumpToTab('users')}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-200"
                  >
                    <Users className="h-3 w-3" />
                    <span>{pendingUsersCount} {tr('ausstehende Freigabe(n)')}</span>
                  </button>
                )}
              </div>
              {checklist.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-2 rounded-lg border border-slate-100 bg-white px-3 py-1.5 text-xs text-slate-700"
                >
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${
                      item.done ? 'text-emerald-600' : 'text-slate-300'
                    }`}
                  />
                  <span>{tr(item.label)}</span>
                </div>
              ))}
              {stats && (
                <p className="text-[11px] text-slate-500">
                  {tr('Aktuell im System:')}{' '}{stats.totalSchools ?? 0} {tr('Fahrschulen ·')}{' '}{stats.totalInstructors} {tr('Fahrlehrer ·')}{' '}{stats.totalStudents} {tr('Fahrschüler.')}</p>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                disabled={savingStep || completing}
                onClick={() => setStep((prev) => Math.max(1, prev - 1))}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {tr('Zurück')}</button>
            )}
            <button
              type="button"
              disabled={savingStep || completing}
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-50"
            >
              {tr('Später weiterführen')}</button>
          </div>

          {step < steps.length ? (
            <button
              type="button"
              disabled={savingStep}
              onClick={() => void handleSaveAndNext()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#072f53] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
            >
              {savingStep && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{tr('Speichern & Weiter')}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={savingStep || completing}
              onClick={() => void handleFinish()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50"
            >
              {(savingStep || completing) && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{tr('Admin-Einrichtung abschließen')}</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
