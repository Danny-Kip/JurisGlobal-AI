"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface CaseFile {
  id: number;
  title: string;
  case_number: string | null;
  case_type: string | null;
  jurisdiction_code: string | null;
  jurisdiction_area: string | null;
  court: string | null;
  offence: string | null;
  status: "open" | "closed" | "archived";
  documents: {
    id: number;
    original_filename: string;
    file_size: number;
  }[];
  created_at: string;
  updated_at: string;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(date);
}

export default function CasesPage() {
  const { token } = useAuth();
  const [cases, setCases] = useState<CaseFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadCases = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const items = await api<CaseFile[]>("/api/cases", { token });
      setCases(items);
    } catch (cause: unknown) {
      setError(
        cause instanceof Error ? cause.message : "Could not load your cases.",
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadCases();
  }, [loadCases]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-gold-700">CASE MANAGEMENT</p>
          <h1 className="mt-1 font-serif text-3xl text-navy-900">My cases</h1>
          <p className="mt-2 text-sm text-slate-600">
            Case records and documents saved to your account.
          </p>
        </div>
        <Link href="/cases/new" className="btn-primary">
          Create case
        </Link>
      </header>

      {loading && <p className="text-sm text-slate-600">Loading cases…</p>}
      {error && (
        <div role="alert" className="panel flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-unverified">{error}</p>
          <button type="button" className="btn-quiet" onClick={() => void loadCases()}>
            Retry
          </button>
        </div>
      )}
      {!loading && !error && cases.length === 0 && (
        <section className="panel space-y-3">
          <h2 className="font-serif text-xl text-navy-900">No cases yet</h2>
          <p className="text-sm text-slate-600">
            Create a case record to organize its details and supporting documents.
          </p>
          <Link href="/cases/new" className="inline-block text-sm text-blue-800 underline">
            Create your first case
          </Link>
        </section>
      )}
      {cases.length > 0 && (
        <ul className="space-y-3">
          {cases.map((item) => (
            <li key={item.id} className="panel">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-serif text-xl text-navy-900">{item.title}</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {[item.case_number, item.case_type, item.offence]
                      .filter(Boolean)
                      .join(" · ") || "No reference or classification"}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {[item.jurisdiction_code, item.jurisdiction_area, item.court]
                      .filter(Boolean)
                      .join(" · ") || "Jurisdiction and court not specified"}
                  </p>
                </div>
                <span className="rounded-full bg-mist-100 px-3 py-1 text-xs capitalize text-slate-700">
                  {item.status}
                </span>
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Updated {formatDate(item.updated_at)}
              </p>
              {item.documents.length > 0 && (
                <div className="mt-3 border-t border-mist-200 pt-3">
                  <p className="text-xs font-semibold text-slate-600">
                    {item.documents.length} stored document
                    {item.documents.length === 1 ? "" : "s"}
                  </p>
                  <ul className="mt-1 space-y-1 text-sm text-slate-700">
                    {item.documents.map((document) => (
                      <li key={document.id}>{document.original_filename}</li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
