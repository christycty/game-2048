import asyncio
import contextlib
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from opentelemetry import trace
from opentelemetry.sdk.trace.export import SpanProcessor
from starlette.types import ASGIApp, Receive, Scope, Send

from app.cancel import SuggestCancelled
from app.config import Settings
from app.llm import LlmClient, OllamaClient
from app.rate_limit import (
    DETAIL_MODEL_BUSY,
    DETAIL_SPEND_CAP,
    HEADER_SUGGEST_LIMIT,
    LIMIT_REASON_CAPACITY,
    LIMIT_REASON_SPEND,
    InFlightGate,
    SuggestRateLimiter,
)
from app.replay_store import ReplayStore
from app.schemas import (
    MAX_REPLAY_BODY_BYTES,
    ClientEventRequest,
    HealthResponse,
    ReplayCreateRequest,
    ReplayCreateResponse,
    ReplayPayload,
    SuggestRequest,
    SuggestResponse,
)
from app.suggester import MoveSuggester, NoLegalMove
from app.telemetry import (
    REPLAY_RESULT_NOT_FOUND,
    REPLAY_RESULT_OK,
    REPLAY_RESULT_RATE_LIMITED,
    REPLAY_RESULT_REJECTED,
    mark_span_error,
    record_client_suggest_outcome,
    record_replay_fetch,
    record_replay_store,
    record_suggest_limit_reject,
    set_json_io,
    setup_telemetry,
    shutdown_telemetry,
)


class DisconnectCancelMiddleware:
    """Tee ASGI receive so a client disconnect sets a per-request cancel Event.

    ``request.is_disconnected()`` only peeks; a lone ``request.receive()`` after
    the body is read can still miss disconnects under instrumentation. One pump
    task owns the raw receive channel, forwards messages to the app, and sets
    ``request.state.suggest_cancel`` on ``http.disconnect``.

    Flow (do not redesign the pump)::

        uvicorn receive ──► pump ──► bridge queue ──► FastAPI /suggest
                         │
                         └─ on http.disconnect: cancel.set()
        finally: cancel.set() + cancel pump_task (covers response-complete path)
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("path") != "/suggest":
            await self.app(scope, receive, send)
            return

        cancel = threading.Event()
        scope.setdefault("state", {})
        scope["state"]["suggest_cancel"] = cancel
        bridge: asyncio.Queue[dict] = asyncio.Queue()

        async def pump() -> None:
            try:
                while True:
                    message = await receive()
                    if message.get("type") == "http.disconnect":
                        cancel.set()
                    await bridge.put(message)
                    if message.get("type") == "http.disconnect":
                        return
            except Exception:
                cancel.set()
                await bridge.put({"type": "http.disconnect"})

        async def bridged_receive() -> dict:
            return await bridge.get()

        pump_task = asyncio.create_task(pump())
        try:
            await self.app(scope, bridged_receive, send)
        finally:
            cancel.set()
            pump_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await pump_task


def _release_spend_token(limiter: SuggestRateLimiter, token: object | None) -> None:
    """Refund one hard-ceiling hit when this request did not consume model work."""
    if token is not None:
        limiter.release(token)


def create_app(
    settings: Settings | None = None,
    llm_client: LlmClient | None = None,
    span_processor: SpanProcessor | None = None,
    rate_limiters: dict[str, SuggestRateLimiter] | None = None,
    llm_in_flight: InFlightGate | None = None,
    expectimax_in_flight: InFlightGate | None = None,
    client_events_rate_limiter: SuggestRateLimiter | None = None,
    replay_store: ReplayStore | None = None,
    replay_post_rate_limiter: SuggestRateLimiter | None = None,
    replay_get_rate_limiter: SuggestRateLimiter | None = None,
) -> FastAPI:
    settings = settings or Settings()
    llm = llm_client or OllamaClient(settings)
    window = settings.suggest_rate_limit_window_seconds
    limiters = rate_limiters or {
        "llm": SuggestRateLimiter(settings.suggest_rate_limit_requests, window),
        "expectimax": SuggestRateLimiter(
            settings.suggest_rate_limit_expectimax_requests,
            window,
        ),
    }
    capacity_gates = {
        "llm": llm_in_flight or InFlightGate(settings.llm_max_in_flight),
        "expectimax": expectimax_in_flight or InFlightGate(settings.expectimax_max_in_flight),
    }
    beacon_limiter = client_events_rate_limiter or SuggestRateLimiter(
        settings.client_events_rate_limit_requests,
        settings.client_events_rate_limit_window_seconds,
    )
    store = replay_store or ReplayStore(settings.replay_db_path, settings.replay_ttl_seconds)
    replay_post_limiter = replay_post_rate_limiter or SuggestRateLimiter(
        settings.replay_rate_limit_requests,
        settings.replay_rate_limit_window_seconds,
    )
    replay_get_limiter = replay_get_rate_limiter or SuggestRateLimiter(
        settings.replay_get_rate_limit_requests,
        settings.replay_rate_limit_window_seconds,
    )
    suggester = MoveSuggester(
        llm,
        max_attempts=settings.llm_max_attempts,
        budget_seconds=settings.llm_suggest_budget_seconds,
        attempt_timeout_seconds=settings.llm_attempt_timeout_seconds,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield
        shutdown_telemetry(_app)

    docs_url = "/docs" if settings.app_env == "dev" else None
    openapi_url = "/openapi.json" if settings.app_env == "dev" else None
    app = FastAPI(
        title="2048 suggestions",
        docs_url=docs_url,
        openapi_url=openapi_url,
        redoc_url=None,
        lifespan=lifespan,
    )
    # The page calls same-origin /suggest. This list is for a build that sets
    # VITE_API_BASE_URL to the API origin. localhost and 127.0.0.1 differ.
    # CLIENT_HOST_PORT moves with the worktree when 5173 is taken.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )
    setup_telemetry(app, settings, span_processor)
    # Outermost: last added runs first so the pump sees uvicorn's disconnect.
    app.add_middleware(DisconnectCancelMiddleware)

    @app.exception_handler(RequestValidationError)
    async def validation_with_replay_metric(request: Request, exc: RequestValidationError):
        # Schema rejects on POST /replays bump scrape before the default 422 body.
        if request.method == "POST" and request.url.path == "/replays":
            record_replay_store(REPLAY_RESULT_REJECTED)
        return await request_validation_exception_handler(request, exc)

    # The process is up even when Ollama is not. Expectimax never calls the
    # model, and an llm failure still returns a legal move. /metrics is
    # registered in setup_telemetry for Prometheus-compatible scrapes.
    @app.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        return HealthResponse(status="ok")

    # Thin client beacons: fail / rate_limit / model_busy / cancel for Grafana. Not traced
    # (see _EXCLUDED_URLS). Process-wide sliding window keeps the scrape series
    # hard to spam casually; separate from suggest mode buckets.
    @app.post("/client-events", status_code=204, include_in_schema=False)
    def client_events(body: ClientEventRequest) -> None:
        gate = beacon_limiter.allow()
        if gate.retry_after is not None:
            raise HTTPException(
                status_code=429,
                detail="too many client events",
                headers={"Retry-After": str(gate.retry_after)},
            )
        record_client_suggest_outcome(body.outcome)

    # Anonymous Save/Share blobs (seed + moves). Prefix-proxied by nginx/Vite as /replays.
    @app.post("/replays", response_model=ReplayCreateResponse, status_code=201)
    def create_replay(body: ReplayCreateRequest) -> ReplayCreateResponse:
        gate = replay_post_limiter.allow()
        if gate.retry_after is not None:
            record_replay_store(REPLAY_RESULT_RATE_LIMITED)
            raise HTTPException(
                status_code=429,
                detail="too many replay uploads",
                headers={"Retry-After": str(gate.retry_after)},
            )
        payload = body.model_dump()
        encoded = body.model_dump_json().encode("utf-8")
        if len(encoded) > MAX_REPLAY_BODY_BYTES:
            record_replay_store(REPLAY_RESULT_REJECTED)
            raise HTTPException(status_code=422, detail="replay payload too large")
        replay_id = store.create(payload)
        record_replay_store(REPLAY_RESULT_OK)
        return ReplayCreateResponse(id=replay_id)

    @app.get("/replays/{replay_id}", response_model=ReplayPayload)
    def get_replay(replay_id: str) -> ReplayPayload:
        gate = replay_get_limiter.allow()
        if gate.retry_after is not None:
            record_replay_fetch(REPLAY_RESULT_RATE_LIMITED)
            raise HTTPException(
                status_code=429,
                detail="too many replay fetches",
                headers={"Retry-After": str(gate.retry_after)},
            )
        payload = store.get(replay_id)
        if payload is None:
            record_replay_fetch(REPLAY_RESULT_NOT_FOUND)
            raise HTTPException(status_code=404, detail="replay not found")
        record_replay_fetch(REPLAY_RESULT_OK)
        return ReplayPayload.model_validate(payload)

    @app.post("/suggest", response_model=SuggestResponse)
    async def suggest(request: Request, body: SuggestRequest) -> SuggestResponse:
        # Layer 1: per-mode sliding-window hard ceiling (spend / runaway safety).
        gate = limiters[body.mode].allow()
        if gate.retry_after is not None:
            record_suggest_limit_reject(LIMIT_REASON_SPEND)
            raise HTTPException(
                status_code=429,
                detail=DETAIL_SPEND_CAP,
                headers={
                    "Retry-After": str(gate.retry_after),
                    HEADER_SUGGEST_LIMIT: LIMIT_REASON_SPEND,
                },
            )
        # Layer 2: per-mode in-flight capacity (LLM → Ollama; Expectimax → CPU search).
        # Suggest flow: spend allow → capacity acquire → to_thread(suggester)
        #   → cancel (499) / no legal move (409) / pre-work error → refund spend;
        #   finally always releases capacity slot.
        capacity_gate = capacity_gates[body.mode]
        capacity = capacity_gate.acquire()
        if capacity.retry_after is not None:
            # Rejected before work — do not burn the hard-ceiling hit.
            _release_spend_token(limiters[body.mode], gate.token)
            record_suggest_limit_reject(LIMIT_REASON_CAPACITY)
            raise HTTPException(
                status_code=429,
                detail=DETAIL_MODEL_BUSY,
                headers={
                    "Retry-After": str(capacity.retry_after),
                    HEADER_SUGGEST_LIMIT: LIMIT_REASON_CAPACITY,
                },
            )
        slot = capacity.token
        suggester_started = False
        # try starts immediately after acquire so a pre-suggester failure cannot leak the slot
        # (default LLM_MAX_IN_FLIGHT=1 would sticky-429 until restart) or spend token.
        try:
            span = trace.get_current_span()
            set_json_io(span, input_payload={"board": body.board, "mode": body.mode})
            # Middleware installs a per-request Event; fall back for non-HTTP callers.
            cancel = getattr(request.state, "suggest_cancel", None) or threading.Event()

            def _run_suggester() -> SuggestResponse:
                nonlocal suggester_started
                suggester_started = True
                return suggester.suggest(body.board, body.mode, cancel)

            result = await asyncio.to_thread(_run_suggester)
        except SuggestCancelled:
            # Refund this request's hit only (token), so concurrent siblings keep theirs.
            _release_spend_token(limiters[body.mode], gate.token)
            # Disconnect is not a model failure — leave HTTP span unset of ERROR pollution.
            set_json_io(span, output_payload={"detail": "cancelled"})
            # 499 = client closed request (nginx convention). Best-effort if already gone.
            raise HTTPException(status_code=499, detail="client cancelled") from None
        except NoLegalMove as exc:
            # Stuck board fails before any Ollama or Expectimax work runs.
            _release_spend_token(limiters[body.mode], gate.token)
            mark_span_error(span, exc)
            set_json_io(span, output_payload={"detail": "no legal move"})
            raise HTTPException(status_code=409, detail="no legal move") from None
        except BaseException:
            if not suggester_started:
                _release_spend_token(limiters[body.mode], gate.token)
            raise
        finally:
            capacity_gate.release(slot)
        set_json_io(span, output_payload=result.model_dump())
        return result

    return app


app = create_app()
