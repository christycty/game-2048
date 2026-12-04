import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PLAYER_NAME, LEADERBOARD_MAX_ENTRIES } from "./leaderboard.js";
import {
    emptyPersistedSession,
    LEADERBOARD_STORAGE_KEY,
    loadPersistedSession,
    savePersistedSession,
} from "./leaderboardStorage.js";

function memoryStorage(seed = {}) {
    const map = new Map(Object.entries(seed));
    return {
        getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            map.set(key, String(value));
        },
        removeItem(key) {
            map.delete(key);
        },
        _map: map,
    };
}

test("loadPersistedSession returns empty defaults when missing", () => {
    assert.deepEqual(loadPersistedSession(memoryStorage()), emptyPersistedSession());
});

test("loadPersistedSession returns empty defaults on corrupt JSON", () => {
    const storage = memoryStorage({ [LEADERBOARD_STORAGE_KEY]: "{not-json" });
    assert.deepEqual(loadPersistedSession(storage), emptyPersistedSession());
});

test("savePersistedSession round-trips entries, best, and name", () => {
    const storage = memoryStorage();
    const entries = [
        { score: 200, name: "Ada", at: "2025-01-01T10:00:00.000Z" },
        { score: 50, name: "Ada", at: "2025-01-01T11:00:00.000Z" },
    ];
    savePersistedSession({ entries, bestScore: 200, playerName: "Ada" }, storage);
    assert.deepEqual(loadPersistedSession(storage), {
        entries,
        bestScore: 200,
        playerName: "Ada",
    });
});

test("loadPersistedSession drops invalid rows and normalizes names", () => {
    const storage = memoryStorage({
        [LEADERBOARD_STORAGE_KEY]: JSON.stringify({
            entries: [
                { score: 10, name: "  bob  ", at: "2025-01-01T10:00:00.000Z" },
                { score: "nope", name: "X", at: "2025-01-01T11:00:00.000Z" },
                { score: null, name: "NullScore", at: "2025-01-01T11:10:00.000Z" },
                { score: false, name: "FalseScore", at: "2025-01-01T11:20:00.000Z" },
                { score: "", name: "EmptyScore", at: "2025-01-01T11:30:00.000Z" },
                { score: 5, name: "", at: "2025-01-01T12:00:00.000Z" },
                { score: 7, name: "BadAt", at: "not-a-date" },
                { score: 9, name: "EmptyAt", at: "   " },
                null,
            ],
            bestScore: 3,
            playerName: "  bob  ",
        }),
    });
    const loaded = loadPersistedSession(storage);
    assert.deepEqual(loaded.entries, [
        { score: 10, name: "bob", at: "2025-01-01T10:00:00.000Z" },
        { score: 5, name: DEFAULT_PLAYER_NAME, at: "2025-01-01T12:00:00.000Z" },
    ]);
    assert.equal(loaded.bestScore, 10);
    assert.equal(loaded.playerName, "bob");
});

test("savePersistedSession caps entries at ten and ignores quota errors", () => {
    const entries = Array.from({ length: 12 }, (_, index) => ({
        score: index + 1,
        name: "P",
        at: `2025-01-01T${String(index).padStart(2, "0")}:00:00.000Z`,
    }));
    const storage = memoryStorage();
    savePersistedSession({ entries, bestScore: 12, playerName: "P" }, storage);
    const loaded = loadPersistedSession(storage);
    assert.equal(loaded.entries.length, LEADERBOARD_MAX_ENTRIES);
    assert.equal(loaded.entries[0].score, 12);

    const throwing = {
        getItem() {
            return null;
        },
        setItem() {
            throw new Error("quota");
        },
    };
    assert.doesNotThrow(() =>
        savePersistedSession({ entries: [], bestScore: 0, playerName: "" }, throwing),
    );
});

test("savePersistedSession keeps a blank playerName blank", () => {
    const storage = memoryStorage();
    savePersistedSession({ entries: [], bestScore: 0, playerName: "   " }, storage);
    assert.equal(loadPersistedSession(storage).playerName, "");
});
