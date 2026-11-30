import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  createConsentPreferences,
  getDefaultConsentPreferences,
  getLegalHashForDoc,
  loadStoredConsent,
  parseLegalRouteFromLocation,
  saveStoredConsent,
  type ConsentPreferences,
} from '../legal/consentStorage';
import {
  FALLBACK_LEGAL_DOCUMENTS,
  FALLBACK_OPERATOR_CONFIG,
} from '../legal/defaultLegalFallback';
import {
  apiAcceptConsents,
  apiGetLegalDocuments,
  apiGetMyConsents,
} from '../services/apiClient';
import type {
  LegalDocType,
  LegalDocumentDto,
  LegalOperatorConfigDto,
  MyConsentsResponseDto,
} from '../types/api';
import { useAuth } from './AuthContext';

export type ActiveLegalModalDoc = LegalDocType | 'personalized_dpa' | null;

interface LegalContextValue {
  consent: ConsentPreferences;
  isBannerOpen: boolean;
  isBannerExpanded: boolean;
  openConsentSettings: () => void;
  closeConsentBanner: () => void;
  acceptAllConsent: () => void;
  acceptNecessaryOnlyConsent: () => void;
  saveCustomConsent: (prefs: { externalMaps: boolean; externalSecurity: boolean }) => void;
  grantExternalMapsConsent: () => void;
  grantExternalSecurityConsent: () => void;
  operator: LegalOperatorConfigDto;
  documents: LegalDocumentDto[];
  isLoadingDocuments: boolean;
  activeDoc: ActiveLegalModalDoc;
  openLegalDocument: (docType: Exclude<ActiveLegalModalDoc, null>) => void;
  closeLegalDocument: () => void;
  myConsents: MyConsentsResponseDto | null;
  refreshPublicLegal: () => Promise<void>;
  refreshMyConsents: () => Promise<void>;
  acceptPendingConsents: (payload: {
    acceptTermsAndPrivacy?: boolean;
    acceptDpaAvv?: boolean;
    acceptStudentNotice?: boolean;
  }) => Promise<MyConsentsResponseDto>;
}

const LegalContext = createContext<LegalContextValue | null>(null);

export const LegalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthReady } = useAuth();

  const [consent, setConsent] = useState<ConsentPreferences>(() => {
    return loadStoredConsent() ?? getDefaultConsentPreferences();
  });
  const [isBannerOpen, setIsBannerOpen] = useState<boolean>(() => !loadStoredConsent());
  const [isBannerExpanded, setIsBannerExpanded] = useState<boolean>(false);

  const [operator, setOperator] = useState<LegalOperatorConfigDto>(FALLBACK_OPERATOR_CONFIG);
  const [documents, setDocuments] = useState<LegalDocumentDto[]>(FALLBACK_LEGAL_DOCUMENTS);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState<boolean>(false);

  const [activeDoc, setActiveDoc] = useState<ActiveLegalModalDoc>(() => {
    if (typeof window === 'undefined') return null;
    return parseLegalRouteFromLocation(window.location);
  });

  const [myConsents, setMyConsents] = useState<MyConsentsResponseDto | null>(null);

  const refreshPublicLegal = useCallback(async () => {
    setIsLoadingDocuments(true);
    try {
      const res = await apiGetLegalDocuments();
      if (res.operator) setOperator(res.operator);
      if (Array.isArray(res.documents) && res.documents.length > 0) {
        setDocuments(res.documents);
      }
    } catch {
      // Offline / API unreachable: fallback texts stay visible
    } finally {
      setIsLoadingDocuments(false);
    }
  }, []);

  const refreshMyConsents = useCallback(async () => {
    if (!user) {
      setMyConsents(null);
      return;
    }
    try {
      const res = await apiGetMyConsents();
      setMyConsents(res);
    } catch {
      // Keep non-blocking if transient error occurs
    }
  }, [user]);

  useEffect(() => {
    void refreshPublicLegal();
  }, [refreshPublicLegal]);

  useEffect(() => {
    if (!isAuthReady) return;
    if (user) {
      void refreshMyConsents();
    } else {
      setMyConsents(null);
    }
  }, [isAuthReady, user, refreshMyConsents]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleRouteChange = () => {
      const parsed = parseLegalRouteFromLocation(window.location);
      if (parsed) {
        setActiveDoc(parsed);
      }
    };
    window.addEventListener('hashchange', handleRouteChange);
    window.addEventListener('popstate', handleRouteChange);
    return () => {
      window.removeEventListener('hashchange', handleRouteChange);
      window.removeEventListener('popstate', handleRouteChange);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.body.classList.toggle('legal-modal-open', Boolean(activeDoc));
    return () => {
      document.body.classList.remove('legal-modal-open');
    };
  }, [activeDoc]);

  const acceptAllConsent = useCallback(() => {
    const saved = saveStoredConsent(createConsentPreferences('all'));
    setConsent(saved);
    setIsBannerOpen(false);
    setIsBannerExpanded(false);
  }, []);

  const acceptNecessaryOnlyConsent = useCallback(() => {
    const saved = saveStoredConsent(createConsentPreferences('necessary'));
    setConsent(saved);
    setIsBannerOpen(false);
    setIsBannerExpanded(false);
  }, []);

  const saveCustomConsent = useCallback(
    (prefs: { externalMaps: boolean; externalSecurity: boolean }) => {
      const saved = saveStoredConsent(createConsentPreferences(prefs));
      setConsent(saved);
      setIsBannerOpen(false);
      setIsBannerExpanded(false);
    },
    [],
  );

  const grantExternalMapsConsent = useCallback(() => {
    const saved = saveStoredConsent(
      createConsentPreferences({
        externalMaps: true,
        externalSecurity: consent.externalSecurity,
      }),
    );
    setConsent(saved);
    setIsBannerOpen(false);
  }, [consent.externalSecurity]);

  const grantExternalSecurityConsent = useCallback(() => {
    const saved = saveStoredConsent(
      createConsentPreferences({
        externalMaps: consent.externalMaps,
        externalSecurity: true,
      }),
    );
    setConsent(saved);
    setIsBannerOpen(false);
  }, [consent.externalMaps]);

  const openConsentSettings = useCallback(() => {
    setIsBannerExpanded(true);
    setIsBannerOpen(true);
  }, []);

  const closeConsentBanner = useCallback(() => {
    if (!consent.decided) return;
    setIsBannerOpen(false);
    setIsBannerExpanded(false);
  }, [consent.decided]);

  const openLegalDocument = useCallback((docType: Exclude<ActiveLegalModalDoc, null>) => {
    setActiveDoc(docType);
    if (typeof window !== 'undefined' && docType !== 'personalized_dpa') {
      const targetHash = getLegalHashForDoc(docType);
      if (window.location.hash !== targetHash) {
        try {
          window.history.replaceState(
            null,
            '',
            `${window.location.pathname}${window.location.search}${targetHash}`,
          );
        } catch {
          window.location.hash = targetHash;
        }
      }
    }
  }, []);

  const closeLegalDocument = useCallback(() => {
    setActiveDoc(null);
    if (typeof window !== 'undefined') {
      const parsed = parseLegalRouteFromLocation(window.location);
      if (parsed) {
        try {
          const params = new URLSearchParams(window.location.search);
          params.delete('legal');
          const nextSearch = params.toString() ? `?${params.toString()}` : '';
          const pathDoc = parseLegalRouteFromLocation({ pathname: window.location.pathname });
          const nextPath = pathDoc ? '/' : window.location.pathname;
          const hashDoc = parseLegalRouteFromLocation({ hash: window.location.hash });
          const nextHash = hashDoc ? '' : window.location.hash;
          window.history.replaceState(null, '', `${nextPath}${nextSearch}${nextHash}`);
        } catch {
          window.location.hash = '';
        }
      }
    }
  }, []);

  const acceptPendingConsents = useCallback(
    async (payload: {
      acceptTermsAndPrivacy?: boolean;
      acceptDpaAvv?: boolean;
      acceptStudentNotice?: boolean;
    }) => {
      const updated = await apiAcceptConsents(payload);
      setMyConsents(updated);
      return updated;
    },
    [],
  );

  const value = useMemo<LegalContextValue>(
    () => ({
      consent,
      isBannerOpen,
      isBannerExpanded,
      openConsentSettings,
      closeConsentBanner,
      acceptAllConsent,
      acceptNecessaryOnlyConsent,
      saveCustomConsent,
      grantExternalMapsConsent,
      grantExternalSecurityConsent,
      operator,
      documents,
      isLoadingDocuments,
      activeDoc,
      openLegalDocument,
      closeLegalDocument,
      myConsents,
      refreshPublicLegal,
      refreshMyConsents,
      acceptPendingConsents,
    }),
    [
      consent,
      isBannerOpen,
      isBannerExpanded,
      openConsentSettings,
      closeConsentBanner,
      acceptAllConsent,
      acceptNecessaryOnlyConsent,
      saveCustomConsent,
      grantExternalMapsConsent,
      grantExternalSecurityConsent,
      operator,
      documents,
      isLoadingDocuments,
      activeDoc,
      openLegalDocument,
      closeLegalDocument,
      myConsents,
      refreshPublicLegal,
      refreshMyConsents,
      acceptPendingConsents,
    ],
  );

  return <LegalContext.Provider value={value}>{children}</LegalContext.Provider>;
};

export function useLegal(): LegalContextValue {
  const ctx = useContext(LegalContext);
  if (!ctx) throw new Error('useLegal must be used within LegalProvider');
  return ctx;
}
