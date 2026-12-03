import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Bot,
  Bug,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  HardDrive,
  HelpCircle,
  KeyRound,
  LogOut,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import {
  getRoleBadgeClass,
  getRoleLabelDe,
  isPlatformAdminRole,
  isSchoolStaffRole,
} from '../../domain/roles';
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
const SYSTEM_PROMPT_MAX_LENGTH = 30_000;

const SYSTEM_PROMPT_PLACEHOLDERS: ReadonlyArray<{
  token: string;
  description: string;
}> = [
  {
    token: '{{buffer_minutes}}',
    description: 'Mindest-Pufferzeit zwischen verschiedenen Schülern (in Min.)',
  },
  {
    token: '{{vehicle_switch_buffer_minutes}}',
    description: 'Pause beim Fahrzeug-/Gespannwechsel ohne Filialwechsel (in Min.)',
  },
  {
    token: '{{b197_manual_from_lesson}}',
    description: 'B197-Standardschwelle (ab welcher Fahrstunde Schaltwagen genutzt wird)',
  },
  {
    token: '{{b197_phase_end_hint}}',
    description: 'Optionaler Zusatzhinweis zur Rückkehr auf Automatik nach erfüllter Schaltphase',
  },
  {
    token: '{{max_block_units}}',
    description: 'Ausgewählte maximale Blockgröße in Einheiten (z. B. 1, 2, 3 oder 4 Std.)',
  },
  {
    token: '{{max_block_minutes}}',
    description: 'Ausgewählte maximale Blockgröße in Minuten (z. B. 45, 90, 135 oder 180 Min.)',
  },
  {
    token: '{{first_vehicle_id}}',
    description: 'Pseudonymisierte ID des ersten Fahrzeugs (z. B. V1) für das JSON-Beispiel',
  },
];

function clampTemperature(value: number): number {
  if (!Number.isFinite(value)) return 0.2;
  return Math.round(Math.min(2, Math.max(0, value)) * 100) / 100;
}
import { BrandLogo } from '../common/BrandLogo';
import { ChangePasswordCard } from '../common/ChangePasswordCard';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { Modal } from '../common/Modal';
import { SectionCard, SegmentedTabs, SummaryStrip } from '../common/UiChrome';
import { ContextHelpLink } from '../help/ContextHelpLink';
import { HelpManualView } from '../help/HelpManualView';
import { HelpQuickDrawer } from '../help/HelpQuickDrawer';
import { LegalFooter } from '../legal/LegalFooter';
import { AdminAiDiagnosticsTab } from './AdminAiDiagnosticsTab';
import { AdminAiUsageTab } from './AdminAiUsageTab';
import { AdminBackupTab } from './AdminBackupTab';
import { AdminLegalTab } from './AdminLegalTab';
import { AdminSmtpTab } from './AdminSmtpTab';

type AdminPortalTab =
  | 'ai'
  | 'diagnostics'
  | 'smtp'
  | 'users'
  | 'backups'
  | 'stats'
  | 'legal'
  | 'help';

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
  const { user, logout, refreshMe } = useAuth();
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
  const [timeoutSecondsDraft, setTimeoutSecondsDraft] = useState<number>(300);
  const [maxStudentsPerPlanDraft, setMaxStudentsPerPlanDraft] = useState<number>(24);
  const [maxPlanningDaysDraft, setMaxPlanningDaysDraft] = useState<number>(7);
  const [maxRunsPerInstructorPerDayDraft, setMaxRunsPerInstructorPerDayDraft] =
    useState<number>(20);
  const [monthlyTokenBudgetPerSchoolDraft, setMonthlyTokenBudgetPerSchoolDraft] =
    useState<number>(0);
  const [allowAutoRepairDraft, setAllowAutoRepairDraft] = useState<boolean>(true);
  const [usdToEurRateDraft, setUsdToEurRateDraft] = useState<number>(0.92);
  const [systemPromptDraft, setSystemPromptDraft] = useState('');
  const systemPromptRef = useRef<HTMLTextAreaElement | null>(null);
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
  const [newUserRole, setNewUserRole] = useState<
    'school_admin' | 'instructor' | 'dispatcher' | 'admin'
  >('school_admin');
  const [newUserSchoolName, setNewUserSchoolName] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);

  const [resetTarget, setResetTarget] = useState<AdminUserRow | null>(null);
  const [resetPasswordDraft, setResetPasswordDraft] = useState('');
  const [editTarget, setEditTarget] = useState<AdminUserRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<'school_admin' | 'instructor' | 'dispatcher'>('instructor');
  const [savingEdit, setSavingEdit] = useState(false);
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
      setTimeoutSecondsDraft(sRes.openrouterTimeoutSeconds ?? 300);
      setMaxStudentsPerPlanDraft(sRes.aiMaxStudentsPerPlan ?? 24);
      setMaxPlanningDaysDraft(sRes.aiMaxPlanningDays ?? 7);
      setMaxRunsPerInstructorPerDayDraft(sRes.aiMaxRunsPerInstructorPerDay ?? 20);
      setMonthlyTokenBudgetPerSchoolDraft(sRes.aiMonthlyTokenBudgetPerSchool ?? 0);
      setAllowAutoRepairDraft(sRes.aiAllowAutoRepair ?? true);
      setUsdToEurRateDraft(sRes.aiUsdToEurRate ?? 0.92);
      setSystemPromptDraft(sRes.aiSystemPrompt ?? sRes.defaultAiSystemPrompt ?? '');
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

  const normalizedDefaultPrompt = (settings?.defaultAiSystemPrompt ?? '')
    .replace(/\r\n/g, '\n')
    .trim();
  const normalizedSavedPrompt = (settings?.aiSystemPrompt ?? normalizedDefaultPrompt)
    .replace(/\r\n/g, '\n')
    .trim();
  const normalizedDraftPrompt = systemPromptDraft.replace(/\r\n/g, '\n').trim();
  const isDraftCustom =
    normalizedDraftPrompt.length > 0 && normalizedDraftPrompt !== normalizedDefaultPrompt;
  const hasUnsavedPromptChanges = normalizedDraftPrompt !== normalizedSavedPrompt;
  const missingJsonContractWarning =
    normalizedDraftPrompt.length > 0 &&
    (!normalizedDraftPrompt.includes('planned_rides') ||
      !normalizedDraftPrompt.includes('unscheduled_students'));

  const handleInsertPlaceholder = (token: string) => {
    const el = systemPromptRef.current;
    if (!el) {
      if (systemPromptDraft.length + token.length > SYSTEM_PROMPT_MAX_LENGTH) {
        pushToast(
          'error',
          `Systemprompt überschreitet die maximale Länge von ${SYSTEM_PROMPT_MAX_LENGTH.toLocaleString('de-DE')} Zeichen.`,
        );
        return;
      }
      setSystemPromptDraft((prev) => (prev ? `${prev}${token}` : token));
      return;
    }
    const start = el.selectionStart ?? systemPromptDraft.length;
    const end = el.selectionEnd ?? systemPromptDraft.length;
    const nextValue = `${systemPromptDraft.slice(0, start)}${token}${systemPromptDraft.slice(end)}`;
    if (nextValue.length > SYSTEM_PROMPT_MAX_LENGTH) {
      pushToast(
        'error',
        `Systemprompt überschreitet die maximale Länge von ${SYSTEM_PROMPT_MAX_LENGTH.toLocaleString('de-DE')} Zeichen.`,
      );
      return;
    }
    setSystemPromptDraft(nextValue);
    const nextCursor = start + token.length;
    requestAnimationFrame(() => {
      if (!systemPromptRef.current) return;
      systemPromptRef.current.focus();
      systemPromptRef.current.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleResetSystemPromptDraft = () => {
    const fallbackDefault = settings?.defaultAiSystemPrompt ?? '';
    setSystemPromptDraft(fallbackDefault);
    pushToast(
      'info',
      'Standard-Systemprompt in das Eingabefeld geladen. Zum Übernehmen auf „Einstellungen speichern“ klicken.',
    );
  };

  const handleSaveAiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAi(true);
    setTestResult(null);
    const shouldResetPrompt =
      normalizedDraftPrompt.length === 0 || normalizedDraftPrompt === normalizedDefaultPrompt;
    try {
      const updated = await apiUpdateAdminSettings({
        openrouterModel: modelDraft.trim(),
        openrouterApiKey: apiKeyDraft.trim() || undefined,
        openrouterTemperature: clampTemperature(temperatureDraft),
        openrouterReasoningEffort: reasoningEffortDraft,
        openrouterTimeoutSeconds: Math.min(
          900,
          Math.max(60, Math.round(timeoutSecondsDraft || 300)),
        ),
        aiMaxStudentsPerPlan: Math.min(
          100,
          Math.max(1, Math.round(maxStudentsPerPlanDraft || 24)),
        ),
        aiMaxPlanningDays: Math.min(
          31,
          Math.max(1, Math.round(maxPlanningDaysDraft || 7)),
        ),
        aiMaxRunsPerInstructorPerDay: Math.min(
          200,
          Math.max(0, Math.round(maxRunsPerInstructorPerDayDraft ?? 20)),
        ),
        aiMonthlyTokenBudgetPerSchool: Math.min(
          100_000_000,
          Math.max(0, Math.round(monthlyTokenBudgetPerSchoolDraft ?? 0)),
        ),
        aiAllowAutoRepair: allowAutoRepairDraft,
        aiUsdToEurRate: Math.min(
          5,
          Math.max(0.1, Math.round((usdToEurRateDraft || 0.92) * 10000) / 10000),
        ),
        ...(shouldResetPrompt
          ? { resetAiSystemPrompt: true }
          : { aiSystemPrompt: systemPromptDraft }),
      });
      setSettings(updated);
      applyTemperatureValue(updated.openrouterTemperature);
      setReasoningEffortDraft(updated.openrouterReasoningEffort);
      setTimeoutSecondsDraft(updated.openrouterTimeoutSeconds ?? 300);
      setMaxStudentsPerPlanDraft(updated.aiMaxStudentsPerPlan ?? 24);
      setMaxPlanningDaysDraft(updated.aiMaxPlanningDays ?? 7);
      setMaxRunsPerInstructorPerDayDraft(updated.aiMaxRunsPerInstructorPerDay ?? 20);
      setMonthlyTokenBudgetPerSchoolDraft(updated.aiMonthlyTokenBudgetPerSchool ?? 0);
      setAllowAutoRepairDraft(updated.aiAllowAutoRepair ?? true);
      setUsdToEurRateDraft(updated.aiUsdToEurRate ?? 0.92);
      setSystemPromptDraft(updated.aiSystemPrompt);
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
        schoolName:
          newUserRole !== 'admin' && newUserSchoolName.trim()
            ? newUserSchoolName.trim()
            : undefined,
      });
      setCreateModalOpen(false);
      setNewUserEmail('');
      setNewUserName('');
      setNewUserPassword('');
      setNewUserSchoolName('');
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

  const openEditModal = (target: AdminUserRow) => {
    setEditTarget(target);
    setEditName(target.fullName);
    setEditRole(
      isSchoolStaffRole(target.role)
        ? (target.role as 'school_admin' | 'instructor' | 'dispatcher')
        : 'instructor',
    );
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const trimmedName = editName.trim();
    if (trimmedName.length < 2) {
      pushToast('error', 'Bitte einen Namen mit mindestens 2 Zeichen eingeben.');
      return;
    }

    const payload: {
      fullName?: string;
      role?: 'school_admin' | 'instructor' | 'dispatcher';
    } = {};
    if (trimmedName !== editTarget.fullName) {
      payload.fullName = trimmedName;
    }
    if (isSchoolStaffRole(editTarget.role) && editRole !== editTarget.role) {
      payload.role = editRole;
    }
    if (!payload.fullName && !payload.role) {
      setEditTarget(null);
      return;
    }

    setSavingEdit(true);
    try {
      const res = await apiAdminPatchUser(editTarget.id, payload);
      if (editTarget.id === user?.id) {
        await refreshMe();
      }
      await loadAll();
      if (payload.role === 'dispatcher' && (res.upcomingRidesCount ?? 0) > 0) {
        const count = res.upcomingRidesCount ?? 0;
        pushToast(
          'warning',
          `${trimmedName} ist jetzt Zuteiler / Büro. Im Kalender liegen noch ${count} offene künftige Fahrstunde${count === 1 ? '' : 'n'}.`,
        );
      } else {
        pushToast(
          'success',
          `${trimmedName} wurde aktualisiert${payload.role ? ` (Rolle: ${getRoleLabelDe(payload.role)})` : ''}.`,
        );
      }
      setEditTarget(null);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Benutzer konnte nicht aktualisiert werden.',
      );
    } finally {
      setSavingEdit(false);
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
        (u.instructorName ?? '').toLowerCase().includes(q) ||
        (u.schoolName ?? '').toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, roleFilter]);

  return (
    <div className="min-h-screen irp-shell-bg">
      <header className="no-print border-b border-slate-200/80 bg-white/90 px-4 py-3.5 backdrop-blur-sm sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo className="h-10 w-10 rounded-xl shadow-xs" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold text-slate-900">Fahrschulen RoutePilot</h1>
                <span className="rounded-full border border-[#072f53]/20 bg-[#072f53]/10 px-2 py-0.5 text-[11px] font-semibold text-[#072f53]">
                  Admin-Zentrale
                </span>
              </div>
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
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          items={[
            {
              id: 'ai',
              label: 'OpenRouter API & Modell',
              icon: <Bot className="h-4 w-4" />,
              tone: 'indigo',
            },
            {
              id: 'diagnostics',
              label: 'KI-Diagnose',
              icon: <Bug className="h-4 w-4" />,
              badge: stats?.openAiDiagnosticReports || undefined,
              tone: 'rose',
            },
            {
              id: 'smtp',
              label: 'E-Mail / SMTP',
              icon: <Mail className="h-4 w-4" />,
              tone: 'sky',
            },
            {
              id: 'users',
              label: 'Fahrlehrer & Schüler',
              icon: <Users className="h-4 w-4" />,
              badge: users.length,
              tone: 'emerald',
            },
            {
              id: 'backups',
              label: 'Backup & Restore',
              icon: <HardDrive className="h-4 w-4" />,
              tone: 'amber',
            },
            {
              id: 'stats',
              label: 'Metriken & Passwort',
              icon: <Activity className="h-4 w-4" />,
              tone: 'teal',
            },
            {
              id: 'legal',
              label: 'Recht & DSGVO',
              icon: <ShieldCheck className="h-4 w-4" />,
              tone: 'slate',
            },
            {
              id: 'help',
              label: 'Hilfe & Handbuch',
              icon: <BookOpen className="h-4 w-4" />,
              tone: 'teal',
            },
          ]}
        />

        {tab === 'ai' && (
          <SectionCard
            tone="indigo"
            icon={<Cpu className="h-4.5 w-4.5" />}
            title="Zentrale OpenRouter-Konfiguration"
            subtitle="Der API-Key wird verschlüsselt in PostgreSQL auf dem EU-Server gespeichert und niemals an Browser-Clients übertragen."
            action={
              <>
                <ContextHelpLink
                  category="admin-portal"
                  entryId="admin-openrouter-config"
                />
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    settings?.hasApiKey
                      ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {settings?.hasApiKey
                    ? `Key hinterlegt (${settings.apiKeyMasked})`
                    : 'Kein API-Key gesetzt'}
                </span>
              </>
            }
          >
            <form onSubmit={(e) => void handleSaveAiSettings(e)} className="space-y-4">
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
                    Bei „Modell-Standard“ wird kein Reasoning-Parameter gesendet. Bei Modellen mit Reasoning empfiehlt sich ein höheres Timeout (z. B. 300 s).
                  </p>

                  <div className="mt-3 border-t border-slate-200/80 pt-3">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="openrouter-timeout-input"
                        className="text-xs font-semibold text-slate-700"
                      >
                        KI-Antwort-Timeout (60 – 900 Sekunden)
                      </label>
                      <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-800">
                        {timeoutSecondsDraft} s
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        id="openrouter-timeout-input"
                        type="number"
                        min={60}
                        max={900}
                        step={30}
                        value={timeoutSecondsDraft}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) {
                            setTimeoutSecondsDraft(parsed);
                          }
                        }}
                        onBlur={() =>
                          setTimeoutSecondsDraft((prev) =>
                            Math.min(900, Math.max(60, Math.round(prev || 300))),
                          )
                        }
                        className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1">
                        {[180, 300, 600, 900].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => setTimeoutSecondsDraft(sec)}
                            className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                              timeoutSecondsDraft === sec
                                ? 'border-teal-600 bg-teal-600 text-white'
                                : 'border-slate-300 bg-white text-slate-600 hover:border-teal-500 hover:text-teal-700'
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Asynchroner Stream mit 75 s Inaktivitäts-Schutz: solange OpenRouter Reasoning oder JSON liefert, läuft die Planung bis zu diesem Gesamtlimit weiter (bei 24 Schülern + hohem Reasoning werden ca. 450–900 s empfohlen).
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold tracking-wide text-slate-800 uppercase">
                      KI-Planungs-Limits &amp; Kostenschutz
                    </h4>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Begrenzt die Komplexität pro KI-Planungslauf (schützt vor Timeouts &amp; überhöhtem Tokenverbrauch) – Schülerkontingente in der Fahrschule bleiben davon unberührt.
                    </p>
                  </div>
                  <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 ring-1 ring-teal-200">
                    Kostenkontrolle aktiv
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <label
                      htmlFor="ai-max-students-input"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Max. Schüler pro KI-Planung (1–100)
                    </label>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        id="ai-max-students-input"
                        type="number"
                        min={1}
                        max={100}
                        step={1}
                        value={maxStudentsPerPlanDraft}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) setMaxStudentsPerPlanDraft(parsed);
                        }}
                        onBlur={() =>
                          setMaxStudentsPerPlanDraft((prev) =>
                            Math.min(100, Math.max(1, Math.round(prev || 24))),
                          )
                        }
                        className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1">
                        {[12, 24, 36].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setMaxStudentsPerPlanDraft(n)}
                            className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                              maxStudentsPerPlanDraft === n
                                ? 'border-teal-600 bg-teal-600 text-white'
                                : 'border-slate-300 bg-white text-slate-600 hover:border-teal-500'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <label
                      htmlFor="ai-max-days-input"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Max. Planungstage pro Lauf (1–31)
                    </label>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        id="ai-max-days-input"
                        type="number"
                        min={1}
                        max={31}
                        step={1}
                        value={maxPlanningDaysDraft}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) setMaxPlanningDaysDraft(parsed);
                        }}
                        onBlur={() =>
                          setMaxPlanningDaysDraft((prev) =>
                            Math.min(31, Math.max(1, Math.round(prev || 7))),
                          )
                        }
                        className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1">
                        {[5, 7, 14].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setMaxPlanningDaysDraft(d)}
                            className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                              maxPlanningDaysDraft === d
                                ? 'border-teal-600 bg-teal-600 text-white'
                                : 'border-slate-300 bg-white text-slate-600 hover:border-teal-500'
                            }`}
                          >
                            {d}T
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <label
                      htmlFor="ai-max-runs-day-input"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Max. Läufe/Tag &amp; Fahrlehrer (0 = unbegrenzt)
                    </label>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        id="ai-max-runs-day-input"
                        type="number"
                        min={0}
                        max={200}
                        step={1}
                        value={maxRunsPerInstructorPerDayDraft}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) setMaxRunsPerInstructorPerDayDraft(parsed);
                        }}
                        onBlur={() =>
                          setMaxRunsPerInstructorPerDayDraft((prev) =>
                            Math.min(200, Math.max(0, Math.round(prev ?? 20))),
                          )
                        }
                        className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <span className="text-[11px] text-slate-500">
                        {maxRunsPerInstructorPerDayDraft === 0
                          ? 'Kein Tageslimit'
                          : `${maxRunsPerInstructorPerDayDraft}/Tag`}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <label
                      htmlFor="ai-monthly-budget-input"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Monats-Tokenlimit je Fahrschule (0 = unbegrenzt)
                    </label>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        id="ai-monthly-budget-input"
                        type="number"
                        min={0}
                        max={100000000}
                        step={50000}
                        value={monthlyTokenBudgetPerSchoolDraft}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) setMonthlyTokenBudgetPerSchoolDraft(parsed);
                        }}
                        onBlur={() =>
                          setMonthlyTokenBudgetPerSchoolDraft((prev) =>
                            Math.min(100_000_000, Math.max(0, Math.round(prev ?? 0))),
                          )
                        }
                        className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <span className="text-[11px] text-slate-500">
                        {monthlyTokenBudgetPerSchoolDraft <= 0
                          ? 'Unbegrenzt'
                          : `${(monthlyTokenBudgetPerSchoolDraft / 1_000_000).toFixed(2)} Mio.`}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <label
                      htmlFor="ai-usd-eur-rate-input"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Wechselkurs USD → EUR (Kostenanzeige)
                    </label>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        id="ai-usd-eur-rate-input"
                        type="number"
                        min={0.1}
                        max={5}
                        step={0.01}
                        value={usdToEurRateDraft}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (Number.isFinite(parsed)) setUsdToEurRateDraft(parsed);
                        }}
                        onBlur={() =>
                          setUsdToEurRateDraft((prev) =>
                            Math.min(5, Math.max(0.1, Math.round((prev || 0.92) * 10000) / 10000)),
                          )
                        }
                        className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <span className="text-[11px] text-slate-500">EUR / 1 USD</span>
                    </div>
                  </div>

                  <div className="flex items-start rounded-lg border border-slate-200 bg-white p-3">
                    <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={allowAutoRepairDraft}
                        onChange={(e) => setAllowAutoRepairDraft(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                      />
                      <span>
                        <span className="block font-semibold text-slate-800">
                          Auto-Reparatur bei ungültigem KI-JSON
                        </span>
                        <span className="block text-[11px] text-slate-500">
                          Max. 1 Korrekturlauf, nur wenn noch ≥ 45 s Restzeit verbleiben. Deaktivieren spart Token bei sehr großen Läufen.
                        </span>
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="openrouter-system-prompt-textarea"
                      className="text-xs font-semibold text-slate-700"
                    >
                      KI-Systemprompt (Planungsregeln &amp; Ausgabeformat)
                    </label>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        settings?.isCustomSystemPrompt
                          ? 'border border-indigo-200 bg-indigo-50 text-indigo-800'
                          : 'border border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {settings?.isCustomSystemPrompt
                        ? 'Angepasster Prompt aktiv'
                        : 'Standard-Prompt aktiv'}
                    </span>
                    {hasUnsavedPromptChanges && (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                        Ungespeichert
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleResetSystemPromptDraft}
                    disabled={!isDraftCustom && normalizedDraftPrompt.length > 0}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Auf Standard zurücksetzen</span>
                  </button>
                </div>

                <div>
                  <p className="mb-1.5 text-[11px] font-medium text-slate-600">
                    Dynamische Platzhalter – Klick fügt an Cursorposition ein:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {SYSTEM_PROMPT_PLACEHOLDERS.map((item) => (
                      <button
                        key={item.token}
                        type="button"
                        title={item.description}
                        onClick={() => handleInsertPlaceholder(item.token)}
                        className="rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 transition hover:border-teal-500 hover:bg-teal-50 hover:text-teal-800"
                      >
                        {item.token}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  id="openrouter-system-prompt-textarea"
                  ref={systemPromptRef}
                  value={systemPromptDraft}
                  onChange={(e) => setSystemPromptDraft(e.target.value)}
                  rows={14}
                  maxLength={SYSTEM_PROMPT_MAX_LENGTH}
                  placeholder={settings?.defaultAiSystemPrompt ?? ''}
                  className="w-full resize-y rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs leading-relaxed text-slate-800 focus:border-teal-600 focus:outline-none"
                />

                <div className="flex flex-wrap items-start justify-between gap-2 text-[11px] text-slate-500">
                  <p className="max-w-3xl">
                    Hinweis: Das JSON-Schema (<code className="font-mono">planned_rides</code>,{' '}
                    <code className="font-mono">unscheduled_students</code>,{' '}
                    <code className="font-mono">summary</code>) und die pseudonymisierten IDs (
                    <code className="font-mono">S#</code>, <code className="font-mono">V#</code>,{' '}
                    <code className="font-mono">F#</code>, <code className="font-mono">H1</code>,{' '}
                    <code className="font-mono">X#</code>) sollten erhalten bleiben. Ein leeres Feld
                    stellt beim Speichern automatisch den Standard-Prompt wieder her.
                  </p>
                  <span className="shrink-0 font-mono text-slate-600">
                    {systemPromptDraft.length.toLocaleString('de-DE')} /{' '}
                    {SYSTEM_PROMPT_MAX_LENGTH.toLocaleString('de-DE')} Zeichen
                  </span>
                </div>

                {missingJsonContractWarning && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      Hinweis: Im aktuellen Entwurf fehlen{' '}
                      <code className="font-mono">planned_rides</code> oder{' '}
                      <code className="font-mono">unscheduled_students</code>. Ohne dieses
                      JSON-Ausgabeformat kann der Server den KI-Fahrplan nicht automatisch einlesen.
                    </span>
                  </div>
                )}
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
          </SectionCard>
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
                <option value="school_admin">Fahrschul-Admins</option>
                <option value="instructor">Fahrlehrer</option>
                <option value="dispatcher">Zuteiler / Bürokraft</option>
                <option value="student">Fahrschüler</option>
                <option value="admin">Admins</option>
                <option value="platform_admin">Plattform-Admins</option>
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
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${getRoleBadgeClass(u.role)}`}
                          >
                            {getRoleLabelDe(u.role)}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-slate-600">
                          {isSchoolStaffRole(u.role) &&
                            `${u.schoolName ? `${u.schoolName} · ` : ''}${u.studentsCount} Schüler · ${u.ridesCount} Fahrten`}
                          {u.role === 'student' &&
                            `${u.schoolName ? `${u.schoolName} · ` : ''}Klasse ${u.licenseClass} · Fahrlehrer: ${
                              u.instructorName ?? '—'
                            } · ${u.ridesCount} Fahrten`}
                          {isPlatformAdminRole(u.role) && 'Vollzugriff'}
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
                            {isSchoolStaffRole(u.role) && u.emailVerified === false && (
                              <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                E-Mail offen
                              </span>
                            )}
                            {isSchoolStaffRole(u.role) && u.adminApproved === false && (
                              <span className="inline-flex items-center rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-800">
                                Freigabe offen
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            {isSchoolStaffRole(u.role) && u.emailVerified === false && (
                              <button
                                type="button"
                                title="E-Mail manuell bestätigen"
                                onClick={() => void handleVerifyUserEmail(u)}
                                className="rounded-lg border border-amber-200 bg-amber-50 p-1.5 text-amber-800 hover:bg-amber-100"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {isSchoolStaffRole(u.role) && u.adminApproved === false && (
                              <button
                                type="button"
                                title="Mitarbeiter / Fahrlehrer freigeben"
                                onClick={() => void handleApproveUser(u)}
                                className="rounded-lg border border-teal-200 bg-teal-50 p-1.5 text-teal-800 hover:bg-teal-100"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              title="Name / Rolle bearbeiten"
                              onClick={() => openEditModal(u)}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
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

        {tab === 'diagnostics' && <AdminAiDiagnosticsTab onDataChanged={loadAll} />}

        {tab === 'smtp' && <AdminSmtpTab onDataChanged={loadAll} />}

        {tab === 'backups' && <AdminBackupTab onDataRestored={loadAll} />}

        {tab === 'stats' && (
          <div className="space-y-6">
            {stats && (
              <SummaryStrip
                items={[
                  {
                    label: 'Fahrlehrer',
                    value: stats.totalInstructors,
                    hint: `${stats.totalSchools ?? 0} Fahrschulen · ${stats.totalDispatchers ?? 0} Zuteiler`,
                    icon: <Users className="h-4 w-4" />,
                    tone: 'teal',
                  },
                  {
                    label: 'Fahrschüler',
                    value: stats.totalStudents,
                    icon: <UserCheck className="h-4 w-4" />,
                    tone: 'emerald',
                  },
                  {
                    label: 'Geplante Fahrten',
                    value: stats.totalLessons,
                    icon: <Activity className="h-4 w-4" />,
                    tone: 'sky',
                  },
                  {
                    label: 'KI-Läufe (Erfolg / Fallback)',
                    value: `${stats.totalAiRuns} (${stats.aiSuccessRuns} / ${stats.aiFallbackRuns})`,
                    hint: `Tokens: ${stats.totalPromptTokens.toLocaleString('de-DE')} In · ${stats.totalCompletionTokens.toLocaleString('de-DE')} Out`,
                    icon: <Bot className="h-4 w-4" />,
                    tone: 'indigo',
                  },
                ]}
              />
            )}

            <AdminAiUsageTab />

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
              onChange={(e) =>
                setNewUserRole(
                  e.target.value as 'school_admin' | 'instructor' | 'dispatcher' | 'admin',
                )
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="school_admin">Fahrschul-Admin (eigene Fahrschule)</option>
              <option value="instructor">Fahrlehrer (eigene Fahrschule)</option>
              <option value="dispatcher">Zuteiler / Bürokraft (eigene Fahrschule)</option>
              <option value="admin">System-Administrator</option>
            </select>
          </div>
          {newUserRole !== 'admin' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Name der Fahrschule (optional)
              </label>
              <input
                type="text"
                value={newUserSchoolName}
                onChange={(e) => setNewUserSchoolName(e.target.value)}
                placeholder="z. B. Fahrschule Musterstadt"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}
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
        isOpen={Boolean(editTarget)}
        title="Benutzer bearbeiten"
        subtitle={editTarget?.email || 'Kein Portal-Login'}
        onClose={() => !savingEdit && setEditTarget(null)}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSaveEditUser(e)} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Name</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {editTarget && isSchoolStaffRole(editTarget.role) ? (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Rolle{editTarget.schoolName ? ` (${editTarget.schoolName})` : ''}
                </label>
                <select
                  value={editRole}
                  onChange={(e) =>
                    setEditRole(e.target.value as 'school_admin' | 'instructor' | 'dispatcher')
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="school_admin">Fahrschulleitung</option>
                  <option value="instructor">Fahrlehrer</option>
                  <option value="dispatcher">Zuteiler / Büro</option>
                </select>
              </div>
              {editTarget.role !== 'dispatcher' && editRole === 'dispatcher' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  Hinweis: Bestehende Fahrten bleiben im Kalender erhalten. Aktive Sitzungen des
                  Benutzers werden beim Rollenwechsel zurückgesetzt.
                </div>
              )}
            </>
          ) : (
            editTarget && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="font-semibold text-slate-700">Aktuelle Rolle:</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${getRoleBadgeClass(editTarget.role)}`}
                  >
                    {getRoleLabelDe(editTarget.role)}
                  </span>
                </div>
                <p>
                  Rollenwechsel ist nur zwischen Fahrschulleitung, Fahrlehrer und Zuteiler möglich.
                </p>
              </div>
            )
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={savingEdit}
              onClick={() => setEditTarget(null)}
              className="rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingEdit ? 'Speichere…' : 'Speichern'}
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
          deleteTarget && isSchoolStaffRole(deleteTarget.role)
            ? `Möchten Sie „${deleteTarget.fullName}“ (${getRoleLabelDe(deleteTarget.role)}) inklusive zugehöriger Fahrten (${deleteTarget.ridesCount}) unwiderruflich löschen?`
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
