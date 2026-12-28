"use client";

import { FormEvent, useEffect, useState } from "react";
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

interface ResearchMatch {
  document_id: number;
  source_ref: string;
  document_type: string;
  title: string;
  citation: string | null;
  passage: string;
  source_url: string;
  retrieved_at: string;
  version_label: string | null;
  in_force_from: string | null;
  in_force_to: string | null;
}

interface ResearchResult {
  jurisdiction_code: string;
  jurisdiction_name: string;
  status:
    | "not_covered"
    | "no_match"
    | "matches_found"
    | "worldwide_fallback";
  answer: string;
  ai_generated: boolean;
  matches: ResearchMatch[];
  coverage_url: string;
}

type ResearchAudience = "lawyer" | "judge" | "prosecutor" | "researcher" | "other";

const AUDIENCES: { value: ResearchAudience; label: string }[] = [
  { value: "lawyer", label: "Lawyer" },
  { value: "judge", label: "Judge" },
  { value: "prosecutor", label: "Prosecutor" },
  { value: "researcher", label: "Researcher" },
  { value: "other", label: "Other" },
];

interface ConversationTurn {
  id: string;
  question: string;
  audience: ResearchAudience;
  otherRole: string;
  result: ResearchResult;
}

export default function ResearchPage() {
  const { user, token, setDefaultJurisdiction } = useAuth();
  const [jurisdictions, setJurisdictions] = useState<JurisdictionChoice[]>([]);
  const [countryFilter, setCountryFilter] = useState("");
  const [jurisdictionCode, setJurisdictionCode] = useState(
    user?.default_jurisdiction_code ?? "",
  );
  const [question, setQuestion] = useState("");
  const [audience, setAudience] = useState<ResearchAudience>("researcher");
  const [otherRole, setOtherRole] = useState("");
  const [saveAsDefault, setSaveAsDefault] = useState(false);
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [loadingCountries, setLoadingCountries] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!token) return;

    api<JurisdictionChoice[]>("/api/jurisdictions", { token })
      .then((items) => {
        if (active) {
          // Show covered jurisdictions first, then alphabetically by name.
          const sorted = [...items].sort(
            (a, b) =>
              Number(b.covered) - Number(a.covered) ||
              a.name.localeCompare(b.name),
          );
          setJurisdictions(sorted);
          setJurisdictionCode((current) => {
            if (current) return current;
            const fallback =
              sorted.find(
                (item) =>
                  item.code === user?.default_jurisdiction_code && item.covered,
              ) ||
              sorted.find((item) => item.covered) ||
              sorted[0];
            return fallback?.code ?? "";
          });
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load the country coverage list.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingCountries(false);
      });

    return () => {
      active = false;
    };
  }, [token, user?.default_jurisdiction_code]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const currentQuestion = question.trim();
    if (
      !token ||
      !jurisdictionCode ||
      currentQuestion.length < 3 ||
      (audience === "other" && !otherRole.trim())
    ) {
      return;
    }

    setBusy(true);
    setError("");
    try {
      if (saveAsDefault && jurisdictionCode !== user?.default_jurisdiction_code) {
        await setDefaultJurisdiction(jurisdictionCode);
      }
      const history = turns
        .flatMap((turn) => [
          { role: "user" as const, content: turn.question },
          { role: "assistant" as const, content: turn.result.answer },
        ])
        .slice(-12);
      const response = await api<ResearchResult>("/api/research/search", {
        method: "POST",
        token,
        body: {
          question: currentQuestion,
          jurisdiction_code: jurisdictionCode,
          audience,
          other_role: audience === "other" ? otherRole.trim() : null,
          conversation: history,
        },
      });
      setTurns((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          question: currentQuestion,
          audience,
          otherRole: audience === "other" ? otherRole.trim() : "",
          result: response,
        },
      ]);
      setQuestion("");
    } catch (cause: unknown) {
      setError(
        cause instanceof Error ? cause.message : "Research search failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  const selectedJurisdiction = jurisdictions.find(
    (item) => item.code === jurisdictionCode,
  );
  const filteredJurisdictions = jurisdictions.filter((item) =>
    `${item.name} ${item.code}`
      .toLocaleLowerCase()
      .includes(countryFilter.trim().toLocaleLowerCase()),
  );
  const visibleJurisdictions =
    filteredJurisdictions.some((item) => item.code === jurisdictionCode) ||
    !jurisdictionCode
      ? filteredJurisdictions
      : [
          jurisdictions.find((item) => item.code === jurisdictionCode),
          ...filteredJurisdictions,
        ].filter((item): item is JurisdictionChoice => Boolean(item));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="text-sm font-medium text-gold-700">JURISDICTION-SCOPED</p>
        <h1 className="mt-1 font-serif text-3xl text-navy-900">Legal research</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
          Paste the legal issue and questions, then choose the jurisdiction.
          U.S. searches query live U.S. government eCFR regulations. Other
          jurisdictions use loaded sources or clearly labeled general guidance.
        </p>
        {jurisdictionCode === "US" && (
          <p className="mt-2 max-w-2xl text-xs leading-5 text-slate-500">
            U.S. searches query the live U.S. government eCFR for federal
            regulations. This does not cover state law, the U.S. Code, or court
            opinions.
          </p>
        )}
        <p className="mt-2 max-w-2xl text-xs leading-5 text-slate-500">
          For U.S. searches, short terms derived from your text are sent to the
          U.S. government eCFR API; the app does not search arbitrary websites.
          If configured, your question and retrieved passages also go to the AI
          endpoint. Local Ollama keeps that AI processing on this machine; a
          hosted provider receives it externally. Do not include confidential
          client information unless approved.
        </p>
      </header>

      <form onSubmit={onSubmit} className="panel space-y-5">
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
          <label htmlFor="jurisdiction" className="label">
            Country / jurisdiction
          </label>
          <select
            id="jurisdiction"
            className="input"
            value={jurisdictionCode}
            onChange={(event) => {
              setJurisdictionCode(event.target.value);
            }}
            disabled={loadingCountries || jurisdictions.length === 0}
            required
          >
            <option value="" disabled>
              {loadingCountries ? "Loading countries…" : "Select a country"}
            </option>
            {visibleJurisdictions.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name} — {item.code === "US"
                  ? "live official eCFR"
                  : item.covered
                    ? "local corpus loaded"
                    : "AI general guidance"}
              </option>
            ))}
          </select>
          {selectedJurisdiction && (
            <p className="mt-1 text-xs text-slate-500">
              {selectedJurisdiction.coverage_message}
              {selectedJurisdiction.code === user?.default_jurisdiction_code
                ? " This is your default country."
                : ""}
            </p>
          )}
        </div>

        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="mt-1"
            checked={saveAsDefault}
            onChange={(event) => setSaveAsDefault(event.target.checked)}
          />
          Save this country as my default
        </label>

        <div>
          <label htmlFor="question" className="label">
            Case facts and research questions
          </label>
          <textarea
            id="question"
            className="input min-h-64 resize-y"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            minLength={3}
            maxLength={20000}
            required
            placeholder={"Paste the case facts and the questions you want researched. For example:\n\nA fictional custody dispute in Kenya involving two children aged 5 and 7. After separation, the children live with their mother; their father seeks joint custody and has reduced maintenance. Research the applicable law, best-interests factors, custody and access, maintenance, relevant verified cases, arguments for both parties, and a balanced conclusion. Clearly distinguish hypothetical facts from actual court decisions."}
          />
          <p className="mt-1 text-right text-xs text-slate-500">
            {question.length.toLocaleString()} / 20,000 characters
          </p>
        </div>

        {error && (
          <p role="alert" className="text-sm text-unverified">
            {error}
          </p>
        )}

        <button
          type="submit"
          className="btn-primary"
          disabled={
            busy ||
            loadingCountries ||
            !jurisdictionCode ||
            question.trim().length < 3
          }
        >
          {busy ? "Researching case…" : "Research this case"}
        </button>
      </form>

      {turns.length > 0 && (
        <section className="space-y-6" aria-label="Research conversation">
          {turns.map((turn) => (
            <article
              key={turn.id}
              className="panel space-y-4"
            >
              <div className="flex items-start gap-3">
                <span className="shrink-0 mt-1.5 rounded-full border border-mist-300 bg-mist-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                  {turn.audience === "other" && turn.otherRole
                    ? turn.otherRole
                    : turn.audience.charAt(0).toUpperCase() +
                      turn.audience.slice(1)}
                </span>
                <div>
                  <p className="text-xs uppercase tracking-wide text-slate-500">
                    Your question
                  </p>
                  <p className="whitespace-pre-wrap text-sm leading-6 text-ink">
                    {turn.question}
                  </p>
                </div>
              </div>

              <h2 className="font-serif text-xl text-navy-900">
                Result for {turn.result.jurisdiction_name}
              </h2>
              <div
                className={
                  turn.result.status === "matches_found"
                    ? "whitespace-pre-wrap text-sm leading-7 text-verified"
                    : turn.result.status === "worldwide_fallback"
                      ? "whitespace-pre-wrap text-sm leading-7 text-partial"
                      : "whitespace-pre-wrap text-sm leading-7 text-unverified"
                }
              >
                {turn.result.answer}
              </div>
              {turn.result.status === "matches_found" && (
                <p className="text-xs text-slate-500">
                  {turn.result.ai_generated
                    ? "AI-generated from the retrieved passages. Check each cited source."
                    : "AI is not configured; showing source matches only."}
                </p>
              )}
              {turn.result.status === "worldwide_fallback" && (
                <p className="text-xs text-slate-500">
                  {turn.result.ai_generated
                    ? "Best-effort guidance, not verified against current official sources. Confirm the law before relying on it."
                    : "No AI answer was generated."}
                </p>
              )}
              {turn.result.matches.map((match) => (
                <article
                  key={match.source_ref}
                  className="border-t border-mist-200 pt-4"
                >
                  <p className="text-xs uppercase tracking-wide text-slate-500">
                    [{match.source_ref}] · {match.document_type}
                    {match.citation ? ` · ${match.citation}` : ""}
                  </p>
                  <h3 className="mt-1 font-medium text-ink">{match.title}</h3>
                  {match.version_label && (
                    <p className="mt-1 text-xs text-slate-500">
                      Version: {match.version_label}
                      {match.in_force_from ? ` · In force from ${match.in_force_from}` : ""}
                      {match.in_force_to ? ` to ${match.in_force_to}` : ""}
                    </p>
                  )}
                  <blockquote className="mt-3 whitespace-pre-wrap border-l-2 border-gold-500 pl-3 text-sm leading-6 text-slate-700">
                    {match.passage}
                  </blockquote>
                  {match.source_url && (
                    <a
                      className="mt-3 inline-block text-sm text-blue-800 underline"
                      href={match.source_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open original source
                    </a>
                  )}
                </article>
              ))}
              {turn.result.status === "not_covered" && (
                <a className="text-sm text-blue-800 underline" href={turn.result.coverage_url}>
                  View country coverage and sources
                </a>
              )}
            </article>
          ))}
          <p className="mt-4 text-xs leading-5 text-slate-500">
            Ask a follow-up question in the box above to continue the research
            conversation.
          </p>
        </section>
      )}

      <p className="text-xs leading-5 text-slate-500">
        Research and decision support only. Findings and judgments rest with the
        legal professional.
      </p>
    </div>
  );
}
