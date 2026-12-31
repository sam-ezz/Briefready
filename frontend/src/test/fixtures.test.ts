import { describe, expect, it } from "vitest";
import sampleAJson from "../../../fixtures/sample-a.json";
import sampleBBeforeJson from "../../../fixtures/sample-b-before.json";
import sampleBAfterJson from "../../../fixtures/sample-b-after.json";
import {
  countStatuses,
  deriveButtonSummary,
  formatStatusCounts,
  isVagueTermOverlappingSlot,
} from "../lib/stateUtils";
import type { Evidence, ProjectState } from "../types/state";

const sampleA = sampleAJson as ProjectState;
const sampleBBefore = sampleBBeforeJson as ProjectState;
const sampleBAfter = sampleBAfterJson as ProjectState;

function collectEvidences(state: ProjectState): Evidence[] {
  const result: Evidence[] = [];
  const pushItem = (item: { evidence: Evidence | null; conflict: { evidence: Evidence | null } | null }) => {
    if (item.evidence) result.push(item.evidence);
    if (item.conflict?.evidence) result.push(item.conflict.evidence);
  };
  for (const el of state.elements) {
    pushItem(el.exists);
    pushItem(el.opens);
  }
  pushItem(state.unnamedButtons);
  pushItem(state.homeScreen);
  pushItem(state.slots.pageCount);
  pushItem(state.slots.visualStyle);
  pushItem(state.slots.contentOwnership);
  pushItem(state.slots.deadline);
  pushItem(state.slots.definitionOfDone);
  for (const item of [
    ...state.vagueTerms,
    ...state.otherRequirements,
    ...state.exclusions,
  ]) {
    pushItem(item);
  }
  return result;
}

describe("fixture integrity", () => {
  it.each([
    ["sample-a.json", sampleA],
    ["sample-b-before.json", sampleBBefore],
    ["sample-b-after.json", sampleBAfter],
  ])("%s has valid UTF-16 slices from client messages only", (_name, state) => {
    expect(state.schemaVersion).toBe(1);
    const messages = new Map(state.messages.map((m) => [m.id, m]));
    for (const ev of collectEvidences(state)) {
      const msg = messages.get(ev.messageId);
      expect(msg, `missing message ${ev.messageId}`).toBeDefined();
      expect(msg!.from).toBe("client");
      expect(msg!.text.slice(ev.start, ev.end)).toBe(ev.quote);
    }
  });

  it("preserves Sample B IDs and untouched items after reply", () => {
    expect(sampleBAfter.elements[0]).toEqual(sampleBBefore.elements[0]);
    expect(sampleBAfter.unnamedButtons).toEqual(sampleBBefore.unnamedButtons);
    expect(sampleBAfter.homeScreen).toEqual(sampleBBefore.homeScreen);
    expect(sampleBAfter.slots).toEqual(sampleBBefore.slots);
    expect(sampleBAfter.vagueTerms).toEqual(sampleBBefore.vagueTerms);
    expect(sampleBAfter.messages[0]).toEqual(sampleBBefore.messages[0]);
  });
});

describe("counts and overlap deduplication (§18.3 & §18.8)", () => {
  it("matches exact expected counts for all three fixtures", () => {
    expect(countStatuses(sampleA)).toEqual({
      confirmed: 1,
      flexible: 0,
      markedByYou: 0,
      unclear: 2,
      missing: 4,
    });
    expect(formatStatusCounts(countStatuses(sampleA))).toBe(
      "1 confirmed, 2 unclear, 4 missing",
    );

    expect(countStatuses(sampleBBefore)).toEqual({
      confirmed: 2,
      flexible: 0,
      markedByYou: 0,
      unclear: 2,
      missing: 6,
    });
    expect(formatStatusCounts(countStatuses(sampleBBefore))).toBe(
      "2 confirmed, 2 unclear, 6 missing",
    );

    expect(countStatuses(sampleBAfter)).toEqual({
      confirmed: 5,
      flexible: 0,
      markedByYou: 0,
      unclear: 3,
      missing: 6,
    });
    expect(formatStatusCounts(countStatuses(sampleBAfter))).toBe(
      "5 confirmed, 3 unclear, 6 missing",
    );
  });

  it("detects Sample A vague-term slot overlap", () => {
    for (const term of sampleA.vagueTerms) {
      expect(isVagueTermOverlappingSlot(term, sampleA.slots)).toBe(true);
    }
    expect(
      isVagueTermOverlappingSlot(sampleBBefore.vagueTerms[0], sampleBBefore.slots),
    ).toBe(false);
  });

  it("counts user-confirmed items as markedByYou, never confirmed", () => {
    const modified: ProjectState = structuredClone(sampleBBefore);
    modified.elements[0].opens.origin = "user";
    expect(countStatuses(modified)).toEqual({
      confirmed: 1,
      flexible: 0,
      markedByYou: 1,
      unclear: 2,
      missing: 6,
    });
    expect(formatStatusCounts(countStatuses(modified))).toBe(
      "1 confirmed, 1 marked by you, 2 unclear, 6 missing",
    );
  });
});

describe("deriveButtonSummary (§4 & §18.8)", () => {
  it("returns missing, client-confirmed, unclear, and user-marked states accurately", () => {
    expect(deriveButtonSummary(sampleA.elements).certainty).toBe("missing");

    const bBefore = deriveButtonSummary(sampleBBefore.elements);
    expect(bBefore.certainty).toBe("confirmed");
    expect(bBefore.isClientConfirmed).toBe(true);

    const bAfter = deriveButtonSummary(sampleBAfter.elements);
    expect(bAfter.certainty).toBe("unclear");
    expect(bAfter.isClientConfirmed).toBe(false);

    const userMarked = structuredClone(sampleBBefore.elements);
    userMarked[0].opens.origin = "user";
    const summary = deriveButtonSummary(userMarked);
    expect(summary.isClientConfirmed).toBe(false);
    expect(summary.isUserMarked).toBe(true);
    expect(summary.label).toBe("Marked by you");
  });
});
