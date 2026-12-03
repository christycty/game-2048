// Same-origin /replays (Vite + nginx prefix proxy). Optional VITE_API_BASE_URL.

function apiBaseUrl() {
    return import.meta.env?.VITE_API_BASE_URL ?? "";
}

export class ReplayApiError extends Error {
    constructor(message, { status = null } = {}) {
        super(message);
        this.name = "ReplayApiError";
        this.status = status;
    }
}

/**
 * @param {{ schema_version?: 1, seed: number, moves: string[], status: string, score?: number|null }} payload
 * @returns {Promise<{ id: string }>}
 */
export async function createReplay(payload, { fetch: fetchImpl = fetch } = {}) {
    let response;
    try {
        response = await fetchImpl(`${apiBaseUrl()}/replays`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                schema_version: 1,
                ...payload,
            }),
        });
    } catch {
        throw new ReplayApiError("network error");
    }
    if (!response.ok) {
        throw new ReplayApiError("upload failed", { status: response.status });
    }
    let body;
    try {
        body = await response.json();
    } catch {
        throw new ReplayApiError("invalid response", { status: response.status });
    }
    if (!body || typeof body.id !== "string" || !body.id) {
        throw new ReplayApiError("invalid response", { status: response.status });
    }
    return { id: body.id };
}

/** @returns {Promise<object>} */
export async function fetchReplay(id, { fetch: fetchImpl = fetch } = {}) {
    let response;
    try {
        response = await fetchImpl(`${apiBaseUrl()}/replays/${encodeURIComponent(id)}`);
    } catch {
        throw new ReplayApiError("network error");
    }
    if (response.status === 404) {
        throw new ReplayApiError("not found", { status: 404 });
    }
    if (!response.ok) {
        throw new ReplayApiError("fetch failed", { status: response.status });
    }
    try {
        return await response.json();
    } catch {
        throw new ReplayApiError("invalid response", { status: response.status });
    }
}

export function replayWatchUrl(id, origin = window.location.origin) {
    return `${origin}/?replay=${encodeURIComponent(id)}`;
}

export function replayResumeUrl(id, origin = window.location.origin) {
    return `${origin}/?resume=${encodeURIComponent(id)}`;
}

export async function copyText(text, { clipboard = navigator.clipboard } = {}) {
    if (!clipboard?.writeText) {
        throw new Error("clipboard unavailable");
    }
    await clipboard.writeText(text);
}
