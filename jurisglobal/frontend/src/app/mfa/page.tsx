"use client";

import { QRCodeSVG } from "qrcode.react";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useRef, useState } from "react";
import { AuthShell } from "@/components/AuthShell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { clearSession, getPending, type Pending } from "@/lib/session";
import type { TokenResponse } from "@/lib/types";

interface Setup {
  secret: string;
  otpauth_uri: string;
}

export default function MfaPage() {
  const router = useRouter();
  const { signIn } = useAuth();
  const [pending, setPendingState] = useState<Pending | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Starting setup creates a new secret each time, so it must run only once.
  const started = useRef(false);

  useEffect(() => {
    const p = getPending();
    if (!p) {
      router.replace("/login");
      return;
    }
    setPendingState(p);
    if (p.stage === "mfa_setup" && !started.current) {
      started.current = true;
      api<Setup>("/api/auth/mfa/setup", { method: "POST", token: p.token })
        .then(setSetup)
        .catch((e) =>
          setError(
            e instanceof Error ? e.message : "Could not start setup. Sign in again.",
          ),
        );
    }
  }, [router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!pending) return;
    setError("");
    setBusy(true);
    const path =
      pending.stage === "mfa_setup"
        ? "/api/auth/mfa/enable"
        : "/api/auth/mfa/verify";
    try {
      const res = await api<TokenResponse>(path, {
        method: "POST",
        token: pending.token,
        body: { code },
      });
      await signIn(res.access_token);
      router.replace("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed");
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  if (!pending) return null;
  const isSetup = pending.stage === "mfa_setup";

  return (
    <AuthShell
      title={
        isSetup ? "Set up two-step verification" : "Enter your authentication code"
      }
      subtitle={
        isSetup
          ? "Scan the code with an authenticator app, then enter the 6-digit code it shows."
          : "Open your authenticator app and enter the current 6-digit code."
      }
    >
      {isSetup && setup && (
        <div className="mb-5 space-y-3">
          <div className="inline-block rounded-md border border-mist-200 bg-white p-3">
            <QRCodeSVG value={setup.otpauth_uri} size={168} />
          </div>
          <p className="text-xs text-slate-600">
            Cannot scan? Enter this key manually:{" "}
            <code className="break-all rounded bg-mist-100 px-1.5 py-0.5 text-[13px] text-ink">
              {setup.secret}
            </code>
          </p>
        </div>
      )}
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label htmlFor="code" className="label">
            Authentication code
          </label>
          <input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6,8}"
            required
            maxLength={8}
            className="input tracking-widest"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
        </div>
        <p
          role="alert"
          aria-live="polite"
          className="min-h-5 text-sm text-unverified"
        >
          {error}
        </p>
        <button
          type="submit"
          className="btn-primary w-full"
          disabled={busy || (isSetup && !setup)}
        >
          {busy ? "Checking…" : isSetup ? "Turn on and continue" : "Verify and continue"}
        </button>
      </form>
      <button
        type="button"
        className="mt-5 text-sm text-slate-600 underline underline-offset-2"
        onClick={() => {
          clearSession();
          router.replace("/login");
        }}
      >
        Back to sign in
      </button>
    </AuthShell>
  );
}