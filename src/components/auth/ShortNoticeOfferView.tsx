import React, { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Loader2, MapPin, ShieldAlert } from 'lucide-react';
import { extractShortNoticeOfferTokenFromUrl } from '../../domain/authRoute';
import {
  ApiError,
  apiClaimShortNoticeOffer,
  apiGetShortNoticeOfferStatus,
} from '../../services/apiClient';
import { useI18n } from '../../store/I18nContext';
import type { ShortNoticeOfferStatusDto } from '../../types/api';
import { BrandLogo } from '../common/BrandLogo';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { LegalFooter } from '../legal/LegalFooter';

export { extractShortNoticeOfferTokenFromUrl };

export const ShortNoticeOfferView: React.FC = () => {
  const { t, formatDateLocalized, formatWeekdayShortLocalized } = useI18n();
  const [token] = useState<string>(() => extractShortNoticeOfferTokenFromUrl() ?? '');
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<ShortNoticeOfferStatusDto | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [claimedMessage, setClaimedMessage] = useState<string | null>(null);
  const [alreadyTakenMessage, setAlreadyTakenMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError('Kein Angebots-Token in der URL gefunden.');
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    apiGetShortNoticeOfferStatus(token)
      .then((res) => {
        if (!active) return;
        setStatus(res);
        if (res.alreadyTaken) {
          setAlreadyTakenMessage(res.message);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Dieser Angebotslink ist ungültig oder abgelaufen.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleClaim = async () => {
    if (!token) return;
    setClaiming(true);
    setError(null);
    try {
      const res = await apiClaimShortNoticeOffer(token);
      if (res.alreadyTaken) {
        setAlreadyTakenMessage(res.message);
      } else {
        setClaimedMessage(res.message);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setAlreadyTakenMessage(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : 'Termin konnte nicht übernommen werden.',
        );
      }
    } finally {
      setClaiming(false);
    }
  };

  const handleBackToApp = () => {
    if (typeof window !== 'undefined') {
      window.location.hash = '';
      if (window.location.search.includes('short_notice_offer=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
      window.location.reload();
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
              <p className="text-xs text-slate-500">{t('offer.shortNoticeTitle')}</p>
            </div>
          </div>
          <LanguageSwitcher compact persistToServer={false} />
        </div>

        <div className="mt-6">
          {loading ? (
            <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs font-medium text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
              <span>{t('offer.loadingText')}</span>
            </div>
          ) : error ? (
            <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
              <div className="flex items-start gap-2 font-semibold">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={handleBackToApp}
                className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {t('offer.openPortalBtn')}
              </button>
            </div>
          ) : claimedMessage ? (
            <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
              <div className="flex items-start gap-2 text-sm font-bold">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                <span>{t('offer.acceptedTitle')}</span>
              </div>
              <p className="text-xs text-emerald-800">{claimedMessage}</p>
              {status?.date && (
                <p className="text-slate-700">
                  <strong>{t('common.date')}:</strong>{' '}
                  {formatWeekdayShortLocalized(status.date)}, {formatDateLocalized(status.date)} ·{' '}
                  <span className="ltr-content">{status.startTime}–{status.endTime}</span>
                  <br />
                  <strong>{t('common.pickup')}:</strong> {status.pickupAddress || '—'}
                </p>
              )}
              <button
                type="button"
                onClick={handleBackToApp}
                className="w-full rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                {t('offer.openPortalBtn')}
              </button>
            </div>
          ) : alreadyTakenMessage ? (
            <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
              <div className="flex items-start gap-2 text-sm font-bold">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <span>{t('offer.alreadyTakenTitle')}</span>
              </div>
              <p className="leading-relaxed text-amber-900">{alreadyTakenMessage}</p>
              <button
                type="button"
                onClick={handleBackToApp}
                className="w-full rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {t('offer.openPortalBtn')}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {status?.studentFirstName && (
                <p className="text-sm text-slate-700">
                  {t('student.welcome', { name: status.studentFirstName })}
                </p>
              )}
              <p className="text-xs leading-relaxed text-slate-600">
                {t('offer.shortNoticeSubtitle')}
              </p>
              <div className="space-y-2 rounded-2xl border border-teal-200 bg-teal-50/50 p-4 text-xs text-slate-700">
                <div className="flex items-center gap-2 font-bold text-teal-900">
                  <CalendarClock className="h-4 w-4 shrink-0" />
                  <span>
                    {status?.date
                      ? `${formatWeekdayShortLocalized(status.date)}, ${formatDateLocalized(status.date)} · ${status.startTime}–${status.endTime}`
                      : t('offer.shortNoticeTitle')}
                  </span>
                </div>
                {status?.instructorName && (
                  <div>
                    <strong>{t('common.instructor')}:</strong> {status.instructorName}
                  </div>
                )}
                {status?.pickupAddress && (
                  <div className="flex items-start gap-1.5">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
                    <span>{status.pickupAddress}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={claiming}
                onClick={() => void handleClaim()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {claiming ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>{claiming ? t('offer.acceptingBtn') : t('offer.acceptBtn')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 w-full max-w-2xl">
        <LegalFooter />
      </div>
    </div>
  );
};
