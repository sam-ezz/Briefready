"""FastAPI stateless backend for BriefReady (§12 & §13)."""

from __future__ import annotations

import logging
import os

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from starlette.exceptions import HTTPException as StarletteHTTPException

from backend.extractor import (
    DEFAULT_GEMINI_MODEL,
    ExtractionError,
    ExtractionQuotaError,
    ExtractionSchemaError,
    ExtractionTimeoutError,
    Extractor,
    GeminiExtractor,
)
from backend.auditor import audit_project_state
from backend.gate import gate_extraction
from backend.merge import merge_reply_delta
from backend.models import AnalysisMode, Message, ProjectState
from backend.quotes import normalise_source

logger = logging.getLogger("briefready.api")

MAX_BODY_BYTES = 100_000
MAX_TOTAL_SOURCE_CHARS = 20_000
UNSUPPORTED_MESSAGE = "BriefReady only handles web and app requests"


class ExtractRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    messages: list[Message]
    mode: AnalysisMode = "detailed"


class ApplyReplyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    state: ProjectState
    reply: Message


def _error_response(status_code: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": {"code": code, "message": message}},
    )


def _get_tier() -> str:
    raw = (os.getenv("GEMINI_TIER") or "free").strip().lower()
    return "paid" if raw == "paid" else "free"


def _get_allowed_origin() -> str:
    return (os.getenv("ALLOWED_ORIGIN") or "http://localhost:5173").strip()


def _get_model_name() -> str:
    return (os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip()


def create_app(extractor: Extractor | None = None) -> FastAPI:
    app = FastAPI(title="BriefReady API", docs_url=None, redoc_url=None, openapi_url=None)
    active_extractor: Extractor = extractor if extractor is not None else GeminiExtractor()

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[_get_allowed_origin()],
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    @app.middleware("http")
    async def limit_body_size(request: Request, call_next):
        if request.method in ("POST", "PUT", "PATCH"):
            content_length = request.headers.get("content-length")
            if content_length is not None:
                try:
                    if int(content_length) > MAX_BODY_BYTES:
                        return _error_response(
                            413,
                            "payload_too_large",
                            "Request body exceeds the maximum allowed size.",
                        )
                except ValueError:
                    return _error_response(400, "invalid_request", "Invalid request header.")
            body = await request.body()
            if len(body) > MAX_BODY_BYTES:
                return _error_response(
                    413,
                    "payload_too_large",
                    "Request body exceeds the maximum allowed size.",
                )
        return await call_next(request)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_request: Request, _exc: RequestValidationError):
        # §13: Never echo validation input or internal error details.
        logger.warning("request_validation_failed")
        return _error_response(
            400,
            "invalid_request",
            "Invalid request payload.",
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(_request: Request, exc: StarletteHTTPException):
        status = exc.status_code if exc.status_code in (400, 413, 429, 502, 504) else 400
        return _error_response(status, "http_error", "Request could not be processed.")

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {
            "status": "ok",
            "tier": _get_tier(),
            "model": _get_model_name(),
        }

    @app.post("/api/extract")
    def extract(payload: ExtractRequest):
        if not payload.messages:
            return _error_response(400, "empty_input", "Please paste a client request first.")

        normalised = [
            m.model_copy(update={"text": normalise_source(m.text)})
            for m in payload.messages
        ]

        total_chars = sum(len(m.text) for m in normalised)
        if total_chars > MAX_TOTAL_SOURCE_CHARS:
            return _error_response(
                413,
                "source_too_long",
                "Total message text exceeds the 20,000 character limit.",
            )

        client_messages = [m for m in normalised if m.from_ == "client" and m.text.strip()]
        if not client_messages:
            return _error_response(
                400,
                "no_client_text",
                "Please include at least one message from the client.",
            )

        # Log only safe metadata — never client text, model responses, or state.
        logger.info("extract_started count=%d mode=%s", len(client_messages), payload.mode)

        try:
            draft = active_extractor.extract(client_messages, mode=payload.mode)
        except ExtractionTimeoutError:
            logger.warning("extract_timeout")
            return _error_response(
                504,
                "timeout",
                "The model took too long to respond. Please try again.",
            )
        except ExtractionQuotaError:
            logger.warning("extract_quota_exceeded")
            return _error_response(
                429,
                "quota_exceeded",
                "The model quota is temporarily exhausted. Please try again later.",
            )
        except ExtractionSchemaError:
            logger.warning("extract_schema_failed")
            return _error_response(
                502,
                "invalid_model_output",
                "The model did not return a valid structured response. Please retry.",
            )
        except ExtractionError:
            logger.warning("extract_failed")
            return _error_response(
                502,
                "upstream_error",
                "Extraction failed. Please retry.",
            )

        if not draft.is_web_or_app_request:
            logger.info("extract_unsupported")
            return {"supported": False, "message": UNSUPPORTED_MESSAGE}

        state = gate_extraction(draft, normalised, mode=payload.mode)
        audit = audit_project_state(state)
        logger.info(
            "extract_completed mode=%s elements=%d sections=%d unverified=%d audit_passed=%s",
            state.mode,
            len(state.elements),
            len(state.sections),
            len(state.unverified),
            audit.passed,
        )
        return {
            "supported": True,
            "state": state.model_dump(by_alias=True),
            "audit": audit.model_dump(by_alias=True),
        }

    @app.post("/api/apply-reply")
    def apply_reply(payload: ApplyReplyRequest):
        reply_text = normalise_source(payload.reply.text)
        if not reply_text.strip():
            return _error_response(400, "empty_reply", "Please paste a client reply first.")

        total_chars = sum(len(m.text) for m in payload.state.messages) + len(reply_text)
        if total_chars > MAX_TOTAL_SOURCE_CHARS:
            return _error_response(
                413,
                "source_too_long",
                "Total message text exceeds the 20,000 character limit.",
            )

        reply = payload.reply.model_copy(update={"kind": "reply", "from_": "client", "text": reply_text})
        logger.info("apply_reply_started mode=%s", payload.state.mode)

        try:
            delta = active_extractor.extract_reply_delta(payload.state, reply)
        except ExtractionTimeoutError:
            logger.warning("apply_reply_timeout")
            return _error_response(
                504,
                "timeout",
                "The model took too long to respond. Please try again.",
            )
        except ExtractionQuotaError:
            logger.warning("apply_reply_quota_exceeded")
            return _error_response(
                429,
                "quota_exceeded",
                "The model quota is temporarily exhausted. Please try again later.",
            )
        except ExtractionSchemaError:
            logger.warning("apply_reply_schema_failed")
            return _error_response(
                502,
                "invalid_model_output",
                "The model did not return a valid structured reply update. Please retry.",
            )
        except ExtractionError:
            logger.warning("apply_reply_failed")
            return _error_response(
                502,
                "upstream_error",
                "Could not process the follow-up reply. Please retry.",
            )

        next_state, changes = merge_reply_delta(payload.state, reply, delta)
        audit = audit_project_state(next_state)
        logger.info(
            "apply_reply_completed changes=%d elements=%d sections=%d audit_passed=%s",
            changes,
            len(next_state.elements),
            len(next_state.sections),
            audit.passed,
        )
        return {
            "state": next_state.model_dump(by_alias=True),
            "changes": changes,
            "audit": audit.model_dump(by_alias=True),
        }

    @app.post("/api/audit")
    def audit_state(payload: ProjectState):
        report = audit_project_state(payload)
        return report.model_dump(by_alias=True)

    return app


app = create_app()
