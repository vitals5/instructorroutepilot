import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
  WifiOff,
} from 'lucide-react';
import { extractAuthModeFromLocation } from '../../domain/authRoute';
import { getRoleBadgeClass, getRoleLabelDe } from '../../domain/roles';
import { APP_VERSION_INFO } from '../../domain/version';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import {
  API_BASE_URL,
  ApiError,
  apiCheckHealth,
  apiGetStaffInvite,
  apiGetStudentInvite,
  apiResendVerification,
  apiVerifyEmail,
  type StaffInviteInfo,
  type StudentInviteInfo,
} from '../../services/apiClient';
import { useAuth } from '../../store/AuthContext';
import { useI18n } from '../../store/I18nContext';
import { useLegal } from '../../store/LegalContext';
import { useToast } from '../../store/ToastContext';
import {
  BRAND_BENEFIT_ITEMS,
  BrandBanner,
  BrandBenefitBadge,
  BrandLogo,
} from '../common/BrandLogo';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { LegalFooter } from '../legal/LegalFooter';

const processedVerifyTokens = new Set<string>();

function extractVerifyTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  if (hash.includes('verify-email')) {
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const tok = new URLSearchParams(hash.slice(qIdx + 1)).get('token')?.trim();
      if (tok) return tok;
    }
  }
  const searchTok = new URLSearchParams(window.location.search)
    .get('verify_token')
    ?.trim();
  return searchTok || null;
}

function extractInviteTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  if (hash.includes('invite') && !hash.includes('staff-invite')) {
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const tok = new URLSearchParams(hash.slice(qIdx + 1)).get('token')?.trim();
      if (tok) return tok;
    }
  }
  const searchTok = new URLSearchParams(window.location.search).get('invite')?.trim();
  return searchTok || null;
}

function extractStaffInviteTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  if (hash.includes('staff-invite')) {
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const tok = new URLSearchParams(hash.slice(qIdx + 1)).get('token')?.trim();
      if (tok) return tok;
    }
  }
  const searchTok = new URLSearchParams(window.location.search)
    .get('staff_invite')
    ?.trim();
  return searchTok || null;
}

function generateStrongInvitePassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%';
  const all = upper + lower + digits + symbols;
  const arr = new Uint8Array(14);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i += 1) arr[i] = Math.floor(Math.random() * 256);
  }
  const chars = [
    upper[arr[0] % upper.length],
    lower[arr[1] % lower.length],
    digits[arr[2] % digits.length],
    symbols[arr[3] % symbols.length],
  ];
  for (let i = 4; i < 14; i += 1) {
    chars.push(all[arr[i] % all.length]);
  }
  return chars.join('');
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          'expired-callback'?: () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

export const AuthView: React.FC = () => {
  const { login, registerInstructor, acceptStudentInvite, acceptStaffInvite } = useAuth();
  const { t } = useI18n();
  const { consent, grantExternalSecurityConsent, openLegalDocument } = useLegal();
  const { pushToast } = useToast();
  const pwa = usePwaInstall();

  const [acceptTermsAndPrivacy, setAcceptTermsAndPrivacy] = useState(false);
  const [acceptDpaAvv, setAcceptDpaAvv] = useState(false);
  const [acceptStudentNotice, setAcceptStudentNotice] = useState(false);
  const [acceptStaffTerms, setAcceptStaffTerms] = useState(false);

  const [mode, setMode] = useState<'login' | 'register' | 'verify'>(() => {
    if (typeof window === 'undefined') return 'login';
    return extractAuthModeFromLocation(window.location) ?? 'login';
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);

  // Instructor email verification state (link token + 6-digit code)
  const [urlVerifyToken, setUrlVerifyToken] = useState<string | null>(() =>
    extractVerifyTokenFromUrl(),
  );
  const [urlVerifyStatus, setUrlVerifyStatus] = useState<
    'idle' | 'verifying' | 'success' | 'error'
  >(urlVerifyToken ? 'verifying' : 'idle');
  const [urlVerifyMsg, setUrlVerifyMsg] = useState('');
  const [verifyCode, setVerifyCode] = useState('');
  const [resendCooldownSec, setResendCooldownSec] = useState(0);
  const [resending, setResending] = useState(false);

  // Adaptive Cloudflare Turnstile support (shown only if backend requests captcha)
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileBoxRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  // Student one-time invite flow (#/invite?token=<token> or ?invite=<token>)
  const [inviteToken, setInviteToken] = useState<string | null>(() =>
    extractInviteTokenFromUrl(),
  );
  const [inviteLoading, setInviteLoading] = useState(Boolean(inviteToken));
  const [inviteInfo, setInviteInfo] = useState<StudentInviteInfo | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteConfirmPassword, setInviteConfirmPassword] = useState('');
  const [showInvitePassword, setShowInvitePassword] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Staff one-time invite flow (#/staff-invite?token=<token> or ?staff_invite=<token>)
  const [staffInviteToken, setStaffInviteToken] = useState<string | null>(() =>
    extractStaffInviteTokenFromUrl(),
  );
  const [staffInviteLoading, setStaffInviteLoading] = useState(Boolean(staffInviteToken));
  const [staffInviteInfo, setStaffInviteInfo] = useState<StaffInviteInfo | null>(null);
  const [staffInviteFullName, setStaffInviteFullName] = useState('');
  const [staffInvitePassword, setStaffInvitePassword] = useState('');
  const [staffInviteConfirmPassword, setStaffInviteConfirmPassword] = useState('');
  const [showStaffInvitePassword, setShowStaffInvitePassword] = useState(false);
  const [staffInviteError, setStaffInviteError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const syncRouteHash = () => {
      const nextStaff = extractStaffInviteTokenFromUrl();
      const nextInvite = extractInviteTokenFromUrl();
      setStaffInviteToken(nextStaff);
      if (!nextStaff) {
        setStaffInviteInfo(null);
        setStaffInviteError(null);
      }
      setInviteToken(nextInvite);
      if (!nextInvite) {
        setInviteInfo(null);
        setInviteError(null);
      }
      const nextMode = extractAuthModeFromLocation(window.location);
      if (nextMode) {
        setMode(nextMode);
      }
    };
    window.addEventListener('hashchange', syncRouteHash);
    return () => window.removeEventListener('hashchange', syncRouteHash);
  }, []);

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

  useEffect(() => {
    if (!inviteToken) {
      setInviteLoading(false);
      return;
    }
    let active = true;
    setInviteLoading(true);
    setInviteError(null);
    apiGetStudentInvite(inviteToken)
      .then((info) => {
        if (!active) return;
        setInviteInfo(info);
        setInviteEmail(info.email || '');
      })
      .catch((err) => {
        if (!active) return;
        setInviteError(
          err instanceof Error ? err.message : 'Einladungslink ist ungültig oder abgelaufen.',
        );
      })
      .finally(() => {
        if (active) setInviteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [inviteToken]);

  useEffect(() => {
    if (!staffInviteToken) {
      setStaffInviteLoading(false);
      return;
    }
    let active = true;
    setStaffInviteLoading(true);
    setStaffInviteError(null);
    apiGetStaffInvite(staffInviteToken)
      .then((info) => {
        if (!active) return;
        setStaffInviteInfo(info);
        setStaffInviteFullName(info.fullName || '');
      })
      .catch((err) => {
        if (!active) return;
        setStaffInviteError(
          err instanceof Error
            ? err.message
            : 'Mitarbeiter-Einladungslink ist ungültig oder abgelaufen.',
        );
      })
      .finally(() => {
        if (active) setStaffInviteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [staffInviteToken]);

  useEffect(() => {
    if (!urlVerifyToken) return;
    if (processedVerifyTokens.has(urlVerifyToken)) return;
    processedVerifyTokens.add(urlVerifyToken);

    let active = true;
    setUrlVerifyStatus('verifying');
    setUrlVerifyMsg('');

    apiVerifyEmail({ token: urlVerifyToken })
      .then((res) => {
        if (!active) return;
        setUrlVerifyStatus('success');
        setUrlVerifyMsg(res.message);
        if (res.email) setEmail(res.email);
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', window.location.pathname);
        }
      })
      .catch((err) => {
        if (!active) return;
        setUrlVerifyStatus('error');
        setUrlVerifyMsg(
          err instanceof Error
            ? err.message
            : 'Der Bestätigungslink ist ungültig oder abgelaufen.',
        );
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', window.location.pathname);
        }
      });

    return () => {
      active = false;
    };
  }, [urlVerifyToken]);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldownSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldownSec]);

  useEffect(() => {
    if (!turnstileSiteKey || mode !== 'login' || !consent.externalSecurity) return;
    let cancelled = false;

    const mountWidget = () => {
      if (cancelled || !turnstileBoxRef.current || !window.turnstile) return;
      if (turnstileWidgetIdRef.current) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // ignore cleanup failure
        }
        turnstileWidgetIdRef.current = null;
      }
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileBoxRef.current, {
        sitekey: turnstileSiteKey,
        callback: (tok: string) => setTurnstileToken(tok),
        'expired-callback': () => setTurnstileToken(''),
      });
    };

    if (window.turnstile) {
      mountWidget();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src*="challenges.cloudflare.com/turnstile"]',
      );
      if (existingScript) {
        existingScript.addEventListener('load', mountWidget);
      } else {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onload = mountWidget;
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [turnstileSiteKey, mode, consent.externalSecurity]);

  const clearInviteFromUrl = () => {
    setInviteToken(null);
    setInviteInfo(null);
    setInviteError(null);
    if (typeof window !== 'undefined') {
      if (window.location.hash.includes('invite') && !window.location.hash.includes('staff-invite')) {
        window.location.hash = '';
      }
      if (window.location.search.includes('invite=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  };

  const clearStaffInviteFromUrl = () => {
    setStaffInviteToken(null);
    setStaffInviteInfo(null);
    setStaffInviteError(null);
    if (typeof window !== 'undefined') {
      if (window.location.hash.includes('staff-invite')) {
        window.location.hash = '';
      }
      if (window.location.search.includes('staff_invite=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setErrorCode(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const loggedUser = await login(email.trim(), password, turnstileToken || undefined);
        pushToast('success', `Willkommen zurück, ${loggedUser.fullName}!`);
      } else if (mode === 'register') {
        if (password.length < 10) {
          setErrorMsg('Das Passwort muss mindestens 10 Zeichen lang sein.');
          setSubmitting(false);
          return;
        }
        if (!acceptTermsAndPrivacy || !acceptDpaAvv) {
          setErrorMsg(
            'Bitte bestätigen Sie die AGB, Datenschutzerklärung und den Auftragsverarbeitungsvertrag (AVV).',
          );
          setSubmitting(false);
          return;
        }
        const res = await registerInstructor({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
          schoolName: schoolName.trim() || undefined,
          acceptTermsAndPrivacy: true,
          acceptDpaAvv: true,
        });
        setPassword('');
        setSchoolName('');
        setVerifyCode('');
        setAcceptTermsAndPrivacy(false);
        setAcceptDpaAvv(false);
        setSuccessMsg(res.message);
        setMode('verify');
        pushToast('info', 'Bitte bestätigen Sie nun Ihre E-Mail-Adresse.');
      } else {
        const res = await apiVerifyEmail({
          email: email.trim(),
          code: verifyCode.replace(/[\s-]+/g, '').trim(),
        });
        setVerifyCode('');
        setMode('login');
        setSuccessMsg(res.message);
        pushToast('success', 'E-Mail-Adresse erfolgreich bestätigt.');
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorCode(err.code ?? null);
        if (err.requireCaptcha && err.turnstileSiteKey) {
          setTurnstileSiteKey(err.turnstileSiteKey);
          setTurnstileToken('');
          if (turnstileWidgetIdRef.current && window.turnstile) {
            try {
              window.turnstile.reset(turnstileWidgetIdRef.current);
            } catch {
              // ignore
            }
          }
        }
        if (err.retryAfterSec && mode === 'verify' && err.code === 'RATE_LIMITED') {
          setResendCooldownSec(err.retryAfterSec);
        }
        if (err.retryAfterSec && !err.message.includes('Sekunden') && !err.message.includes('Min.')) {
          const waitLabel =
            err.retryAfterSec >= 120
              ? `${Math.ceil(err.retryAfterSec / 60)} Min.`
              : `${err.retryAfterSec} Sek.`;
          setErrorMsg(`${err.message} (Bitte ${waitLabel} warten.)`);
        } else {
          setErrorMsg(err.message);
        }
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg('Bitte geben Sie zuerst Ihre E-Mail-Adresse ein.');
      return;
    }
    setErrorMsg(null);
    setErrorCode(null);
    setResending(true);
    try {
      const res = await apiResendVerification(cleanEmail);
      setSuccessMsg(res.message);
      setResendCooldownSec(res.cooldownSec ?? 60);
      pushToast('info', 'Bestätigungs-E-Mail wurde angefordert.');
    } catch (err) {
      if (err instanceof ApiError && err.retryAfterSec) {
        setResendCooldownSec(err.retryAfterSec);
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erneutes Senden der E-Mail ist fehlgeschlagen.',
      );
    } finally {
      setResending(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteToken) return;
    setErrorMsg(null);
    if (invitePassword.length < 10) {
      setErrorMsg('Das Passwort muss mindestens 10 Zeichen lang sein.');
      return;
    }
    if (invitePassword !== inviteConfirmPassword) {
      setErrorMsg('Die beiden Passwörter stimmen nicht überein.');
      return;
    }
    if (!acceptStudentNotice) {
      setErrorMsg(
        'Bitte akzeptieren Sie die AGB / Nutzungsbedingungen und bestätigen Sie die Datenschutzhinweise.',
      );
      return;
    }
    setSubmitting(true);
    try {
      const loggedUser = await acceptStudentInvite({
        token: inviteToken,
        email: inviteEmail.trim() || undefined,
        password: invitePassword,
        acceptStudentNotice: true,
      });
      if (typeof window !== 'undefined') {
        if (window.location.hash.includes('invite')) {
          window.location.hash = '';
        }
        if (window.location.search.includes('invite=')) {
          window.history.replaceState({}, '', window.location.pathname);
        }
      }
      pushToast('success', `Zugang aktiviert — willkommen, ${loggedUser.fullName}!`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Einladung konnte nicht angenommen werden.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptStaffInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffInviteToken) return;
    setErrorMsg(null);
    if (staffInvitePassword.length < 10) {
      setErrorMsg('Das Passwort muss mindestens 10 Zeichen lang sein.');
      return;
    }
    if (staffInvitePassword !== staffInviteConfirmPassword) {
      setErrorMsg('Die beiden Passwörter stimmen nicht überein.');
      return;
    }
    if (!acceptStaffTerms) {
      setErrorMsg('Bitte akzeptieren Sie die AGB & Nutzungsbedingungen sowie die Datenschutzerklärung.');
      return;
    }
    setSubmitting(true);
    try {
      const loggedUser = await acceptStaffInvite({
        token: staffInviteToken,
        fullName: staffInviteFullName.trim() || undefined,
        password: staffInvitePassword,
        acceptTermsAndPrivacy: true,
      });
      clearStaffInviteFromUrl();
      pushToast('success', `Mitarbeiter-Zugang aktiviert — willkommen, ${loggedUser.fullName}!`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Mitarbeiter-Einladung konnte nicht angenommen werden.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="irp-auth-bg flex min-h-screen flex-col items-center justify-center p-4 sm:p-6">
      <main className="flex w-full flex-col items-center">
        <div className="mb-4 w-full max-w-md lg:hidden">
          <BrandBanner />
        </div>

      <div className="grid w-full max-w-5xl grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-10">
        <div className="hidden flex-col gap-4 lg:col-span-6 lg:flex">
          <BrandBanner />
          <div className="grid grid-cols-1 gap-3">
            {BRAND_BENEFIT_ITEMS.map((item) => (
              <div
                key={item.variant}
                className="flex items-center gap-3.5 rounded-2xl border border-slate-200/85 bg-white/90 px-4 py-3 shadow-xs backdrop-blur-xs"
              >
                <BrandBenefitBadge variant={item.variant} className="h-14 w-14 shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#072f53]">{item.title}</div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    {item.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
            <span className="rounded-full border border-emerald-200/80 bg-emerald-50/85 px-3 py-1 text-emerald-800">
              DSGVO-konform (EU-Server)
            </span>
            <span className="rounded-full border border-[#2a7787]/25 bg-[#13d3c6]/10 px-3 py-1 text-[#072f53]">
              KI &amp; B197-Logik
            </span>
            <span className="rounded-full border border-sky-200/80 bg-sky-50/85 px-3 py-1 text-sky-800">
              iCal (.ics) &amp; OSRM
            </span>
          </div>
        </div>

        <div className="mx-auto w-full max-w-md overflow-hidden rounded-3xl border border-slate-200/90 bg-white/95 shadow-xl backdrop-blur-sm lg:col-span-6">
          <div className="h-1.5 w-full bg-gradient-to-r from-[#072f53] via-[#2a7787] to-[#13d3c6]" />
          <div className="p-6 sm:p-8">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="sr-only">Fahrschulen RoutePilot</h1>
                <BrandLogo variant="horizontal" className="h-11 w-auto" />
                <div className="flex items-center gap-2">
                  <LanguageSwitcher compact persistToServer={false} />
                  <a
                    href="./landing.html"
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 transition hover:border-teal-300 hover:bg-teal-50"
                  >
                    Produktübersicht
                  </a>
                </div>
              </div>
              <p className="text-xs font-medium text-slate-500">
                {t('auth.brandTagline')}
              </p>
            </div>

            <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-200/80 bg-gradient-to-r from-slate-50 to-teal-50/40 px-3 py-2 text-xs">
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

        {urlVerifyToken ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs font-semibold text-teal-900">
              <MailCheck className="h-4 w-4 text-teal-700" />
              <span>E-Mail-Bestätigung</span>
            </div>

            {urlVerifyStatus === 'verifying' ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Prüfe Bestätigungslink…
              </div>
            ) : urlVerifyStatus === 'success' ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-medium text-emerald-900">
                  {urlVerifyMsg}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUrlVerifyToken(null);
                    setUrlVerifyStatus('idle');
                    setMode('login');
                    setSuccessMsg(urlVerifyMsg);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Jetzt anmelden</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                  {urlVerifyMsg || 'Der Bestätigungslink ist ungültig oder abgelaufen.'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUrlVerifyToken(null);
                    setUrlVerifyStatus('idle');
                    setMode('verify');
                  }}
                  className="w-full rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  6-stelligen Code eingeben oder Link neu anfordern
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUrlVerifyToken(null);
                    setUrlVerifyStatus('idle');
                    setMode('login');
                  }}
                  className="w-full rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Zur Anmeldung
                </button>
              </div>
            )}
          </div>
        ) : staffInviteToken ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/75 px-3.5 py-2.5 text-xs font-semibold text-indigo-950">
              <Users className="h-4 w-4 text-indigo-700" />
              <span>Mitarbeiter-Einladung annehmen</span>
            </div>

            {staffInviteLoading ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Prüfe Mitarbeiter-Einladung…
              </div>
            ) : staffInviteError || !staffInviteInfo ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                  {staffInviteError || 'Einladungslink ist ungültig oder abgelaufen.'}
                </div>
                <button
                  type="button"
                  onClick={clearStaffInviteFromUrl}
                  className="w-full rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Zur normalen Anmeldung
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleAcceptStaffInvite(e)} className="space-y-4">
                <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Fahrschule: <strong>{staffInviteInfo.schoolName}</strong>
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${getRoleBadgeClass(staffInviteInfo.role)}`}
                    >
                      {getRoleLabelDe(staffInviteInfo.role)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Konto-E-Mail: <span className="font-mono">{staffInviteInfo.email}</span>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Ihr Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={staffInviteFullName}
                    onChange={(e) => setStaffInviteFullName(e.target.value)}
                    placeholder="Vor- und Nachname"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Neues Passwort (mind. 10 Zeichen)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const pw = generateStrongInvitePassword();
                        setStaffInvitePassword(pw);
                        setStaffInviteConfirmPassword(pw);
                        setShowStaffInvitePassword(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Sicheres Passwort generieren</span>
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type={showStaffInvitePassword ? 'text' : 'password'}
                      required
                      minLength={10}
                      maxLength={128}
                      autoComplete="new-password"
                      value={staffInvitePassword}
                      onChange={(e) => setStaffInvitePassword(e.target.value)}
                      placeholder="Mindestens 10 Zeichen"
                      className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowStaffInvitePassword((v) => !v)}
                      title={showStaffInvitePassword ? 'Verbergen' : 'Anzeigen'}
                      className="rounded-xl border border-slate-300 px-2.5 text-slate-600 hover:bg-slate-50"
                    >
                      {showStaffInvitePassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                    {staffInvitePassword && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard
                            .writeText(staffInvitePassword)
                            .then(() =>
                              pushToast('success', 'Passwort in Zwischenablage kopiert.'),
                            )
                            .catch(() => {});
                        }}
                        title="Passwort kopieren"
                        className="rounded-xl border border-slate-300 px-2.5 text-slate-600 hover:bg-slate-50"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Passwort wiederholen
                  </label>
                  <input
                    type={showStaffInvitePassword ? 'text' : 'password'}
                    required
                    minLength={10}
                    maxLength={128}
                    autoComplete="new-password"
                    value={staffInviteConfirmPassword}
                    onChange={(e) => setStaffInviteConfirmPassword(e.target.value)}
                    placeholder="Passwort bestätigen"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <p className="text-[11px] leading-relaxed text-slate-600">
                    Ihr Konto wird der Fahrschule <strong>{staffInviteInfo.schoolName}</strong>{' '}
                    zugeordnet (der Auftragsverarbeitungsvertrag nach Art. 28 DSGVO besteht für
                    die Fahrschule als Mandant).
                  </p>
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      checked={acceptStaffTerms}
                      onChange={(e) => setAcceptStaffTerms(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span>
                      Ich akzeptiere die{' '}
                      <button
                        type="button"
                        onClick={() => openLegalDocument('terms')}
                        className="font-semibold text-teal-700 underline hover:text-teal-900"
                      >
                        AGB &amp; Nutzungsbedingungen
                      </button>{' '}
                      und habe die{' '}
                      <button
                        type="button"
                        onClick={() => openLegalDocument('privacy')}
                        className="font-semibold text-teal-700 underline hover:text-teal-900"
                      >
                        Datenschutzerklärung
                      </button>{' '}
                      zur Kenntnis genommen. *
                    </span>
                  </label>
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
                    {submitting ? t('common.loading') : t('auth.submitStaffActivate')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={clearStaffInviteFromUrl}
                  className="w-full text-center text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  {t('auth.backToLogin')}
                </button>
              </form>
            )}
          </div>
        ) : inviteToken ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs font-semibold text-teal-900">
              <KeyRound className="h-4 w-4 text-teal-700" />
              <span>{t('auth.tabStudentActivate')}</span>
            </div>

            {inviteLoading ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Prüfe Einladungslink…
              </div>
            ) : inviteError || !inviteInfo ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                  {inviteError || 'Einladungslink ist ungültig oder abgelaufen.'}
                </div>
                <button
                  type="button"
                  onClick={clearInviteFromUrl}
                  className="w-full rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Zur normalen Anmeldung
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleAcceptInvite(e)} className="space-y-4">
                <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                  Einladung für <strong>{inviteInfo.studentName}</strong>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    E-Mail-Adresse für Ihren Login
                  </label>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="name@beispiel.de"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Neues Passwort (mind. 10 Zeichen)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const pw = generateStrongInvitePassword();
                        setInvitePassword(pw);
                        setInviteConfirmPassword(pw);
                        setShowInvitePassword(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Sicheres Passwort generieren</span>
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type={showInvitePassword ? 'text' : 'password'}
                      required
                      minLength={10}
                      maxLength={128}
                      autoComplete="new-password"
                      value={invitePassword}
                      onChange={(e) => setInvitePassword(e.target.value)}
                      placeholder="Mindestens 10 Zeichen"
                      className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowInvitePassword((v) => !v)}
                      title={showInvitePassword ? 'Verbergen' : 'Anzeigen'}
                      className="rounded-xl border border-slate-300 px-2.5 text-slate-600 hover:bg-slate-50"
                    >
                      {showInvitePassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                    {invitePassword && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard
                            .writeText(invitePassword)
                            .then(() => pushToast('success', 'Passwort in Zwischenablage kopiert.'))
                            .catch(() => {});
                        }}
                        title="Passwort kopieren"
                        className="rounded-xl border border-slate-300 px-2.5 text-slate-600 hover:bg-slate-50"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Passwort wiederholen
                  </label>
                  <input
                    type={showInvitePassword ? 'text' : 'password'}
                    required
                    minLength={10}
                    maxLength={128}
                    autoComplete="new-password"
                    value={inviteConfirmPassword}
                    onChange={(e) => setInviteConfirmPassword(e.target.value)}
                    placeholder="Passwort bestätigen"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <p className="leading-relaxed">
                    <strong>Datenschutzhinweis (Art. 13/14 DSGVO):</strong> Verantwortliche Stelle
                    für Ihre Ausbildungsplanung ist{' '}
                    <strong>{inviteInfo.instructorName || 'Ihr Fahrlehrer / Ihre Fahrschule'}</strong>.
                    Fahrschulen RoutePilot verarbeitet Ihre Daten im Auftrag Ihres Fahrlehrers
                    ausschließlich zur Termin- und Routenplanung auf EU-Servern.
                  </p>
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      checked={acceptStudentNotice}
                      onChange={(e) => setAcceptStudentNotice(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span>
                      Ich akzeptiere die{' '}
                      <button
                        type="button"
                        onClick={() => openLegalDocument('terms')}
                        className="font-semibold text-teal-700 underline hover:text-teal-900"
                      >
                        AGB &amp; Nutzungsbedingungen
                      </button>{' '}
                      (soweit für Fahrschüler einschlägig) und habe die{' '}
                      <button
                        type="button"
                        onClick={() => openLegalDocument('privacy')}
                        className="font-semibold text-teal-700 underline hover:text-teal-900"
                      >
                        Datenschutzerklärung
                      </button>{' '}
                      sowie den Hinweis zur Datenverarbeitung zur Kenntnis genommen. *
                    </span>
                  </label>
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
                  <span>{submitting ? t('common.loading') : t('auth.submitStudentActivate')}</span>
                </button>

                <button
                  type="button"
                  onClick={clearInviteFromUrl}
                  className="w-full text-center text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  {t('auth.backToLogin')}
                </button>
              </form>
            )}
          </div>
        ) : (
          <>
            <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                  setErrorCode(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>{t('auth.tabLogin')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMsg(null);
                  setErrorCode(null);
                  setSuccessMsg(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                  mode === 'register' || mode === 'verify'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{t('auth.tabRegister')}</span>
              </button>
            </div>

            {successMsg && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                {successMsg}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {t('auth.fullNameLabel')}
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
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {t('auth.schoolNameLabel')} ({t('common.optional')})
                    </label>
                    <input
                      type="text"
                      value={schoolName}
                      onChange={(e) => setSchoolName(e.target.value)}
                      placeholder="z. B. Fahrschule Mustermann GmbH"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Sie starten automatisch als eigener Fahrschul-Mandant und können später
                      weitere Fahrlehrer oder eine Bürokraft einladen.
                    </p>
                  </div>
                </>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {t('auth.emailLabel')}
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

              {mode === 'verify' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    6-stelliger Bestätigungscode aus der E-Mail
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={8}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-center font-mono text-lg font-bold tracking-[0.35em] focus:border-teal-600 focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {t('auth.passwordLabel')}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={mode === 'register' ? 10 : 1}
                    maxLength={128}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'register' ? 'Mindestens 10 Zeichen' : '••••••••'}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              )}

              {mode === 'register' && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      checked={acceptTermsAndPrivacy}
                      onChange={(e) => setAcceptTermsAndPrivacy(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span>
                      Ich akzeptiere die{' '}
                      <button
                        type="button"
                        onClick={() => openLegalDocument('terms')}
                        className="font-semibold text-teal-700 underline hover:text-teal-900"
                      >
                        AGB &amp; Nutzungsbedingungen
                      </button>{' '}
                      und habe die{' '}
                      <button
                        type="button"
                        onClick={() => openLegalDocument('privacy')}
                        className="font-semibold text-teal-700 underline hover:text-teal-900"
                      >
                        Datenschutzerklärung
                      </button>{' '}
                      zur Kenntnis genommen. *
                    </span>
                  </label>

                  <label className="flex cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      checked={acceptDpaAvv}
                      onChange={(e) => setAcceptDpaAvv(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span>
                      Ich schließe als Verantwortlicher den{' '}
                      <button
                        type="button"
                        onClick={() => openLegalDocument('dpa_avv')}
                        className="font-semibold text-teal-700 underline hover:text-teal-900"
                      >
                        Auftragsverarbeitungsvertrag (AVV nach Art. 28 DSGVO)
                      </button>{' '}
                      verbindlich mit dem Plattform-Betreiber ab. *
                    </span>
                  </label>
                </div>
              )}

              {mode === 'login' && turnstileSiteKey && (
                consent.externalSecurity ? (
                  <div className="flex justify-center rounded-xl border border-slate-200 bg-slate-50 p-2">
                    <div ref={turnstileBoxRef} />
                  </div>
                ) : (
                  <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="font-semibold">Sicherheitsprüfung erforderlich (Turnstile)</p>
                    <p className="leading-relaxed text-amber-800">
                      Zum Schutz vor automatisierten Anmeldeversuchen wird Cloudflare Turnstile
                      benötigt. Ohne Einwilligung wird das externe Widget nicht geladen.
                    </p>
                    <button
                      type="button"
                      onClick={grantExternalSecurityConsent}
                      className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                    >
                      Sicherheitsprüfung (Cloudflare Turnstile) laden
                    </button>
                  </div>
                )
              )}

              {errorMsg && (
                <div className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                  <div>{errorMsg}</div>
                  {errorCode === 'EMAIL_NOT_VERIFIED' && mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setErrorCode(null);
                        setMode('verify');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-900 hover:bg-rose-100"
                    >
                      <MailCheck className="h-3.5 w-3.5" />
                      <span>Bestätigungscode eingeben / E-Mail erneut senden</span>
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-800 disabled:opacity-50"
              >
                {mode === 'verify' ? (
                  <MailCheck className="h-4 w-4" />
                ) : (
                  <Lock className="h-4 w-4" />
                )}
                <span>
                  {submitting
                    ? t('auth.submitLoggingIn')
                    : mode === 'login'
                      ? t('auth.submitLogin')
                      : mode === 'register'
                        ? t('auth.submitRegister')
                        : t('auth.verifySubmit')}
                </span>
              </button>

              {mode === 'verify' && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={resending || resendCooldownSec > 0}
                    onClick={() => void handleResendVerification()}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 disabled:text-slate-400"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {resendCooldownSec > 0
                        ? `Erneut senden in ${resendCooldownSec}s`
                        : 'Bestätigungs-E-Mail erneut senden'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setErrorCode(null);
                      setMode('login');
                    }}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800"
                  >
                    Zur Anmeldung
                  </button>
                </div>
              )}
            </form>

            <div className="mt-5 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
              {mode === 'login' ? (
                <>
                  <strong>Für Fahrschüler:</strong> Ihre Zugangsdaten oder Ihren persönlichen
                  Einladungslink erhalten Sie direkt von Ihrem Fahrlehrer. Admins und Fahrlehrer
                  melden sich ebenfalls hier an.
                </>
              ) : mode === 'register' ? (
                <div className="space-y-1.5">
                  <div>
                    Nach der Registrierung erhalten Sie eine Bestätigungs-E-Mail (Link &amp;
                    6-stelliger Code). Erst danach ist Ihr Fahrlehrer-Konto mit Starter-Fuhrpark
                    freigeschaltet.
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setErrorCode(null);
                      setMode('verify');
                    }}
                    className="font-semibold text-teal-700 hover:underline"
                  >
                    Bereits registriert? Bestätigungscode eingeben →
                  </button>
                </div>
              ) : (
                <>
                  Klicken Sie in der E-Mail direkt auf den Bestätigungslink oder geben Sie oben
                  den 6-stelligen Code ein (maximal 5 Versuche).
                </>
              )}
            </div>
          </>
        )}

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
      </div>

      <div className="mt-5 grid w-full max-w-md grid-cols-3 gap-2 lg:hidden">
        {BRAND_BENEFIT_ITEMS.map((item) => (
          <div
            key={item.variant}
            className="flex flex-col items-center rounded-2xl border border-slate-200/80 bg-white/90 px-2 py-2.5 text-center shadow-2xs"
          >
            <BrandBenefitBadge variant={item.variant} className="h-11 w-11" />
            <span className="mt-1.5 text-[10.5px] font-bold leading-tight text-[#072f53]">
              {item.title}
            </span>
          </div>
        ))}
      </div>
      </main>

      <div className="w-full max-w-3xl">
        <LegalFooter compact />
      </div>
    </div>
  );
};
