import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { applyMove, createInitialTiles, hasMoves, SETTLE_MS } from "../game/game";
import { createPrng } from "../game/prng";
import { REPLAY_SPEEDS, useReplayPlayer } from "./useReplayPlayer";

function playSeeded(seed, limit = 8) {
    const random = createPrng(seed);
    let tiles = createInitialTiles(random);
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
        tiles = result.resolvedTiles.map(({ id, row, col, value }) => ({ id, row, col, value }));
        won = result.won;
        lost = result.lost;
    }
    return moves;
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

test("auto-advances, pause freezes, step seek works, speed cycles", () => {
    const onStep = vi.fn();
    const seed = 99;
    const moves = playSeeded(seed, 5);
    expect(moves.length).toBeGreaterThanOrEqual(2);

    const { result } = renderHook(() =>
        useReplayPlayer({
            active: true,
            seed,
            moves,
            onStep,
            onError: vi.fn(),
        }),
    );

    act(() => {
        // Flush the build-steps effect.
    });

    expect(result.current.ready).toBe(true);
    expect(result.current.totalSteps).toBe(moves.length + 1);
    expect(result.current.index).toBe(0);
    expect(onStep).toHaveBeenCalledTimes(1);

    act(() => {
        vi.advanceTimersByTime(SETTLE_MS);
    });
    expect(result.current.index).toBe(1);
    expect(onStep).toHaveBeenCalledTimes(2);

    act(() => {
        result.current.togglePause();
    });
    expect(result.current.paused).toBe(true);
    const afterPauseCalls = onStep.mock.calls.length;
    act(() => {
        vi.advanceTimersByTime(SETTLE_MS * 3);
    });
    expect(onStep).toHaveBeenCalledTimes(afterPauseCalls);
    expect(result.current.index).toBe(1);

    act(() => {
        result.current.stepForward();
    });
    expect(result.current.index).toBe(2);

    act(() => {
        result.current.stepBack();
    });
    expect(result.current.index).toBe(1);
    expect(result.current.paused).toBe(true);

    expect(result.current.speed).toBe(1);
    act(() => {
        result.current.cycleSpeed();
    });
    expect(result.current.speed).toBe(2);
    expect(REPLAY_SPEEDS).toEqual([0.5, 1, 2]);
});

test("corrupt moves call onError and stay not ready", () => {
    const onError = vi.fn();
    const { result } = renderHook(() =>
        useReplayPlayer({
            active: true,
            seed: 1,
            moves: ["sideways"],
            onStep: vi.fn(),
            onError,
        }),
    );
    act(() => {});
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.ready).toBe(false);
});
