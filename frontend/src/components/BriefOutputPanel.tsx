import { useMemo, useState } from "react";
import {
  auditProjectState,
  buildChecklist,
  buildPrioritizedQuestions,
  formatBriefText,
} from "../lib/auditor";
import type { ProjectState } from "../types/state";
import { StatusBadge } from "./StatusBadge";
import { CheckIcon, CopyIcon, ShieldCheckIcon } from "./Icons";

interface BriefOutputPanelProps {
  state: ProjectState;
}

type OutputTab = "questions" | "checklist" | "brief" | "audit";

export function BriefOutputPanel({ state }: BriefOutputPanelProps) {
  const [tab, setTab] = useState<OutputTab>("questions");
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const questions = useMemo(() => buildPrioritizedQuestions(state), [state]);
  const checklist = useMemo(() => buildChecklist(state), [state]);
  const briefText = useMemo(() => formatBriefText(state), [state]);
  const audit = useMemo(() => auditProjectState(state), [state]);

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for restricted clipboard contexts
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } finally {
        document.body.removeChild(ta);
      }
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 1800);
  };

  const questionsText = questions
    .map((q, i) => `${i + 1}. [${q.priorityLabel}] ${q.question}`)
    .join("\n");

  const checklistText = checklist
    .map((c) => {
      const done = checkedIds.has(c.id) ? "x" : " ";
      const quote = c.quote ? ` — "${c.quote}"` : "";
      return `- [${done}] ${c.label} (${c.status})${quote}`;
    })
    .join("\n");

  const completedCount = checklist.filter((c) => checkedIds.has(c.id)).length;

  return (
    <section
      aria-labelledby="brief-output-heading"
      data-testid="brief-output-panel"
      className="br-card overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-[#fafaf7] px-4 py-3">
        <div>
          <h2
            id="brief-output-heading"
            className="text-sm font-bold tracking-tight text-slate-900"
          >
            Brief, checklist &amp; client questions
          </h2>
          <p className="text-[11px] text-slate-500">
            Ready to review, check off, and copy straight back to your client
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void copyText("brief", briefText)}
            className="br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold"
          >
            {copiedKey === "brief" ? (
              <CheckIcon className="h-3.5 w-3.5 text-emerald-700" />
            ) : (
              <CopyIcon className="h-3.5 w-3.5" />
            )}
            {copiedKey === "brief" ? "Copied brief" : "Copy brief"}
          </button>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div
        role="tablist"
        aria-label="Brief output views"
        className="flex flex-wrap gap-1 border-b border-slate-200/80 bg-white px-4 py-2"
      >
        {(
          [
            ["questions", `Questions (${questions.length})`],
            ["checklist", `Checklist (${completedCount}/${checklist.length})`],
            ["brief", "Draft brief"],
            [
              "audit",
              audit.passed
                ? `Proof audit (${audit.proofVerifiedCount})`
                : `Proof audit (!)`,
            ],
          ] as Array<[OutputTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === id
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="p-4">
        {tab === "questions" ? (
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                Prioritized with scope blockers first. Send these back before starting work.
              </p>
              {questions.length > 0 ? (
                <button
                  type="button"
                  onClick={() => void copyText("questions", questionsText)}
                  className="br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold"
                >
                  {copiedKey === "questions" ? (
                    <CheckIcon className="h-3.5 w-3.5 text-emerald-700" />
                  ) : (
                    <CopyIcon className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === "questions"
                    ? "Copied questions"
                    : "Copy questions"}
                </button>
              ) : null}
            </div>

            {questions.length === 0 ? (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs font-medium text-emerald-950">
                All tracked items are confirmed. No open client questions remain.
              </p>
            ) : (
              <ol className="space-y-2">
                {questions.map((q, idx) => (
                  <li
                    key={`${q.id}-${idx}`}
                    className="flex items-start justify-between gap-3 rounded-xl border border-slate-200/90 bg-white p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="br-mono text-[11px] font-bold text-slate-400">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            q.priority === "blocker"
                              ? "bg-rose-100 text-rose-900"
                              : q.priority === "interaction"
                                ? "bg-amber-100 text-amber-900"
                                : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {q.priorityLabel}
                        </span>
                        <span className="text-[11px] font-medium text-slate-500">
                          {q.sourceLabel}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-medium text-slate-900">
                        {q.question}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ) : null}

        {tab === "checklist" ? (
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                Track each deliverable and open decision before writing code.
              </p>
              <button
                type="button"
                onClick={() => void copyText("checklist", checklistText)}
                className="br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold"
              >
                {copiedKey === "checklist" ? (
                  <CheckIcon className="h-3.5 w-3.5 text-emerald-700" />
                ) : (
                  <CopyIcon className="h-3.5 w-3.5" />
                )}
                {copiedKey === "checklist" ? "Copied checklist" : "Copy checklist"}
              </button>
            </div>

            <ul className="space-y-2">
              {checklist.map((item) => {
                const checked = checkedIds.has(item.id);
                return (
                  <li
                    key={item.id}
                    className={`rounded-xl border p-3 transition ${
                      checked
                        ? "border-slate-200 bg-slate-50/70"
                        : "border-slate-200/90 bg-white"
                    }`}
                  >
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCheck(item.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-400 accent-slate-900"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`text-sm font-semibold ${
                              checked
                                ? "text-slate-400 line-through"
                                : "text-slate-900"
                            }`}
                          >
                            {item.label}
                          </span>
                          <StatusBadge
                            certainty={item.status}
                            origin={item.origin}
                          />
                        </div>
                        {item.quote ? (
                          <p className="mt-1 text-xs text-slate-500">
                            Proof: “{item.quote}”
                          </p>
                        ) : null}
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {tab === "brief" ? (
          <div>
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                Generated strictly from verified state. Unresolved items are marked{" "}
                <strong>To be confirmed</strong>.
              </p>
            </div>
            <pre className="br-mono max-h-[24rem] overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-[#fafaf7] p-4 text-xs leading-relaxed text-slate-800">
              {briefText}
            </pre>
          </div>
        ) : null}

        {tab === "audit" ? (
          <div className="space-y-3">
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3.5 ${
                audit.passed
                  ? "border-emerald-700/50 bg-emerald-50/70 text-emerald-950"
                  : "border-rose-700/60 bg-rose-50 text-rose-950"
              }`}
            >
              <div className="flex items-center gap-2">
                <ShieldCheckIcon className="h-4 w-4 shrink-0" />
                <span className="text-sm font-bold">
                  {audit.passed
                    ? "Deterministic Proof Gate passed"
                    : "Proof Gate flagged validation errors"}
                </span>
              </div>
              <span className="br-mono text-xs font-semibold">
                {audit.proofVerifiedCount} quotes verified
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <p className="br-mono text-lg font-bold text-slate-900">
                  {audit.proofVerifiedCount}
                </p>
                <p className="text-[11px] font-medium text-slate-600">
                  Quotes verified
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <p className="br-mono text-lg font-bold text-slate-900">
                  {audit.proofMissingGreenCount}
                </p>
                <p className="text-[11px] font-medium text-slate-600">
                  Proof-less greens
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <p className="br-mono text-lg font-bold text-slate-900">
                  {audit.missingScreenStateCount}
                </p>
                <p className="text-[11px] font-medium text-slate-600">
                  Open screen gaps
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <p className="br-mono text-lg font-bold text-slate-900">
                  {audit.unverifiedCount}
                </p>
                <p className="text-[11px] font-medium text-slate-600">
                  Quarantined claims
                </p>
              </div>
            </div>

            {audit.findings.length > 0 ? (
              <ul className="space-y-1.5">
                {audit.findings.map((f, idx) => (
                  <li
                    key={`${f.targetId}-${idx}`}
                    className={`rounded-lg border px-3 py-2 text-xs ${
                      f.severity === "error"
                        ? "border-rose-300 bg-rose-50 text-rose-950"
                        : f.severity === "warning"
                          ? "border-amber-300 bg-amber-50 text-amber-950"
                          : "border-slate-200 bg-white text-slate-700"
                    }`}
                  >
                    <strong className="mr-1.5 uppercase tracking-wide">
                      [{f.severity}]
                    </strong>
                    {f.message}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-600">
                No issues found by the deterministic proof gate.
              </p>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
