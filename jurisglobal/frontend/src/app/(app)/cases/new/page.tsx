"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useState,
} from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface JurisdictionChoice {
  code: string;
  name: string;
}

interface SavedCase {
  id: number;
}

interface CaseForm {
  title: string;
  caseNumber: string;
  caseType: string;
  researchQuestion: string;
  jurisdictionCode: string;
  jurisdictionArea: string;
  court: string;
  offence: string;
  additionalClassification: string;
}

const CASE_TYPES = [
  "Criminal",
  "Civil",
  "Commercial",
  "Constitutional",
  "Family",
  "Employment",
  "Land",
  "Other",
];
const JURISDICTION_AREAS = [
  "National / General Jurisdiction",
  "Constitutional Jurisdiction",
  "Criminal Jurisdiction",
  "Civil Jurisdiction",
  "Commercial Jurisdiction",
  "Employment & Labour Jurisdiction",
];
const OFFENCES = [
  "Murder / Homicide",
  "Robbery",
  "Fraud",
  "Corruption",
  "Assault",
  "Sexual Offence",
  "Drug Offence",
  "Cybercrime",
  "Economic Crime",
  "Other",
];
const STEPS = [
  "Case Details",
  "Country",
  "Jurisdiction",
  "Court",
  "Offence",
  "Documents",
  "Review",
];
const MAX_FILES = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

const initialForm: CaseForm = {
  title: "",
  caseNumber: "",
  caseType: "",
  researchQuestion: "",
  jurisdictionCode: "",
  jurisdictionArea: "",
  court: "",
  offence: "",
  additionalClassification: "",
};

function validateFiles(files: File[]): string | null {
  if (files.length > MAX_FILES) {
    return `Choose up to ${MAX_FILES} documents.`;
  }
  let totalSize = 0;
  for (const file of files) {
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (!extension || !["pdf", "docx", "txt"].includes(extension)) {
      return "Upload PDF, DOCX, or TXT files only.";
    }
    if (file.size > MAX_FILE_BYTES) {
      return `${file.name} exceeds the 10 MB per-file limit.`;
    }
    totalSize += file.size;
  }
  if (totalSize > MAX_TOTAL_BYTES) {
    return "The combined upload size cannot exceed 25 MB.";
  }
  return null;
}

export default function NewCaseResearch() {
  const router = useRouter();
  const { token, user } = useAuth();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(initialForm);
  const [countries, setCountries] = useState<JurisdictionChoice[]>([]);
  const [countriesLoading, setCountriesLoading] = useState(true);
  const [countryError, setCountryError] = useState("");
  const [documents, setDocuments] = useState<File[]>([]);
  const [createdCaseId, setCreatedCaseId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canWriteCases = Boolean(user?.permissions.includes("cases:write"));
  const selectedCountry = countries.find(
    (country) => country.code === form.jurisdictionCode,
  );

  const loadCountries = useCallback(async (isActive: () => boolean = () => true) => {
    setCountriesLoading(true);
    setCountryError("");
    try {
      const items = await api<JurisdictionChoice[]>("/api/jurisdictions");
      if (!isActive()) return;
      setCountries(items);
      setForm((current) => ({
        ...current,
        jurisdictionCode:
          current.jurisdictionCode ||
          items.find((item) => item.code === user?.default_jurisdiction_code)
            ?.code ||
          items[0]?.code ||
          "",
      }));
    } catch (cause: unknown) {
      if (isActive()) {
        setCountryError(
          cause instanceof Error ? cause.message : "Could not load countries.",
        );
      }
    } finally {
      if (isActive()) setCountriesLoading(false);
    }
  }, [user?.default_jurisdiction_code]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadCountries(() => active);
      return null;
    });
    return () => {
      active = false;
    };
  }, [loadCountries]);

  function updateForm(field: keyof CaseForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function chooseDocuments(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.currentTarget.files ?? []);
    const validationError = validateFiles(selected);
    setError(validationError ?? "");
    setDocuments(validationError ? [] : selected);
    event.currentTarget.value = "";
  }

  function continueToNextStep() {
    setError("");
    if (step === 1) {
      if (form.title.trim().length < 3) {
        setError("Enter a case title with at least 3 characters.");
        return;
      }
      if (!form.caseType) {
        setError("Choose a case type.");
        return;
      }
      if (form.researchQuestion.trim().length < 3) {
        setError("Enter a research question with at least 3 characters.");
        return;
      }
    }
    if (step === 2 && !form.jurisdictionCode) {
      setError("Choose the country whose law applies.");
      return;
    }
    setStep((current) => Math.min(STEPS.length, current + 1));
  }

  async function saveCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !canWriteCases) return;
    setBusy(true);
    setError("");
    let caseAlreadyCreated = createdCaseId !== null;

    try {
      let caseId = createdCaseId;
      if (caseId === null) {
        const saved = await api<SavedCase>("/api/cases", {
          method: "POST",
          token,
          body: {
            title: form.title.trim(),
            case_number: form.caseNumber.trim() || null,
            case_type: form.caseType,
            jurisdiction_code: form.jurisdictionCode,
            jurisdiction_area: form.jurisdictionArea || null,
            court: form.court.trim() || null,
            offence: form.offence || null,
            additional_classification:
              form.additionalClassification.trim() || null,
            research_question: form.researchQuestion.trim(),
          },
        });
        caseId = saved.id;
        caseAlreadyCreated = true;
        setCreatedCaseId(saved.id);
      }

      if (documents.length > 0) {
        const upload = new FormData();
        documents.forEach((file) => upload.append("files", file));
        await api(`/api/cases/${caseId}/documents`, {
          method: "POST",
          token,
          body: upload,
        });
      }

      router.replace("/cases");
    } catch (cause: unknown) {
      const message =
        cause instanceof Error ? cause.message : "Could not save this case.";
      setError(
        caseAlreadyCreated
          ? `The case is saved, but its documents were not uploaded: ${message} You can retry without creating a duplicate case.`
          : message,
      );
    } finally {
      setBusy(false);
    }
  }

  if (!canWriteCases) {
    return (
      <p role="alert" className="panel text-sm text-unverified">
        Your account does not have permission to create cases.
      </p>
    );
  }

  const review = [
    ["Case", form.title || "Not entered"],
    ["Reference", form.caseNumber || "Not entered"],
    ["Type", form.caseType || "Not selected"],
    ["Country", selectedCountry?.name || "Not selected"],
    ["Jurisdiction", form.jurisdictionArea || "Not selected"],
    ["Court", form.court || "Not selected"],
    ["Offence", form.offence || "Not selected"],
    ["Documents", `${documents.length} selected`],
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-gold-700">CASE MANAGEMENT</p>
          <h1 className="mt-1 font-serif text-3xl text-navy-900">
            Start new case research
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Case details and selected documents are saved to your account. Files
            are stored privately and are not sent to AI.
          </p>
        </div>
        <Link href="/cases" className="btn-quiet">
          My cases
        </Link>
      </header>

      <ol className="grid gap-2 sm:grid-cols-4 lg:grid-cols-7" aria-label="Progress">
        {STEPS.map((label, index) => {
          const number = index + 1;
          return (
            <li
              key={label}
              className={`rounded-lg px-3 py-2 text-center text-xs font-semibold ${
                number === step
                  ? "bg-navy-900 text-white"
                  : number < step
                    ? "bg-emerald-50 text-emerald-800"
                    : "bg-white text-slate-500"
              }`}
            >
              {number}. {label}
            </li>
          );
        })}
      </ol>

      <form onSubmit={saveCase} className="panel space-y-6">
        <div>
          <h2 className="font-serif text-xl text-navy-900">
            {STEPS[step - 1]}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Step {step} of {STEPS.length}
          </p>
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label htmlFor="case-title" className="label">Case title</label>
              <input
                id="case-title"
                className="input"
                maxLength={200}
                minLength={3}
                required
                value={form.title}
                onChange={(event) => updateForm("title", event.target.value)}
                disabled={createdCaseId !== null}
                placeholder="Enter the case name"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="case-number" className="label">Case reference</label>
                <input
                  id="case-number"
                  className="input"
                  maxLength={100}
                  value={form.caseNumber}
                  onChange={(event) => updateForm("caseNumber", event.target.value)}
                  disabled={createdCaseId !== null}
                  placeholder="e.g. JG-2026-00125"
                />
              </div>
              <div>
                <label htmlFor="case-type" className="label">Case type</label>
                <select
                  id="case-type"
                  className="input"
                  required
                  value={form.caseType}
                  onChange={(event) => updateForm("caseType", event.target.value)}
                  disabled={createdCaseId !== null}
                >
                  <option value="">Select case type</option>
                  {CASE_TYPES.map((type) => <option key={type}>{type}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="research-question" className="label">
                Research question
              </label>
              <textarea
                id="research-question"
                className="input min-h-32 resize-y"
                maxLength={20000}
                minLength={3}
                required
                value={form.researchQuestion}
                onChange={(event) =>
                  updateForm("researchQuestion", event.target.value)
                }
                disabled={createdCaseId !== null}
                placeholder="Describe the issue and the legal question to investigate."
              />
            </div>
          </div>
        )}

        {step === 2 && (
          <div>
            <label htmlFor="country" className="label">
              Country whose legal system applies
            </label>
            {countriesLoading && <p className="text-sm text-slate-500">Loading countries…</p>}
            {countryError && (
              <div role="alert" className="flex flex-wrap items-center gap-3">
                <p className="text-sm text-unverified">{countryError}</p>
                <button type="button" className="btn-quiet" onClick={() => void loadCountries()}>
                  Retry
                </button>
              </div>
            )}
            <select
              id="country"
              className="input"
              value={form.jurisdictionCode}
              onChange={(event) => updateForm("jurisdictionCode", event.target.value)}
              disabled={countriesLoading || countries.length === 0 || createdCaseId !== null}
              required
            >
              <option value="">Select a country</option>
              {countries.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name} ({country.code})
                </option>
              ))}
            </select>
          </div>
        )}

        {step === 3 && (
          <fieldset disabled={createdCaseId !== null} className="space-y-3">
            <legend className="label">Applicable jurisdiction</legend>
            {JURISDICTION_AREAS.map((area) => (
              <label
                key={area}
                className="flex cursor-pointer items-center gap-3 rounded-lg border border-mist-200 p-4 text-sm text-ink"
              >
                <input
                  type="radio"
                  name="jurisdiction-area"
                  checked={form.jurisdictionArea === area}
                  onChange={() => updateForm("jurisdictionArea", area)}
                />
                {area}
              </label>
            ))}
          </fieldset>
        )}

        {step === 4 && (
          <div>
            <label htmlFor="court" className="label">Court</label>
            <input
              id="court"
              className="input"
              maxLength={200}
              value={form.court}
              onChange={(event) => updateForm("court", event.target.value)}
              disabled={createdCaseId !== null}
              placeholder="e.g. High Court"
            />
            <p className="mt-2 text-xs text-slate-500">
              Enter the court name if known; this can be left blank.
            </p>
          </div>
        )}

        {step === 5 && (
          <fieldset disabled={createdCaseId !== null} className="space-y-4">
            <legend className="label">Primary offence or classification</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {OFFENCES.map((offence) => (
                <label
                  key={offence}
                  className="flex cursor-pointer items-center gap-3 rounded-lg border border-mist-200 p-3 text-sm text-ink"
                >
                  <input
                    type="radio"
                    name="offence"
                    checked={form.offence === offence}
                    onChange={() => updateForm("offence", offence)}
                  />
                  {offence}
                </label>
              ))}
            </div>
            <div>
              <label htmlFor="classification" className="label">
                Additional classification or description
              </label>
              <input
                id="classification"
                className="input"
                maxLength={500}
                value={form.additionalClassification}
                onChange={(event) =>
                  updateForm("additionalClassification", event.target.value)
                }
                placeholder="Optional"
              />
            </div>
          </fieldset>
        )}

        {step === 6 && (
          <div>
            <label htmlFor="documents" className="label">Case documents</label>
            <input
              id="documents"
              className="input"
              type="file"
              multiple
              accept=".pdf,.docx,.txt"
              onChange={chooseDocuments}
              disabled={createdCaseId !== null}
            />
            <p className="mt-2 text-xs text-slate-500">
              PDF, DOCX, and UTF-8 TXT · up to 5 files · 10 MB each · 25 MB total.
              Files are stored but not analyzed or sent to AI.
            </p>
            {documents.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm text-slate-700">
                {documents.map((file) => (
                  <li key={`${file.name}-${file.size}`}>{file.name}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {step === 7 && (
          <div className="space-y-3">
            {review.map(([label, value]) => (
              <div
                key={label}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-mist-200 p-4"
              >
                <span className="text-sm text-slate-500">{label}</span>
                <span className="text-sm font-semibold text-ink">{value}</span>
              </div>
            ))}
            <p className="rounded-lg bg-blue-50 p-4 text-sm leading-6 text-blue-900">
              Saving creates a case record and stores its documents. It does not
              run legal research; use the Research page after saving.
            </p>
          </div>
        )}

        {error && <p role="alert" className="text-sm text-unverified">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-mist-200 pt-5">
          <button
            type="button"
            className="btn-quiet"
            onClick={() => {
              setError("");
              setStep((current) => Math.max(1, current - 1));
            }}
            disabled={step === 1 || busy || createdCaseId !== null}
          >
            Back
          </button>
          {step < STEPS.length ? (
            <button
              type="button"
              className="btn-primary"
              onClick={continueToNextStep}
              disabled={busy || (step === 2 && countriesLoading)}
            >
              Continue
            </button>
          ) : (
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy
                ? "Saving…"
                : createdCaseId !== null
                  ? "Retry document upload"
                  : "Save case and documents"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
