import { useEffect, useState } from "react";
import sampleAJson from "../../fixtures/sample-a.json";
import sampleBBeforeJson from "../../fixtures/sample-b-before.json";
import sampleBAfterJson from "../../fixtures/sample-b-after.json";
import sampleCJson from "../../fixtures/sample-c-video-app.json";
import { BriefOutputPanel } from "./components/BriefOutputPanel";
import {
  BrandMark,
  MoonIcon,
  ReplyIcon,
  ShieldCheckIcon,
  SunIcon,
  TrashIcon,
} from "./components/Icons";
import { IntakePanel } from "./components/IntakePanel";
import { OriginalMessages } from "./components/OriginalMessages";
import { ProjectDetails } from "./components/ProjectDetails";
import {
  SkeletonPanel,
  type SelectedControl,
} from "./components/SkeletonPanel";
import { UnverifiedTray } from "./components/UnverifiedTray";
import { applyClientReply, checkHealth } from "./lib/api";
import { countStatuses, formatStatusCounts } from "./lib/stateUtils";
import type {
  Certainty,
  Evidence,
  Item,
  ProjectState,
  UnverifiedItem,
} from "./types/state";

type SampleKey = "a" | "b-before" | "b-after" | "c";
type ThemeMode = "light" | "dark";

const SAMPLE_STATES: Record<SampleKey, ProjectState> = {
  a: sampleAJson as ProjectState,
  "b-before": sampleBBeforeJson as ProjectState,
  "b-after": sampleBAfterJson as ProjectState,
  c: sampleCJson as ProjectState,
};

function readInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  const stored = window.localStorage.getItem("br-theme");
  if (stored === "dark" || stored === "light") return stored;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function addUnverifiedAsUserMarked(
  prev: ProjectState,
  entry: UnverifiedItem,
): ProjectState {
  const remaining = prev.unverified.filter((u) => u.id !== entry.id);
  const userUnclearItem = (id: string): Item => ({
    id,
    certainty: "unclear",
    origin: "user",
    text: entry.label,
    evidence: null,
    question: entry.question,
    changed: false,
    conflict: null,
  });

  if (entry.target === "element") {
    const newId = `el-user-${entry.id}`;
    return {
      ...prev,
      unverified: remaining,
      elements: [
        ...prev.elements,
        {
          id: newId,
          label: entry.label,
          area: entry.area ?? "nav",
          exists: userUnclearItem(`${newId}-exists`),
          opens: {
            id: `${newId}-opens`,
            certainty: "missing",
            origin: "none",
            text: null,
            evidence: null,
            question: `What should ${entry.label} show?`,
            changed: false,
            conflict: null,
          },
        },
      ],
    };
  }

  if (entry.target === "screen" && entry.targetId) {
    return {
      ...prev,
      unverified: remaining,
      elements: prev.elements.map((el) =>
        el.id === entry.targetId
          ? { ...el, opens: userUnclearItem(el.opens.id) }
          : el,
      ),
    };
  }

  if (entry.target === "slot" && entry.targetId) {
    if (entry.targetId === "unnamed-buttons") {
      return {
        ...prev,
        unverified: remaining,
        unnamedButtons: userUnclearItem("unnamed-buttons"),
      };
    }
    const slotKey = (
      Object.keys(prev.slots) as Array<keyof ProjectState["slots"]>
    ).find((k) => prev.slots[k].id === entry.targetId);
    if (slotKey) {
      return {
        ...prev,
        unverified: remaining,
        slots: {
          ...prev.slots,
          [slotKey]: userUnclearItem(prev.slots[slotKey].id),
        },
      };
    }
  }

  if (entry.target === "note") {
    if (entry.targetId === "exclusions") {
      return {
        ...prev,
        unverified: remaining,
        exclusions: [
          ...prev.exclusions,
          {
            label: entry.label,
            ...userUnclearItem(`excl-user-${entry.id}`),
          },
        ],
      };
    }
    if (entry.targetId === "vagueTerms") {
      return {
        ...prev,
        unverified: remaining,
        vagueTerms: [
          ...prev.vagueTerms,
          {
            label: entry.label,
            ...userUnclearItem(`vague-user-${entry.id}`),
          },
        ],
      };
    }
    if (entry.targetId === "otherRequirements") {
      return {
        ...prev,
        unverified: remaining,
        otherRequirements: [
          ...prev.otherRequirements,
          {
            label: entry.label,
            ...userUnclearItem(`req-user-${entry.id}`),
          },
        ],
      };
    }
    // Missing or unknown targetId: never misclassify as a requirement.
    return prev;
  }

  return prev;
}

/** Update any item inline as "Marked by you" without silently overwriting client evidence. */
function updateItemAsUserMarked(
  prev: ProjectState,
  itemId: string,
  certainty: Certainty,
  text: string,
): ProjectState {
  const patch = (item: Item): Item => {
    if (item.id !== itemId) return item;
    return {
      ...item,
      certainty,
      origin: "user",
      text: text || item.text,
      changed: true,
    };
  };

  return {
    ...prev,
    homeScreen: patch(prev.homeScreen),
    unnamedButtons: patch(prev.unnamedButtons),
    elements: prev.elements.map((el) => ({
      ...el,
      exists: patch(el.exists),
      opens: patch(el.opens),
    })),
    sections: (prev.sections ?? []).map((sec) => ({
      ...sec,
      content: patch(sec.content),
      actions: sec.actions.map((act) => ({
        ...act,
        detail: patch(act.detail),
      })),
    })),
    slots: {
      pageCount: patch(prev.slots.pageCount),
      visualStyle: patch(prev.slots.visualStyle),
      contentOwnership: patch(prev.slots.contentOwnership),
      deadline: patch(prev.slots.deadline),
      definitionOfDone: patch(prev.slots.definitionOfDone),
    },
    vagueTerms: prev.vagueTerms.map((t) => ({ ...t, ...patch(t) })),
    otherRequirements: prev.otherRequirements.map((r) => ({ ...r, ...patch(r) })),
    exclusions: prev.exclusions.map((e) => ({ ...e, ...patch(e) })),
  };
}

export function App({
  initialSample = null,
  initialShowIntake = true,
  initialTier = "free",
}: {
  initialSample?: SampleKey | null;
  initialShowIntake?: boolean;
  initialTier?: "free" | "paid";
}) {
  const [sampleKey, setSampleKey] = useState<SampleKey | null>(initialSample);
  const [customState, setCustomState] = useState<ProjectState | null>(null);
  const [showIntake, setShowIntake] = useState(
    initialSample !== null ? false : initialShowIntake,
  );
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [tier, setTier] = useState<"free" | "paid">(initialTier);
  const [selected, setSelected] = useState<SelectedControl>({ kind: "home" });
  const [detailHighlight, setDetailHighlight] = useState<{
    id: string;
    label: string;
    evidences: Evidence[];
  } | null>(null);
  const [mobileTab, setMobileTab] = useState<"skeleton" | "original">(
    "skeleton",
  );
  const [scrollRequestId, setScrollRequestId] = useState(0);
  const [showReplyBox, setShowReplyBox] = useState(false);
  const [replyDraft, setReplyDraft] = useState("");
  const [isApplyingReply, setIsApplyingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyNotice, setReplyNotice] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem("br-theme", theme);
    } catch {
      // Ignore storage quota / privacy errors
    }
  }, [theme]);

  useEffect(() => {
    let active = true;
    void checkHealth().then((info) => {
      if (active && info) {
        setTier(info.tier);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const state: ProjectState | null =
    customState ?? (sampleKey !== null ? SAMPLE_STATES[sampleKey] : null);
  const isSyntheticSample = sampleKey !== null && customState === null;
  const counts = state ? countStatuses(state) : null;
  const totalCount = counts
    ? counts.confirmed +
      counts.flexible +
      counts.markedByYou +
      counts.unclear +
      counts.missing
    : 0;

  const switchSample = (next: SampleKey) => {
    setSampleKey(next);
    setCustomState(null);
    setShowIntake(false);
    setShowReplyBox(false);
    setReplyDraft("");
    setSelected({ kind: "home" });
    setDetailHighlight(null);
    setMobileTab("skeleton");
  };

  const handleExtracted = (nextState: ProjectState) => {
    setSampleKey(null);
    setCustomState(nextState);
    setShowIntake(false);
    setShowReplyBox(false);
    setReplyDraft("");
    setSelected({ kind: "home" });
    setDetailHighlight(null);
    setMobileTab("skeleton");
  };

  const handleClearSession = () => {
    setSampleKey(null);
    setCustomState(null);
    setShowIntake(true);
    setShowReplyBox(false);
    setReplyDraft("");
    setSelected({ kind: "home" });
    setDetailHighlight(null);
    setMobileTab("skeleton");
  };

  const handleAddUnverified = (entry: UnverifiedItem) => {
    if (!state) return;
    setSampleKey(null);
    setCustomState((prev) => addUnverifiedAsUserMarked(prev ?? state, entry));
  };

  const handleEditItem = (
    itemId: string,
    certainty: Certainty,
    text: string,
  ) => {
    if (!state) return;
    setSampleKey(null);
    setCustomState((prev) =>
      updateItemAsUserMarked(prev ?? state, itemId, certainty, text),
    );
  };

  const handleAddClientReply = async () => {
    if (!state || !replyDraft.trim() || isApplyingReply) return;
    const reply = {
      id: `msg-reply-${Date.now()}`,
      kind: "reply" as const,
      from: "client" as const,
      text: replyDraft.trim(),
    };

    setIsApplyingReply(true);
    setReplyError(null);
    setReplyNotice(null);

    try {
      const { state: nextState, changes } = await applyClientReply(state, reply);
      setSampleKey(null);
      setCustomState(nextState);
      setDetailHighlight(null);
      setReplyDraft("");
      setShowReplyBox(false);
      setMobileTab("skeleton");
      setReplyNotice(
        changes > 0
          ? `Follow-up reply merged — ${changes} ${changes === 1 ? "item" : "items"} updated.`
          : "Follow-up reply logged — no existing items needed changing.",
      );
    } catch (err) {
      setReplyError(
        err instanceof Error
          ? err.message
          : "Could not analyse the follow-up reply. Please retry.",
      );
    } finally {
      setIsApplyingReply(false);
    }
  };

  const handleSelectControl = (control: SelectedControl) => {
    setSelected(control);
    setDetailHighlight(null);
  };

  const handleHighlightDetail = (
    id: string,
    label: string,
    evidences: Evidence[],
  ) => {
    if (detailHighlight?.id === id) {
      setDetailHighlight(null);
    } else {
      setDetailHighlight({ id, label, evidences });
    }
  };

  const handleSeeInOriginal = (
    id: string,
    label: string,
    evidences: Evidence[],
  ) => {
    setDetailHighlight({ id, label, evidences });
    setMobileTab("original");
    setScrollRequestId((n) => n + 1);
  };

  const handleSeeControlInOriginal = (label: string, evidences: Evidence[]) => {
    setDetailHighlight(null);
    setMobileTab("original");
    setScrollRequestId((n) => n + 1);
    void label;
    void evidences;
  };

  let activeEvidences: Evidence[] = [];
  let activeLabel: string | null = null;

  if (state) {
    if (detailHighlight) {
      activeEvidences = detailHighlight.evidences;
      activeLabel = detailHighlight.label;
    } else if (selected.kind === "element") {
      const el = state.elements.find((item) => item.id === selected.elementId);
      if (el) {
        activeLabel = el.label;
        activeEvidences = [
          ...(el.exists.evidence ? [el.exists.evidence] : []),
          ...(el.opens.evidence ? [el.opens.evidence] : []),
        ];
      }
    } else if (selected.kind === "other-buttons") {
      if (state.unnamedButtons.evidence) {
        activeLabel = "Other buttons";
        activeEvidences = [state.unnamedButtons.evidence];
      }
    } else if (state.homeScreen.evidence) {
      activeLabel = "Home screen";
      activeEvidences = [state.homeScreen.evidence];
    }
  }

  return (
    <div className="min-h-screen">
      {/* Studio header — sticky on desktop so mobile viewport stays roomy */}
      <header className="br-header z-20 border-b backdrop-blur-md lg:sticky lg:top-0">
        <div
          className={`mx-auto px-4 py-3 transition-all duration-300 sm:px-6 ${
            state ? "max-w-[1380px]" : "max-w-5xl"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <BrandMark className="h-9 w-9 shrink-0 shadow-xs transition-transform duration-200 hover:scale-105" />
              <div>
                <h1 className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">
                  BriefReady
                </h1>
                <p className="text-xs font-medium text-slate-500">
                  Clickable screen skeleton — confirmed, up to you, unclear, or missing
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {state ? (
                <>
                  <button
                    type="button"
                    aria-pressed={showIntake}
                    onClick={() => setShowIntake((v) => !v)}
                    className={`px-3 py-1.5 text-xs font-semibold sm:text-sm ${
                      showIntake ? "br-btn-active" : "br-btn-secondary"
                    }`}
                  >
                    Paste a request
                  </button>
                  <button
                    type="button"
                    aria-pressed={isSyntheticSample && sampleKey === "a"}
                    onClick={() => switchSample("a")}
                    className={`px-3 py-1.5 text-xs font-semibold sm:text-sm ${
                      isSyntheticSample && sampleKey === "a"
                        ? "br-btn-active"
                        : "br-btn-secondary"
                    }`}
                  >
                    Try sample A
                  </button>
                  <button
                    type="button"
                    aria-pressed={
                      isSyntheticSample &&
                      (sampleKey === "b-before" || sampleKey === "b-after")
                    }
                    onClick={() => switchSample("b-before")}
                    className={`px-3 py-1.5 text-xs font-semibold sm:text-sm ${
                      isSyntheticSample &&
                      (sampleKey === "b-before" || sampleKey === "b-after")
                        ? "br-btn-active"
                        : "br-btn-secondary"
                    }`}
                  >
                    Try sample B
                  </button>
                  <button
                    type="button"
                    aria-pressed={isSyntheticSample && sampleKey === "c"}
                    onClick={() => switchSample("c")}
                    className={`px-3 py-1.5 text-xs font-semibold sm:text-sm ${
                      isSyntheticSample && sampleKey === "c"
                        ? "br-btn-active"
                        : "br-btn-secondary"
                    }`}
                  >
                    Video app (V2)
                  </button>
                  {isSyntheticSample && sampleKey === "b-before" ? (
                    <button
                      type="button"
                      onClick={() => switchSample("b-after")}
                      className="inline-flex items-center gap-1.5 rounded-[0.65rem] border border-sky-700 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-950 shadow-2xs transition duration-180 hover:-translate-y-0.5 hover:bg-sky-100 hover:shadow-xs active:scale-95 sm:text-sm"
                    >
                      <ReplyIcon className="h-3.5 w-3.5" />
                      Apply sample reply
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setShowReplyBox((v) => !v)}
                    className="br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
                    title="Log a client reply (Pass 2)"
                  >
                    <ReplyIcon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Add reply</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSession}
                    className="inline-flex items-center gap-1 rounded-[0.65rem] border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition duration-180 hover:-translate-y-0.5 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-900 active:scale-95"
                    title="Delete / clear session"
                  >
                    <TrashIcon className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Clear</span>
                  </button>
                </>
              ) : null}

              {/* Modern Light / Dark theme switch */}
              <button
                type="button"
                aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
                className="br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
              >
                {theme === "dark" ? (
                  <SunIcon className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <MoonIcon className="h-3.5 w-3.5 text-slate-700" />
                )}
                <span className="hidden sm:inline">
                  {theme === "dark" ? "Light" : "Dark"}
                </span>
              </button>
            </div>
          </div>

          {counts ? (
            <div className="mt-3 space-y-2 border-t border-slate-100 pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <p
                  data-testid="status-counts"
                  className="font-bold text-slate-900"
                >
                  {formatStatusCounts(counts)}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {state?.mode ? (
                    <span className="br-mono rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                      {state.mode} mode
                    </span>
                  ) : null}
                  {isSyntheticSample ? (
                    <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      Synthetic sample, not a real client
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      <ShieldCheckIcon className="h-3.5 w-3.5 text-emerald-700" />
                      Proof-gated review session
                    </span>
                  )}
                </div>
              </div>

              {/* Segmented 4-color certainty meter bar */}
              {totalCount > 0 ? (
                <div
                  aria-hidden="true"
                  className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
                >
                  {counts.confirmed > 0 ? (
                    <div
                      className="h-full bg-emerald-600 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      style={{
                        width: `${(counts.confirmed / totalCount) * 100}%`,
                      }}
                    />
                  ) : null}
                  {counts.flexible > 0 ? (
                    <div
                      className="h-full bg-sky-500 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      style={{
                        width: `${(counts.flexible / totalCount) * 100}%`,
                      }}
                    />
                  ) : null}
                  {counts.markedByYou > 0 ? (
                    <div
                      className="h-full bg-slate-700 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      style={{
                        width: `${(counts.markedByYou / totalCount) * 100}%`,
                      }}
                    />
                  ) : null}
                  {counts.unclear > 0 ? (
                    <div
                      className="h-full bg-amber-500 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      style={{
                        width: `${(counts.unclear / totalCount) * 100}%`,
                      }}
                    />
                  ) : null}
                  {counts.missing > 0 ? (
                    <div
                      className="h-full bg-rose-500 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      style={{
                        width: `${(counts.missing / totalCount) * 100}%`,
                      }}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </header>

      <main
        className={`mx-auto space-y-6 px-4 py-6 sm:px-6 ${
          state ? "max-w-[1380px]" : "max-w-5xl"
        }`}
      >
        {/* Clean focused intro strip only when landing on empty intake */}
        {!state ? (
          <div className="br-fade-up mb-1 max-w-3xl">
            <h2 className="text-balance text-3xl font-extrabold leading-[1.15] tracking-tight text-slate-900 sm:text-4xl">
              Separate what the client actually said from what is still unknown.
            </h2>
            <p className="mt-3 max-w-2xl text-balance text-sm leading-relaxed text-slate-600 sm:text-[15px]">
              Paste a vague email, WhatsApp chat, or project brief. BriefReady maps every button and screen onto an interactive skeleton backed strictly by exact verbatim quotes—never invented requirements.
            </p>
          </div>
        ) : null}

        {showIntake || !state ? (
          <IntakePanel
            tier={tier}
            onExtracted={handleExtracted}
            onLoadSampleA={() => switchSample("a")}
            onLoadSampleB={() => switchSample("b-before")}
            onLoadSampleC={() => switchSample("c")}
          />
        ) : null}

        {/* Optional three-point trust strip on landing */}
        {!state ? (
          <div className="br-fade-up grid grid-cols-1 gap-3.5 pt-1 sm:grid-cols-3">
            <div className="br-card-subtle p-4 sm:p-5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                01 · Exact Proof Only
              </p>
              <p className="mt-1.5 text-sm font-bold text-slate-900">
                No quote, no green badge
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Code verifies every claimed quote verbatim inside the client’s original message before anything turns confirmed.
              </p>
            </div>
            <div className="br-card-subtle p-4 sm:p-5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                02 · Per-State Skeleton
              </p>
              <p className="mt-1.5 text-sm font-bold text-slate-900">
                Button ≠ Screen content
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Click any top box or bottom nav circle to inspect what it opens—exposing buttons whose screens are still TBC.
              </p>
            </div>
            <div className="br-card-subtle p-4 sm:p-5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-800">
                03 · Ready to Send Back
              </p>
              <p className="mt-1.5 text-sm font-bold text-slate-900">
                Questions, checklist &amp; brief
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Edit decisions inline as “Marked by you”, check off deliverables, and copy prioritized questions in one click.
              </p>
            </div>
          </div>
        ) : null}

        {/* Add follow-up client reply drawer */}
        {state && showReplyBox ? (
          <section
            aria-label="Add client reply"
            className="br-card br-fade-up border-sky-200 bg-sky-50/45 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Log a client follow-up reply (Pass 2)
              </h2>
              <button
                type="button"
                disabled={isApplyingReply}
                onClick={() => {
                  setShowReplyBox(false);
                  setReplyError(null);
                }}
                className="rounded-md px-2 py-1 text-xs font-semibold text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-45"
              >
                Close
              </button>
            </div>
            <textarea
              value={replyDraft}
              onChange={(e) => {
                setReplyDraft(e.target.value);
                setReplyError(null);
              }}
              disabled={isApplyingReply}
              rows={3}
              placeholder="Paste the client's reply here to re-analyse and update the skeleton, checklist, and questions…"
              className="mt-2.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none disabled:bg-slate-100 disabled:opacity-70"
            />
            {isApplyingReply ? (
              <div
                role="status"
                className="mt-2.5 flex items-center gap-2 rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs font-semibold text-sky-900"
              >
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-sky-300 border-t-sky-800"
                />
                Analysing follow-up reply and updating the skeleton, checklist, and questions…
              </div>
            ) : null}
            {replyError ? (
              <div
                role="alert"
                className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-950"
              >
                <span className="font-medium">{replyError}</span>
                <button
                  type="button"
                  onClick={() => void handleAddClientReply()}
                  disabled={isApplyingReply}
                  className="rounded-md border border-rose-700 bg-white px-2.5 py-1 text-xs font-semibold text-rose-950 hover:bg-rose-100 disabled:opacity-50"
                >
                  Retry
                </button>
              </div>
            ) : null}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleAddClientReply()}
                disabled={!replyDraft.trim() || isApplyingReply}
                className="br-btn-primary inline-flex items-center gap-2 px-3.5 py-1.5 text-xs disabled:opacity-45"
              >
                {isApplyingReply ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 animate-spin rounded-full border-2 border-white/40 border-t-white"
                    />
                    Analysing reply…
                  </>
                ) : (
                  "Analyse & update brief"
                )}
              </button>
              <span className="text-[11px] text-slate-600">
                Re-runs the proof gate on the full thread (request + reply).
              </span>
            </div>
          </section>
        ) : null}

        {state && replyNotice ? (
          <div
            role="status"
            className="br-fade-up flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-700/40 bg-emerald-50/90 px-4 py-2.5 text-xs font-semibold text-emerald-950"
          >
            <span>{replyNotice}</span>
            <button
              type="button"
              onClick={() => setReplyNotice(null)}
              className="rounded-md px-2 py-0.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {state ? (
          <div
            key={sampleKey ?? "custom"}
            className="br-fade-up space-y-5"
          >
            {/* Mobile tab toggle (lg+ shows both columns side by side) */}
            <div
              role="group"
              aria-label="View switch"
              className="flex gap-2 lg:hidden"
            >
              <button
                type="button"
                aria-pressed={mobileTab === "skeleton"}
                onClick={() => setMobileTab("skeleton")}
                className={`flex-1 px-3 py-2 text-sm font-semibold ${
                  mobileTab === "skeleton"
                    ? "br-btn-active"
                    : "br-btn-secondary"
                }`}
              >
                Skeleton
              </button>
              <button
                type="button"
                aria-pressed={mobileTab === "original"}
                onClick={() => setMobileTab("original")}
                className={`flex-1 px-3 py-2 text-sm font-semibold ${
                  mobileTab === "original"
                    ? "br-btn-active"
                    : "br-btn-secondary"
                }`}
              >
                Original
              </button>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,410px)_minmax(0,1fr)] lg:items-start">
              <div
                data-testid="original-panel"
                className={`${
                  mobileTab === "original" ? "block br-tab-enter" : "hidden"
                } lg:sticky lg:top-[7.5rem] lg:block`}
              >
                <OriginalMessages
                  messages={state.messages}
                  evidences={activeEvidences}
                  scrollRequestId={scrollRequestId}
                  activeLabel={activeLabel}
                />
              </div>

              <div
                data-testid="skeleton-panel"
                className={`br-no-anchor space-y-6 ${
                  mobileTab === "skeleton" ? "block br-tab-enter" : "hidden"
                } lg:block`}
              >
                <SkeletonPanel
                  elements={state.elements}
                  sections={state.sections}
                  unnamedButtons={state.unnamedButtons}
                  homeScreen={state.homeScreen}
                  selected={selected}
                  onSelect={handleSelectControl}
                  onSeeInOriginal={handleSeeControlInOriginal}
                  onEditItem={handleEditItem}
                  statusSummary={counts ? formatStatusCounts(counts) : undefined}
                />

                <BriefOutputPanel state={state} />

                <ProjectDetails
                  state={state}
                  activeHighlightId={detailHighlight?.id ?? null}
                  onHighlightItem={handleHighlightDetail}
                  onSeeInOriginal={handleSeeInOriginal}
                  onEditItem={handleEditItem}
                />

                <UnverifiedTray
                  items={state.unverified}
                  onAddAsUserMarked={handleAddUnverified}
                />
              </div>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}

export default App;
