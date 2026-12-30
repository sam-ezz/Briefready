import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import sampleBAfterJson from "../../../fixtures/sample-b-after.json";
import { App } from "../App";
import { auditProjectState } from "../lib/auditor";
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

  it("switches BriefOutputPanel tabs across Questions, Checklist, Draft brief, and Proof audit", () => {
    render(<App initialSample="b-after" />);

    expect(screen.getByTestId("brief-output-panel")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Questions/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    fireEvent.click(screen.getByRole("tab", { name: /Checklist/i }));
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBeGreaterThan(0);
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
    fireEvent.click(screen.getByRole("button", { name: "confirmed" }));
    fireEvent.change(
      screen.getByPlaceholderText(/Write what this screen should show/i),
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
