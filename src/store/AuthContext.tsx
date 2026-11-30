import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetchMe,
  apiLogin,
  apiRegisterInstructor,
  getStoredAuthToken,
  setOnUnauthorizedHandler,
  setStoredAuthToken,
} from '../services/apiClient';
import type { AuthUser } from '../types/api';

interface AuthContextValue {
  user: AuthUser | null;
  isAuthReady: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  registerInstructor: (payload: {
    email: string;
    password: string;
    fullName: string;
  }) => Promise<AuthUser>;
  logout: () => void;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);

  const logout = useCallback(() => {
    setStoredAuthToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setOnUnauthorizedHandler(logout);
    return () => setOnUnauthorizedHandler(null);
  }, [logout]);

  const refreshMe = useCallback(async () => {
    const token = getStoredAuthToken();
    if (!token) {
      setUser(null);
      setIsAuthReady(true);
      return;
    }
    try {
      const res = await apiFetchMe();
      setUser(res.user);
    } catch {
      setStoredAuthToken(null);
      setUser(null);
    } finally {
      setIsAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (email: string, password: string): Promise<AuthUser> => {
    const res = await apiLogin(email, password);
    setStoredAuthToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const registerInstructor = useCallback(
    async (payload: { email: string; password: string; fullName: string }): Promise<AuthUser> => {
      const res = await apiRegisterInstructor(payload);
      setStoredAuthToken(res.token);
      setUser(res.user);
      return res.user;
    },
    [],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthReady,
        login,
        registerInstructor,
        logout,
        refreshMe,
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
