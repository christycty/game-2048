import assert from "node:assert/strict";
import test from "node:test";
import {
    copyText,
    createReplay,
    fetchReplay,
    ReplayApiError,
    replayResumeUrl,
    replayWatchUrl,
} from "./api.js";

test("createReplay returns id on 201", async () => {
    const fetchImpl = async () =>
        new Response(JSON.stringify({ id: "abc123" }), { status: 201 });
    const result = await createReplay(
        { seed: 1, moves: ["left"], status: "in_progress" },
        { fetch: fetchImpl },
    );
    assert.deepEqual(result, { id: "abc123" });
});

test("createReplay throws ReplayApiError on 429", async () => {
    const fetchImpl = async () => new Response("nope", { status: 429 });
    await assert.rejects(
        () => createReplay({ seed: 1, moves: ["up"], status: "won" }, { fetch: fetchImpl }),
        (err) => err instanceof ReplayApiError && err.status === 429,
    );
});

test("fetchReplay maps 404", async () => {
    const fetchImpl = async () => new Response("", { status: 404 });
    await assert.rejects(
        () => fetchReplay("missing", { fetch: fetchImpl }),
        (err) => err instanceof ReplayApiError && err.status === 404,
    );
});

test("watch and resume URL helpers", () => {
    assert.equal(replayWatchUrl("x/y", "http://localhost:5173"), "http://localhost:5173/?replay=x%2Fy");
    assert.equal(replayResumeUrl("z", "http://localhost:5173"), "http://localhost:5173/?resume=z");
});

test("copyText writes to clipboard", async () => {
    const writes = [];
    await copyText("hello", { clipboard: { writeText: async (t) => writes.push(t) } });
    assert.deepEqual(writes, ["hello"]);
});
