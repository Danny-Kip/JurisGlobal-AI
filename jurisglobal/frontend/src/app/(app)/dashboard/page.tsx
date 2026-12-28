"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import { ADMIN_ITEMS, NAV_ITEMS, allowed } from "@/lib/nav";
import { ROLE_LABELS, type User } from "@/lib/types";

interface CaseStats {
  case_files: number;
}

type CaseStatsResult =
  | { key: string; caseFiles: number }
  | { key: string; error: string };

const INTRO: Record<User["role"], string> = {
  lawyer:
    "Build case files, research legislation and precedent, and prepare defence and prosecution analysis.",
  prosecutor:
    "Build prosecution files, map evidence to the elements of each offence, and find evidential gaps.",
  judge:
    "Review assigned cases and prepare neutral analysis. Findings and orders always remain yours.",
  researcher:
    "Search legislation and judgments, and prepare comparative studies.",
  admin: "Manage users, legal sources and system settings.",
};

export default function DashboardPage() {
  const { user, token } = useAuth();
  const [caseStatsResult, setCaseStatsResult] = useState<CaseStatsResult | null>(null);

  const canReadCases = Boolean(user?.permissions.includes("cases:read"));
  const caseStatsKey = `${user?.id ?? ""}:${canReadCases}`;
  const currentCaseStats =
    caseStatsResult?.key === caseStatsKey ? caseStatsResult : null;
  const caseStatsLoading = Boolean(token && canReadCases && !currentCaseStats);

  useEffect(() => {
    let active = true;
    if (!token || !canReadCases) {
      return () => {
        active = false;
      };
    }

    void api<CaseStats>("/api/cases/stats", { token })
      .then((stats) => {
        if (active) {
          setCaseStatsResult({ key: caseStatsKey, caseFiles: stats.case_files });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setCaseStatsResult({
            key: caseStatsKey,
            error: error instanceof Error ? error.message : "Unable to load case count.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [token, canReadCases, caseStatsKey]);

  if (!user) return null;

  const stats = [
    {
      label: "Case files",
      value: caseStatsLoading
        ? "Loading..."
        : currentCaseStats && "caseFiles" in currentCaseStats
          ? currentCaseStats.caseFiles
          : "—",
      note:
        currentCaseStats && "error" in currentCaseStats
          ? currentCaseStats.error
          : canReadCases
            ? "Your case files"
            : "Not available for your role",
    },
    { label: "Legal authorities", value: "—", note: "Available in Phase 2" },
    { label: "Research reports", value: "—", note: "Available in Phase 6" },
    { label: "Pending analysis", value: "—", note: "Available in Phase 4" },
  ];

  const modules = [
    ...allowed(NAV_ITEMS, user.permissions),
    ...allowed(ADMIN_ITEMS, user.permissions),
  ].filter((i) => i.href !== "/dashboard");
  const firstName = user.full_name.split(" ")[0];

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <section className="rounded-xl bg-navy-900 px-6 py-8 text-white md:px-10 md:py-10">
        <p className="text-sm text-gold-400">{ROLE_LABELS[user.role]}</p>
        <h1 className="mt-2 font-serif text-3xl leading-tight md:text-4xl">
          Welcome, {firstName}
        </h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-white/75">
          {INTRO[user.role]}
        </p>
      </section>

      <section aria-labelledby="overview">
        <h2 id="overview" className="font-serif text-xl text-navy-900">
          Overview
        </h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((s) => (
            <li key={s.label} className="panel">
              <p className="text-sm text-slate-600">{s.label}</p>
              <p className="mt-2 font-serif text-3xl text-navy-900">{s.value}</p>
              <p className="mt-1 text-xs text-slate-500">{s.note}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="modules">
        <h2 id="modules" className="font-serif text-xl text-navy-900">
          Your modules
        </h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {modules.map((m) => (
            <li key={m.href} className="panel flex items-center justify-between py-3">
              <span className="text-[15px] text-ink">{m.label}</span>
              <span
                className={`text-xs ${m.ready ? "text-verified" : "text-slate-500"}`}
              >
                {m.ready ? "Available" : `Phase ${m.phase}`}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-labelledby="account">
        <h2 id="account" className="font-serif text-xl text-navy-900">
          Your account
        </h2>
        <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-slate-500">Email</dt>
          <dd>{user.email}</dd>
          <dt className="text-slate-500">Role</dt>
          <dd>{ROLE_LABELS[user.role]}</dd>
          <dt className="text-slate-500">Two-step verification</dt>
          <dd>{user.mfa_enabled ? "On" : "Off"}</dd>
        </dl>
      </section>
    </div>
  );
}