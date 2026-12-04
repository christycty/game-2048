export const LEADERBOARD_MAX_ENTRIES = 10;
export const MAX_PLAYER_NAME_LENGTH = 12;
export const DEFAULT_PLAYER_NAME = "Player";

export function emptyLeaderboard() {
    return [];
}

export function normalizeName(name) {
    const trimmed = String(name ?? "").trim();
    if (!trimmed) {
        return DEFAULT_PLAYER_NAME;
    }
    return trimmed.slice(0, MAX_PLAYER_NAME_LENGTH);
}

/** Finite number score ≥ 0, else null (shared with storage sanitize). */
export function sanitizeScore(score) {
    // Reject non-numbers so null/false/"" do not coerce to 0 via Number(...).
    if (typeof score !== "number" || !Number.isFinite(score) || score < 0) {
        return null;
    }
    return score;
}

/** Non-empty parseable ISO-ish timestamp, else null (shared with storage sanitize). */
export function sanitizeAt(at) {
    const rawAt = typeof at === "string" ? at.trim() : "";
    if (!rawAt || Number.isNaN(Date.parse(rawAt))) {
        return null;
    }
    return rawAt;
}

function compareEntries(a, b) {
    if (b.score !== a.score) {
        return b.score - a.score;
    }
    if (a.at < b.at) {
        return -1;
    }
    if (a.at > b.at) {
        return 1;
    }
    return 0;
}

export function topN(entries, n = LEADERBOARD_MAX_ENTRIES) {
    return [...entries].sort(compareEntries).slice(0, n);
}

export function recordFinish(entries, { score, name, at }) {
    const safeScore = sanitizeScore(score);
    const safeAt = sanitizeAt(at);
    if (safeScore === null || safeAt === null) {
        return entries;
    }
    const row = { score: safeScore, name: normalizeName(name), at: safeAt };
    return topN([...entries, row]);
}
