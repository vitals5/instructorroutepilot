import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Save,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  apiGetAdminSmtpSettings,
  apiRunUnverifiedCleanup,
  apiTestAdminSmtp,
  apiUpdateAdminSmtpSettings,
} from '../../services/apiClient';
import { useAuth } from '../../store/AuthContext';
import { useToast } from '../../store/ToastContext';
import type { AdminSmtpSettingsDto, SmtpSecureMode } from '../../types/api';
import { ContextHelpLink } from '../help/ContextHelpLink';

export const AdminSmtpTab: React.FC<{ onDataChanged?: () => Promise<void> | void }> = ({
  onDataChanged,
}) => {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<AdminSmtpSettingsDto | null>(null);

  const [host, setHost] = useState('');
  const [port, setPort] = useState<number>(587);
  const [secure, setSecure] = useState<SmtpSecureMode>('starttls');
  const [smtpUser, setSmtpUser] = useState('');
  const [passwordDraft, setPasswordDraft] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [fromName, setFromName] = useState('Fahrschulen RoutePilot');
  const [fromEmail, setFromEmail] = useState('');

  const [ttlMinutes, setTtlMinutes] = useState<number>(60);
  const [blockDisposable, setBlockDisposable] = useState(true);
  const [allowedDomains, setAllowedDomains] = useState('');
  const [requireAdminApproval, setRequireAdminApproval] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState(user?.email ?? '');
  const [testing, setTesting] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [cleaningUp, setCleaningUp] = useState(false);

  const applySettingsToForm = useCallback((res: AdminSmtpSettingsDto) => {
    setSettings(res);
    setHost(res.host || '');
    setPort(res.port || 587);
    setSecure(res.secure || 'starttls');
    setSmtpUser(res.user || '');
    setPasswordDraft('');
    setClearPassword(false);
    setFromName(res.fromName || 'Fahrschulen RoutePilot');
    setFromEmail(res.fromEmail || '');
    setTtlMinutes(res.verificationTtlMinutes || 60);
    setBlockDisposable(res.blockDisposableEmails);
    setAllowedDomains(res.allowedEmailDomains || '');
    setRequireAdminApproval(res.requireAdminApproval);
  }, []);

  const loadSmtp = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGetAdminSmtpSettings();
      applySettingsToForm(res);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'SMTP-Einstellungen konnten nicht geladen werden.',
      );
    } finally {
      setLoading(false);
    }
  }, [applySettingsToForm, pushToast]);

  useEffect(() => {
    void loadSmtp();
  }, [loadSmtp]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setTestFeedback(null);
    try {
      const updated = await apiUpdateAdminSmtpSettings({
        host: host.trim(),
        port,
        secure,
        user: smtpUser.trim(),
        ...(passwordDraft ? { password: passwordDraft } : {}),
        ...(clearPassword ? { clearPassword: true } : {}),
        fromName: fromName.trim() || 'Fahrschulen RoutePilot',
        fromEmail: fromEmail.trim(),
        verificationTtlMinutes: ttlMinutes,
        blockDisposableEmails: blockDisposable,
        allowedEmailDomains: allowedDomains.trim(),
        requireAdminApproval,
      });
      applySettingsToForm(updated);
      pushToast('success', 'SMTP- und Verifizierungs-Einstellungen gespeichert.');
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'SMTP-Einstellungen konnten nicht gespeichert werden.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    setTestFeedback(null);
    try {
      const res = await apiTestAdminSmtp({
        toEmail: testEmailTo.trim() || undefined,
        host: host.trim(),
        port,
        secure,
        user: smtpUser.trim(),
        ...(passwordDraft ? { password: passwordDraft } : {}),
        ...(clearPassword ? { clearPassword: true } : {}),
        fromName: fromName.trim() || 'Fahrschulen RoutePilot',
        fromEmail: fromEmail.trim(),
      });
      setTestFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        pushToast('success', res.message);
      } else {
        pushToast('error', res.message);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMTP-Test fehlgeschlagen.';
      setTestFeedback({ ok: false, message: msg });
      pushToast('error', msg);
    } finally {
      setTesting(false);
    }
  };

  const handleRunCleanup = async () => {
    setCleaningUp(true);
    try {
      const res = await apiRunUnverifiedCleanup();
      pushToast(
        'info',
        res.deletedAccounts > 0
          ? `${res.deletedAccounts} abgelaufene unbestätigte Fahrlehrer-Konten (>48h) bereinigt.`
          : 'Keine abgelaufenen unbestätigten Fahrlehrer-Konten (>48h) gefunden.',
      );
      if (res.deletedAccounts > 0 && onDataChanged) {
        await onDataChanged();
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Bereinigung fehlgeschlagen.',
      );
    } finally {
      setCleaningUp(false);
    }
  };

  const sourceBadge =
    settings?.source === 'database'
      ? {
          label: 'Datenbank-Konfiguration aktiv',
          cls: 'border border-emerald-200 bg-emerald-50 text-emerald-800',
        }
      : settings?.source === 'env'
        ? {
            label: 'Server-.env Fallback aktiv',
            cls: 'border border-blue-200 bg-blue-50 text-blue-800',
          }
        : {
            label: 'Noch nicht konfiguriert',
            cls: 'border border-amber-200 bg-amber-50 text-amber-800',
          };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Mail className="h-5 w-5 text-teal-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                SMTP-Konfiguration für Bestätigungs-E-Mails
              </h2>
              <p className="text-xs text-slate-500">
                Das SMTP-Passwort wird mit AES-256-GCM verschlüsselt gespeichert und niemals
                im Klartext an Browser zurückgesendet.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ContextHelpLink category="admin-portal" entryId="admin-smtp-config" />
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${sourceBadge.cls}`}>
              {loading ? 'Lade…' : sourceBadge.label}
            </span>
          </div>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="mt-5 space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                SMTP-Host
              </label>
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="z. B. smtp.strato.de oder smtp.ionos.de"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                SMTP-Port
              </label>
              <input
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(Number(e.target.value) || 587)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Sicherheitsmodus / TLS
              </label>
              <select
                value={secure}
                onChange={(e) => {
                  const next = e.target.value as SmtpSecureMode;
                  setSecure(next);
                  if (next === 'tls' && port === 587) setPort(465);
                  if (next === 'starttls' && port === 465) setPort(587);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              >
                <option value="starttls">STARTTLS (empfohlen, Port 587)</option>
                <option value="tls">SSL / TLS (Port 465)</option>
                <option value="none">Unverschlüsselt (None — nicht empfohlen)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                SMTP-Benutzername
              </label>
              <input
                type="text"
                value={smtpUser}
                onChange={(e) => setSmtpUser(e.target.value)}
                placeholder="noreply@vs-net.uk"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                SMTP-Passwort{' '}
                {settings?.hasPassword && !clearPassword && (
                  <span className="font-normal text-emerald-700">(hinterlegt)</span>
                )}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={passwordDraft}
                  onChange={(e) => {
                    setPasswordDraft(e.target.value);
                    if (e.target.value) setClearPassword(false);
                  }}
                  placeholder={
                    settings?.hasPassword && !clearPassword
                      ? '•••••••• (leer lassen zum Behalten)'
                      : 'SMTP-Passwort eingeben'
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 pr-9 text-sm focus:border-teal-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label="Passwort anzeigen"
                  className="absolute inset-y-0 right-2.5 flex items-center text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {settings?.hasPassword && (
                <label className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                  <input
                    type="checkbox"
                    checked={clearPassword}
                    onChange={(e) => {
                      setClearPassword(e.target.checked);
                      if (e.target.checked) setPasswordDraft('');
                    }}
                  />
                  <span>Gespeichertes Passwort beim Speichern löschen</span>
                </label>
              )}
            </div>
          </div>

          {secure === 'none' && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                <strong>Sicherheitshinweis:</strong> Bei „None“ werden Zugangsdaten und
                Bestätigungslinks unverschlüsselt übertragen. Nutzen Sie produktiv nach
                Möglichkeit <strong>STARTTLS (Port 587)</strong> oder{' '}
                <strong>SSL/TLS (Port 465)</strong>.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Absendername
              </label>
              <input
                type="text"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder="Fahrschulen RoutePilot"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Absender-E-Mail-Adresse
              </label>
              <input
                type="email"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
                placeholder="noreply@vs-net.uk"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Anti-Spam & Verification Policy */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-slate-700 uppercase">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              <span>Registrierungs-Härtung &amp; Verifizierungs-Regeln</span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Gültigkeit von Link &amp; 6-stelligem Code (Minuten)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={5}
                    max={10080}
                    value={ttlMinutes}
                    onChange={(e) => setTtlMinutes(Number(e.target.value) || 60)}
                    className="w-28 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setTtlMinutes(60)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    60 Min.
                  </button>
                  <button
                    type="button"
                    onClick={() => setTtlMinutes(1440)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    24 Std.
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Optionale Domain-Whitelist (komma- oder zeilengetrennt)
                </label>
                <input
                  type="text"
                  value={allowedDomains}
                  onChange={(e) => setAllowedDomains(e.target.value)}
                  placeholder="Leer = alle gültigen Domains (z. B. fahrschule-mustermann.de)"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                <input
                  type="checkbox"
                  checked={blockDisposable}
                  onChange={(e) => setBlockDisposable(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-900">
                    Wegwerf-E-Mail-Domains blockieren
                  </strong>
                  <span className="text-slate-500">
                    Lehnt bekannte Trash-/Temporary-Mail-Anbieter (z. B. mailinator.com,
                    trashmail.de) bereits bei der Registrierung ab.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                <input
                  type="checkbox"
                  checked={requireAdminApproval}
                  onChange={(e) => setRequireAdminApproval(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-slate-900">
                    Zusätzliche manuelle Admin-Freigabe (Beta-Modus)
                  </strong>
                  <span className="text-slate-500">
                    Neue Fahrlehrer müssen erst nach E-Mail-Bestätigung zusätzlich im Tab
                    „Fahrlehrer &amp; Schüler“ freigeschaltet werden.
                  </span>
                </span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>{saving ? 'Speichere…' : 'SMTP & Regeln speichern'}</span>
            </button>

            <button
              type="button"
              disabled={cleaningUp}
              onClick={() => void handleRunCleanup()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {cleaningUp ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              <span>Unbestätigte Konten (&gt;48h) jetzt bereinigen</span>
            </button>
          </div>
        </form>
      </section>

      {/* Test Email Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Send className="h-4 w-4 text-teal-700" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Test-E-Mail senden (SMTP-Diagnose)
            </h3>
            <p className="text-xs text-slate-500">
              Prüft die Verbindung mit den aktuellen Formular- oder gespeicherten Werten und
              liefert verständliche SMTP-Fehlermeldungen.
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Ziel-E-Mail-Adresse für den Test
            </label>
            <input
              type="email"
              value={testEmailTo}
              onChange={(e) => setTestEmailTo(e.target.value)}
              placeholder="admin@beispiel.de"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={testing}
            onClick={() => void handleSendTest()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-600 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
          >
            {testing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            <span>{testing ? 'Sende Test-E-Mail…' : 'Test-E-Mail senden'}</span>
          </button>
        </div>

        {testFeedback && (
          <div
            className={`mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              testFeedback.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {testFeedback.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{testFeedback.message}</span>
          </div>
        )}
      </section>
    </div>
  );
};
