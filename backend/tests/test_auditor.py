"""Offline tests for the deterministic Stage 2/3 proof & certainty auditor."""

from __future__ import annotations

import json
from pathlib import Path

from backend.auditor import audit_project_state
from backend.models import ProjectState

FIXTURES_DIR = Path(__file__).resolve().parents[2] / "fixtures"


def _load_fixture(name: str) -> ProjectState:
    data = json.loads((FIXTURES_DIR / name).read_text(encoding="utf-8"))
    return ProjectState.model_validate(data)


def test_sample_b_after_passes_audit_and_flags_library_missing_state() -> None:
    state = _load_fixture("sample-b-after.json")
    report = audit_project_state(state)

    assert report.passed is True
    assert report.proof_missing_green_count == 0
    assert report.missing_screen_state_count >= 1
    assert any(
        f.category == "missing_state" and f.target_id == "el-library"
        for f in report.findings
    )
    assert any(f.category == "unnamed_buttons" for f in report.findings)


def test_no_proof_green_rule_catches_client_confirmed_without_evidence() -> None:
    state = _load_fixture("sample-a.json")
    tampered = state.model_copy(
        update={
            "slots": state.slots.model_copy(
                update={
                    "deadline": state.slots.deadline.model_copy(
                        update={"certainty": "confirmed", "origin": "client", "evidence": None}
                    )
                }
            )
        }
    )

    report = audit_project_state(tampered)
    assert report.passed is False
    assert report.proof_missing_green_count == 1
    assert any(
        f.severity == "error" and f.category == "proof_missing"
        for f in report.findings
    )


def test_quote_mismatch_caught_when_evidence_is_tampered() -> None:
    state = _load_fixture("sample-b-before.json")
    first_el = state.elements[0]
    assert first_el.exists.evidence is not None
    bad_ev = first_el.exists.evidence.model_copy(update={"quote": "invented fake quote"})
    tampered = state.model_copy(
        update={
            "elements": [
                first_el.model_copy(
                    update={"exists": first_el.exists.model_copy(update={"evidence": bad_ev})}
                ),
                *state.elements[1:],
            ]
        }
    )

    report = audit_project_state(tampered)
    assert report.passed is False
    assert any(f.category == "quote_mismatch" for f in report.findings)
