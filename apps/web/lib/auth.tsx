'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api';
import type { Me } from './types';

type MeResponse = { user?: Me; mfaPending?: boolean };

type AuthState = {
  user: Me | null;
  mfaPending: boolean;
  loading: boolean;
  refresh: () => Promise<Me | null>;
  setUser: (user: Me | null) => void;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

export async function fetchMe(): Promise<MeResponse> {
  try {
    return await api.get<MeResponse>('/auth/me');
  } catch {
    return {};
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [mfaPending, setMfaPending] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const res = await fetchMe();
    setUser(res.user ?? null);
    setMfaPending(Boolean(res.mfaPending));
    setLoading(false);
    return res.user ?? null;
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => undefined);
    setUser(null);
    window.location.href = '/login';
  }, []);

  return <AuthContext.Provider value={{ user, mfaPending, loading, refresh, setUser, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fora do AuthProvider');
  return ctx;
}

/** Usuário garantido: só use dentro do AppShell, que redireciona quem não está logado. */
export function useMe() {
  const { user } = useAuth();
  return user as Me;
}

/** `next` seguro: só caminhos internos. */
export function safeNext(value: string | null | undefined, fallback = '/dashboard') {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  return value;
}
