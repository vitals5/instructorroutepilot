import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  HardDrive,
  HelpCircle,
  KeyRound,
  LogOut,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import { APP_VERSION_INFO } from '../../domain/version';
import {
  apiAdminCreateUser,
  apiAdminDeleteUser,
  apiAdminPatchUser,
  apiGetAdminOpenRouterModels,
  apiGetAdminSettings,
  apiGetAdminStats,
  apiGetAdminUsers,
  apiTestAdminOpenRouter,
  apiUpdateAdminSettings,
} from '../../services/apiClient';
import { useAuth } from '../../store/AuthContext';
import { HelpProvider, useHelp } from '../../store/HelpContext';
import { useToast } from '../../store/ToastContext';
import type {
  AdminSettingsDto,
  AdminStatsDto,
  AdminUserRow,
  OpenRouterModelInfo,
  OpenRouterReasoningEffort,
  UserRole,
} from '../../types/api';

const REASONING_EFFORT_OPTIONS: Array<{
  value: OpenRouterReasoningEffort;
  label: string;
}> = [
  { value: 'default', label: 'Modell-Standard (Parameter nicht senden)' },
  { value: 'none', label: 'Aus (none – kein Reasoning)' },
  { value: 'minimal', label: 'Minimal (minimal)' },
  { value: 'low', label: 'Niedrig (low)' },
  { value: 'medium', label: 'Mittel (medium)' },
  { value: 'high', label: 'Hoch (high)' },
  { value: 'xhigh', label: 'Sehr hoch (xhigh)' },
];

const TEMPERATURE_PRESETS = [0.0, 0.2, 0.5, 0.8] as const;

function clampTemperature(value: number): number {
  if (!Number.isFinite(value)) return 0.2;
  return Math.round(Math.min(2, Math.max(0, value)) * 100) / 100;
}
import { ChangePasswordCard } from '../common/ChangePasswordCard';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { Modal } from '../common/Modal';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { HelpManualView } from '../help/HelpManualView';
import { HelpQuickDrawer } from '../help/HelpQuickDrawer';
import { LegalFooter } from '../legal/LegalFooter';
import { AdminBackupTab } from './AdminBackupTab';
import { AdminLegalTab } from './AdminLegalTab';
import { AdminSmtpTab } from './AdminSmtpTab';

type AdminPortalTab = 'ai' | 'smtp' | 'users' | 'backups' | 'stats' | 'legal' | 'help';

export const AdminPortal: React.FC = () => {
  const [tab, setTab] = useState<AdminPortalTab>('ai');

  return (
    <HelpProvider
      currentRole="admin"
      onNavigate={(deepLink) => {
        if (deepLink.role === 'admin') {
          setTab(deepLink.tab);
        }
      }}
      onOpenFullManual={() => setTab('help')}
    >
      <AdminPortalInner tab={tab} setTab={setTab} />
      <HelpQuickDrawer />
    </HelpProvider>
  );
};

interface AdminPortalInnerProps {
  tab: AdminPortalTab;
  setTab: (tab: AdminPortalTab) => void;
}

const AdminPortalInner: React.FC<AdminPortalInnerProps> = ({ tab, setTab }) => {
  const { user, logout } = useAuth();
  const { openQuickHelp } = useHelp();
  const { pushToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<AdminSettingsDto | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [stats, setStats] = useState<AdminStatsDto | null>(null);

  // OpenRouter form
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [modelDraft, setModelDraft] = useState('');
  const [temperatureDraft, setTemperatureDraft] = useState<number>(0.2);
  const [temperatureText, setTemperatureText] = useState<string>('0.20');
  const [reasoningEffortDraft, setReasoningEffortDraft] =
    useState<OpenRouterReasoningEffort>('default');
  const [models, setModels] = useState<OpenRouterModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const applyTemperatureValue = (nextValue: number) => {
    const clamped = clampTemperature(nextValue);
    setTemperatureDraft(clamped);
    setTemperatureText(clamped.toFixed(2));
  };

  // User filter & modals
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<'instructor' | 'admin'>('instructor');
  const [creatingUser, setCreatingUser] = useState(false);

  const [resetTarget, setResetTarget] = useState<AdminUserRow | null>(null);
  const [resetPasswordDraft, setResetPasswordDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AdminUserRow | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, uRes, stRes] = await Promise.all([
        apiGetAdminSettings(),
        apiGetAdminUsers(),
        apiGetAdminStats(),
      ]);
      setSettings(sRes);
      setModelDraft(sRes.openrouterModel);
      applyTemperatureValue(sRes.openrouterTemperature ?? 0.2);
      setReasoningEffortDraft(sRes.openrouterReasoningEffort ?? 'default');
      setUsers(uRes.users);
      setStats(stRes);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Admin-Daten konnten nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleLoadModels = async () => {
    setLoadingModels(true);
    try {
      const res = await apiGetAdminOpenRouterModels();
      setModels(res.models);
      pushToast('success', `${res.models.length} OpenRouter-Modelle geladen.`);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Modelle konnten nicht abgerufen werden.',
      );
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSaveAiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAi(true);
    setTestResult(null);
    try {
      const updated = await apiUpdateAdminSettings({
        openrouterModel: modelDraft.trim(),
        openrouterApiKey: apiKeyDraft.trim() || undefined,
        openrouterTemperature: clampTemperature(temperatureDraft),
        openrouterReasoningEffort: reasoningEffortDraft,
      });
      setSettings(updated);
      applyTemperatureValue(updated.openrouterTemperature);
      setReasoningEffortDraft(updated.openrouterReasoningEffort);
      setApiKeyDraft('');
      pushToast('success', 'OpenRouter-Konfiguration gespeichert.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Speichern fehlgeschlagen.',
      );
    } finally {
      setSavingAi(false);
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setTestResult(null);
    try {
      const res = await apiTestAdminOpenRouter({
        apiKey: apiKeyDraft.trim() || undefined,
        model: modelDraft.trim() || undefined,
        temperature: clampTemperature(temperatureDraft),
        reasoningEffort: reasoningEffortDraft,
      });
      setTestResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Verbindungstest fehlgeschlagen.',
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUser(true);
    try {
      await apiAdminCreateUser({
        email: newUserEmail.trim(),
        fullName: newUserName.trim(),
        password: newUserPassword,
        role: newUserRole,
      });
      setCreateModalOpen(false);
      setNewUserEmail('');
      setNewUserName('');
      setNewUserPassword('');
      pushToast('success', 'Benutzer erfolgreich angelegt.');
      await loadAll();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Benutzer konnte nicht angelegt werden.',
      );
    } finally {
      setCreatingUser(false);
    }
  };

  const handleToggleActive = async (target: AdminUserRow) => {
    try {
      await apiAdminPatchUser(target.id, { isActive: !target.isActive });
      pushToast(
        'success',
        `${target.fullName} wurde ${target.isActive ? 'deaktiviert' : 'aktiviert'}.`,
      );
      await loadAll();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Statusänderung fehlgeschlagen.',
      );
    }
  };

  const handleApproveUser = async (target: AdminUserRow) => {
    try {
      await apiAdminPatchUser(target.id, { adminApproved: true });
      pushToast('success', `${target.fullName} wurde für den Betrieb freigegeben.`);
      await loadAll();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Freigabe fehlgeschlagen.',
      );
    }
  };

  const handleVerifyUserEmail = async (target: AdminUserRow) => {
    try {
      await apiAdminPatchUser(target.id, { emailVerified: true });
      pushToast('success', `E-Mail für ${target.fullName} manuell bestätigt.`);
      await loadAll();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Bestätigung fehlgeschlagen.',
      );
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await apiAdminPatchUser(resetTarget.id, { password: resetPasswordDraft });
      pushToast('success', `Neues Passwort für ${resetTarget.fullName} gesetzt.`);
      setResetTarget(null);
      setResetPasswordDraft('');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Passwort konnte nicht gesetzt werden.',
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiAdminDeleteUser(deleteTarget.id);
      pushToast('success', `${deleteTarget.fullName} wurde gelöscht.`);
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Löschen fehlgeschlagen.',
      );
    }
  };

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return models.slice(0, 60);
    return models
      .filter((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
      .slice(0, 60);
  }, [models, modelSearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        (u.email ?? '').toLowerCase().includes(q) ||
        (u.instructorName ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, roleFilter]);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="no-print border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                InstructorRoutePilot · Admin-Zentrale
              </h1>
              <p className="text-xs text-slate-500">
                Angemeldet als {user?.email} ·{' '}
                <span className="font-mono">{APP_VERSION_INFO.label}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openQuickHelp()}
              title="Handbuch & Schnellsuche öffnen (Strg+K)"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <HelpCircle className="h-3.5 w-3.5 text-teal-700" />
              <span>Handbuch</span>
              <kbd className="hidden rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-[10px] font-medium text-slate-500 sm:inline">
                Strg+K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Aktualisieren</span>
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Abmelden</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        <div className="no-print flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('ai')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === 'ai'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Bot className="h-4 w-4" />
            <span>OpenRouter API &amp; Modell</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('smtp')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === 'smtp'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Mail className="h-4 w-4" />
            <span>E-Mail / SMTP</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === 'users'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Users className="h-4 w-4" />
            <span>Fahrlehrer &amp; Schüler ({users.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('backups')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === 'backups'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <HardDrive className="h-4 w-4" />
            <span>Backup &amp; Restore</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('stats')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === 'stats'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Activity className="h-4 w-4" />
            <span>Metriken &amp; Passwort</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('legal')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === 'legal'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Recht &amp; DSGVO</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('help')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
              tab === 'help'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            <span>Hilfe &amp; Handbuch</span>
          </button>
        </div>

        {tab === 'ai' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <Cpu className="h-5 w-5 text-teal-700" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Zentrale OpenRouter-Konfiguration
                  </h2>
                  <p className="text-xs text-slate-500">
                    Der API-Key wird verschlüsselt in PostgreSQL auf dem EU-Server gespeichert
                    und niemals an Browser-Clients übertragen.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ContextHelpLink
                  category="admin-portal"
                  entryId="admin-openrouter-config"
                />
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    settings?.hasApiKey
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {settings?.hasApiKey
                    ? `Key hinterlegt (${settings.apiKeyMasked})`
                    : 'Kein API-Key gesetzt'}
                </span>
              </div>
            </div>

            <form onSubmit={(e) => void handleSaveAiSettings(e)} className="mt-5 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  OpenRouter API-Key ersetzen (leer lassen, um aktuellen Key zu behalten)
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKeyDraft}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                    placeholder={
                      settings?.hasApiKey
                        ? `Aktuell: ${settings.apiKeyMasked}`
                        : 'sk-or-v1-...'
                    }
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 pr-10 font-mono text-sm focus:border-teal-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((p) => !p)}
                    className="absolute inset-y-0 right-2 flex items-center text-slate-400 hover:text-slate-700"
                    aria-label="Key anzeigen"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Standard-Modell (OpenRouter Model-ID)
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleLoadModels()}
                    disabled={loadingModels}
                    className="text-xs font-semibold text-teal-700 hover:underline disabled:opacity-50"
                  >
                    {loadingModels
                      ? 'Lade Modellliste…'
                      : 'Live-Modelle von OpenRouter laden'}
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={modelDraft}
                  onChange={(e) => setModelDraft(e.target.value)}
                  placeholder="~deepseek/deepseek-flash-latest"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm focus:border-teal-600 focus:outline-none"
                />

                {models.length > 0 && (
                  <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="relative mb-2">
                      <Search className="absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={modelSearch}
                        onChange={(e) => setModelSearch(e.target.value)}
                        placeholder="Modell suchen (z. B. deepseek, gemini, claude, gpt)…"
                        className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs focus:border-teal-600 focus:outline-none"
                      />
                    </div>
                    <select
                      size={5}
                      value={modelDraft}
                      onChange={(e) => setModelDraft(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white p-1.5 font-mono text-xs"
                    >
                      {filteredModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id}
                          {m.promptPricePerMillion ? ` (${m.promptPricePerMillion})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="openrouter-temperature-input"
                      className="text-xs font-semibold text-slate-700"
                    >
                      KI-Temperatur (0,00 – 2,00)
                    </label>
                    <span className="rounded-md bg-teal-50 px-2 py-0.5 font-mono text-xs font-semibold text-teal-800">
                      {temperatureDraft.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <input
                      id="openrouter-temperature-range"
                      type="range"
                      min={0}
                      max={2}
                      step={0.05}
                      value={temperatureDraft}
                      onChange={(e) => applyTemperatureValue(Number(e.target.value))}
                      aria-label="KI-Temperatur Regler"
                      className="h-2 w-full cursor-pointer accent-teal-700"
                    />
                    <input
                      id="openrouter-temperature-input"
                      type="number"
                      min={0}
                      max={2}
                      step={0.05}
                      value={temperatureText}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setTemperatureText(raw);
                        if (raw.trim() !== '') {
                          const parsed = Number(raw);
                          if (Number.isFinite(parsed)) {
                            setTemperatureDraft(clampTemperature(parsed));
                          }
                        }
                      }}
                      onBlur={() => setTemperatureText(temperatureDraft.toFixed(2))}
                      aria-label="KI-Temperatur Wert"
                      className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {TEMPERATURE_PRESETS.map((preset) => {
                      const active = Math.abs(temperatureDraft - preset) < 0.001;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => applyTemperatureValue(preset)}
                          className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium transition ${
                            active
                              ? 'border-teal-600 bg-teal-600 text-white'
                              : 'border-slate-300 bg-white text-slate-600 hover:border-teal-500 hover:text-teal-700'
                          }`}
                        >
                          {preset.toFixed(1)}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    Niedrige Werte (0,0–0,3) liefern reproduzierbare, regelstrenge Fahrtenpläne; höhere Werte variieren stärker.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="openrouter-reasoning-select"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Reasoning / Denk-Tiefe (OpenRouter)
                  </label>
                  <select
                    id="openrouter-reasoning-select"
                    value={reasoningEffortDraft}
                    onChange={(e) =>
                      setReasoningEffortDraft(e.target.value as OpenRouterReasoningEffort)
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
                  >
                    {REASONING_EFFORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-2 text-[11px] text-slate-500">
                    Bei „Modell-Standard“ wird kein Reasoning-Parameter gesendet. Bei Modellen mit Reasoning erhöht sich ggf. die Antwortzeit (Server-Timeout bis 120 s).
                  </p>
                </div>
              </div>

              {testResult && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                    testResult.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-800'
                  }`}
                >
                  {testResult.message}
                </div>
              )}

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={savingAi}
                  className="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {savingAi ? 'Speichere…' : 'Einstellungen speichern'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTestAi()}
                  disabled={testingAi}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {testingAi ? 'Teste Verbindung…' : 'Verbindung zu OpenRouter testen'}
                </button>
              </div>
            </form>
          </section>
        )}

        {tab === 'users' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Benutzerverwaltung (Fahrlehrer &amp; Fahrschüler)
                </h2>
                <p className="text-xs text-slate-500">
                  Fahrlehrer anlegen, aktivieren/deaktivieren, Passwörter zurücksetzen oder
                  Konten vollständig löschen.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ContextHelpLink
                  category="admin-portal"
                  entryId="admin-user-management"
                />
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Plus className="h-4 w-4" />
                  <span>Neuen Fahrlehrer / Admin anlegen</span>
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2.5">
              <div className="relative min-w-[220px] flex-1">
                <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Name, E-Mail oder Fahrlehrer suchen…"
                  className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="all">Alle Rollen ({users.length})</option>
                <option value="instructor">Fahrlehrer</option>
                <option value="student">Fahrschüler</option>
                <option value="admin">Admins</option>
              </select>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 pr-3 font-semibold">Name</th>
                    <th className="py-2.5 pr-3 font-semibold">E-Mail</th>
                    <th className="py-2.5 pr-3 font-semibold">Rolle</th>
                    <th className="py-2.5 pr-3 font-semibold">Details</th>
                    <th className="py-2.5 pr-3 font-semibold">Status</th>
                    <th className="py-2.5 text-right font-semibold">Aktionen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === user?.id;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/60">
                        <td className="py-3 pr-3 font-semibold text-slate-900">
                          {u.fullName}
                          {isSelf && (
                            <span className="ml-1.5 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-700">
                              Sie
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-3 font-mono text-slate-600">
                          {u.email || '— (kein Portal-Login)'}
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              u.role === 'admin'
                                ? 'bg-slate-900 text-white'
                                : u.role === 'instructor'
                                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                                  : 'bg-blue-50 text-blue-800 border border-blue-200'
                            }`}
                          >
                            {u.role === 'admin'
                              ? 'Admin'
                              : u.role === 'instructor'
                                ? 'Fahrlehrer'
                                : 'Fahrschüler'}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-slate-600">
                          {u.role === 'instructor' &&
                            `${u.studentsCount} Schüler · ${u.ridesCount} Fahrten`}
                          {u.role === 'student' &&
                            `Klasse ${u.licenseClass} · Fahrlehrer: ${
                              u.instructorName ?? '—'
                            } · ${u.ridesCount} Fahrten`}
                          {u.role === 'admin' && 'Vollzugriff'}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex flex-wrap gap-1">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                u.isActive
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {u.isActive ? 'Aktiv' : 'Deaktiviert'}
                            </span>
                            {u.role === 'instructor' && u.emailVerified === false && (
                              <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                E-Mail offen
                              </span>
                            )}
                            {u.role === 'instructor' && u.adminApproved === false && (
                              <span className="inline-flex items-center rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-800">
                                Freigabe offen
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            {u.role === 'instructor' && u.emailVerified === false && (
                              <button
                                type="button"
                                title="E-Mail manuell bestätigen"
                                onClick={() => void handleVerifyUserEmail(u)}
                                className="rounded-lg border border-amber-200 bg-amber-50 p-1.5 text-amber-800 hover:bg-amber-100"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {u.role === 'instructor' && u.adminApproved === false && (
                              <button
                                type="button"
                                title="Fahrlehrer freigeben"
                                onClick={() => void handleApproveUser(u)}
                                className="rounded-lg border border-teal-200 bg-teal-50 p-1.5 text-teal-800 hover:bg-teal-100"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {u.hasLogin && (
                              <button
                                type="button"
                                title="Passwort zurücksetzen"
                                onClick={() => {
                                  setResetTarget(u);
                                  setResetPasswordDraft('');
                                }}
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {!isSelf && (
                              <>
                                <button
                                  type="button"
                                  title={u.isActive ? 'Deaktivieren' : 'Aktivieren'}
                                  onClick={() => void handleToggleActive(u)}
                                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                                >
                                  {u.isActive ? (
                                    <UserX className="h-3.5 w-3.5" />
                                  ) : (
                                    <UserCheck className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  title="Benutzer löschen"
                                  onClick={() => setDeleteTarget(u)}
                                  className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === 'smtp' && <AdminSmtpTab onDataChanged={loadAll} />}

        {tab === 'backups' && <AdminBackupTab onDataRestored={loadAll} />}

        {tab === 'stats' && (
          <div className="space-y-6">
            {stats && (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Fahrlehrer</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">
                    {stats.totalInstructors}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Fahrschüler</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">
                    {stats.totalStudents}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Geplante Fahrten</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">
                    {stats.totalLessons}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">
                    KI-Läufe (Erfolg / Fallback)
                  </div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">
                    {stats.totalAiRuns}{' '}
                    <span className="text-xs font-normal text-slate-500">
                      ({stats.aiSuccessRuns} / {stats.aiFallbackRuns})
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Tokens: {stats.totalPromptTokens.toLocaleString('de-DE')} In ·{' '}
                    {stats.totalCompletionTokens.toLocaleString('de-DE')} Out
                  </div>
                </div>
              </div>
            )}

            <ChangePasswordCard />
          </div>
        )}

        {tab === 'legal' && <AdminLegalTab />}

        {tab === 'help' && <HelpManualView />}
      </main>

      <LegalFooter />

      <Modal
        isOpen={createModalOpen}
        title="Neuen Fahrlehrer oder Admin anlegen"
        onClose={() => setCreateModalOpen(false)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleCreateUser(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Rolle</label>
            <select
              value={newUserRole}
              onChange={(e) => setNewUserRole(e.target.value as 'instructor' | 'admin')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="instructor">Fahrlehrer (inkl. Starter-Fuhrpark)</option>
              <option value="admin">System-Administrator</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">E-Mail</label>
            <input
              type="email"
              required
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Start-Passwort (min. 10 Zeichen)
            </label>
            <input
              type="password"
              required
              minLength={10}
              value={newUserPassword}
              onChange={(e) => setNewUserPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={creatingUser}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{creatingUser ? 'Lege an…' : 'Benutzer anlegen'}</span>
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(resetTarget)}
        title="Passwort zurücksetzen"
        subtitle={resetTarget?.fullName}
        onClose={() => setResetTarget(null)}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={(e) => void handleResetPassword(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Neues Passwort (min. 10 Zeichen)
            </label>
            <input
              type="password"
              required
              minLength={10}
              value={resetPasswordDraft}
              onChange={(e) => setResetPasswordDraft(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white"
            >
              Speichern
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Benutzer endgültig löschen?"
        message={
          deleteTarget?.role === 'instructor'
            ? `Möchten Sie den Fahrlehrer „${deleteTarget.fullName}“ inklusive aller Filialen, Fahrzeuge, Fahrschüler (${deleteTarget.studentsCount}) und Fahrten (${deleteTarget.ridesCount}) unwiderruflich löschen?`
            : `Möchten Sie „${deleteTarget?.fullName ?? ''}“ inklusive aller zugehörigen Termine unwiderruflich löschen?`
        }
        confirmLabel="Endgültig löschen"
        destructive
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
