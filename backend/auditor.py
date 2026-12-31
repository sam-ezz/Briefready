"""Deterministic proof & certainty auditor for BriefReady (Stage 2/3 Verification Gate).

Enforces the Master Plan hard gates on top of any ProjectState:
1. No-Proof Green Rule: client-confirmed items must carry exact text evidence.
2. Exact Substring Proof Check: every evidence quote must match verbatim inside its message.
3. Missing Screen State Audit: flags buttons confirmed to exist whose destination screen is still unknown.
4. Contradiction Check: flags items carrying detected conflicts.
5. Unverified Tray Check: records claims quarantined after failing quote verification.
"""

from __future__ import annotations

from typing import Literal

from backend.models import Evidence, Item, Message, ProjectState, StateModel

AuditSeverity = Literal["info", "warning", "error"]
AuditCategory = Literal[
    "proof_missing",
    "quote_mismatch",
    "missing_state",
    "contradiction",
    "unverified_claim",
    "unnamed_buttons",
]


class AuditFinding(StateModel):
    severity: AuditSeverity
    category: AuditCategory
    target_id: str
    message: str


class AuditReport(StateModel):
    findings: list[AuditFinding]
    checks_run: list[str]
    proof_verified_count: int
    proof_missing_green_count: int
    missing_screen_state_count: int
    contradiction_count: int
    unverified_count: int
    passed: bool


def _verify_evidence_slice(ev: Evidence, message_map: dict[str, Message]) -> bool:
    msg = message_map.get(ev.message_id)
    if msg is None:
        return False
    if msg.from_ != "client":
        return False
    if not ev.quote:
        return False
    # Check UTF-16 offsets against JS-compatible encoding length if possible,
    # falling back to standard Python codepoint indexing when BMP-only.
    encoded = msg.text.encode("utf-16-le")
    byte_start = ev.start * 2
    byte_end = ev.end * 2
    if byte_start < 0 or byte_end > len(encoded) or byte_start >= byte_end:
        return False
    sliced = encoded[byte_start:byte_end].decode("utf-16-le", errors="ignore")
    return sliced == ev.quote


def audit_project_state(state: ProjectState) -> AuditReport:
    """Run deterministic Stage 2/3 checks against a ProjectState."""
    message_map = {m.id: m for m in state.messages}
    findings: list[AuditFinding] = []
    proof_verified_count = 0
    proof_missing_green_count = 0
    missing_screen_state_count = 0
    contradiction_count = 0

    def inspect_item(item: Item, label: str) -> None:
        nonlocal proof_verified_count, proof_missing_green_count, contradiction_count

        if item.evidence is not None:
            if _verify_evidence_slice(item.evidence, message_map):
                proof_verified_count += 1
            else:
                findings.append(
                    AuditFinding(
                        severity="error",
                        category="quote_mismatch",
                        target_id=item.id,
                        message=f"'{label}' has an evidence quote that does not match the client message verbatim.",
                    )
                )

        if item.certainty == "confirmed" and item.origin == "client":
            if item.evidence is None or not item.evidence.quote.strip():
                proof_missing_green_count += 1
                findings.append(
                    AuditFinding(
                        severity="error",
                        category="proof_missing",
                        target_id=item.id,
                        message=f"'{label}' is marked client-confirmed without valid quote proof.",
                    )
                )

        if item.conflict is not None:
            contradiction_count += 1
            findings.append(
                AuditFinding(
                    severity="warning",
                    category="contradiction",
                    target_id=item.id,
                    message=f"'{label}' has a possible contradiction with a follow-up reply.",
                )
            )

    for el in state.elements:
        inspect_item(el.exists, f"{el.label} (button)")
        inspect_item(el.opens, f"{el.label} (screen)")
        if el.exists.certainty in ("confirmed", "flexible") and el.opens.certainty not in (
            "confirmed",
            "flexible",
        ):
            missing_screen_state_count += 1
            findings.append(
                AuditFinding(
                    severity="info",
                    category="missing_state",
                    target_id=el.id,
                    message=f"'{el.label}' button is confirmed, but what it opens is still {el.opens.certainty}.",
                )
            )

    for sec in state.sections:
        inspect_item(sec.content, f"Section: {sec.title}")
        for act in sec.actions:
            inspect_item(act.detail, f"Action: {sec.title} → {act.label}")

    inspect_item(state.home_screen, "Home screen")
    inspect_item(state.unnamed_buttons, "Other buttons")

    if state.unnamed_buttons.certainty == "unclear":
        findings.append(
            AuditFinding(
                severity="warning",
                category="unnamed_buttons",
                target_id=state.unnamed_buttons.id,
                message="Client mentioned unnamed buttons without specifying labels or screens.",
            )
        )

    slot_labels = (
        ("page_count", "Page count"),
        ("visual_style", "Visual style"),
        ("content_ownership", "Content ownership"),
        ("deadline", "Deadline"),
        ("definition_of_done", "Definition of done"),
    )
    for attr, label in slot_labels:
        inspect_item(getattr(state.slots, attr), label)

    for term in state.vague_terms:
        inspect_item(term, f"Vague word: {term.label}")

    for req in state.other_requirements:
        inspect_item(req, f"Requirement: {req.label}")

    for excl in state.exclusions:
        inspect_item(excl, f"Exclusion: {excl.label}")

    for u in state.unverified:
        findings.append(
            AuditFinding(
                severity="warning",
                category="unverified_claim",
                target_id=u.id,
                message=f"'{u.label}' failed unique quote verification and was quarantined.",
            )
        )

    checks_run = [
        "no_proof_green_rule",
        "exact_utf16_quote_match",
        "missing_screen_state_audit",
        "contradiction_detection",
        "unverified_claim_quarantine",
    ]
    has_errors = any(f.severity == "error" for f in findings)

    return AuditReport(
        findings=findings,
        checks_run=checks_run,
        proof_verified_count=proof_verified_count,
        proof_missing_green_count=proof_missing_green_count,
        missing_screen_state_count=missing_screen_state_count,
        contradiction_count=contradiction_count,
        unverified_count=len(state.unverified),
        passed=not has_errors,
    )
