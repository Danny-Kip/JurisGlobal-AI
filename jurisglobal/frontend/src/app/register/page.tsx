"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AuthShell } from "@/components/AuthShell";
import { api } from "@/lib/api";

type RegisterRole = "lawyer" | "prosecutor" | "researcher";

const ROLES = [
  { value: "lawyer", label: "Lawyer / Advocate" },
  { value: "prosecutor", label: "Prosecutor" },
  { value: "researcher", label: "Legal Researcher" },
];

interface JurisdictionChoice {
  code: string;
  name: string;
  covered: boolean;
}

function isJurisdictionChoice(value: unknown): value is JurisdictionChoice {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.code === "string" &&
    /^[A-Z]{2}$/.test(item.code) &&
    typeof item.name === "string" &&
    typeof item.covered === "boolean"
  );
}

export default function RegisterPage() {
  const router = useRouter();
  const [jurisdictions, setJurisdictions] = useState<JurisdictionChoice[]>([]);
  const [countryFilter, setCountryFilter] = useState("");
  const [loadingJurisdictions, setLoadingJurisdictions] = useState(true);
  const [jurisdictionError, setJurisdictionError] = useState("");
  const [form, setForm] = useState({
    full_name: "",
    email: "",
    password: "",
    role: "lawyer" as RegisterRole,
    default_jurisdiction_code: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadJurisdictions = useCallback((isActive: () => boolean = () => true) => {
    setLoadingJurisdictions(true);
    setJurisdictionError("");

    api<JurisdictionChoice[]>("/api/jurisdictions")
      .then((items) => {
        if (!isActive()) return;
        if (!Array.isArray(items) || !items.every(isJurisdictionChoice)) {
          throw new Error("The country list returned by the server was invalid.");
        }
        setJurisdictions(items);
        setForm((current) => ({
          ...current,
          default_jurisdiction_code:
            current.default_jurisdiction_code &&
            items.some((item) => item.code === current.default_jurisdiction_code)
              ? current.default_jurisdiction_code
              : items.find((item) => item.code === "KE")?.code ||
                items[0]?.code ||
                "",
        }));
      })
      .catch((cause: unknown) => {
        if (isActive()) {
          setJurisdictions([]);
          setJurisdictionError(
            cause instanceof Error
              ? cause.message
              : "Could not load the country list.",
          );
        }
      })
      .finally(() => {
        if (isActive()) setLoadingJurisdictions(false);
      });
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) loadJurisdictions(() => active);
    });
    return () => {
      active = false;
    };
  }, [loadJurisdictions]);

  const set =
    (k: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((current) => ({
        ...current,
        [k]: k === "role"
          ? (e.target.value as RegisterRole)
          : e.target.value,
      }));

  const filteredJurisdictions = jurisdictions.filter((country) =>
    `${country.name} ${country.code}`
      .toLocaleLowerCase()
      .includes(countryFilter.trim().toLocaleLowerCase()),
  );
  const visibleJurisdictions =
    filteredJurisdictions.some(
      (country) => country.code === form.default_jurisdiction_code,
    ) || !form.default_jurisdiction_code
      ? filteredJurisdictions
      : [
          jurisdictions.find(
            (country) => country.code === form.default_jurisdiction_code,
          ),
          ...filteredJurisdictions,
        ].filter((country): country is JurisdictionChoice => Boolean(country));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");

    const fullName = form.full_name.trim();
    const email = form.email.trim().toLowerCase();
    const jurisdiction = jurisdictions.find(
      (country) => country.code === form.default_jurisdiction_code,
    );

    if (fullName.length < 2) {
      setError("Enter your full name.");
      return;
    }
    if (!jurisdiction) {
      setError("Select a valid default country / jurisdiction.");
      return;
    }
    if (!/(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{12,}/.test(form.password)) {
      setError(
        "Password must contain at least 12 characters, upper-case and lower-case letters, and a number.",
      );
      return;
    }

    setBusy(true);
    try {
      await api<unknown>("/api/auth/register", {
        method: "POST",
        body: {
          ...form,
          full_name: fullName,
          email,
        },
      });
      router.replace("/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Judges and administrators are added by an administrator."
      authMode="register"
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label htmlFor="name" className="label">
            Full name
          </label>
          <input
            id="name"
            required
            maxLength={150}
            minLength={2}
            autoComplete="name"
            className="input"
            value={form.full_name}
            onChange={set("full_name")}
          />
        </div>
        <div>
          <label htmlFor="email" className="label">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            maxLength={254}
            autoComplete="username"
            className="input"
            value={form.email}
            onChange={set("email")}
          />
        </div>
        <div>
          <label htmlFor="role" className="label">
            Role
          </label>
          <select
            id="role"
            className="input"
            value={form.role}
            onChange={set("role")}
          >
            {ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="country-filter" className="label">
            Find a country
          </label>
          <input
            id="country-filter"
            className="input mb-2"
            type="search"
            value={countryFilter}
            onChange={(event) => setCountryFilter(event.target.value)}
            placeholder="Search countries"
          />
          <label htmlFor="default-country" className="label">
            Default country / jurisdiction
          </label>
          <select
            id="default-country"
            className="input"
            value={form.default_jurisdiction_code}
            onChange={set("default_jurisdiction_code")}
            disabled={loadingJurisdictions || jurisdictions.length === 0}
            required
          >
            <option value="" disabled>
              {loadingJurisdictions ? "Loading countries…" : "Select a country"}
            </option>
            {visibleJurisdictions.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name} — {country.covered ? "covered" : "not covered yet"}
              </option>
            ))}
          </select>
          {jurisdictionError && (
            <div className="mt-2 flex items-center justify-between gap-3 text-sm text-unverified">
              <span>{jurisdictionError}</span>
              <button
                type="button"
                className="font-medium underline underline-offset-2"
                onClick={() => loadJurisdictions()}
              >
                Retry
              </button>
            </div>
          )}
          {jurisdictions.find(
            (country) => country.code === form.default_jurisdiction_code && !country.covered,
          ) && (
            <p className="mt-1.5 text-xs text-amber-800">
              This country has no legal documents loaded yet. Research will
              clearly report that it is not covered until authorized sources are added.
            </p>
          )}
        </div>
        <div>
          <label htmlFor="password" className="label">
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            minLength={12}
            maxLength={128}
            pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{12,}"
            title="At least 12 characters, including upper-case, lower-case and a number"
            autoComplete="new-password"
            className="input"
            value={form.password}
            onChange={set("password")}
            aria-describedby="pw-hint"
          />
          <p id="pw-hint" className="mt-1.5 text-xs text-slate-500">
            At least 12 characters, with upper-case, lower-case and a number.
          </p>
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
          disabled={busy || loadingJurisdictions}
          aria-busy={busy}
        >
          {busy ? "Creating account…" : "Create account"}
        </button>
      </form>
    </AuthShell>
  );
}