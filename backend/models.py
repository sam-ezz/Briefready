"""Pydantic v2 schemas for BriefReady V2.

- ProjectState and its nested models serialize/validate in camelCase.
- ExtractionDraft / ReplyDelta and their nested models stay in snake_case
  (no alias generator) to match the extractor system prompt.
- Backward-compatible with schemaVersion 1 fixtures (defaults for mode & sections).
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

Certainty = Literal["confirmed", "flexible", "unclear", "missing"]
Origin = Literal["client", "user", "none"]
Area = Literal["top", "nav"]
UnverifiedTarget = Literal["element", "screen", "slot", "note", "section"]
AnalysisMode = Literal["simple", "detailed"]
SectionShape = Literal["bar", "rectangle", "square"]


class StateModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
    )


class Message(StateModel):
    id: str
    kind: Literal["request", "reply"]
    from_: Literal["client", "other"] = Field(alias="from")
    text: str


class Evidence(StateModel):
    message_id: str
    start: int = Field(ge=0)
    end: int = Field(ge=0)
    quote: str


class Conflict(StateModel):
    text: str | None
    evidence: Evidence | None
    action: Literal["update", "remove"]


class Item(StateModel):
    id: str
    certainty: Certainty
    origin: Origin
    text: str | None
    evidence: Evidence | None
    question: str
    changed: bool
    conflict: Conflict | None


class NamedItem(Item):
    label: str


class Element(StateModel):
    id: str
    label: str
    area: Area
    exists: Item
    opens: Item


class SectionAction(StateModel):
    """Single-level nested action inside a screen section (e.g. Save, 3-dot menu)."""

    id: str
    label: str
    detail: Item


class ScreenSection(StateModel):
    """Dynamic stacked content block belonging to a screen (home or an element id)."""

    id: str
    screen_id: str
    title: str
    shape: SectionShape = "rectangle"
    order: int = 0
    content: Item
    actions: list[SectionAction] = Field(default_factory=list)


class UnverifiedItem(StateModel):
    """Suggestion whose quote failed verification. Never stores the failed quote."""

    id: str
    label: str
    target: UnverifiedTarget
    target_id: str | None
    area: Area | None
    question: str


class Slots(StateModel):
    page_count: Item
    visual_style: Item
    content_ownership: Item
    deadline: Item
    definition_of_done: Item


class ProjectState(StateModel):
    schema_version: Literal[1, 2] = 2
    mode: AnalysisMode = "detailed"
    messages: list[Message]
    elements: list[Element]
    sections: list[ScreenSection] = Field(default_factory=list)
    unnamed_buttons: Item
    home_screen: Item
    slots: Slots
    vague_terms: list[NamedItem]
    other_requirements: list[NamedItem]
    exclusions: list[NamedItem]
    unverified: list[UnverifiedItem]


# --- Extractor output schema (snake_case, no alias generator) ---


class DraftModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Claim(DraftModel):
    kind: Literal["stated", "flexible", "vague", "absent"]
    quote: str
    message_id: str


class ElementDraft(DraftModel):
    label: str
    area: Area
    exists: Claim
    opens: Claim
    exists_question: str
    opens_question: str


class SectionActionDraft(DraftModel):
    label: str
    detail: Claim
    question: str


class ScreenSectionDraft(DraftModel):
    screen_label: str  # "home" or label of the matching element (e.g. "Feed", "Search")
    title: str
    shape: SectionShape
    order: int
    content: Claim
    question: str
    actions: list[SectionActionDraft] = Field(default_factory=list)


class Slot(DraftModel):
    claim: Claim
    question: str


class Note(DraftModel):
    label: str
    claim: Claim
    question: str


class ExtractionDraft(DraftModel):
    is_web_or_app_request: bool
    elements: list[ElementDraft]
    sections: list[ScreenSectionDraft] = Field(default_factory=list)
    unnamed_buttons: Slot
    home_screen: Slot
    page_count: Slot
    visual_style: Slot
    content_ownership: Slot
    deadline: Slot
    definition_of_done: Slot
    vague_terms: list[Note]
    other_requirements: list[Note]
    exclusions: list[Note]


# --- Follow-up reply delta schema (snake_case, no alias generator) ---


class ItemUpdateDraft(DraftModel):
    item_id: str
    claim: Claim
    question: str
    replaces_previous: bool = False


class RemovalDraft(DraftModel):
    item_id: str
    quote: str
    message_id: str


class ReplyDelta(DraftModel):
    updates: list[ItemUpdateDraft] = Field(default_factory=list)
    new_elements: list[ElementDraft] = Field(default_factory=list)
    new_sections: list[ScreenSectionDraft] = Field(default_factory=list)
    new_vague_terms: list[Note] = Field(default_factory=list)
    new_other_requirements: list[Note] = Field(default_factory=list)
    new_exclusions: list[Note] = Field(default_factory=list)
    unnamed_buttons_resolved: bool = False
    removals: list[RemovalDraft] = Field(default_factory=list)
