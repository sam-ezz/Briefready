import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  const copyTimerRef = useRef<number | null>(null);
  const tabListRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Partial<Record<OutputTab, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    ready: boolean;
  }>({ left: 0, top: 0, width: 0, height: 0, ready: false });

  const questions = useMemo(() => buildPrioritizedQuestions(state), [state]);
  const checklist = useMemo(() => buildChecklist(state), [state]);
  const briefText = useMemo(() => formatBriefText(state), [state]);
  const audit = useMemo(() => auditProjectState(state), [state]);

  const tabItems: Array<[OutputTab, string]> = useMemo(
    () => [
      ["questions", `Questions (${questions.length})`],
      [
        "checklist",
        `Checklist (${checklist.filter((c) => checkedIds.has(c.id)).length}/${checklist.length})`,
      ],
      ["brief", "Draft brief"],
      [
        "audit",
        audit.passed
          ? `Proof audit (${audit.proofVerifiedCount})`
          : "Proof audit (!)",
      ],
    ],
    [questions.length, checklist, checkedIds, audit.passed, audit.proofVerifiedCount],
  );

  // Measure active tab button (all 4 coords so wrapped mobile rows never collide)
  useLayoutEffect(() => {
    const updateIndicator = () => {
      const container = tabListRef.current;
      const btn = tabRefs.current[tab];
      if (!container || !btn) return;
      const cRect = container.getBoundingClientRect();
      const bRect = btn.getBoundingClientRect();
      setIndicator({
        left: bRect.left - cRect.left,
        top: bRect.top - cRect.top,
        width: bRect.width,
        height: bRect.height,
        ready: bRect.width > 0 && bRect.height > 0,
      });
    };
    updateIndicator();
    window.addEventListener("resize", updateIndicator);
    return () => window.removeEventListener("resize", updateIndicator);
  }, [tab, tabItems]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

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
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 1800);
  };

  // Clean client-friendly text without [Scope blocker] / [Details] tags
  const questionsText = questions
    .map((q, i) => `${i + 1}. ${q.question}`)
    .join("\n");

  const top5QuestionsText = questions
    .slice(0, 5)
    .map((q, i) => `${i + 1}. ${q.question}`)
    .join("\n");

  const checklistText = checklist
    .map((c, i) => {
      const done = checkedIds.has(c.id) ? "x" : " ";
      const quote = c.quote ? ` — "${c.quote}"` : "";
      return `${i + 1}. [${done}] ${c.label} (${c.status})${quote}`;
    })
    .join("\n");

  const completedCount = checklist.filter((c) => checkedIds.has(c.id)).length;
  const checklistPct =
    checklist.length > 0 ? Math.round((completedCount / checklist.length) * 100) : 0;

  return (
    <section
      aria-labelledby="brief-output-heading"
      data-testid="brief-output-panel"
      className="br-card overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 bg-[#fafaf6] px-4 py-3 sm:px-5">
        <div>
          <h2
            id="brief-output-heading"
            className="text-sm font-bold tracking-tight text-slate-900 sm:text-[15px]"
          >
            Brief, checklist &amp; client questions
          </h2>
          <p className="text-xs text-slate-500">
            Ready to review, check off, and copy straight back to your client
          </p>
        </div>

        <button
          type="button"
          onClick={() => void copyText("brief", briefText)}
          className={`br-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold ${
            copiedKey === "brief" ? "border-emerald-600 bg-emerald-50 text-emerald-900 br-pop" : ""
          }`}
        >
          {copiedKey === "brief" ? (
            <CheckIcon className="h-3.5 w-3.5 text-emerald-700" />
          ) : (
            <CopyIcon className="h-3.5 w-3.5" />
          )}
          {copiedKey === "brief" ? "Copied brief" : "Copy brief"}
        </button>
      </div>

      {/* Sub-navigation tabs with animated sliding dark pill */}
      <div className="border-b border-slate-200/80 bg-white px-4 py-2.5 sm:px-5">
        <div
          ref={tabListRef}
          role="tablist"
          aria-label="Brief output views"
          className="relative inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/75 p-1"
        >
          {indicator.ready ? (
            <span
              aria-hidden="true"
              className="br-tab-indicator pointer-events-none absolute top-0 left-0 rounded-lg bg-[#12161d] shadow-xs"
              style={{
                width: `${indicator.width}px`,
                height: `${indicator.height}px`,
                transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
              }}
            />
          ) : null}

          {tabItems.map(([id, label]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(id)}
                className={`relative z-10 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors duration-200 ${
                  active
                    ? indicator.ready
                      ? "text-[var(--br-accent-ink)]"
                      : "bg-[var(--br-accent)] text-[var(--br-accent-ink)]"
                    : "text-slate-600 hover:text-slate-950"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Animated tab panel content */}
      <div className="p-4 sm:p-5">
        {tab === "questions" ? (
          <div key="tab-questions" className="br-tab-enter">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-xs text-slate-600">
                Prioritized with scope blockers first. Copy one question at a time or send the list back.
              </p>
              {questions.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  {questions.length > 5 ? (
                    <button
                      type="button"
                      onClick={() => void copyText("questions-top5", top5QuestionsText)}
                      className={`br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold ${
                        copiedKey === "questions-top5"
                          ? "border-emerald-600 bg-emerald-50 text-emerald-900 br-pop"
                          : ""
                      }`}
                    >
                      {copiedKey === "questions-top5" ? (
                        <CheckIcon className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <CopyIcon className="h-3.5 w-3.5" />
                      )}
                      {copiedKey === "questions-top5" ? "Copied top 5" : "Copy top 5"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void copyText("questions", questionsText)}
                    className={`br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold ${
                      copiedKey === "questions"
                        ? "border-emerald-600 bg-emerald-50 text-emerald-900 br-pop"
                        : ""
                    }`}
                  >
                    {copiedKey === "questions" ? (
                      <CheckIcon className="h-3.5 w-3.5 text-emerald-700" />
                    ) : (
                      <CopyIcon className="h-3.5 w-3.5" />
                    )}
                    {copiedKey === "questions"
                      ? "Copied all"
                      : questions.length > 5
                        ? "Copy all"
                        : "Copy questions"}
                  </button>
                </div>
              ) : null}
            </div>

            {questions.length === 0 ? (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs font-medium text-emerald-950">
                All tracked items are confirmed. No open client questions remain.
              </p>
            ) : (
              <ol className="space-y-2.5">
                {questions.map((q, idx) => {
                  const itemKey = `q-${q.id}-${idx}`;
                  const isCopied = copiedKey === itemKey;
                  return (
                    <li
                      key={`${q.id}-${idx}`}
                      className="group br-interactive-row flex items-start justify-between gap-3 rounded-xl border border-slate-200/90 bg-white p-3.5 hover:border-slate-300"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="br-mono inline-flex h-5 min-w-6 items-center justify-center rounded bg-slate-100 px-1.5 text-[11px] font-bold text-slate-600">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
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
                        <p className="mt-2 text-sm font-medium leading-relaxed text-slate-900">
                          {q.question}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => void copyText(itemKey, q.question)}
                        aria-label={`Copy question ${idx + 1}`}
                        className={`br-btn-secondary inline-flex shrink-0 items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          isCopied
                            ? "border-emerald-600 bg-emerald-50 text-emerald-900 br-pop"
                            : "text-slate-700 opacity-85 group-hover:opacity-100"
                        }`}
                      >
                        {isCopied ? (
                          <CheckIcon className="h-3.5 w-3.5 text-emerald-700" />
                        ) : (
                          <CopyIcon className="h-3.5 w-3.5" />
                        )}
                        <span>{isCopied ? "Copied" : "Copy"}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        ) : null}

        {tab === "checklist" ? (
          <div key="tab-checklist" className="br-tab-enter">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-slate-600">
                  Ordered to match your questions (scope blockers first). Check off decisions as you confirm them.
                </p>
                {checklist.length > 0 ? (
                  <div className="mt-2 flex max-w-xs items-center gap-2.5">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-emerald-600 transition-all duration-300 ease-out"
                        style={{ width: `${checklistPct}%` }}
                      />
                    </div>
                    <span className="br-mono text-[11px] font-semibold text-slate-600">
                      {completedCount}/{checklist.length}
                    </span>
                  </div>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => void copyText("checklist", checklistText)}
                className={`br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold ${
                  copiedKey === "checklist"
                    ? "border-emerald-600 bg-emerald-50 text-emerald-900 br-pop"
                    : ""
                }`}
              >
                {copiedKey === "checklist" ? (
                  <CheckIcon className="h-3.5 w-3.5 text-emerald-700" />
                ) : (
                  <CopyIcon className="h-3.5 w-3.5" />
                )}
                {copiedKey === "checklist" ? "Copied checklist" : "Copy checklist"}
              </button>
            </div>

            <ol className="space-y-2.5">
              {checklist.map((item, idx) => {
                const checked = checkedIds.has(item.id);
                return (
                  <li
                    key={item.id}
                    className={`br-interactive-row rounded-xl border p-3.5 ${
                      checked
                        ? "border-slate-200 bg-slate-50/80"
                        : "border-slate-200/90 bg-white hover:border-slate-300"
                    }`}
                  >
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCheck(item.id)}
                        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-400 accent-slate-900 transition-transform duration-150 active:scale-90"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`br-mono inline-flex h-5 min-w-6 items-center justify-center rounded px-1.5 text-[11px] font-bold transition-colors ${
                                checked
                                  ? "bg-emerald-100 text-emerald-900"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                                item.priority === "blocker"
                                  ? "bg-rose-100 text-rose-900"
                                  : item.priority === "interaction"
                                    ? "bg-amber-100 text-amber-900"
                                    : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {item.priorityLabel}
                            </span>
                          </div>
                          <StatusBadge
                            certainty={item.status}
                            origin={item.origin}
                          />
                        </div>
                        <p
                          className={`mt-1.5 text-sm font-semibold transition-colors duration-200 ${
                            checked
                              ? "text-slate-400 line-through"
                              : "text-slate-900"
                          }`}
                        >
                          {item.label}
                        </p>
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
            </ol>
          </div>
        ) : null}

        {tab === "brief" ? (
          <div key="tab-brief" className="br-tab-enter">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                Generated strictly from verified state. Unresolved items are marked{" "}
                <strong>To be confirmed</strong>.
              </p>
            </div>
            <pre className="br-mono br-scroll-area max-h-[26rem] overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-[#fafaf6] p-4 text-xs leading-relaxed text-slate-800 sm:p-5">
              {briefText}
            </pre>
          </div>
        ) : null}

        {tab === "audit" ? (
          <div key="tab-audit" className="br-tab-enter space-y-3.5">
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3.5 ${
                audit.passed
                  ? "border-emerald-700/50 bg-emerald-50/75 text-emerald-950"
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
                {audit.proofVerifiedCount}{" "}
                {audit.proofVerifiedCount === 1 ? "quote verified" : "quotes verified"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="br-card-subtle p-3">
                <p className="br-mono text-xl font-bold text-slate-900">
                  {audit.proofVerifiedCount}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                  {audit.proofVerifiedCount === 1 ? "Quote verified" : "Quotes verified"}
                </p>
              </div>
              <div className="br-card-subtle p-3">
                <p className="br-mono text-xl font-bold text-slate-900">
                  {audit.proofMissingGreenCount}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                  {audit.proofMissingGreenCount === 1
                    ? "Proof-less green"
                    : "Proof-less greens"}
                </p>
              </div>
              <div className="br-card-subtle p-3">
                <p className="br-mono text-xl font-bold text-slate-900">
                  {audit.missingScreenStateCount}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                  {audit.missingScreenStateCount === 1
                    ? "Open screen gap"
                    : "Open screen gaps"}
                </p>
              </div>
              <div className="br-card-subtle p-3">
                <p className="br-mono text-xl font-bold text-slate-900">
                  {audit.unverifiedCount}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                  {audit.unverifiedCount === 1
                    ? "Quarantined claim"
                    : "Quarantined claims"}
                </p>
              </div>
            </div>

            {audit.findings.length > 0 ? (
              <ul className="space-y-2">
                {audit.findings.map((f, idx) => (
                  <li
                    key={`${f.targetId}-${idx}`}
                    className={`br-interactive-row rounded-xl border px-3.5 py-2.5 text-xs ${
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
