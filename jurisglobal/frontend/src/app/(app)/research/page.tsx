"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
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
  status: string;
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

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  matches?: ResearchMatch[];
  jurisdiction_name?: string;
  isThinking?: boolean;
}

function parseSuggestions(text: string): { body: string; suggestions: string[] } {
  const lines = text.split("\n");
  const suggestions: string[] = [];
  const bodyLines: string[] = [];
  let inSuggestions = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.toLowerCase().startsWith("clarifying questions:") || trimmed.toLowerCase().startsWith("suggested follow-up") || trimmed.toLowerCase().startsWith("---suggestions---")) {
      inSuggestions = true;
      continue;
    }
    if (inSuggestions && trimmed.startsWith("-")) {
      const q = trimmed.replace(/^-\s*/, "").trim();
      if (q) suggestions.push(q);
    } else {
      bodyLines.push(line);
    }
  }
  return { body: bodyLines.join("\n").trim(), suggestions };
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
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingCountries, setLoadingCountries] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [isResearching, setIsResearching] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    if (!token) return;

    api<JurisdictionChoice[]>("/api/jurisdictions", { token })
      .then((items) => {
        if (active) {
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

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function doResearch(currentQuestion: string) {
    if (!token || !jurisdictionCode || currentQuestion.length < 3) return;

    setBusy(true);
    setError("");
    setIsResearching(true);

    const thinkingId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: currentQuestion },
      { id: thinkingId, role: "assistant", content: "", isThinking: true },
    ]);

    try {
      if (saveAsDefault && jurisdictionCode !== user?.default_jurisdiction_code) {
        await setDefaultJurisdiction(jurisdictionCode);
      }
      const history = messages
        .map((m) => ({ role: m.role, content: m.content }))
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
      const { body, suggestions } = parseSuggestions(response.answer);
      setMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== thinkingId);
        return [
          ...filtered,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: body,
            matches: response.matches,
            jurisdiction_name: response.jurisdiction_name,
          },
        ];
      });
    } catch (cause: unknown) {
      setMessages((prev) => prev.filter((m) => m.id !== thinkingId));
      setError(
        cause instanceof Error ? cause.message : "Research search failed.",
      );
    } finally {
      setBusy(false);
      setIsResearching(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const currentQuestion = question.trim();
    if (currentQuestion.length < 3) return;
    setQuestion("");
    await doResearch(currentQuestion);
  }

  async function askFollowup(followupQuestion: string) {
    if (!token || !followupQuestion.trim() || busy) return;

    setBusy(true);
    setError("");
    const thinkingId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: followupQuestion },
      { id: thinkingId, role: "assistant", content: "", isThinking: true },
    ]);

    try {
      const history = messages
        .map((m) => ({ role: m.role, content: m.content }))
        .slice(-12);
      const response = await api<{ answer: string; jurisdiction_name: string }>(
        "/api/research/followup",
        {
          method: "POST",
          token,
          body: {
            question: followupQuestion,
            jurisdiction_code: jurisdictionCode,
            audience,
            other_role: audience === "other" ? otherRole.trim() : null,
            conversation: history,
          },
        },
      );
      const { body, suggestions } = parseSuggestions(response.answer);
      setMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== thinkingId);
        return [
          ...filtered,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: body,
          },
        ];
      });
    } catch (cause: unknown) {
      setMessages((prev) => prev.filter((m) => m.id !== thinkingId));
      setError(
        cause instanceof Error ? cause.message : "Follow-up failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  function newResearch() {
    setMessages([]);
    setQuestion("");
    setError("");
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

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const lastSuggestions = lastAssistant
    ? parseSuggestions(lastAssistant.content).suggestions
    : [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-gold-700">JURISDICTION-SCOPED</p>
          <h1 className="mt-1 font-serif text-3xl text-navy-900">Legal research</h1>
        </div>
        {messages.length > 0 && (
          <button
            onClick={newResearch}
            className="rounded-md border border-mist-300 bg-white px-4 py-2 text-sm font-medium text-navy-900 hover:bg-mist-100"
          >
            New research
          </button>
        )}
      </header>

      {messages.length === 0 && (
        <p className="max-w-2xl text-sm leading-6 text-slate-600">
          Paste the legal issue and questions, then choose the jurisdiction.
          U.S. searches query live U.S. government eCFR regulations. Other
          jurisdictions use loaded sources or clearly labeled general guidance.
        </p>
      )}

      {/* Search form - only shown when no conversation yet */}
      {messages.length === 0 && (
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
              onChange={(event) => setJurisdictionCode(event.target.value)}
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

          <div>
            <label htmlFor="audience" className="label">
              I am a...
            </label>
            <select
              id="audience"
              className="input"
              value={audience}
              onChange={(event) => setAudience(event.target.value as ResearchAudience)}
            >
              {AUDIENCES.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
            {audience === "other" && (
              <input
                className="input mt-2"
                placeholder="Describe your role"
                value={otherRole}
                onChange={(event) => setOtherRole(event.target.value)}
              />
            )}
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
      )}

      {/* Conversation */}
      {messages.length > 0 && (
        <section className="space-y-4" aria-live="polite">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={
                msg.role === "user"
                  ? "ml-auto max-w-[80%] rounded-lg bg-navy-900 px-4 py-3 text-sm text-white"
                  : "max-w-full space-y-3"
              }
            >
              {msg.role === "user" ? (
                <p className="whitespace-pre-wrap">{msg.content}</p>
              ) : msg.isThinking ? (
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-gold-500" />
                  Thinking...
                </div>
              ) : (
                <div className="space-y-3">
                  {msg.jurisdiction_name && (
                    <p className="text-xs font-medium text-gold-700">
                      {msg.jurisdiction_name}
                    </p>
                  )}
                  <div className="whitespace-pre-wrap text-sm leading-7 text-ink">
                    {parseSuggestions(msg.content).body}
                  </div>
                  {msg.matches && msg.matches.length > 0 && (
                    <div className="space-y-2 border-t border-mist-200 pt-3">
                      {msg.matches.map((match) => (
                        <article
                          key={match.source_ref}
                          className="border-l-2 border-gold-500 pl-3"
                        >
                          <p className="text-xs uppercase tracking-wide text-slate-500">
                            [{match.source_ref}] · {match.document_type}
                            {match.citation ? ` · ${match.citation}` : ""}
                          </p>
                          <h4 className="text-sm font-medium text-ink">
                            {match.title}
                          </h4>
                          {match.source_url && (
                            <a
                              className="text-xs text-blue-800 underline"
                              href={match.source_url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open source
                            </a>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
          <div ref={chatEndRef} />
        </section>
      )}

      {/* Suggested follow-up questions */}
      {messages.length > 0 && lastSuggestions.length > 0 && !busy && (
        <div className="flex flex-wrap gap-2">
          {lastSuggestions.map((q, i) => (
            <button
              key={i}
              onClick={() => askFollowup(q)}
              className="rounded-full border border-mist-300 bg-white px-3 py-1.5 text-xs text-navy-900 hover:bg-mist-100"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Follow-up chat box */}
      {messages.length > 0 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const input = (e.currentTarget.elements.namedItem("followup") as HTMLInputElement)?.value?.trim();
            if (input) {
              askFollowup(input);
              (e.currentTarget.elements.namedItem("followup") as HTMLInputElement).value = "";
            }
          }}
          className="flex gap-2"
        >
          <input
            name="followup"
            className="input flex-1"
            placeholder="Ask a follow-up question..."
            disabled={busy}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={busy}
          >
            {busy ? "..." : "Send"}
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="text-sm text-unverified">
          {error}
        </p>
      )}

      <p className="text-xs leading-5 text-slate-500">
        Research and decision support only. Findings and judgments rest with the
        legal professional.
      </p>
    </div>
  );
}