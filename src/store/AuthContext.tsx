import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiAcceptStaffInvite,
  apiActivateStudentInvite,
  apiFetchMe,
  apiLogin,
  apiLogout,
  apiRegisterInstructor,
  type AuthSessionResponse,
  clearStoredAuthTokens,
  getStoredAuthToken,
  getStoredRefreshToken,
  refreshAuthSession,
  setOnUnauthorizedHandler,
  setStoredAuthToken,
  setStoredRefreshToken,
  setTargetInstructorHeader,
} from '../services/apiClient';
import type {
  AuthUser,
  RegisterInstructorResponseDto,
  SupportedLanguage,
} from '../types/api';

interface AuthContextValue {
  user: AuthUser | null;
  isAuthReady: boolean;
  login: (email: string, password: string, turnstileToken?: string) => Promise<AuthUser>;
  registerInstructor: (payload: {
    email: string;
    password: string;
    fullName: string;
    schoolName?: string;
    acceptTermsAndPrivacy: boolean;
    acceptDpaAvv: boolean;
  }) => Promise<RegisterInstructorResponseDto>;
  acceptStudentInvite: (payload: {
    token: string;
    email?: string;
    password: string;
    acceptStudentNotice: boolean;
  }) => Promise<AuthUser>;
  acceptStaffInvite: (payload: {
    token: string;
    fullName?: string;
    password: string;
    acceptTermsAndPrivacy: boolean;
  }) => Promise<AuthUser>;
  logout: () => void;
  refreshMe: () => Promise<void>;
  markOnboardingCompleted: (completedAt: string) => void;
  updatePreferredLanguage: (preferredLanguage: SupportedLanguage) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState<boolean>(
    () => !getStoredAuthToken() && !getStoredRefreshToken(),
  );

  const persistSession = useCallback((res: AuthSessionResponse): AuthUser => {
    setStoredAuthToken(res.accessToken || res.token);
    if (res.refreshToken) {
      setStoredRefreshToken(res.refreshToken);
    }
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    const rt = getStoredRefreshToken();
    clearStoredAuthTokens();
    setTargetInstructorHeader(null);
    setUser(null);
    if (rt) {
      void apiLogout(rt).catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      clearStoredAuthTokens();
      setTargetInstructorHeader(null);
      setUser(null);
    });
    return () => setOnUnauthorizedHandler(null);
  }, []);

  const refreshMe = useCallback(async () => {
    let token = getStoredAuthToken();
    if (!token && getStoredRefreshToken()) {
      token = await refreshAuthSession();
    }
    if (!token) {
      setUser(null);
      setIsAuthReady(true);
      return;
    }
    try {
      const res = await apiFetchMe();
      setUser(res.user);
    } catch {
      clearStoredAuthTokens();
      setUser(null);
    } finally {
      setIsAuthReady(true);
    }
  }, []);

  useEffect(() => {
    if (getStoredAuthToken() || getStoredRefreshToken()) {
      void refreshMe();
    }
  }, [refreshMe]);

  const login = useCallback(
    async (email: string, password: string, turnstileToken?: string): Promise<AuthUser> => {
      const res = await apiLogin(email, password, turnstileToken);
      return persistSession(res);
    },
    [persistSession],
  );

  const registerInstructor = useCallback(
    async (payload: {
      email: string;
      password: string;
      fullName: string;
      schoolName?: string;
      acceptTermsAndPrivacy: boolean;
      acceptDpaAvv: boolean;
    }): Promise<RegisterInstructorResponseDto> => {
      return apiRegisterInstructor(payload);
    },
    [],
  );

  const acceptStudentInvite = useCallback(
    async (payload: {
      token: string;
      email?: string;
      password: string;
      acceptStudentNotice: boolean;
    }): Promise<AuthUser> => {
      const res = await apiActivateStudentInvite(payload);
      return persistSession(res);
    },
    [persistSession],
  );

  const acceptStaffInvite = useCallback(
    async (payload: {
      token: string;
      fullName?: string;
      password: string;
      acceptTermsAndPrivacy: boolean;
    }): Promise<AuthUser> => {
      const res = await apiAcceptStaffInvite(payload);
      return persistSession(res);
    },
    [persistSession],
  );

  const markOnboardingCompleted = useCallback((completedAt: string) => {
    setUser((prev) => (prev ? { ...prev, onboardingCompletedAt: completedAt } : prev));
  }, []);

  const updatePreferredLanguage = useCallback((preferredLanguage: SupportedLanguage) => {
    setUser((prev) => (prev ? { ...prev, preferredLanguage } : prev));
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthReady,
        login,
        registerInstructor,
        acceptStudentInvite,
        acceptStaffInvite,
        logout,
        refreshMe,
        markOnboardingCompleted,
        updatePreferredLanguage,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
