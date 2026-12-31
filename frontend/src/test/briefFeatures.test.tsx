import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import sampleAJson from "../../../fixtures/sample-a.json";
import sampleBAfterJson from "../../../fixtures/sample-b-after.json";
import { App } from "../App";
import {
  auditProjectState,
  buildChecklist,
  buildPrioritizedQuestions,
  formatBriefText,
} from "../lib/auditor";
import type { ProjectState } from "../types/state";

describe("Master Plan Features: Auditor, Brief Output, Two-Way Sync & Audio Pre-Roll", () => {
  it("audits Sample B after-reply and detects Library missing screen state", () => {
    const state = sampleBAfterJson as ProjectState;
    const report = auditProjectState(state);

    expect(report.passed).toBe(true);
    expect(report.proofMissingGreenCount).toBe(0);
    expect(report.missingScreenStateCount).toBeGreaterThanOrEqual(1);
    expect(
      report.findings.some(
        (f) => f.category === "missing_state" && f.targetId === "el-library",
      ),
    ).toBe(true);
  });

  it("orders checklist items identically to prioritized questions and removes bracket tags from brief", () => {
    const sampleA = sampleAJson as ProjectState;
    const questions = buildPrioritizedQuestions(sampleA);
    const checklist = buildChecklist(sampleA);

    const priorityRank = { blocker: 0, interaction: 1, detail: 2 } as const;
    const qRanks = questions.map((q) => priorityRank[q.priority]);
    const cRanks = checklist.map((c) => priorityRank[c.priority]);

    expect(qRanks).toEqual([...qRanks].sort((a, b) => a - b));
    expect(cRanks).toEqual([...cRanks].sort((a, b) => a - b));

    // Confirm slot order matches: pageCount -> deadline -> definitionOfDone -> homeScreen -> visualStyle -> contentOwnership
    const cLabels = checklist.map((c) => c.label);
    expect(cLabels.indexOf("Confirm exact page / screen count")).toBeLessThan(
      cLabels.indexOf("Confirm hard deadline"),
    );
    expect(cLabels.indexOf("Confirm hard deadline")).toBeLessThan(
      cLabels.indexOf("Confirm definition of done"),
    );
    expect(cLabels.indexOf("Confirm definition of done")).toBeLessThan(
      cLabels.indexOf("Confirm home screen content"),
    );
    expect(cLabels.indexOf("Confirm home screen content")).toBeLessThan(
      cLabels.indexOf("Confirm visual style direction"),
    );
    expect(cLabels.indexOf("Confirm visual style direction")).toBeLessThan(
      cLabels.indexOf("Confirm copy & asset ownership"),
    );

    const brief = formatBriefText(sampleA);
    expect(brief).not.toMatch(/\[Scope blocker\]/);
    expect(brief).not.toMatch(/\[Screen & flow\]/);
    expect(brief).not.toMatch(/\[Details\]/);
    expect(brief).toMatch(/1\. How many pages or screens/);
  });

  it("switches BriefOutputPanel tabs across Questions, Checklist, Draft brief, and Proof audit", () => {
    render(<App initialSample="b-after" />);

    expect(screen.getByTestId("brief-output-panel")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Questions/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // Individual copy buttons and Copy top 5 for >5 questions
    expect(screen.getByRole("button", { name: "Copy top 5" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy all" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy question 1" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Checklist/i }));
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBeGreaterThan(0);
    expect(screen.getByText("01")).toBeInTheDocument();
    fireEvent.click(checkboxes[0]);
    expect(checkboxes[0]).toBeChecked();

    fireEvent.click(screen.getByRole("tab", { name: "Draft brief" }));
    expect(
      screen.getByText(/BRIEFREADY — DRAFT PROJECT BRIEF/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Proof audit/i }));
    expect(
      screen.getByText("Deterministic Proof Gate passed"),
    ).toBeInTheDocument();
  });

  it("updates skeleton screen inline as Marked by you without turning green", () => {
    render(<App initialSample="b-after" />);

    // Select Library (button confirmed, screen unclear)
    fireEvent.click(screen.getByTestId("control-el-library"));
    expect(screen.getByTestId("main-display")).toHaveAttribute(
      "data-certainty",
      "unclear",
    );

    // Inline update to confirmed -> must be marked by you (origin="user")
    fireEvent.click(screen.getByRole("button", { name: "Update status" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmed" }));
    fireEvent.change(
      screen.getByPlaceholderText(/Write what this screen or item should show/i),
      { target: { value: "Saved cards grid with search filter" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Save as Marked by you" }),
    );

    const display = screen.getByTestId("main-display");
    expect(display).toHaveAttribute("data-certainty", "confirmed");
    expect(display).toHaveAttribute("data-origin", "user");
    expect(display).toHaveTextContent("Saved cards grid with search filter");
    expect(screen.getByTestId("status-counts")).toHaveTextContent(
      "1 marked by you",
    );
  });

  it("loads Video app (V2) with green bottom nav bar, blue Up to you button, hidden Other buttons, and expandable sections", () => {
    render(<App initialSample="c" />);

    expect(screen.getByTestId("status-counts")).toHaveTextContent("up to you");
    // Bottom nav bar turns green even though Library screen is blue ("Up to you")
    expect(screen.getByTestId("bottom-nav-bar")).toHaveAttribute(
      "data-bar-certainty",
      "confirmed",
    );
    expect(screen.queryByTestId("control-other-buttons")).not.toBeInTheDocument();

    // Open Feed screen and expand Video section + 3-dot menu nested action
    fireEvent.click(screen.getByTestId("control-el-feed"));
    expect(screen.getByTestId("main-display")).toHaveTextContent("Tags");
    expect(screen.getByTestId("main-display")).toHaveTextContent("Video");
    expect(screen.getByTestId("main-display")).toHaveTextContent("Shorts");

    fireEvent.click(screen.getByRole("button", { name: /3-dot menu/i }));
    expect(screen.getByTestId("main-display")).toHaveTextContent(
      "Not interested and Report",
    );

    // Search icon switches Main display into Search screen showing Videos & Shorts
    fireEvent.click(screen.getByTestId("control-el-search"));
    expect(screen.getByTestId("main-display")).toHaveTextContent("Search screen");
    expect(screen.getByTestId("main-display")).toHaveTextContent("Videos");
    expect(screen.getByTestId("main-display")).toHaveTextContent("Shorts");
  });

  it("toggles between light and dark mode themes", () => {
    render(<App initialSample="a" />);

    const toggle = screen.getByRole("button", { name: /Switch to dark mode/i });
    fireEvent.click(toggle);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    const lightToggle = screen.getByRole("button", { name: /Switch to light mode/i });
    fireEvent.click(lightToggle);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("opens skeleton in full screen, toggles Centered/Wide, and closes with Escape", () => {
    render(<App initialSample="b-after" />);

    fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
    const dialog = screen.getByRole("dialog", { name: "Screen skeleton" });
    expect(dialog).toBeInTheDocument();

    const wideBtn = within(dialog).getByRole("button", { name: "Wide" });
    fireEvent.click(wideBtn);
    expect(wideBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Screen skeleton" }),
    ).not.toBeInTheDocument();
  });

  it("calculates 3-second pre-roll seek on Call Audio tab", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("tab", { name: "Call audio" }));
    expect(
      screen.getByText(/I have permission from all participants/i),
    ).toBeInTheDocument();

    // Segment at 01:22 (82s) -> 3s pre-roll jumps to 01:19 (79s)
    fireEvent.click(screen.getByRole("button", { name: "01:19" }));
    expect(screen.getByRole("status")).toHaveTextContent("01:22");
    expect(screen.getByRole("status")).toHaveTextContent("01:19");
  });
});
