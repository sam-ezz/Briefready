"""Deterministic V2 delta merge for follow-up client replies."""

from __future__ import annotations

from backend.gate import (
    _gate_notes,
    _missing_item,
    evaluate_claim,
    gate_element_draft,
    gate_sections,
)
from backend.models import (
    Conflict,
    Element,
    Item,
    Message,
    NamedItem,
    ProjectState,
    ReplyDelta,
    UnverifiedItem,
)
from backend.quotes import verify_quote


def _apply_item_update(
    existing: Item,
    incoming: Item,
    *,
    replaces_previous: bool,
) -> tuple[Item, bool]:
    """Return (updated_item, was_changed)."""
    if existing.origin == "user":
        # Never silently overwrite user-marked decisions — surface as conflict.
        return (
            existing.model_copy(
                update={
                    "conflict": Conflict(
                        text=incoming.text,
                        evidence=incoming.evidence,
                        action="update",
                    )
                }
            ),
            True,
        )

    if existing.certainty in ("confirmed", "flexible") and existing.origin == "client":
        if existing.text == incoming.text and existing.certainty == incoming.certainty:
            return existing, False
        if replaces_previous:
            return (
                incoming.model_copy(update={"id": existing.id, "changed": True}),
                True,
            )
        return (
            existing.model_copy(
                update={
                    "conflict": Conflict(
                        text=incoming.text,
                        evidence=incoming.evidence,
                        action="update",
                    )
                }
            ),
            True,
        )

    # missing or unclear (not user-marked): apply cleanly and mark Changed.
    return incoming.model_copy(update={"id": existing.id, "changed": True}), True


def merge_reply_delta(
    state: ProjectState,
    reply: Message,
    delta: ReplyDelta,
) -> tuple[ProjectState, int]:
    """Merge a validated ReplyDelta into ProjectState, preserving untouched IDs."""
    reply_messages = [reply]
    all_messages = [*state.messages, reply]
    unverified: list[UnverifiedItem] = list(state.unverified)
    changes_count = 0

    updates_by_id = {u.item_id: u for u in delta.updates}

    def patch_item(item: Item, *, cap_unclear: bool = False, is_exclusion: bool = False) -> Item:
        nonlocal changes_count
        upd = updates_by_id.get(item.id)
        if upd is None:
            return item
        if upd.claim.kind == "absent":
            return item
        candidate, failed = evaluate_claim(
            item_id=item.id,
            claim=upd.claim,
            question=upd.question,
            fallback_question=item.question or "Please clarify this detail.",
            messages=all_messages,
            allowed_messages=reply_messages,
            cap_unclear=cap_unclear,
            is_exclusion=is_exclusion,
        )
        if failed:
            unverified.append(
                UnverifiedItem(
                    id=f"unv-{len(unverified) + 1}",
                    label=item.id,
                    target="slot",
                    target_id=item.id,
                    area=None,
                    question=upd.question.strip() or item.question,
                )
            )
            return item
        updated, changed = _apply_item_update(
            item,
            candidate,
            replaces_previous=upd.replaces_previous,
        )
        if changed:
            changes_count += 1
        return updated

    # Removals always raise a conflict rather than silently deleting.
    removal_by_id = {r.item_id: r for r in delta.removals}

    def maybe_mark_removal(item: Item) -> Item:
        nonlocal changes_count
        rem = removal_by_id.get(item.id)
        if rem is None:
            return item
        ev = verify_quote(rem.quote, reply_messages, preferred_message_id=rem.message_id)
        if ev is None:
            return item
        changes_count += 1
        return item.model_copy(
            update={
                "conflict": Conflict(text=ev.quote, evidence=ev, action="remove")
            }
        )

    # 1. Existing elements (update exists/opens & check removals)
    elements_by_key: dict[tuple[str, str], Element] = {}
    new_elements_list: list[Element] = []
    for el in state.elements:
        updated_el = Element(
            id=el.id,
            label=el.label,
            area=el.area,
            exists=maybe_mark_removal(patch_item(el.exists)),
            opens=patch_item(el.opens),
        )
        elements_by_key[(updated_el.label.casefold(), updated_el.area)] = updated_el
        new_elements_list.append(updated_el)

    # 2. New elements from reply (quotes verified against reply ONLY)
    for draft_el in delta.new_elements:
        candidate = gate_element_draft(
            draft_el,
            existing_elements=elements_by_key,
            messages=all_messages,
            allowed_messages=reply_messages,
            unverified=unverified,
        )
        if candidate is None:
            continue
        key = (candidate.label.casefold(), candidate.area)
        if key in elements_by_key:
            # Merge onto existing element cleanly without losing IDs.
            prev = elements_by_key[key]
            merged_exists, c1 = _apply_item_update(prev.exists, candidate.exists, replaces_previous=False)
            merged_opens, c2 = _apply_item_update(prev.opens, candidate.opens, replaces_previous=False)
            if c1 or c2:
                changes_count += 1
            merged = Element(
                id=prev.id,
                label=prev.label,
                area=prev.area,
                exists=merged_exists,
                opens=merged_opens,
            )
            elements_by_key[key] = merged
            new_elements_list = [merged if e.id == prev.id else e for e in new_elements_list]
        else:
            marked = Element(
                id=candidate.id,
                label=candidate.label,
                area=candidate.area,
                exists=candidate.exists.model_copy(update={"changed": True}),
                opens=candidate.opens.model_copy(update={"changed": candidate.opens.certainty != "missing"}),
            )
            elements_by_key[key] = marked
            new_elements_list.append(marked)
            changes_count += 1

    # 3. Existing sections + new sections from reply
    updated_sections = []
    for sec in state.sections:
        updated_content = maybe_mark_removal(patch_item(sec.content))
        updated_actions = [
            act.model_copy(update={"detail": patch_item(act.detail)})
            for act in sec.actions
        ]
        updated_sections.append(
            sec.model_copy(update={"content": updated_content, "actions": updated_actions})
        )

    added_sections = gate_sections(
        delta.new_sections,
        elements=new_elements_list,
        messages=all_messages,
        allowed_messages=reply_messages,
        unverified=unverified,
        start_index=len(updated_sections) + 1,
    )
    if added_sections:
        changes_count += len(added_sections)
        updated_sections.extend(
            s.model_copy(update={"content": s.content.model_copy(update={"changed": True})})
            for s in added_sections
        )
    updated_sections.sort(key=lambda s: (s.screen_id, s.order, s.id))

    # 4. Home screen & slots
    home_screen = patch_item(state.home_screen)
    slots = state.slots.model_copy(
        update={
            "page_count": patch_item(state.slots.page_count),
            "visual_style": patch_item(state.slots.visual_style),
            "content_ownership": patch_item(state.slots.content_ownership),
            "deadline": patch_item(state.slots.deadline),
            "definition_of_done": patch_item(state.slots.definition_of_done),
        }
    )

    # 5. Unnamed buttons — clear completely if resolved!
    if delta.unnamed_buttons_resolved:
        if state.unnamed_buttons.certainty == "unclear":
            changes_count += 1
        unnamed_buttons = _missing_item("unnamed-buttons", "")
    else:
        unnamed_buttons = patch_item(state.unnamed_buttons, cap_unclear=True)

    # 6. Notes (keep existing NamedItem labels + append verified new ones)
    def patch_named_item(
        note: NamedItem,
        *,
        cap_unclear: bool = False,
        is_exclusion: bool = False,
        check_removal: bool = False,
    ) -> NamedItem:
        base_item = Item(**note.model_dump(exclude={"label"}))
        updated = patch_item(
            base_item,
            cap_unclear=cap_unclear,
            is_exclusion=is_exclusion,
        )
        if check_removal:
            updated = maybe_mark_removal(updated)
        return NamedItem(label=note.label, **updated.model_dump())

    vague_terms = [
        patch_named_item(t, cap_unclear=True) for t in state.vague_terms
    ]
    added_vague = _gate_notes(
        prefix="vague",
        target_list="vagueTerms",
        notes=delta.new_vague_terms,
        messages=all_messages,
        allowed_messages=reply_messages,
        unverified=unverified,
        cap_unclear=True,
        start_index=len(vague_terms) + 1,
    )
    if added_vague:
        changes_count += len(added_vague)
        vague_terms.extend(n.model_copy(update={"changed": True}) for n in added_vague)

    other_requirements = [
        patch_named_item(r, check_removal=True) for r in state.other_requirements
    ]
    added_reqs = _gate_notes(
        prefix="req",
        target_list="otherRequirements",
        notes=delta.new_other_requirements,
        messages=all_messages,
        allowed_messages=reply_messages,
        unverified=unverified,
        start_index=len(other_requirements) + 1,
    )
    if added_reqs:
        changes_count += len(added_reqs)
        other_requirements.extend(n.model_copy(update={"changed": True}) for n in added_reqs)

    exclusions = [
        patch_named_item(e, is_exclusion=True) for e in state.exclusions
    ]
    added_excl = _gate_notes(
        prefix="excl",
        target_list="exclusions",
        notes=delta.new_exclusions,
        messages=all_messages,
        allowed_messages=reply_messages,
        unverified=unverified,
        is_exclusion=True,
        start_index=len(exclusions) + 1,
    )
    if added_excl:
        changes_count += len(added_excl)
        exclusions.extend(n.model_copy(update={"changed": True}) for n in added_excl)

    next_state = ProjectState(
        schema_version=2,
        mode=state.mode,
        messages=all_messages,
        elements=new_elements_list,
        sections=updated_sections,
        unnamed_buttons=unnamed_buttons,
        home_screen=home_screen,
        slots=slots,
        vague_terms=vague_terms,
        other_requirements=other_requirements,
        exclusions=exclusions,
        unverified=unverified,
    )
    return next_state, changes_count
