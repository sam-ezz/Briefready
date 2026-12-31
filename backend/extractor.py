"""Extractor interface with GeminiExtractor (Interactions API, store=False) and FakeExtractor."""

from __future__ import annotations

import json
import logging
import os
import time
from typing import Protocol

from pydantic import ValidationError

from backend.models import AnalysisMode, ExtractionDraft, Message, ProjectState, ReplyDelta
from backend.prompts import REPLY_DELTA_PROMPT, build_extractor_prompt

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
EXTRACTION_TIMEOUT_SECONDS = 120.0


class ExtractionError(Exception):
    """Base error raised without echoing client text or model responses."""


class ExtractionTimeoutError(ExtractionError):
    """Raised when the model call times out."""


class ExtractionQuotaError(ExtractionError):
    """Raised on upstream rate-limit or quota exhaustion."""


class ExtractionSchemaError(ExtractionError):
    """Raised when the model output fails schema validation after retry."""


class Extractor(Protocol):
    def extract(
        self,
        messages: list[Message],
        mode: AnalysisMode = "detailed",
    ) -> ExtractionDraft: ...

    def extract_reply_delta(
        self,
        state: ProjectState,
        reply: Message,
    ) -> ReplyDelta: ...


class FakeExtractor:
    """Offline test extractor requiring no API key or network."""

    def __init__(
        self,
        draft: ExtractionDraft | None = None,
        delta: ReplyDelta | None = None,
        error: Exception | None = None,
    ) -> None:
        self._draft = draft
        self._delta = delta
        self._error = error
        self.received_messages: list[list[Message]] = []
        self.received_modes: list[AnalysisMode] = []

    def extract(
        self,
        messages: list[Message],
        mode: AnalysisMode = "detailed",
    ) -> ExtractionDraft:
        self.received_messages.append(list(messages))
        self.received_modes.append(mode)
        if self._error is not None:
            raise self._error
        if self._draft is None:
            raise ExtractionError("FakeExtractor has no draft configured.")
        return self._draft

    def extract_reply_delta(
        self,
        state: ProjectState,
        reply: Message,
    ) -> ReplyDelta:
        self.received_messages.append([reply])
        self.received_modes.append(state.mode)
        if self._error is not None:
            raise self._error
        return self._delta if self._delta is not None else ReplyDelta()


def _build_client_payload(messages: list[Message]) -> str:
    """Serialise only client messages as a separate JSON data payload."""
    data = {
        "messages": [
            {"message_id": m.id, "kind": m.kind, "text": m.text}
            for m in messages
            if m.from_ == "client"
        ]
    }
    return json.dumps(data, ensure_ascii=False)


def _build_reply_delta_payload(state: ProjectState, reply: Message) -> str:
    """Serialise compact existing state IDs/labels/statuses + the new reply ONLY."""
    def item_summary(item):
        return {
            "id": item.id,
            "status": item.certainty,
            "text": item.text,
            "question": item.question,
        }

    data = {
        "mode": state.mode,
        "existing_elements": [
            {
                "id": el.id,
                "label": el.label,
                "area": el.area,
                "exists": item_summary(el.exists),
                "opens": item_summary(el.opens),
            }
            for el in state.elements
        ],
        "existing_sections": [
            {
                "id": s.id,
                "screen_id": s.screen_id,
                "title": s.title,
                "content": item_summary(s.content),
            }
            for s in state.sections
        ],
        "home_screen": item_summary(state.home_screen),
        "unnamed_buttons": item_summary(state.unnamed_buttons),
        "slots": {
            "pageCount": item_summary(state.slots.page_count),
            "visualStyle": item_summary(state.slots.visual_style),
            "contentOwnership": item_summary(state.slots.content_ownership),
            "deadline": item_summary(state.slots.deadline),
            "definitionOfDone": item_summary(state.slots.definition_of_done),
        },
        "other_requirements": [
            {"label": r.label, **item_summary(r)} for r in state.other_requirements
        ],
        "vague_terms": [
            {"label": t.label, **item_summary(t)} for t in state.vague_terms
        ],
        "exclusions": [
            {"label": e.label, **item_summary(e)} for e in state.exclusions
        ],
        "new_reply": {"message_id": reply.id, "text": reply.text},
    }
    return json.dumps(data, ensure_ascii=False)


class GeminiExtractor:
    """Calls Gemini Interactions API with store=False and structured Pydantic output."""

    def __init__(
        self,
        model: str | None = None,
        client: object | None = None,
        timeout_seconds: float = EXTRACTION_TIMEOUT_SECONDS,
    ) -> None:
        self.model = model or os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL
        self.timeout_seconds = timeout_seconds
        self._client = client

    def _get_client(self):
        if self._client is None:
            from google import genai
            from google.genai import types

            api_key = (os.getenv("GEMINI_API_KEY") or "").strip() or None
            # Turn off SDK internal retries so one extraction has bounded attempts/time.
            self._client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(
                    retry_options=types.HttpRetryOptions(attempts=1)
                ),
            )
        return self._client

    def _call_structured(
        self,
        *,
        system_instruction: str,
        payload_json: str,
        schema_dict: dict,
        timeout: float,
    ) -> str:
        import httpx2

        client = self._get_client()
        response_format = {
            "type": "text",
            "mime_type": "application/json",
            "schema": schema_dict,
        }
        try:
            interaction = client.interactions.create(
                model=self.model,
                system_instruction=system_instruction,
                input=payload_json,
                response_format=response_format,
                generation_config={"thinking_level": "medium"},
                store=False,
                timeout=timeout,
            )
        except httpx2.TimeoutException as exc:
            raise ExtractionTimeoutError("Extraction request timed out.") from exc
        except TimeoutError as exc:
            raise ExtractionTimeoutError("Extraction request timed out.") from exc
        except Exception as exc:
            exc_name = exc.__class__.__name__
            if "Timeout" in exc_name:
                raise ExtractionTimeoutError("Extraction request timed out.") from exc
            status_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
            if status_code == 429 or "RESOURCE_EXHAUSTED" in exc_name.upper():
                raise ExtractionQuotaError("Model quota reached.") from exc
            logging.getLogger("briefready.extractor").warning(
                "upstream_error type=%s status=%s model=%s",
                exc_name,
                status_code,
                self.model,
            )
            raise ExtractionError("Upstream extraction failed.") from exc

        text = getattr(interaction, "output_text", None)
        if not isinstance(text, str) or not text.strip():
            raise ExtractionSchemaError("Model returned empty structured output.")
        return text

    def _call_once(self, payload_json: str, timeout: float) -> str:
        return self._call_structured(
            system_instruction=build_extractor_prompt("detailed"),
            payload_json=payload_json,
            schema_dict=ExtractionDraft.model_json_schema(),
            timeout=timeout,
        )

    def extract(
        self,
        messages: list[Message],
        mode: AnalysisMode = "detailed",
    ) -> ExtractionDraft:
        payload_json = _build_client_payload(messages)
        prompt = build_extractor_prompt(mode)
        schema = ExtractionDraft.model_json_schema()
        deadline = time.monotonic() + self.timeout_seconds
        last_error: Exception | None = None

        for _attempt in range(2):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise ExtractionTimeoutError("Extraction request timed out.") from last_error
            try:
                raw_text = self._call_structured(
                    system_instruction=prompt,
                    payload_json=payload_json,
                    schema_dict=schema,
                    timeout=remaining,
                )
                return ExtractionDraft.model_validate_json(raw_text)
            except (ValidationError, ExtractionSchemaError, ValueError) as exc:
                last_error = exc
                continue

        raise ExtractionSchemaError("Model output failed schema validation.") from last_error

    def extract_reply_delta(
        self,
        state: ProjectState,
        reply: Message,
    ) -> ReplyDelta:
        payload_json = _build_reply_delta_payload(state, reply)
        schema = ReplyDelta.model_json_schema()
        deadline = time.monotonic() + self.timeout_seconds
        last_error: Exception | None = None

        for _attempt in range(2):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise ExtractionTimeoutError("Reply analysis timed out.") from last_error
            try:
                raw_text = self._call_structured(
                    system_instruction=REPLY_DELTA_PROMPT,
                    payload_json=payload_json,
                    schema_dict=schema,
                    timeout=remaining,
                )
                return ReplyDelta.model_validate_json(raw_text)
            except (ValidationError, ExtractionSchemaError, ValueError) as exc:
                last_error = exc
                continue

        raise ExtractionSchemaError("Model reply output failed schema validation.") from last_error
