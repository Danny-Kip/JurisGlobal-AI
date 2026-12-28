"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";

interface JurisdictionChoice {
  code: string;
  name: string;
  currency_code: string | null;
  covered: boolean;
  document_count: number;
  last_updated_at: string | null;
  coverage_message: string;
}

interface LegalSource {
  id: number;
  name: string;
  source_type: string;
  source_url: string;
  terms_url: string;
  license_name: string | null;
  access_status: string;
  access_policy: string;
  document_count: number;
}

interface JurisdictionCoverage {
  jurisdiction: JurisdictionChoice;
  sources: LegalSource[];
}

const COVERAGE_DESCRIPTION =
  "Search is limited to countries with documents actually loaded. Documents " +
  "are ingested only from official open-licensed APIs; countries without an " +
  "authorized open source remain uncovered.";

function formatUtcTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date) + " UTC";
}

export default function CoveragePage() {
  const { token } = useAuth();
  const [coverage, setCoverage] = useState<JurisdictionCoverage[]>([]);
  const [countryFilter, setCountryFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!token) {
      return () => {
        active = false;
      };
    }

    async function loadCoverage() {
      try {
        const details = await api<JurisdictionCoverage[]>(
          "/api/jurisdictions/coverage",
          { token },
        );
        if (active) setCoverage(details);
      } catch (cause: unknown) {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load country coverage.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadCoverage();
    return () => {
      active = false;
    };
  }, [token]);

  const filteredCoverage = coverage.filter(({ jurisdiction }) =>
    `${jurisdiction.name} ${jurisdiction.code}`
      .toLowerCase()
      .includes(countryFilter.trim().toLowerCase()),
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="text-sm font-medium text-gold-700">SOURCE TRANSPARENCY</p>
        <h1 className="mt-1 font-serif text-3xl text-navy-900">Country coverage</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
          {COVERAGE_DESCRIPTION}
        </p>
      </header>

      {loading && <p className="text-sm text-slate-600">Loading coverage…</p>}
      {error && (
        <p role="alert" className="text-sm text-unverified">
          {error}
        </p>
      )}
      {!loading && !error && coverage.length > 0 && (
        <div>
          <label htmlFor="coverage-filter" className="label">
            Find a country
          </label>
          <input
            id="coverage-filter"
            className="input"
            type="search"
            value={countryFilter}
            onChange={(event) => setCountryFilter(event.target.value)}
            placeholder="Search all countries"
          />
          <p className="mt-1 text-xs text-slate-500">
            Showing {filteredCoverage.length} of {coverage.length} countries.
          </p>
        </div>
      )}
      {!loading && !error && coverage.length === 0 && (
        <p className="panel text-sm text-slate-600">
          No countries are configured yet.
        </p>
      )}

      {filteredCoverage.map(({ jurisdiction, sources }) => (
        <section key={jurisdiction.code} className="panel space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-serif text-xl text-navy-900">
                {jurisdiction.name} ({jurisdiction.code})
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {jurisdiction.currency_code
                  ? `Currency: ${jurisdiction.currency_code} · `
                  : ""}
                {jurisdiction.covered ? "Covered" : "Not covered yet"} ·{" "}
                {jurisdiction.document_count} documents
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs ${
                jurisdiction.covered
                  ? "bg-emerald-50 text-emerald-800"
                  : "bg-amber-50 text-amber-900"
              }`}
            >
              {jurisdiction.covered ? "Sources loaded" : "No legal corpus loaded"}
            </span>
          </div>
          <p className="text-sm text-slate-600">{jurisdiction.coverage_message}</p>
          <p className="text-xs text-slate-500">
            Last document update:{" "}
            {jurisdiction.last_updated_at
              ? formatUtcTimestamp(jurisdiction.last_updated_at)
              : "No documents loaded"}
          </p>

          <div className="space-y-3 border-t border-mist-200 pt-4">
            <h3 className="text-sm font-semibold text-ink">Registered sources</h3>
            {sources.length === 0 && (
              <p className="text-sm text-slate-600">No source records registered.</p>
            )}
            {sources.map((source) => (
              <article
                key={source.id}
                className="rounded-md border border-mist-200 p-3"
              >
                <h4 className="text-sm font-medium text-ink">{source.name}</h4>
                <p className="mt-1 text-xs text-slate-600">
                  {source.source_type} · {source.document_count} documents ·{" "}
                  {source.access_status.replaceAll("_", " ")}
                </p>
                <p className="mt-2 text-xs leading-5 text-slate-600">
                  {source.access_policy}
                </p>
                {source.license_name ? (
                  <p className="mt-1 text-xs text-slate-600">
                    Licence: {source.license_name}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-amber-800">
                    No ingestion licence recorded.
                  </p>
                )}
                <div className="mt-2 flex gap-4 text-xs">
                  <a
                    className="text-blue-800 underline"
                    href={source.source_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Source website
                  </a>
                  <a
                    className="text-blue-800 underline"
                    href={source.terms_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Access policy
                  </a>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
