import {
    DEFAULT_PLAYER_NAME,
    emptyLeaderboard,
    normalizeName,
    topN,
} from "./leaderboard.js";

export const LEADERBOARD_STORAGE_KEY = "game2048.sessionScores.v1";

export function emptyPersistedSession() {
    return {
        entries: emptyLeaderboard(),
        bestScore: 0,
        playerName: "",
    };
}

function sanitizeEntry(row) {
    if (!row || typeof row !== "object") {
        return null;
    }
    const score = Number(row.score);
    if (!Number.isFinite(score) || score < 0) {
        return null;
    }
    const at = typeof row.at === "string" && row.at ? row.at : null;
    if (!at) {
        return null;
    }
    return {
        score,
        name: normalizeName(row.name),
        at,
    };
}

function sanitizePersistedSession(value) {
    if (!value || typeof value !== "object") {
        return emptyPersistedSession();
    }
    const entries = Array.isArray(value.entries)
        ? topN(value.entries.map(sanitizeEntry).filter(Boolean))
        : emptyLeaderboard();
    const bestScore = Number(value.bestScore);
    const safeBest = Number.isFinite(bestScore) && bestScore > 0 ? bestScore : 0;
    const rawName = typeof value.playerName === "string" ? value.playerName : "";
    // Keep empty string so the header field can stay blank until the player types.
    const playerName = rawName.trim() ? normalizeName(rawName) : "";
    return {
        entries,
        bestScore: Math.max(safeBest, ...entries.map((row) => row.score), 0),
        playerName,
    };
}

export function loadPersistedSession(storage = globalThis.localStorage) {
    try {
        if (!storage) {
            return emptyPersistedSession();
        }
        const raw = storage.getItem(LEADERBOARD_STORAGE_KEY);
        if (!raw) {
            return emptyPersistedSession();
        }
        return sanitizePersistedSession(JSON.parse(raw));
    } catch {
        return emptyPersistedSession();
    }
}

export function savePersistedSession(
    { entries, bestScore, playerName },
    storage = globalThis.localStorage,
) {
    try {
        if (!storage) {
            return;
        }
        // sanitize keeps a blank typed name blank (does not coerce to "Player").
        const payload = sanitizePersistedSession({ entries, bestScore, playerName });
        storage.setItem(LEADERBOARD_STORAGE_KEY, JSON.stringify(payload));
    } catch {
        // Private mode / quota — leave in-memory state alone.
    }
}

export { DEFAULT_PLAYER_NAME };
