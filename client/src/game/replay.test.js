import assert from "node:assert/strict";
import test from "node:test";
import { applyMove, createInitialTiles, hasMoves, tilesToBoard } from "./game.js";
import { createPrng } from "./prng.js";
import { hydrateRun, iterateRun, ReplayError } from "./replay.js";

function plain(tiles) {
    return tiles.map(({ id, row, col, value }) => ({ id, row, col, value }));
}

// Play up to `limit` successful moves with a fixed direction cycle; returns the log.
function playSeeded(seed, limit = 40) {
    const random = createPrng(seed);
    let tiles = createInitialTiles(random);
    let score = 0;
    let won = false;
    let lost = false;
    const moves = [];
    const cycle = ["left", "up", "right", "down"];
    let guard = 0;
    while (moves.length < limit && !won && !lost && hasMoves(tiles) && guard < limit * 8) {
        const direction = cycle[guard % cycle.length];
        guard += 1;
        const result = applyMove(tiles, direction, random);
        if (!result.moved) continue;
        moves.push(direction);
        score += result.scoreGained;
        tiles = plain(result.resolvedTiles);
        won = result.won;
        lost = result.lost;
    }
    return { tiles, score, won, lost, moves, random };
}

test("hydrateRun reproduces a seeded live run", () => {
    const seed = 0xc0ffee;
    const live = playSeeded(seed, 25);
    assert.ok(live.moves.length > 0, "fixture should record moves");

    const hydrated = hydrateRun(seed, live.moves);
    assert.deepEqual(tilesToBoard(hydrated.tiles), tilesToBoard(live.tiles));
    assert.equal(hydrated.score, live.score);
    assert.equal(hydrated.won, live.won);
    assert.equal(hydrated.lost, live.lost);
});

test("hydrateRun continued random matches live next spawn", () => {
    const seed = 99;
    const live = playSeeded(seed, 10);
    assert.ok(!live.won && !live.lost && hasMoves(live.tiles));

    const hydrated = hydrateRun(seed, live.moves);
    const nextDir = ["left", "up", "right", "down"].find((d) => {
        const probe = applyMove(hydrated.tiles, d, () => 0);
        return probe.moved;
    });
    assert.ok(nextDir, "need a legal continuation");

    const fromHydrate = applyMove(hydrated.tiles, nextDir, hydrated.random);
    const fromLive = applyMove(live.tiles, nextDir, live.random);
    assert.equal(fromHydrate.moved, true);
    assert.equal(fromLive.moved, true);
    assert.deepEqual(tilesToBoard(fromHydrate.resolvedTiles), tilesToBoard(fromLive.resolvedTiles));
    assert.equal(fromHydrate.scoreGained, fromLive.scoreGained);
});

test("iterateRun yields opening then each move", () => {
    const seed = 7;
    const live = playSeeded(seed, 5);
    const steps = [...iterateRun(seed, live.moves)];
    assert.equal(steps.length, live.moves.length + 1);
    assert.equal(steps[0].moveIndex, -1);
    assert.equal(steps[0].score, 0);
    assert.deepEqual(tilesToBoard(steps.at(-1).tiles), tilesToBoard(live.tiles));
    assert.equal(steps.at(-1).score, live.score);
});

test("hydrateRun rejects an invalid direction", () => {
    assert.throws(() => hydrateRun(1, ["sideways"]), (err) => {
        assert.ok(err instanceof ReplayError);
        assert.match(err.message, /invalid direction/);
        return true;
    });
});

test("hydrateRun rejects a blocked move in the log", () => {
    let seed = 0;
    let prefix = [];
    let blocked = null;
    for (; seed < 500 && !blocked; seed++) {
        const live = playSeeded(seed, 8);
        if (live.won || live.lost || !hasMoves(live.tiles)) continue;
        blocked = ["left", "right", "up", "down"].find(
            (d) => !applyMove(live.tiles, d, () => 0).moved,
        );
        if (blocked) prefix = live.moves;
    }
    assert.ok(blocked, "fixture: need a board with a blocked direction");
    assert.throws(() => hydrateRun(seed - 1, [...prefix, blocked]), (err) => {
        assert.ok(err instanceof ReplayError);
        assert.match(err.message, /blocked move/);
        return true;
    });
});

test("hydrateRun rejects non-array moves", () => {
    assert.throws(() => hydrateRun(1, null), (err) => err instanceof ReplayError);
});
