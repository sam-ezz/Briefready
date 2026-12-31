import type { Evidence, Item, Message, ProjectState } from "../types/state";
import { isSatisfied } from "./stateUtils";

export interface ClientAuditFinding {
  severity: "info" | "warning" | "error";
  category:
    | "proof_missing"
    | "quote_mismatch"
    | "missing_state"
    | "contradiction"
    | "unverified_claim"
    | "unnamed_buttons";
  targetId: string;
  message: string;
}

export interface ClientAuditReport {
  findings: ClientAuditFinding[];
  proofVerifiedCount: number;
  proofMissingGreenCount: number;
  missingScreenStateCount: number;
  contradictionCount: number;
  unverifiedCount: number;
  passed: boolean;
}

function verifyEvidenceSlice(
  ev: Evidence,
  messageMap: Map<string, Message>,
): boolean {
  const msg = messageMap.get(ev.messageId);
  if (!msg || msg.from !== "client" || !ev.quote) return false;
  if (ev.start < 0 || ev.end > msg.text.length || ev.start >= ev.end) {
    return false;
  }
  return msg.text.slice(ev.start, ev.end) === ev.quote;
}

/**
 * Deterministic Stage 2/3 client-side proof & certainty audit (V2).
 */
export function auditProjectState(state: ProjectState): ClientAuditReport {
  const messageMap = new Map<string, Message>(
    state.messages.map((m) => [m.id, m]),
  );
  const findings: ClientAuditFinding[] = [];
  let proofVerifiedCount = 0;
  let proofMissingGreenCount = 0;
  let missingScreenStateCount = 0;
  let contradictionCount = 0;

  const inspectItem = (item: Item, label: string) => {
    if (item.evidence) {
      if (verifyEvidenceSlice(item.evidence, messageMap)) {
        proofVerifiedCount += 1;
      } else {
        findings.push({
          severity: "error",
          category: "quote_mismatch",
          targetId: item.id,
          message: `"${label}" quote does not match the client message verbatim.`,
        });
      }
    }

    if (item.certainty === "confirmed" && item.origin === "client") {
      if (!item.evidence || !item.evidence.quote.trim()) {
        proofMissingGreenCount += 1;
        findings.push({
          severity: "error",
          category: "proof_missing",
          targetId: item.id,
          message: `"${label}" is marked client-confirmed without valid quote proof.`,
        });
      }
    }

    if (item.conflict) {
      contradictionCount += 1;
      findings.push({
        severity: "warning",
        category: "contradiction",
        targetId: item.id,
        message: `"${label}" may contradict a follow-up reply.`,
      });
    }
  };

  for (const el of state.elements) {
    inspectItem(el.exists, `${el.label} (button)`);
    inspectItem(el.opens, `${el.label} (screen)`);
    if (isSatisfied(el.exists.certainty) && !isSatisfied(el.opens.certainty)) {
      missingScreenStateCount += 1;
      findings.push({
        severity: "info",
        category: "missing_state",
        targetId: el.id,
        message: `"${el.label}" button is confirmed, but what it opens is still ${el.opens.certainty}.`,
      });
    }
  }

  for (const sec of state.sections ?? []) {
    inspectItem(sec.content, `Section: ${sec.title}`);
    for (const act of sec.actions) {
      inspectItem(act.detail, `Action: ${sec.title} → ${act.label}`);
    }
  }

  inspectItem(state.homeScreen, "Home screen");
  inspectItem(state.unnamedButtons, "Other buttons");

  if (state.unnamedButtons.certainty === "unclear") {
    findings.push({
      severity: "warning",
      category: "unnamed_buttons",
      targetId: state.unnamedButtons.id,
      message: "Client mentioned unnamed buttons without specifying labels or screens.",
    });
  }

  inspectItem(state.slots.pageCount, "Page count");
  inspectItem(state.slots.visualStyle, "Visual style");
  inspectItem(state.slots.contentOwnership, "Content ownership");
  inspectItem(state.slots.deadline, "Deadline");
  inspectItem(state.slots.definitionOfDone, "Definition of done");

  for (const term of state.vagueTerms) {
    inspectItem(term, `Vague word: ${term.label}`);
  }
  for (const req of state.otherRequirements) {
    inspectItem(req, `Requirement: ${req.label}`);
  }
  for (const excl of state.exclusions) {
    inspectItem(excl, `Exclusion: ${excl.label}`);
  }

  for (const u of state.unverified) {
    findings.push({
      severity: "warning",
      category: "unverified_claim",
      targetId: u.id,
      message: `"${u.label}" failed unique quote verification and was quarantined.`,
    });
  }

  const hasErrors = findings.some((f) => f.severity === "error");

  return {
    findings,
    proofVerifiedCount,
    proofMissingGreenCount,
    missingScreenStateCount,
    contradictionCount,
    unverifiedCount: state.unverified.length,
    passed: !hasErrors,
  };
}

export interface PrioritizedQuestion {
  id: string;
  priority: "blocker" | "interaction" | "detail";
  priorityLabel: string;
  sourceLabel: string;
  question: string;
  status: "unclear" | "missing";
}

export interface ChecklistEntry {
  id: string;
  label: string;
  status: Item["certainty"];
  origin: Item["origin"];
  quote: string | null;
  category: "screen" | "scope" | "requirement";
  priority: PrioritizedQuestion["priority"];
  priorityLabel: string;
}

/** Collect prioritized client questions from all unclear/missing items (NO questions for confirmed or flexible/blue!). */
export function buildPrioritizedQuestions(
  state: ProjectState,
): PrioritizedQuestion[] {
  const list: PrioritizedQuestion[] = [];
  const seen = new Set<string>();

  const push = (
    item: Item,
    sourceLabel: string,
    priority: PrioritizedQuestion["priority"],
    priorityLabel: string,
  ) => {
    if (item.certainty === "confirmed" || item.certainty === "flexible") return;
    const q = item.question.trim();
    if (!q || seen.has(q.toLowerCase())) return;
    seen.add(q.toLowerCase());
    list.push({
      id: item.id,
      priority,
      priorityLabel,
      sourceLabel,
      question: q,
      status: item.certainty,
    });
  };

  // 1. Scope blockers first: unnamed buttons, page count, deadline, definition of done
  if (state.unnamedButtons.certainty === "unclear") {
    push(state.unnamedButtons, "Other buttons", "blocker", "Scope blocker");
  }
  push(state.slots.pageCount, "Page count", "blocker", "Scope blocker");
  push(state.slots.deadline, "Deadline", "blocker", "Scope blocker");
  push(
    state.slots.definitionOfDone,
    "Definition of done",
    "blocker",
    "Scope blocker",
  );

  // 2. Missing screens, interactions & dynamic sections
  push(state.homeScreen, "Home screen", "interaction", "Screen & flow");
  for (const el of state.elements) {
    push(el.exists, `${el.label} button`, "interaction", "Screen & flow");
    push(el.opens, `${el.label} screen`, "interaction", "Screen & flow");
  }
  for (const sec of state.sections ?? []) {
    push(sec.content, `${sec.title} section`, "interaction", "Screen & flow");
    for (const act of sec.actions) {
      push(act.detail, `${sec.title} → ${act.label}`, "interaction", "Screen & flow");
    }
  }

  // 3. Details & subjective wording
  push(state.slots.visualStyle, "Visual style", "detail", "Details");
  push(state.slots.contentOwnership, "Content ownership", "detail", "Details");
  for (const term of state.vagueTerms) {
    push(term, `Vague word: ${term.label}`, "detail", "Details");
  }
  for (const req of state.otherRequirements) {
    push(req, req.label, "detail", "Details");
  }

  return list;
}

/** Build deliverables checklist in the exact same priority order as Questions. */
export function buildChecklist(state: ProjectState): ChecklistEntry[] {
  const entries: ChecklistEntry[] = [];
  const seenQuestions = new Set<string>();

  const pushEntry = (
    id: string,
    label: string,
    item: Item,
    category: ChecklistEntry["category"],
    priority: PrioritizedQuestion["priority"],
    priorityLabel: string,
    dedupeByQuestion = false,
  ) => {
    const q = item.question.trim().toLowerCase();
    if (dedupeByQuestion && q && seenQuestions.has(q)) return;
    if (q) seenQuestions.add(q);
    entries.push({
      id,
      label,
      status: item.certainty,
      origin: item.origin,
      quote: item.evidence?.quote ?? item.text,
      category,
      priority,
      priorityLabel,
    });
  };

  // 1. Scope blockers first (matches buildPrioritizedQuestions)
  if (state.unnamedButtons.certainty === "unclear") {
    pushEntry(
      `chk-${state.unnamedButtons.id}`,
      "Clarify unnamed buttons",
      state.unnamedButtons,
      "scope",
      "blocker",
      "Scope blocker",
    );
  }
  pushEntry(
    `chk-${state.slots.pageCount.id}`,
    "Confirm exact page / screen count",
    state.slots.pageCount,
    "scope",
    "blocker",
    "Scope blocker",
  );
  pushEntry(
    `chk-${state.slots.deadline.id}`,
    "Confirm hard deadline",
    state.slots.deadline,
    "scope",
    "blocker",
    "Scope blocker",
  );
  pushEntry(
    `chk-${state.slots.definitionOfDone.id}`,
    "Confirm definition of done",
    state.slots.definitionOfDone,
    "scope",
    "blocker",
    "Scope blocker",
  );

  // 2. Screens, flow & dynamic sections (matches buildPrioritizedQuestions)
  pushEntry(
    `chk-${state.homeScreen.id}`,
    "Confirm home screen content",
    state.homeScreen,
    "screen",
    "interaction",
    "Screen & flow",
  );
  for (const el of state.elements) {
    pushEntry(
      `chk-${el.id}-exists`,
      `${el.label} (${el.area === "top" ? "top bar" : "bottom nav"})`,
      el.exists,
      "screen",
      "interaction",
      "Screen & flow",
    );
    pushEntry(
      `chk-${el.id}-opens`,
      `Define what "${el.label}" opens`,
      el.opens,
      "screen",
      "interaction",
      "Screen & flow",
    );
  }
  for (const sec of state.sections ?? []) {
    pushEntry(
      `chk-${sec.id}`,
      `Section: ${sec.title}`,
      sec.content,
      "screen",
      "interaction",
      "Screen & flow",
    );
  }

  // 3. Details & subjective wording (matches buildPrioritizedQuestions)
  pushEntry(
    `chk-${state.slots.visualStyle.id}`,
    "Confirm visual style direction",
    state.slots.visualStyle,
    "scope",
    "detail",
    "Details",
  );
  pushEntry(
    `chk-${state.slots.contentOwnership.id}`,
    "Confirm copy & asset ownership",
    state.slots.contentOwnership,
    "scope",
    "detail",
    "Details",
  );
  for (const term of state.vagueTerms) {
    const overlapsSlot = [
      state.slots.pageCount,
      state.slots.visualStyle,
      state.slots.contentOwnership,
      state.slots.deadline,
      state.slots.definitionOfDone,
    ].some(
      (slot) =>
        slot.evidence &&
        term.evidence &&
        slot.evidence.messageId === term.evidence.messageId &&
        term.evidence.start < slot.evidence.end &&
        slot.evidence.start < term.evidence.end,
    );
    if (!overlapsSlot) {
      pushEntry(
        `chk-${term.id}`,
        `Clarify "${term.label}"`,
        term,
        "requirement",
        "detail",
        "Details",
        true,
      );
    }
  }
  for (const req of state.otherRequirements) {
    pushEntry(
      `chk-${req.id}`,
      req.label,
      req,
      "requirement",
      "detail",
      "Details",
      true,
    );
  }

  return entries;
}

/** Build clean copyable markdown/plain-text draft brief. */
export function formatBriefText(state: ProjectState): string {
  const lines: string[] = [
    "BRIEFREADY — DRAFT PROJECT BRIEF",
    "================================",
    "",
    "CONFIRMED & DECIDED",
    "-------------------",
  ];

  const statusTag = (item: Item) => {
    if (item.certainty === "confirmed") {
      return item.origin === "user" ? "(Marked by you)" : "(Confirmed by client)";
    }
    if (item.certainty === "flexible") {
      return item.origin === "user" ? "(Up to you · Marked by you)" : "(Up to you)";
    }
    if (item.certainty === "unclear") return "(Unclear — TBC)";
    return "(Missing — TBC)";
  };

  const renderLine = (label: string, item: Item) => {
    const val = item.text ? `"${item.text}"` : "To be confirmed";
    return `- ${label}: ${val} ${statusTag(item)}`;
  };

  lines.push(renderLine("Home screen", state.homeScreen));
  lines.push(renderLine("Page count", state.slots.pageCount));
  lines.push(renderLine("Visual style", state.slots.visualStyle));
  lines.push(renderLine("Content ownership", state.slots.contentOwnership));
  lines.push(renderLine("Deadline", state.slots.deadline));
  lines.push(renderLine("Definition of done", state.slots.definitionOfDone));

  if (state.elements.length > 0) {
    lines.push("", "CONTROLS & SCREENS", "------------------");
    for (const el of state.elements) {
      const label = statusTag(el.exists).slice(1, -1);
      lines.push(
        `- ${el.label} (${el.area === "top" ? "Top bar" : "Bottom nav"}) — ${label}`,
      );
      const opensText = el.opens.text ? `"${el.opens.text}"` : "To be confirmed";
      lines.push(`  -> Opens: ${opensText} ${statusTag(el.opens)}`);

      const screenSections = (state.sections ?? [])
        .filter((s) => s.screenId === el.id)
        .sort((a, b) => a.order - b.order);
      for (const sec of screenSections) {
        lines.push(`  * ${sec.title}: ${sec.content.text ? `"${sec.content.text}"` : "TBC"} ${statusTag(sec.content)}`);
        for (const act of sec.actions) {
          lines.push(`    - ${act.label}: ${act.detail.text ? `"${act.detail.text}"` : "TBC"} ${statusTag(act.detail)}`);
        }
      }
    }
    if (state.unnamedButtons.certainty === "unclear") {
      lines.push(
        `- Other buttons: ${state.unnamedButtons.text ? `"${state.unnamedButtons.text}"` : "TBC"} (Unclear — TBC)`,
      );
    }
  }

  if (state.otherRequirements.length > 0) {
    lines.push("", "OTHER REQUIREMENTS", "------------------");
    for (const req of state.otherRequirements) {
      lines.push(renderLine(req.label, req));
    }
  }

  if (state.exclusions.length > 0) {
    lines.push("", "EXCLUSIONS", "----------");
    for (const excl of state.exclusions) {
      lines.push(renderLine(excl.label, excl));
    }
  }

  const questions = buildPrioritizedQuestions(state);
  if (questions.length > 0) {
    lines.push("", "OPEN QUESTIONS FOR CLIENT", "-------------------------");
    questions.forEach((q, idx) => {
      lines.push(`${idx + 1}. ${q.question}`);
    });
  }

  return lines.join("\n");
}
