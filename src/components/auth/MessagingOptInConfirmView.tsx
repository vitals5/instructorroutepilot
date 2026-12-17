import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, MessageSquareCheck, ShieldAlert } from 'lucide-react';
import { extractMessagingOptInTokenFromUrl } from '../../domain/authRoute';
import { apiPublicConfirmMessagingOptIn } from '../../services/apiClient';
import { useI18n } from '../../store/I18nContext';
import type { ExternalMessagingChannel } from '../../types/api';
import { BrandLogo } from '../common/BrandLogo';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { LegalFooter } from '../legal/LegalFooter';

export { extractMessagingOptInTokenFromUrl };

const confirmedOptInTokens = new Set<string>();

export const MessagingOptInConfirmView: React.FC = () => {
  const { t, tr } = useI18n();
  const [token] = useState<string>(() => extractMessagingOptInTokenFromUrl() ?? '');
  const [loading, setLoading] = useState(true);
  const [channel, setChannel] = useState<ExternalMessagingChannel | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError(t('messaging.optInConfirmInvalid'));
      setLoading(false);
      return;
    }
    if (confirmedOptInTokens.has(token)) {
      setLoading(false);
      return;
    }
    confirmedOptInTokens.add(token);

    let active = true;
    setLoading(true);
    apiPublicConfirmMessagingOptIn(token)
      .then((res) => {
        if (!active) return;
        setChannel(res.channel);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : t('messaging.optInConfirmInvalid'),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token, t]);

  const handleBackToApp = () => {
    if (typeof window !== 'undefined') {
      window.location.hash = '';
      if (window.location.search.includes('messaging_opt_in=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-50 via-teal-50/40 to-slate-100 p-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <BrandLogo className="h-11 w-11 rounded-2xl" />
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                Fahrschulen RoutePilot
              </h1>
              <p className="text-xs text-slate-500">{t('messaging.optInConfirmTitle')}</p>
            </div>
          </div>
          <LanguageSwitcher compact />
        </div>

        <div className="mt-6">
          {loading ? (
            <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs font-medium text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              <span>{t('messaging.optInConfirmLoading')}</span>
            </div>
          ) : error ? (
            <div className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
              <div className="flex items-center gap-2 font-bold">
                <ShieldAlert className="h-4 w-4 text-rose-700" />
                <span>{t('messaging.optInConfirmInvalid')}</span>
              </div>
              {error !== t('messaging.optInConfirmInvalid') && <p>{error}</p>}
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs leading-relaxed text-emerald-950">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-800">
                <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-700" />
                <span>
                  {channel === 'whatsapp'
                    ? t('messaging.whatsappLabel')
                    : channel === 'sms'
                      ? t('messaging.smsLabel')
                      : t('messaging.statusConfirmed')}
                </span>
              </div>
              <p>{t('messaging.optInConfirmSuccess')}</p>
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-800">
                <MessageSquareCheck className="h-3.5 w-3.5 shrink-0" />
                <span>{tr('STOP /')}{' '}{t('messaging.optOutStopBtn')}</span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleBackToApp}
            className="mt-4 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
          >
            {t('offer.openPortalBtn')}
          </button>
        </div>
      </div>

      <LegalFooter compact />
    </div>
  );
};
