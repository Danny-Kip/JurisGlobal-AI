"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api, ApiError } from "./api";
import { clearSession, getToken, setToken } from "./session";
import type { User } from "./types";

interface AuthState {
  user: User | null;
  token: string | null;
  loading: boolean;
  error: string | null;
  signIn: (token: string) => Promise<void>;
  signOut: () => void;
  setDefaultJurisdiction: (code: string) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

function isUser(value: unknown): value is User {
  if (!value || typeof value !== "object") return false;

  const candidate = value as Record<string, unknown>;
  const roles: User["role"][] = [
    "lawyer",
    "judge",
    "prosecutor",
    "researcher",
    "admin",
  ];

  return (
    typeof candidate.id === "string" &&
    typeof candidate.email === "string" &&
    typeof candidate.full_name === "string" &&
    typeof candidate.default_jurisdiction_code === "string" &&
    /^[A-Z]{2}$/.test(candidate.default_jurisdiction_code) &&
    roles.some((role) => role === candidate.role) &&
    Array.isArray(candidate.permissions) &&
    candidate.permissions.every((permission) => typeof permission === "string") &&
    typeof candidate.is_active === "boolean" &&
    typeof candidate.mfa_enabled === "boolean"
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setTokenState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(
    async (t: string | null, persist = false): Promise<Error | null> => {
      const currentRequestId = ++requestId.current;
      setLoading(true);
      setError(null);

      if (!t) {
        setUser(null);
        setTokenState(null);
        setLoading(false);
        return null;
      }

      try {
        const me = await api<unknown>("/api/auth/me", { token: t });
        if (!isUser(me)) {
          throw new Error("The server returned an invalid user profile.");
        }
        if (currentRequestId !== requestId.current) {
          return new Error("Authentication request was superseded.");
        }
        if (persist) setToken(t);
        setUser(me);
        setTokenState(t);
        return null;
      } catch (e) {
        if (currentRequestId !== requestId.current) {
          return e instanceof Error ? e : new Error("Unable to verify your session.");
        }

        if (e instanceof ApiError && e.status === 401) clearSession();
        setUser(null);
        setTokenState(null);
        const authError =
          e instanceof Error ? e : new Error("Unable to verify your session.");
        setError(authError.message);
        return authError;
      } finally {
        if (currentRequestId === requestId.current) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return load(getToken());
      return null;
    });

    return () => {
      active = false;
      requestId.current += 1;
    };
  }, [load]);

  const signIn = useCallback(
    async (t: string) => {
      const authError = await load(t, true);
      if (authError) throw authError;
    },
    [load],
  );

  const signOut = useCallback(() => {
    requestId.current += 1;
    clearSession();
    setUser(null);
    setTokenState(null);
    setError(null);
    setLoading(false);
  }, []);

  const setDefaultJurisdiction = useCallback(
    async (code: string) => {
      if (!token) throw new Error("Sign in to save your default country.");
      const updated = await api<unknown>("/api/auth/me/default-jurisdiction", {
        method: "PUT",
        token,
        body: { jurisdiction_code: code },
      });
      if (!isUser(updated)) {
        throw new Error("The server returned an invalid user profile.");
      }
      setUser(updated);
    },
    [token],
  );

  const value = useMemo(
    () => ({
      user,
      token,
      loading,
      error,
      signIn,
      signOut,
      setDefaultJurisdiction,
    }),
    [user, token, loading, error, signIn, signOut, setDefaultJurisdiction],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}