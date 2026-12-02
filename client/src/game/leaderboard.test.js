import assert from "node:assert/strict";
import test from "node:test";
import {
    DEFAULT_PLAYER_NAME,
    emptyLeaderboard,
    LEADERBOARD_MAX_ENTRIES,
    MAX_PLAYER_NAME_LENGTH,
    recordFinish,
    topN,
} from "./leaderboard.js";

test("emptyLeaderboard returns a new empty array", () => {
    const a = emptyLeaderboard();
    const b = emptyLeaderboard();
    assert.deepEqual(a, []);
    assert.notEqual(a, b);
});

test("recordFinish on empty list returns one ranked row", () => {
    const at = "2025-01-01T12:00:00.000Z";
    const next = recordFinish(emptyLeaderboard(), { score: 100, name: "Ada", at });
    assert.deepEqual(next, [{ score: 100, name: "Ada", at }]);
});

test("recordFinish sorts by score descending", () => {
    const earlier = "2025-01-01T10:00:00.000Z";
    const later = "2025-01-01T11:00:00.000Z";
    let entries = recordFinish(emptyLeaderboard(), { score: 50, name: "Low", at: later });
    entries = recordFinish(entries, { score: 200, name: "High", at: earlier });
    entries = recordFinish(entries, { score: 120, name: "Mid", at: earlier });
    assert.deepEqual(
        entries.map((row) => row.score),
        [200, 120, 50],
    );
});

test("recordFinish breaks score ties with earlier timestamp first", () => {
    const first = "2025-01-01T09:00:00.000Z";
    const second = "2025-01-01T10:00:00.000Z";
    let entries = recordFinish(emptyLeaderboard(), { score: 88, name: "B", at: second });
    entries = recordFinish(entries, { score: 88, name: "A", at: first });
    assert.equal(entries[0].name, "A");
    assert.equal(entries[0].at, first);
    assert.equal(entries[1].name, "B");
    assert.equal(entries[1].at, second);
});

test("recordFinish trims name and defaults empty to Player", () => {
    const at = "2025-01-01T12:00:00.000Z";
    assert.deepEqual(recordFinish(emptyLeaderboard(), { score: 1, name: "  bob  ", at })[0].name, "bob");
    assert.deepEqual(recordFinish(emptyLeaderboard(), { score: 1, name: "", at })[0].name, DEFAULT_PLAYER_NAME);
    assert.deepEqual(recordFinish(emptyLeaderboard(), { score: 1, name: "   ", at })[0].name, DEFAULT_PLAYER_NAME);
    assert.deepEqual(
        recordFinish(emptyLeaderboard(), { score: 1, name: null, at })[0].name,
        DEFAULT_PLAYER_NAME,
    );
});

test("recordFinish caps name at twelve characters", () => {
    const at = "2025-01-01T12:00:00.000Z";
    const long = "abcdefghijklmnop";
    const row = recordFinish(emptyLeaderboard(), { score: 1, name: long, at })[0];
    assert.equal(row.name.length, MAX_PLAYER_NAME_LENGTH);
    assert.equal(row.name, long.slice(0, MAX_PLAYER_NAME_LENGTH));
});

test("recordFinish keeps at most ten entries", () => {
    let entries = emptyLeaderboard();
    const total = LEADERBOARD_MAX_ENTRIES + 6;
    for (let score = 1; score <= total; score++) {
        entries = recordFinish(entries, {
            score,
            name: `P${score}`,
            at: `2025-01-01T12:${String(score).padStart(2, "0")}:00.000Z`,
        });
    }
    assert.equal(entries.length, LEADERBOARD_MAX_ENTRIES);
    const scores = entries.map((row) => row.score);
    assert.deepEqual(scores, Array.from({ length: LEADERBOARD_MAX_ENTRIES }, (_, i) => total - i));
});

test("recordFinish does not mutate the prior entries array", () => {
    const at = "2025-01-01T12:00:00.000Z";
    const prior = recordFinish(emptyLeaderboard(), { score: 10, name: "Keep", at });
    const snapshot = structuredClone(prior);
    recordFinish(prior, { score: 99, name: "New", at: "2025-01-01T13:00:00.000Z" });
    assert.deepEqual(prior, snapshot);
});

test("recordFinish rejects non-number, non-finite, or negative scores", () => {
    const at = "2025-01-01T12:00:00.000Z";
    const prior = recordFinish(emptyLeaderboard(), { score: 10, name: "Keep", at });
    for (const score of [
        Number.NaN,
        Number.POSITIVE_INFINITY,
        -1,
        "nope",
        "10",
        undefined,
        null,
        false,
        "",
        true,
    ]) {
        assert.equal(recordFinish(prior, { score, name: "Bad", at }), prior);
        assert.deepEqual(recordFinish(emptyLeaderboard(), { score, name: "Bad", at }), []);
    }
    assert.deepEqual(recordFinish(emptyLeaderboard(), { score: 0, name: "Zero", at }), [
        { score: 0, name: "Zero", at },
    ]);
});

test("recordFinish rejects non-parseable at", () => {
    const prior = recordFinish(emptyLeaderboard(), {
        score: 10,
        name: "Keep",
        at: "2025-01-01T12:00:00.000Z",
    });
    for (const at of [null, undefined, "", "   ", "not-a-date", 123]) {
        assert.equal(recordFinish(prior, { score: 99, name: "Bad", at }), prior);
        assert.deepEqual(recordFinish(emptyLeaderboard(), { score: 99, name: "Bad", at }), []);
    }
});

test("topN sorts and truncates without mutating input", () => {
    const rows = [
        { score: 1, name: "a", at: "2025-01-01T12:00:00.000Z" },
        { score: 5, name: "b", at: "2025-01-01T12:00:00.000Z" },
        { score: 3, name: "c", at: "2025-01-01T12:00:00.000Z" },
    ];
    const input = structuredClone(rows);
    const sliced = topN(rows, 2);
    assert.deepEqual(rows, input);
    assert.deepEqual(
        sliced.map((row) => row.score),
        [5, 3],
    );
});