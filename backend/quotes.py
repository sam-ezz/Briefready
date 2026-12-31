"""Pure source normalisation, exact quote verification, and cue helpers."""

from __future__ import annotations

import re
import unicodedata

from backend.models import Evidence, Message

MIN_QUOTE_LEN = 3
MAX_QUOTE_LEN = 300

_CURLY_SINGLE = str.maketrans({"\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'"})
_CURLY_DOUBLE = str.maketrans({"\u201c": '"', "\u201d": '"', "\u201e": '"', "\u201f": '"'})
_DASHES = str.maketrans(
    {
        "\u2010": "-",
        "\u2011": "-",
        "\u2012": "-",
        "\u2013": "-",
        "\u2014": "-",
        "\u2015": "-",
        "\u2212": "-",
    }
)

_OPEN_WORDS = frozenset(
    {
        "asap",
        "soon",
        "urgent",
        "urgently",
        "quickly",
        "modern",
        "simple",
        "nice",
        "clean",
        "sleek",
        "minimal",
        "minimalist",
        "fast",
        "cheap",
        "affordable",
        "easy",
        "intuitive",
        "good",
        "great",
        "cool",
        "fresh",
        "stylish",
        "beautiful",
        "pretty",
        "professional",
        "basic",
        "standard",
        "flexible",
        "scalable",
        "tbd",
        "tbc",
        "etc",
        "user",
        "friendly",
        "user-friendly",
        "something",
        "things",
    }
)
_OPEN_FILLERS = frozenset({"a", "an", "the", "and", "or", "very", "really", "super", "bit", "of", "more", "kind"})

# Clause separators that stop before/after negation scanning.
_CLAUSE_BREAK_RE = re.compile(r"[.!?;:\n]|\b(?:but|however|although)\b", re.IGNORECASE)

# Explicit English negation cues matched on word boundaries (straight apostrophes after norm).
_NEGATION_CUE_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:"
    r"don'?t|do\s+not|doesn'?t|does\s+not|didn'?t|did\s+not|"
    r"won'?t|will\s+not|can'?t|cannot|isn'?t|is\s+not|aren'?t|are\s+not|"
    r"shouldn'?t|needn'?t|wouldn'?t|"
    r"no\s+need\s+for|not\s+needed|no\s+longer|"
    r"no|not|never|without|skip|exclude|excluding|avoid|none"
    r")(?![A-Za-z0-9])",
    re.IGNORECASE,
)


def normalise_source(text: str) -> str:
    """Convert line endings to LF and normalise to Unicode NFC."""
    return unicodedata.normalize("NFC", text.replace("\r\n", "\n").replace("\r", "\n"))


def _is_word_char(ch: str) -> bool:
    """Unicode categories L, M, N so Indic vowel signs and combining marks stay intact."""
    cat = unicodedata.category(ch)
    return cat[0] in ("L", "M", "N")


def _normalise_char(ch: str) -> str:
    ch = ch.translate(_CURLY_SINGLE).translate(_CURLY_DOUBLE).translate(_DASHES)
    return ch.casefold()


def _normalise_with_map(text: str) -> tuple[str, list[tuple[int, int]]]:
    """Return normalised string and per-char (orig_start, orig_end) map."""
    out_chars: list[str] = []
    index_map: list[tuple[int, int]] = []
    in_ws = False
    ws_start = 0
    ws_end = 0

    for i, ch in enumerate(text):
        if ch.isspace():
            if not in_ws:
                in_ws = True
                ws_start = i
            ws_end = i + 1
            continue

        if in_ws:
            if out_chars:
                out_chars.append(" ")
                index_map.append((ws_start, ws_end))
            in_ws = False

        norm_ch = _normalise_char(ch)
        for nc in norm_ch:
            out_chars.append(nc)
            index_map.append((i, i + 1))

    return "".join(out_chars), index_map


def _normalise_query(quote: str) -> str:
    norm, _ = _normalise_with_map(normalise_source(quote.strip()))
    return norm


def _utf16_offset(text: str, py_index: int) -> int:
    return len(text[:py_index].encode("utf-16-le")) // 2


def _py_index_from_utf16(text: str, utf16_pos: int) -> int:
    raw = text.encode("utf-16-le")
    return len(raw[: utf16_pos * 2].decode("utf-16-le"))


def _find_valid_matches_in_message(norm_quote: str, msg: Message) -> list[Evidence]:
    src = msg.text
    norm_src, idx_map = _normalise_with_map(src)
    if not norm_quote or not norm_src:
        return []

    matches: list[Evidence] = []
    search_from = 0
    q_len = len(norm_quote)

    while True:
        pos = norm_src.find(norm_quote, search_from)
        if pos == -1:
            break
        end_pos = pos + q_len
        orig_start = idx_map[pos][0]
        orig_end = idx_map[end_pos - 1][1]

        # Word boundary checks use Unicode L, M, N categories on the original NFC text.
        left_ok = orig_start == 0 or not _is_word_char(src[orig_start - 1])
        right_ok = orig_end == len(src) or not _is_word_char(src[orig_end])

        if left_ok and right_ok:
            exact_slice = src[orig_start:orig_end]
            matches.append(
                Evidence(
                    message_id=msg.id,
                    start=_utf16_offset(src, orig_start),
                    end=_utf16_offset(src, orig_end),
                    quote=exact_slice,
                )
            )
            # Advance past start to detect overlapping repeated phrases too.
            search_from = pos + 1
        else:
            search_from = pos + 1

    return matches


def verify_quote(
    quote: str,
    messages: list[Message],
    preferred_message_id: str | None = None,
) -> Evidence | None:
    """Verify a model-proposed quote against client messages only.

    Revised uniqueness rule (§18 & Phase 2 plan):
    - Never falls back to the first match when a phrase repeats.
    - If `preferred_message_id` names a client message:
      - 1 valid match -> accept.
      - >1 valid matches -> reject (ambiguous repeat).
      - 0 valid matches -> search remaining client messages; accept only if
        total valid matches across them is exactly 1.
    - Never searches `from == "other"` messages.
    """
    if not quote:
        return None
    trimmed = normalise_source(quote).strip()
    if len(trimmed) < MIN_QUOTE_LEN or len(trimmed) > MAX_QUOTE_LEN:
        return None

    norm_quote = _normalise_query(trimmed)
    if len(norm_quote) < MIN_QUOTE_LEN:
        return None

    client_messages = [m for m in messages if m.from_ == "client"]
    if not client_messages:
        return None

    preferred: Message | None = None
    if preferred_message_id:
        preferred = next(
            (m for m in client_messages if m.id == preferred_message_id),
            None,
        )

    if preferred is not None:
        pref_matches = _find_valid_matches_in_message(norm_quote, preferred)
        if len(pref_matches) == 1:
            return pref_matches[0]
        if len(pref_matches) > 1:
            return None
        others = [m for m in client_messages if m.id != preferred.id]
    else:
        others = client_messages

    all_other_matches: list[Evidence] = []
    for msg in others:
        all_other_matches.extend(_find_valid_matches_in_message(norm_quote, msg))
        if len(all_other_matches) > 1:
            return None

    return all_other_matches[0] if len(all_other_matches) == 1 else None


def _straighten_for_cue_match(text: str) -> str:
    return text.translate(_CURLY_SINGLE).translate(_CURLY_DOUBLE).translate(_DASHES)


# Phrases where "no/without" describes omitted sub-features or clear scope boundaries
# (e.g. "with no likes, comments, or sharing", "No photos are needed", "No extra pages needed")
# rather than contradicting or negating the item itself.
_QUALIFYING_OMISSION_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:"
    r"with\s+no|without\s+any|without\s+requiring(?:\s+a)?|without\s+(?:a\s+)?login|"
    r"no\s+extra|no\s+other|no\s+likes|no\s+comments|no\s+sharing|"
    r"no\s+(?:[a-z]+\s+){0,3}(?:(?:is|are|should\s+be|will\s+be)\s+)?needed|"
    r"no\s+(?:[a-z]+\s+){0,2}(?:(?:is|are|should\s+be|will\s+be)\s+)?required"
    r")(?![A-Za-z0-9])",
    re.IGNORECASE,
)


def _has_real_negation(text: str) -> bool:
    """Return True if text has a negation cue that is NOT just a qualifying omission/clarity phrase."""
    straight = _straighten_for_cue_match(text)
    if not _NEGATION_CUE_RE.search(straight):
        return False
    # Strip qualifying omission/clarity phrases and re-check for any remaining negation cue.
    stripped = _QUALIFYING_OMISSION_RE.sub(" ", straight)
    return bool(_NEGATION_CUE_RE.search(stripped))


def has_negation_context(evidence: Evidence, messages: list[Message]) -> bool:
    """Return True if an explicit English negation cue appears inside, before, or
    after the quote within the same clause (scanning the whole clause), ignoring
    qualifying sub-feature omission lists like 'with no likes, comments, or sharing'.
    """
    msg = next((m for m in messages if m.id == evidence.message_id), None)
    if msg is None:
        return False

    src = msg.text
    start_py = _py_index_from_utf16(src, evidence.start)
    end_py = _py_index_from_utf16(src, evidence.end)

    # 1. Inside the quote itself
    inside = src[start_py:end_py]
    if _has_real_negation(inside):
        return True

    # 2. Whole clause before the quote
    before_raw = src[:start_py]
    before_breaks = list(_CLAUSE_BREAK_RE.finditer(before_raw))
    before_clause = before_raw[before_breaks[-1].end() :] if before_breaks else before_raw
    if _has_real_negation(before_clause):
        return True

    # 3. Whole clause after the quote
    after_raw = src[end_py:]
    after_break = _CLAUSE_BREAK_RE.search(after_raw)
    after_clause = after_raw[: after_break.start()] if after_break else after_raw
    if _has_real_negation(after_clause):
        return True

    return False


def is_open_wording_only(quote: str) -> bool:
    """Return True if the quote consists solely of subjective/open wording."""
    norm = _normalise_query(quote)
    tokens = [tok for tok in re.split(r"[^a-z0-9-]+", norm) if tok]
    if not tokens:
        return False
    meaningful = [tok for tok in tokens if tok not in _OPEN_FILLERS]
    if not meaningful:
        return False
    return all(tok in _OPEN_WORDS for tok in meaningful)

