"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { AuthShell } from "@/components/AuthShell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { setPending } from "@/lib/session";
import type { TokenResponse } from "@/lib/types";

function isTokenResponse(value: unknown): value is TokenResponse {
  if (!value || typeof value !== "object") return false;

  const response = value as Record<string, unknown>;
  return (
    typeof response.access_token === "string" &&
    response.access_token.length > 0 &&
    typeof response.token_type === "string" &&
    response.token_type.toLowerCase() === "bearer" &&
    (response.stage === "full" ||
      response.stage === "mfa_pending" ||
      response.stage === "mfa_setup")
  );
}

export default function LoginPage() {
  const router = useRouter();
  const { signIn, signOut } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await api<unknown>("/api/auth/login", {
        method: "POST",
        body: { email: email.trim().toLowerCase(), password },
      });
      if (!isTokenResponse(res)) {
        throw new Error("The server returned an invalid sign-in response.");
      }

      if (res.stage === "full") {
        await signIn(res.access_token);
        router.replace("/dashboard");
      } else {
        signOut();
        setPending({ token: res.access_token, stage: res.stage });
        router.replace("/mfa");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Sign in"
      subtitle="Use your work email and password."
      authMode="login"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label htmlFor="email" className="label">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            required
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="password" className="label">
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            className="input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <p
          role="alert"
          aria-live="polite"
          className="min-h-5 text-sm text-unverified"
        >
          {error}
        </p>
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </AuthShell>
  );
}