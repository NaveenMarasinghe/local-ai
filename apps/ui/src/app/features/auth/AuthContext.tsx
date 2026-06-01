import React, { createContext, useContext, useEffect, useState } from 'react';
import { setAuthToken, setOnUnauthorized } from '../../shared/api/httpClient';

export interface AuthUser {
  userId: string;
  email: string;
  roles: string[];
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  login: (token: string, user: AuthUser) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SESSION_TOKEN_KEY = 'local_ai_token';
const SESSION_USER_KEY = 'local_ai_user';

function parseJwt(token: string): { sub: string; email: string; roles: string } | null {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64);
    return JSON.parse(json) as { sub: string; email: string; roles: string };
  } catch {
    return null;
  }
}

function isTokenExpired(token: string): boolean {
  const payload = parseJwt(token);
  if (!payload) return true;
  const exp = (payload as unknown as { exp?: number }).exp;
  if (!exp) return false;
  return Date.now() >= exp * 1000;
}

function loadSession(): { token: string | null; user: AuthUser | null } {
  try {
    const token = sessionStorage.getItem(SESSION_TOKEN_KEY);
    const userJson = sessionStorage.getItem(SESSION_USER_KEY);
    if (token && userJson && !isTokenExpired(token)) {
      const user = JSON.parse(userJson) as AuthUser;
      return { token, user };
    }
  } catch {
    /* ignore */
  }
  sessionStorage.removeItem(SESSION_TOKEN_KEY);
  sessionStorage.removeItem(SESSION_USER_KEY);
  return { token: null, user: null };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [{ token, user }, setSession] = useState<{ token: string | null; user: AuthUser | null }>(loadSession);

  // Restore httpClient auth header from session on mount
  useState(() => {
    if (token) setAuthToken(token);
  });

  // Register the 401 handler so any axios call auto-logs out
  useEffect(() => {
    setOnUnauthorized(() => {
      sessionStorage.removeItem(SESSION_TOKEN_KEY);
      sessionStorage.removeItem(SESSION_USER_KEY);
      setAuthToken(null);
      setSession({ token: null, user: null });
    });
  }, []);

  const login = (newToken: string, newUser: AuthUser) => {
    sessionStorage.setItem(SESSION_TOKEN_KEY, newToken);
    sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(newUser));
    setAuthToken(newToken);
    setSession({ token: newToken, user: newUser });
  };

  const logout = () => {
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(SESSION_USER_KEY);
    setAuthToken(null);
    setSession({ token: null, user: null });
  };

  return (
    <AuthContext.Provider value={{ user, token, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export { parseJwt };
