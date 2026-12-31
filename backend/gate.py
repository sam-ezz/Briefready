"""Deterministic V2 code gate converting ExtractionDraft into ProjectState."""

from __future__ import annotations

import re

from backend.models import (
    AnalysisMode,
    Claim,
    Conflict,
    Element,
    ElementDraft,
    ExtractionDraft,
    Item,
    Message,
    NamedItem,
    Note,
    ProjectState,
    ScreenSection,
    ScreenSectionDraft,
    SectionAction,
    Slot,
    Slots,
    UnverifiedItem,
)
from backend.quotes import has_negation_context, is_open_wording_only, verify_quote

MAX_LABEL_WORDS = 4

_SLOT_FALLBACK_QUESTIONS = {
    "pageCount": "How many pages or screens should this include?",
    "visualStyle": "What visual style should this use?",
    "contentOwnership": "Who will provide the text and images?",
    "deadline": "When do you need this finished?",
    "definitionOfDone": "How will we know when the project is finished?",
}

_NEGATION_NON_EXCLUSION_QUESTION = (
    "Possible negation in this sentence — did you want to include or exclude this?"
)
_EXCLUSION_NO_NEGATION_QUESTION = (
    "Please confirm whether you want to exclude or include this."
)

# Container bar labels that should never appear as clickable buttons inside themselves.
_CONTAINER_BAR_LABELS = re.compile(
    r"^(?:bottom\s+)?(?:nav(?:igation)?|tab|menu|app|top|header|footer)\s*(?:bar|dock|strip)?$",
    re.IGNORECASE,
)


def is_container_bar_label(label: str) -> bool:
    return bool(_CONTAINER_BAR_LABELS.match(label.strip()))


def _slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.casefold()).strip("-")
    return slug or "item"


def _clamp_label(label: str) -> str:
    words = label.strip().split()
    if not words:
        return "Unnamed"
    return " ".join(words[:MAX_LABEL_WORDS])


def _missing_item(item_id: str, question: str) -> Item:
    return Item(
        id=item_id,
        certainty="missing",
        origin="none",
        text=None,
        evidence=None,
        question=question.strip(),
        changed=False,
        conflict=None,
    )


def evaluate_claim(
    *,
    item_id: str,
    claim: Claim,
    question: str,
    fallback_question: str,
    messages: list[Message],
    cap_unclear: bool = False,
    is_exclusion: bool = False,
    allowed_messages: list[Message] | None = None,
) -> tuple[Item, bool]:
    """Return (Item, quote_failed_verification)."""
    q_text = question.strip() or fallback_question
    search_msgs = allowed_messages if allowed_messages is not None else messages

    if claim.kind == "absent":
        return _missing_item(item_id, fallback_question if not question.strip() else q_text), False

    ev = verify_quote(claim.quote, search_msgs, preferred_message_id=claim.message_id)
    if ev is None:
        return _missing_item(item_id, q_text), True

    if claim.kind == "vague":
        return (
            Item(
                id=item_id,
                certainty="unclear",
                origin="client",
                text=ev.quote,
                evidence=ev,
                question=q_text,
                changed=False,
                conflict=None,
            ),
            False,
        )

    if claim.kind == "flexible":
        # Blue "Up to you" — requires exact verified client quote; generates no question.
        return (
            Item(
                id=item_id,
                certainty="flexible" if not cap_unclear else "unclear",
                origin="client",
                text=ev.quote,
                evidence=ev,
                question="" if not cap_unclear else q_text,
                changed=False,
                conflict=None,
            ),
            False,
        )

    # claim.kind == "stated" with a verified unique client quote.
    certainty = "confirmed"
    final_question = ""

    if cap_unclear:
        certainty = "unclear"
        final_question = q_text
    elif is_open_wording_only(ev.quote):
        certainty = "unclear"
        final_question = q_text
    elif is_exclusion:
        if not has_negation_context(ev, search_msgs):
            certainty = "unclear"
            final_question = _EXCLUSION_NO_NEGATION_QUESTION
    else:
        if has_negation_context(ev, search_msgs):
            certainty = "unclear"
            snippet = ev.quote.strip()
            if len(snippet) > 60:
                snippet = snippet[:57].rstrip() + "..."
            final_question = (
                question.strip()
                or f'You wrote "{snippet}" — should this be included or excluded?'
            )

    return (
        Item(
            id=item_id,
            certainty=certainty,
            origin="client",
            text=ev.quote,
            evidence=ev,
            question=final_question,
            changed=False,
            conflict=None,
        ),
        False,
    )


def _items_disagree(a: Item, b: Item) -> bool:
    return a.certainty != b.certainty or a.text != b.text


def _merge_item_conflict(existing: Item, incoming: Item) -> Item:
    if not _items_disagree(existing, incoming):
        return existing
    if incoming.certainty == "missing" and incoming.text is None:
        return existing
    if existing.certainty == "missing" and existing.text is None:
        return incoming
    return existing.model_copy(
        update={
            "conflict": Conflict(
                text=incoming.text,
                evidence=incoming.evidence,
                action="update",
            )
        }
    )


def _gate_slot(
    *,
    item_id: str,
    label: str,
    slot: Slot | None,
    fallback_question: str,
    messages: list[Message],
    unverified: list[UnverifiedItem],
) -> Item:
    if slot is None:
        return _missing_item(item_id, fallback_question)
    item, failed = evaluate_claim(
        item_id=item_id,
        claim=slot.claim,
        question=slot.question,
        fallback_question=fallback_question,
        messages=messages,
    )
    if failed:
        unverified.append(
            UnverifiedItem(
                id=f"unv-{len(unverified) + 1}",
                label=label,
                target="slot",
                target_id=item_id,
                area=None,
                question=slot.question.strip() or fallback_question,
            )
        )
    return item


def _gate_notes(
    *,
    prefix: str,
    target_list: str,
    notes: list[Note],
    messages: list[Message],
    unverified: list[UnverifiedItem],
    cap_unclear: bool = False,
    is_exclusion: bool = False,
    allowed_messages: list[Message] | None = None,
    start_index: int = 1,
) -> list[NamedItem]:
    out: list[NamedItem] = []
    for idx, note in enumerate(notes, start=start_index):
        label = _clamp_label(note.label)
        item_id = f"{prefix}-{_slugify(label)}-{idx}"
        fallback = f'What did you mean by "{label}"?'
        item, failed = evaluate_claim(
            item_id=item_id,
            claim=note.claim,
            question=note.question,
            fallback_question=fallback,
            messages=messages,
            cap_unclear=cap_unclear,
            is_exclusion=is_exclusion,
            allowed_messages=allowed_messages,
        )
        if failed:
            unverified.append(
                UnverifiedItem(
                    id=f"unv-{len(unverified) + 1}",
                    label=label,
                    target="note",
                    target_id=target_list,
                    area=None,
                    question=note.question.strip() or fallback,
                )
            )
            continue
        if note.claim.kind == "absent":
            continue
        out.append(NamedItem(label=label, **item.model_dump()))
    return out


def gate_element_draft(
    draft_el: ElementDraft,
    *,
    existing_elements: dict[tuple[str, str], Element],
    messages: list[Message],
    unverified: list[UnverifiedItem],
    allowed_messages: list[Message] | None = None,
) -> Element | None:
    """Gate one ElementDraft, skipping container bars and invalid quotes."""
    label = _clamp_label(draft_el.label)
    if is_container_bar_label(label):
        return None

    key = (label.casefold(), draft_el.area)
    if key in existing_elements:
        el_id = existing_elements[key].id
    else:
        used_ids = {e.id for e in existing_elements.values()}
        slug = _slugify(label)
        base_id = f"el-{slug}"
        if base_id not in used_ids:
            el_id = base_id
        else:
            area_id = f"el-{draft_el.area}-{slug}"
            if area_id not in used_ids:
                el_id = area_id
            else:
                suffix = 2
                while f"{area_id}-{suffix}" in used_ids:
                    suffix += 1
                el_id = f"{area_id}-{suffix}"

    exists_fallback = f"Should there be a {label} control?"
    opens_fallback = f"What should {label} show?"

    exists_item, exists_failed = evaluate_claim(
        item_id=f"{el_id}-exists",
        claim=draft_el.exists,
        question=draft_el.exists_question,
        fallback_question=exists_fallback,
        messages=messages,
        allowed_messages=allowed_messages,
    )

    if draft_el.exists.kind == "absent":
        return None

    if exists_failed:
        unverified.append(
            UnverifiedItem(
                id=f"unv-{len(unverified) + 1}",
                label=label,
                target="element",
                target_id=None,
                area=draft_el.area,
                question=draft_el.exists_question.strip() or exists_fallback,
            )
        )
        return None

    opens_item, opens_failed = evaluate_claim(
        item_id=f"{el_id}-opens",
        claim=draft_el.opens,
        question=draft_el.opens_question,
        fallback_question=opens_fallback,
        messages=messages,
        allowed_messages=allowed_messages,
    )
    if opens_failed:
        unverified.append(
            UnverifiedItem(
                id=f"unv-{len(unverified) + 1}",
                label=f"{label} screen",
                target="screen",
                target_id=el_id,
                area=draft_el.area,
                question=draft_el.opens_question.strip() or opens_fallback,
            )
        )

    return Element(
        id=el_id,
        label=label,
        area=draft_el.area,
        exists=exists_item,
        opens=opens_item,
    )


def _resolve_screen_id(screen_label: str, elements: list[Element]) -> str:
    clean = screen_label.strip().casefold()
    if not clean or clean in ("home", "home screen", "main", "main screen"):
        return "home"
    for el in elements:
        if el.label.casefold() == clean or el.id.casefold() == clean:
            return el.id
    for el in elements:
        if clean in el.label.casefold() or el.label.casefold() in clean:
            return el.id
    return "home"


def gate_sections(
    draft_sections: list[ScreenSectionDraft],
    *,
    elements: list[Element],
    messages: list[Message],
    unverified: list[UnverifiedItem],
    allowed_messages: list[Message] | None = None,
    start_index: int = 1,
) -> list[ScreenSection]:
    out: list[ScreenSection] = []
    for idx, ds in enumerate(draft_sections, start=start_index):
        title = _clamp_label(ds.title)
        screen_id = _resolve_screen_id(ds.screen_label, elements)
        sec_id = f"sec-{_slugify(screen_id)}-{_slugify(title)}-{idx}"
        fallback = f"What should {title} show?"
        content_item, failed = evaluate_claim(
            item_id=f"{sec_id}-content",
            claim=ds.content,
            question=ds.question,
            fallback_question=fallback,
            messages=messages,
            allowed_messages=allowed_messages,
        )
        if failed:
            unverified.append(
                UnverifiedItem(
                    id=f"unv-{len(unverified) + 1}",
                    label=title,
                    target="section",
                    target_id=screen_id,
                    area=None,
                    question=ds.question.strip() or fallback,
                )
            )
            continue

        actions: list[SectionAction] = []
        for a_idx, ad in enumerate(ds.actions, start=1):
            a_label = _clamp_label(ad.label)
            a_id = f"{sec_id}-act-{_slugify(a_label)}-{a_idx}"
            a_fallback = f"What should {a_label} do?"
            detail_item, a_failed = evaluate_claim(
                item_id=a_id,
                claim=ad.detail,
                question=ad.question,
                fallback_question=a_fallback,
                messages=messages,
                allowed_messages=allowed_messages,
            )
            if a_failed:
                continue
            actions.append(SectionAction(id=a_id, label=a_label, detail=detail_item))

        out.append(
            ScreenSection(
                id=sec_id,
                screen_id=screen_id,
                title=title,
                shape=ds.shape,
                order=ds.order,
                content=content_item,
                actions=actions,
            )
        )
    out.sort(key=lambda s: (s.screen_id, s.order, s.id))
    return out


def gate_extraction(
    draft: ExtractionDraft,
    messages: list[Message],
    mode: AnalysisMode = "detailed",
) -> ProjectState:
    """Convert an AI ExtractionDraft into a verified V2 ProjectState."""
    unverified: list[UnverifiedItem] = []
    elements_by_key: dict[tuple[str, str], Element] = {}

    for draft_el in draft.elements:
        candidate = gate_element_draft(
            draft_el,
            existing_elements=elements_by_key,
            messages=messages,
            unverified=unverified,
        )
        if candidate is None:
            continue
        key = (candidate.label.casefold(), candidate.area)
        if key in elements_by_key:
            prev = elements_by_key[key]
            elements_by_key[key] = Element(
                id=prev.id,
                label=prev.label,
                area=prev.area,
                exists=_merge_item_conflict(prev.exists, candidate.exists),
                opens=_merge_item_conflict(prev.opens, candidate.opens),
            )
        else:
            elements_by_key[key] = candidate

    elements = list(elements_by_key.values())
    sections = gate_sections(
        draft.sections,
        elements=elements,
        messages=messages,
        unverified=unverified,
    )

    # unnamedButtons is capped at unclear (never confirmed).
    unnamed_fallback = "Which unnamed buttons or navigation items should appear?"
    unnamed_item, unnamed_failed = evaluate_claim(
        item_id="unnamed-buttons",
        claim=draft.unnamed_buttons.claim,
        question=draft.unnamed_buttons.question,
        fallback_question=unnamed_fallback,
        messages=messages,
        cap_unclear=True,
    )
    if unnamed_failed:
        unverified.append(
            UnverifiedItem(
                id=f"unv-{len(unverified) + 1}",
                label="Other buttons",
                target="slot",
                target_id="unnamed-buttons",
                area=None,
                question=draft.unnamed_buttons.question.strip() or unnamed_fallback,
            )
        )

    home_screen = _gate_slot(
        item_id="home-screen",
        label="Home screen",
        slot=draft.home_screen,
        fallback_question="What should the main screen show when it first opens?",
        messages=messages,
        unverified=unverified,
    )

    slots = Slots(
        page_count=_gate_slot(
            item_id="slot-page-count",
            label="Page count",
            slot=draft.page_count,
            fallback_question=_SLOT_FALLBACK_QUESTIONS["pageCount"],
            messages=messages,
            unverified=unverified,
        ),
        visual_style=_gate_slot(
            item_id="slot-visual-style",
            label="Visual style",
            slot=draft.visual_style,
            fallback_question=_SLOT_FALLBACK_QUESTIONS["visualStyle"],
            messages=messages,
            unverified=unverified,
        ),
        content_ownership=_gate_slot(
            item_id="slot-content-ownership",
            label="Content ownership",
            slot=draft.content_ownership,
            fallback_question=_SLOT_FALLBACK_QUESTIONS["contentOwnership"],
            messages=messages,
            unverified=unverified,
        ),
        deadline=_gate_slot(
            item_id="slot-deadline",
            label="Deadline",
            slot=draft.deadline,
            fallback_question=_SLOT_FALLBACK_QUESTIONS["deadline"],
            messages=messages,
            unverified=unverified,
        ),
        definition_of_done=_gate_slot(
            item_id="slot-definition-of-done",
            label="Definition of done",
            slot=draft.definition_of_done,
            fallback_question=_SLOT_FALLBACK_QUESTIONS["definitionOfDone"],
            messages=messages,
            unverified=unverified,
        ),
    )

    vague_terms = _gate_notes(
        prefix="vague",
        target_list="vagueTerms",
        notes=draft.vague_terms,
        messages=messages,
        unverified=unverified,
        cap_unclear=True,
    )
    other_requirements = _gate_notes(
        prefix="req",
        target_list="otherRequirements",
        notes=draft.other_requirements,
        messages=messages,
        unverified=unverified,
    )
    exclusions = _gate_notes(
        prefix="excl",
        target_list="exclusions",
        notes=draft.exclusions,
        messages=messages,
        unverified=unverified,
        is_exclusion=True,
    )

    return ProjectState(
        schema_version=2,
        mode=mode,
        messages=messages,
        elements=elements,
        sections=sections,
        unnamed_buttons=unnamed_item,
        home_screen=home_screen,
        slots=slots,
        vague_terms=vague_terms,
        other_requirements=other_requirements,
        exclusions=exclusions,
        unverified=unverified,
    )
