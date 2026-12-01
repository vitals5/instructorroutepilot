import React, { useEffect, useState } from 'react';
import { BellOff, BellRing, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react';
import { apiUnsubscribeReminders } from '../../services/apiClient';
import { BrandLogo } from '../common/BrandLogo';
import { LegalFooter } from '../legal/LegalFooter';

const processedUnsubscribeTokens = new Set<string>();

export function extractUnsubscribeTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  if (hash.includes('unsubscribe-reminders')) {
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const tok = new URLSearchParams(hash.slice(qIdx + 1)).get('token')?.trim();
      if (tok) return tok;
    }
  }
  const searchTok = new URLSearchParams(window.location.search)
    .get('unsubscribe_token')
    ?.trim();
  return searchTok || null;
}

export const UnsubscribeRemindersView: React.FC = () => {
  const [token] = useState<string>(() => extractUnsubscribeTokenFromUrl() ?? '');
  const [loading, setLoading] = useState(true);
  const [studentName, setStudentName] = useState<string>('');
  const [enabled, setEnabled] = useState<boolean>(false);
  const [message, setMessage] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!token) {
      setError('Kein Abmelde-Token in der URL gefunden.');
      setLoading(false);
      return;
    }

    if (processedUnsubscribeTokens.has(token)) {
      setLoading(false);
      return;
    }
    processedUnsubscribeTokens.add(token);

    let active = true;
    setLoading(true);
    apiUnsubscribeReminders(token, false)
      .then((res) => {
        if (!active) return;
        setStudentName(res.studentName);
        setEnabled(res.reminderEmailsEnabled);
        setMessage(res.message);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Der Abmeldelink ist ungültig oder abgelaufen.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleToggle = async (nextEnabled: boolean) => {
    if (!token) return;
    setUpdating(true);
    setError(null);
    try {
      const res = await apiUnsubscribeReminders(token, nextEnabled);
      setStudentName(res.studentName);
      setEnabled(res.reminderEmailsEnabled);
      setMessage(res.message);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Einstellung konnte nicht aktualisiert werden.',
      );
    } finally {
      setUpdating(false);
    }
  };

  const handleBackToApp = () => {
    if (typeof window !== 'undefined') {
      window.location.hash = '';
      if (window.location.search.includes('unsubscribe_token=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-50 via-teal-50/40 to-slate-100 p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8">
        <div className="flex items-center gap-3">
          <BrandLogo className="h-11 w-11 rounded-2xl" />
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              Fahrschulen RoutePilot
            </h1>
            <p className="text-xs text-slate-500">E-Mail-Terminerinnerungen</p>
          </div>
        </div>

        <div className="mt-6">
          {loading ? (
            <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs font-medium text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              <span>Abmeldeanfrage wird verarbeitet…</span>
            </div>
          ) : error ? (
            <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
              <div className="flex items-center gap-2 font-bold">
                <ShieldAlert className="h-4 w-4 text-rose-700" />
                <span>Abmeldelink ungültig</span>
              </div>
              <p>{error}</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div
                className={`rounded-2xl border p-4 text-xs leading-relaxed ${
                  enabled
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-teal-200 bg-teal-50 text-teal-950'
                }`}
              >
                <div className="mb-1 flex items-center gap-2 text-sm font-bold">
                  {enabled ? (
                    <BellRing className="h-4 w-4 text-emerald-700" />
                  ) : (
                    <BellOff className="h-4 w-4 text-teal-700" />
                  )}
                  <span>
                    {enabled
                      ? 'Terminerinnerungen aktiviert'
                      : 'Terminerinnerungen abbestellt'}
                  </span>
                </div>
                {studentName && (
                  <p className="mb-1 font-medium">Konto: {studentName}</p>
                )}
                <p>{message}</p>
                <p className="mt-2 flex items-center gap-1 text-[11px] opacity-80">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  Du kannst diese Einstellung jederzeit auch direkt im Schüler-Portal unter „Profil“ ändern.
                </p>
              </div>

              <button
                type="button"
                disabled={updating}
                onClick={() => void handleToggle(!enabled)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {updating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : enabled ? (
                  <BellOff className="h-3.5 w-3.5" />
                ) : (
                  <BellRing className="h-3.5 w-3.5" />
                )}
                <span>
                  {enabled
                    ? 'Erinnerungs-E-Mails wieder abbestellen'
                    : 'Erinnerungs-E-Mails wieder aktivieren'}
                </span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleBackToApp}
            className="mt-4 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
          >
            Zur Anmeldung / Anwendung
          </button>
        </div>
      </div>

      <LegalFooter compact />
    </div>
  );
};
