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
    const row = { score, name: normalizeName(name), at };
    return topN([...entries, row]);
}