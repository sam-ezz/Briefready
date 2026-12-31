import type {
  Certainty,
  Element,
  Evidence,
  Item,
  NamedItem,
  ProjectState,
  Slots,
} from "../types/state";

export const SLOT_ORDER: Array<{ key: keyof Slots; label: string }> = [
  { key: "pageCount", label: "Page count" },
  { key: "visualStyle", label: "Visual style" },
  { key: "contentOwnership", label: "Content ownership" },
  { key: "deadline", label: "Deadline" },
  { key: "definitionOfDone", label: "Definition of done" },
];

export interface StatusCounts {
  confirmed: number;
  flexible: number;
  markedByYou: number;
  unclear: number;
  missing: number;
}

export interface DerivedButtonSummary {
  certainty: Certainty;
  isClientConfirmed: boolean;
  isUserMarked: boolean;
  label: string;
  text: string;
}

export interface NavBarStatus {
  certainty: "confirmed" | "unclear" | "missing";
  label: string;
  summary: string;
}

export function isSatisfied(certainty: Certainty): boolean {
  return certainty === "confirmed" || certainty === "flexible";
}

export function hasEvidenceOverlap(
  a: Evidence | null,
  b: Evidence | null,
): boolean {
  if (!a || !b) return false;
  if (a.messageId !== b.messageId) return false;
  return a.start < b.end && b.start < a.end;
}

export function isVagueTermOverlappingSlot(
  term: NamedItem,
  slots: Slots,
): boolean {
  if (!term.evidence) return false;
  return SLOT_ORDER.some(({ key }) =>
    hasEvidenceOverlap(term.evidence, slots[key].evidence),
  );
}

/**
 * Counts statuses per V2 rules:
 * - Included: each element's exists & opens, homeScreen, the 5 slots,
 *   otherRequirements, vagueTerms not overlapping a slot, dynamic sections
 *   (and their nested action details), and unnamedButtons only when unclear.
 * - Excluded: exclusions, unverified, derived line.
 * - Blue ("flexible" / "Up to you") counts separately.
 * - User-confirmed items count as `markedByYou`, never `confirmed`.
 */
export function countStatuses(state: ProjectState): StatusCounts {
  const counts: StatusCounts = {
    confirmed: 0,
    flexible: 0,
    markedByYou: 0,
    unclear: 0,
    missing: 0,
  };

  const tally = (item: Item) => {
    if (item.certainty === "confirmed") {
      if (item.origin === "user") {
        counts.markedByYou += 1;
      } else {
        counts.confirmed += 1;
      }
    } else if (item.certainty === "flexible") {
      counts.flexible += 1;
    } else if (item.certainty === "unclear") {
      counts.unclear += 1;
    } else {
      counts.missing += 1;
    }
  };

  for (const el of state.elements) {
    tally(el.exists);
    tally(el.opens);
  }

  for (const sec of state.sections ?? []) {
    tally(sec.content);
    for (const act of sec.actions) {
      tally(act.detail);
    }
  }

  tally(state.homeScreen);

  for (const { key } of SLOT_ORDER) {
    tally(state.slots[key]);
  }

  for (const req of state.otherRequirements) {
    tally(req);
  }

  for (const term of state.vagueTerms) {
    if (!isVagueTermOverlappingSlot(term, state.slots)) {
      tally(term);
    }
  }

  if (state.unnamedButtons.certainty === "unclear") {
    tally(state.unnamedButtons);
  }

  return counts;
}

export function formatStatusCounts(counts: StatusCounts): string {
  const parts = [`${counts.confirmed} confirmed`];
  if (counts.flexible > 0) {
    parts.push(`${counts.flexible} up to you`);
  }
  if (counts.markedByYou > 0) {
    parts.push(`${counts.markedByYou} marked by you`);
  }
  parts.push(`${counts.unclear} unclear`, `${counts.missing} missing`);
  return parts.join(", ");
}

/**
 * V2 rectangular bottom nav bar roll-up rule:
 * - Green once all listed buttons have both name & screen confirmed or blue ("Up to you")
 *   AND no unnamed buttons remain unclear.
 * - Blue buttons stay blue individually inside the green bar.
 * - Yellow if any button is missing its screen or unnamed buttons remain unclear.
 */
export function deriveNavBarStatus(
  navElements: Element[],
  unnamedButtons: Item,
): NavBarStatus {
  const hasUnnamed = unnamedButtons.certainty === "unclear";
  if (navElements.length === 0) {
    if (hasUnnamed) {
      return {
        certainty: "unclear",
        label: "Unnamed buttons pending",
        summary: "Client mentioned buttons without naming them yet.",
      };
    }
    return {
      certainty: "missing",
      label: "No nav buttons specified",
      summary: "No bottom navigation buttons have been specified yet.",
    };
  }

  if (hasUnnamed) {
    return {
      certainty: "unclear",
      label: "Waiting on other buttons",
      summary: "Some buttons in this bar still need to be named.",
    };
  }

  const allSatisfied = navElements.every(
    (el) => isSatisfied(el.exists.certainty) && isSatisfied(el.opens.certainty),
  );
  if (allSatisfied) {
    const blueCount = navElements.filter(
      (el) => el.exists.certainty === "flexible" || el.opens.certainty === "flexible",
    ).length;
    return {
      certainty: "confirmed",
      label: "All nav buttons ready",
      summary:
        blueCount > 0
          ? `All ${navElements.length} buttons covered (${blueCount} up to you).`
          : `All ${navElements.length} buttons and screens confirmed.`,
    };
  }

  return {
    certainty: "unclear",
    label: "Screens still TBC",
    summary: "Every button is listed, but one or more screens still need detail.",
  };
}

/**
 * Derived sixth project-details line: "What each button does".
 * Blue ("flexible") counts as satisfied inside the bar/summary (like green).
 */
export function deriveButtonSummary(elements: Element[]): DerivedButtonSummary {
  if (elements.length === 0) {
    return {
      certainty: "missing",
      isClientConfirmed: false,
      isUserMarked: false,
      label: "Missing / TBC",
      text: "No buttons specified yet.",
    };
  }

  const allSatisfied = elements.every((el) => isSatisfied(el.opens.certainty));
  if (!allSatisfied) {
    return {
      certainty: "unclear",
      isClientConfirmed: false,
      isUserMarked: false,
      label: "Unclear",
      text: "Some listed buttons do not have a confirmed screen yet.",
    };
  }

  const allClientSatisfied = elements.every(
    (el) => el.opens.origin === "client",
  );
  if (!allClientSatisfied) {
    return {
      certainty: "confirmed",
      isClientConfirmed: false,
      isUserMarked: true,
      label: "Marked by you",
      text: "Covered for the listed buttons (includes user-marked items).",
    };
  }

  const hasBlue = elements.some((el) => el.opens.certainty === "flexible");
  return {
    certainty: "confirmed",
    isClientConfirmed: true,
    isUserMarked: false,
    label: "Confirmed",
    text: hasBlue
      ? "Confirmed for the listed buttons (blue items are up to you)."
      : "Confirmed for the listed buttons.",
  };
}
