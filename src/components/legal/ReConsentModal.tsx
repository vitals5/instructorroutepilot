import React, { useState } from 'react';
import { FileCheck2, LogOut, ShieldAlert } from 'lucide-react';
import { isSchoolStaffRole } from '../../domain/roles';
import { useAuth } from '../../store/AuthContext';
import { useLegal } from '../../store/LegalContext';

export const ReConsentModal: React.FC = () => {
  const { user, logout } = useAuth();
  const { myConsents, openLegalDocument, acceptPendingConsents } = useLegal();

  const [acceptTermsPrivacy, setAcceptTermsPrivacy] = useState(false);
  const [acceptDpaAvv, setAcceptDpaAvv] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!user || !isSchoolStaffRole(user.role) || !myConsents || myConsents.pendingConsents.length === 0) {
    return null;
  }

  const requiresDpa = myConsents.pendingConsents.some((p) => p.consentType === 'dpa_avv');
  const requiresTermsOrPrivacy = myConsents.pendingConsents.some(
    (p) => p.consentType === 'terms' || p.consentType === 'privacy',
  );

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if ((requiresTermsOrPrivacy && !acceptTermsPrivacy) || (requiresDpa && !acceptDpaAvv)) {
      setError('Bitte bestätigen Sie alle erforderlichen Punkte, um fortzufahren.');
      return;
    }
    setSubmitting(true);
    try {
      await acceptPendingConsents({
        acceptTermsAndPrivacy: requiresTermsOrPrivacy ? acceptTermsPrivacy : undefined,
        acceptDpaAvv: requiresDpa ? acceptDpaAvv : undefined,
      });
      setAcceptTermsPrivacy(false);
      setAcceptDpaAvv(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Zustimmung konnte nicht gespeichert werden.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-40 flex items-center justify-center bg-slate-900/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Aktualisierte Vertrags- und Datenschutzbedingungen bestätigen"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Aktualisierte Rechtstexte &amp; AVV bestätigen
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Folgende Dokumente liegen in einer neuen Version vor oder wurden für Ihr
              Fahrlehrer-Konto noch nicht bestätigt:
            </p>
          </div>
        </div>

        <ul className="mt-3 space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          {myConsents.pendingConsents.map((item) => (
            <li key={item.consentType} className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-800">
                {item.title} (Version {item.requiredVersion}
                {item.acceptedVersion ? `, bisher ${item.acceptedVersion}` : ''})
              </span>
              <button
                type="button"
                onClick={() => openLegalDocument(item.docType)}
                className="font-semibold text-teal-700 underline hover:text-teal-900"
              >
                Lesen
              </button>
            </li>
          ))}
        </ul>

        <form onSubmit={(e) => void handleConfirm(e)} className="mt-4 space-y-3">
          {requiresTermsOrPrivacy && (
            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={acceptTermsPrivacy}
                onChange={(e) => setAcceptTermsPrivacy(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600"
              />
              <span>
                Ich habe die aktuellen{' '}
                <button
                  type="button"
                  onClick={() => openLegalDocument('terms')}
                  className="font-semibold text-teal-700 underline"
                >
                  AGB &amp; Nutzungsbedingungen
                </button>{' '}
                und die{' '}
                <button
                  type="button"
                  onClick={() => openLegalDocument('privacy')}
                  className="font-semibold text-teal-700 underline"
                >
                  Datenschutzerklärung
                </button>{' '}
                gelesen und akzeptiere sie.
              </span>
            </label>
          )}

          {requiresDpa && (
            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={acceptDpaAvv}
                onChange={(e) => setAcceptDpaAvv(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600"
              />
              <span>
                Ich schließe den{' '}
                <button
                  type="button"
                  onClick={() => openLegalDocument('dpa_avv')}
                  className="font-semibold text-teal-700 underline"
                >
                  Auftragsverarbeitungsvertrag (AVV nach Art. 28 DSGVO)
                </button>{' '}
                verbindlich ab.
              </span>
            </label>
          )}

          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Abmelden
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              <FileCheck2 className="h-4 w-4" />
              {submitting ? 'Speichere...' : 'Zustimmung speichern & fortfahren'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
