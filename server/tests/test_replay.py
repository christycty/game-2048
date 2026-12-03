"""POST/GET /replays — store, fetch, TTL, rate limits, scrape counters."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.rate_limit import SuggestRateLimiter
from app.replay_store import ReplayStore
from app.telemetry import (
    PROM_REPLAY_FETCH,
    PROM_REPLAY_STORE,
    REPLAY_RESULT_NOT_FOUND,
    REPLAY_RESULT_OK,
    REPLAY_RESULT_RATE_LIMITED,
    REPLAY_RESULT_REJECTED,
)
from helpers import FrozenClock, isolated_settings, labeled_counter

VALID_BODY = {
    "schema_version": 1,
    "seed": 42,
    "moves": ["left", "up"],
    "status": "in_progress",
    "score": 12,
}


def _app(**settings_overrides: object) -> TestClient:
    settings = isolated_settings(**settings_overrides)
    return TestClient(create_app(settings=settings))


def test_post_then_get_round_trip() -> None:
    client = _app()
    created = client.post("/replays", json=VALID_BODY)
    assert created.status_code == 201
    replay_id = created.json()["id"]
    assert isinstance(replay_id, str) and len(replay_id) >= 16

    fetched = client.get(f"/replays/{replay_id}")
    assert fetched.status_code == 200
    body = fetched.json()
    assert body["seed"] == 42
    assert body["moves"] == ["left", "up"]
    assert body["status"] == "in_progress"
    assert body["score"] == 12


def test_get_unknown_id_is_404() -> None:
    client = _app()
    response = client.get("/replays/does-not-exist")
    assert response.status_code == 404


def test_sqlite_file_survives_new_store_handle(tmp_path) -> None:
    db = tmp_path / "replays.sqlite3"
    store_a = ReplayStore(str(db), ttl_seconds=3600)
    replay_id = store_a.create(dict(VALID_BODY))
    store_b = ReplayStore(str(db), ttl_seconds=3600)
    assert store_b.get(replay_id) == dict(VALID_BODY)

    client = TestClient(
        create_app(
            settings=isolated_settings(replay_db_path=str(db)),
            replay_store=ReplayStore(str(db), ttl_seconds=3600),
        )
    )
    assert client.get(f"/replays/{replay_id}").status_code == 200


def test_expired_replay_is_404(tmp_path) -> None:
    db = tmp_path / "ttl.sqlite3"
    store = ReplayStore(str(db), ttl_seconds=10)
    now = 1_000.0
    replay_id = store.create(dict(VALID_BODY), now=now)
    assert store.get(replay_id, now=now + 1) is not None
    assert store.get(replay_id, now=now + 11) is None

    client = TestClient(
        create_app(
            settings=isolated_settings(replay_db_path=str(db), replay_ttl_seconds=10),
            replay_store=store,
        )
    )
    assert client.get(f"/replays/{replay_id}").status_code == 404


@pytest.mark.parametrize(
    "bad",
    [
        {**VALID_BODY, "moves": []},
        {**VALID_BODY, "seed": -1},
        {**VALID_BODY, "status": "paused"},
        {**VALID_BODY, "moves": ["sideways"]},
    ],
)
def test_post_validation_422(bad: dict) -> None:
    client = _app()
    assert client.post("/replays", json=bad).status_code == 422


def test_post_rate_limit_429() -> None:
    clock = FrozenClock(0.0)
    limiter = SuggestRateLimiter(2, 60.0, clock=clock)
    client = TestClient(
        create_app(
            settings=isolated_settings(replay_rate_limit_requests=2),
            replay_post_rate_limiter=limiter,
        )
    )
    assert client.post("/replays", json=VALID_BODY).status_code == 201
    assert client.post("/replays", json=VALID_BODY).status_code == 201
    limited = client.post("/replays", json=VALID_BODY)
    assert limited.status_code == 429
    assert limited.headers.get("Retry-After") is not None


def test_get_rate_limit_429() -> None:
    clock = FrozenClock(0.0)
    post_ok = SuggestRateLimiter(100, 60.0, clock=clock)
    get_lim = SuggestRateLimiter(1, 60.0, clock=clock)
    client = TestClient(
        create_app(
            settings=isolated_settings(replay_get_rate_limit_requests=1),
            replay_post_rate_limiter=post_ok,
            replay_get_rate_limiter=get_lim,
        )
    )
    replay_id = client.post("/replays", json=VALID_BODY).json()["id"]
    assert client.get(f"/replays/{replay_id}").status_code == 200
    limited = client.get(f"/replays/{replay_id}")
    assert limited.status_code == 429


def test_metrics_counters_for_store_and_fetch() -> None:
    client = _app()
    before = client.get("/metrics").text
    store_ok_before = labeled_counter(before, PROM_REPLAY_STORE, f'result="{REPLAY_RESULT_OK}"')
    fetch_ok_before = labeled_counter(before, PROM_REPLAY_FETCH, f'result="{REPLAY_RESULT_OK}"')
    fetch_miss_before = labeled_counter(
        before, PROM_REPLAY_FETCH, f'result="{REPLAY_RESULT_NOT_FOUND}"'
    )
    rejected_before = labeled_counter(
        before, PROM_REPLAY_STORE, f'result="{REPLAY_RESULT_REJECTED}"'
    )

    replay_id = client.post("/replays", json=VALID_BODY).json()["id"]
    assert client.get(f"/replays/{replay_id}").status_code == 200
    assert client.get("/replays/missing").status_code == 404
    assert client.post("/replays", json={**VALID_BODY, "moves": []}).status_code == 422

    after = client.get("/metrics").text
    assert (
        labeled_counter(after, PROM_REPLAY_STORE, f'result="{REPLAY_RESULT_OK}"')
        == store_ok_before + 1
    )
    assert (
        labeled_counter(after, PROM_REPLAY_FETCH, f'result="{REPLAY_RESULT_OK}"')
        == fetch_ok_before + 1
    )
    assert (
        labeled_counter(after, PROM_REPLAY_FETCH, f'result="{REPLAY_RESULT_NOT_FOUND}"')
        == fetch_miss_before + 1
    )
    assert (
        labeled_counter(after, PROM_REPLAY_STORE, f'result="{REPLAY_RESULT_REJECTED}"')
        == rejected_before + 1
    )


def test_post_rate_limit_bumps_scrape() -> None:
    clock = FrozenClock(0.0)
    limiter = SuggestRateLimiter(1, 60.0, clock=clock)
    client = TestClient(
        create_app(
            settings=isolated_settings(replay_rate_limit_requests=1),
            replay_post_rate_limiter=limiter,
        )
    )
    before = labeled_counter(
        client.get("/metrics").text,
        PROM_REPLAY_STORE,
        f'result="{REPLAY_RESULT_RATE_LIMITED}"',
    )
    assert client.post("/replays", json=VALID_BODY).status_code == 201
    assert client.post("/replays", json=VALID_BODY).status_code == 429
    after = labeled_counter(
        client.get("/metrics").text,
        PROM_REPLAY_STORE,
        f'result="{REPLAY_RESULT_RATE_LIMITED}"',
    )
    assert after == before + 1


def test_suggest_bucket_independent_of_replay() -> None:
    """Replay flood must not burn the LLM hard ceiling."""
    clock = FrozenClock(0.0)
    llm_limiter = SuggestRateLimiter(1, 60.0, clock=clock)
    client = TestClient(
        create_app(
            settings=isolated_settings(suggest_rate_limit_requests=1),
            rate_limiters={
                "llm": llm_limiter,
                "expectimax": SuggestRateLimiter(100, 60.0, clock=clock),
            },
            replay_post_rate_limiter=SuggestRateLimiter(100, 60.0, clock=clock),
        )
    )
    for _ in range(5):
        assert client.post("/replays", json=VALID_BODY).status_code == 201
    # Still one suggest slot left (unused).
    assert llm_limiter.allow().retry_after is None
