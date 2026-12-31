"""Extractor interface with GeminiExtractor (Interactions API, store=False) and FakeExtractor."""

from __future__ import annotations

import json
import os
import time
from typing import Protocol

from pydantic import ValidationError

from backend.models import ExtractionDraft, Message
from backend.prompts import EXTRACTOR_SYSTEM_PROMPT

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
EXTRACTION_TIMEOUT_SECONDS = 60.0


class ExtractionError(Exception):
    """Base error raised without echoing client text or model responses."""


class ExtractionTimeoutError(ExtractionError):
    """Raised when the model call times out."""


class ExtractionQuotaError(ExtractionError):
    """Raised on upstream rate-limit or quota exhaustion."""


class ExtractionSchemaError(ExtractionError):
    """Raised when the model output fails schema validation after retry."""


class Extractor(Protocol):
    def extract(self, messages: list[Message]) -> ExtractionDraft: ...


class FakeExtractor:
    """Offline test extractor requiring no API key or network."""

    def __init__(
        self,
        draft: ExtractionDraft | None = None,
        error: Exception | None = None,
    ) -> None:
        self._draft = draft
        self._error = error
        self.received_messages: list[list[Message]] = []

    def extract(self, messages: list[Message]) -> ExtractionDraft:
        self.received_messages.append(list(messages))
        if self._error is not None:
            raise self._error
        if self._draft is None:
            raise ExtractionError("FakeExtractor has no draft configured.")
        return self._draft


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

    def _call_once(self, payload_json: str, timeout: float) -> str:
        import httpx2
        import logging

        client = self._get_client()
        response_format = {
            "type": "text",
            "mime_type": "application/json",
            "schema": ExtractionDraft.model_json_schema(),
        }
        try:
            interaction = client.interactions.create(
                model=self.model,
                system_instruction=EXTRACTOR_SYSTEM_PROMPT,
                input=payload_json,
                response_format=response_format,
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

    def extract(self, messages: list[Message]) -> ExtractionDraft:
        payload_json = _build_client_payload(messages)
        deadline = time.monotonic() + self.timeout_seconds
        last_error: Exception | None = None

        # Retry once on empty output or schema validation failure (§6) within one shared deadline.
        for _attempt in range(2):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise ExtractionTimeoutError("Extraction request timed out.") from last_error
            try:
                raw_text = self._call_once(payload_json, timeout=remaining)
                return ExtractionDraft.model_validate_json(raw_text)
            except (ValidationError, ExtractionSchemaError, ValueError) as exc:
                last_error = exc
                continue

        raise ExtractionSchemaError("Model output failed schema validation.") from last_error
