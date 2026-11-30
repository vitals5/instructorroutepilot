import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  Lock,
  LogIn,
  ShieldCheck,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { APP_VERSION_INFO } from '../../domain/version';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { API_BASE_URL, apiCheckHealth } from '../../services/apiClient';
import { useAuth } from '../../store/AuthContext';
import { useToast } from '../../store/ToastContext';

export const AuthView: React.FC = () => {
  const { login, registerInstructor } = useAuth();
  const { pushToast } = useToast();
  const pwa = usePwaInstall();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    apiCheckHealth()
      .then((res) => {
        if (active) setApiOnline(Boolean(res.ok));
      })
      .catch(() => {
        if (active) setApiOnline(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const loggedUser = await login(email.trim(), password);
        pushToast('success', `Willkommen zurück, ${loggedUser.fullName}!`);
      } else {
        const created = await registerInstructor({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
        });
        pushToast(
          'success',
          `Fahrlehrer-Konto für ${created.fullName} angelegt (inkl. RMB 828 & RMB 833).`,
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-50 via-teal-50/40 to-slate-100 p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-sm">
            <Cpu className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              InstructorRoutePilot
            </h1>
            <p className="text-xs text-slate-500">
              KI-Fahrtenplanung · Fahrzeug- &amp; Getriebelogik · Portal
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <span className="flex items-center gap-1.5 font-medium text-slate-700">
            <ShieldCheck className="h-4 w-4 text-teal-700" />
            EU-Cloud-Server
          </span>
          {apiOnline === true ? (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Verbunden
            </span>
          ) : apiOnline === false ? (
            <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
              <WifiOff className="h-3.5 w-3.5" />
              Nicht erreichbar
            </span>
          ) : (
            <span className="text-slate-400">Prüfe…</span>
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErrorMsg(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
              mode === 'login'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Anmelden</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setErrorMsg(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
              mode === 'register'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Fahrlehrer-Konto</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {mode === 'register' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Name / Fahrschule
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="z. B. Max Mustermann"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              E-Mail-Adresse
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@beispiel.de"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Passwort
            </label>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'Mindestens 8 Zeichen' : '••••••••'}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-50"
          >
            <Lock className="h-4 w-4" />
            <span>
              {submitting
                ? 'Bitte warten…'
                : mode === 'login'
                  ? 'Anmelden'
                  : 'Als Fahrlehrer registrieren'}
            </span>
          </button>
        </form>

        <div className="mt-5 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
          {mode === 'login' ? (
            <>
              <strong>Für Fahrschüler:</strong> Ihre Zugangsdaten (E-Mail &amp; Passwort)
              erhalten Sie direkt von Ihrem Fahrlehrer. Admins und Fahrlehrer melden sich
              ebenfalls hier an.
            </>
          ) : (
            <>
              Bei der Registrierung werden automatisch Ihre Standardfahrzeuge (
              <strong>RMB 828 Schalter</strong> &amp; <strong>RMB 833 Automatik</strong>)
              sowie die B197-Regeln eingerichtet.
            </>
          )}
        </div>

        {!pwa.isStandalone && !pwa.isInstalled && pwa.canPromptInstall && (
          <button
            type="button"
            onClick={() => void pwa.promptInstall()}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>App auf Gerät installieren (PWA)</span>
          </button>
        )}

        <div
          className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-400"
          title={`${APP_VERSION_INFO.tooltip} · API: ${API_BASE_URL}`}
        >
          <span>DSGVO-EU-Backend</span>
          <span className="font-mono text-[10.5px] text-slate-500">
            {APP_VERSION_INFO.label}
          </span>
        </div>
      </div>
    </div>
  );
};
