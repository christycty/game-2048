import { applyMove, createInitialTiles } from "./game.js";
import { createPrng } from "./prng.js";

const DIRECTIONS = new Set(["up", "down", "left", "right"]);

function plainTiles(tiles) {
    return tiles.map(({ id, row, col, value }) => ({ id, row, col, value }));
}

export class ReplayError extends Error {
    constructor(message) {
        super(message);
        this.name = "ReplayError";
    }
}

// Re-sim seed + successful moves. Returns board/score/flags and a PRNG advanced
// to the same point so resume can keep calling applyMove with `random`.
export function hydrateRun(seed, moves) {
    if (!Number.isFinite(seed)) {
        throw new ReplayError("seed must be a finite number");
    }
    if (!Array.isArray(moves)) {
        throw new ReplayError("moves must be an array");
    }

    const random = createPrng(seed);
    let tiles = createInitialTiles(random);
    let score = 0;
    let won = false;
    let lost = false;

    for (let i = 0; i < moves.length; i++) {
        if (won || lost) {
            throw new ReplayError(`extra move after game over at index ${i}`);
        }
        const direction = moves[i];
        if (!DIRECTIONS.has(direction)) {
            throw new ReplayError(`invalid direction at index ${i}: ${direction}`);
        }
        const result = applyMove(tiles, direction, random);
        if (!result.moved) {
            // Blocked / no-op must not appear in a recorded log (would desync PRNG).
            throw new ReplayError(`blocked move at index ${i}: ${direction}`);
        }
        score += result.scoreGained;
        tiles = plainTiles(result.resolvedTiles);
        won = result.won;
        lost = result.lost;
    }

    return { tiles, score, won, lost, random };
}

// Yields the opening board, then each post-move board (for watch step-through).
export function* iterateRun(seed, moves) {
    if (!Number.isFinite(seed)) {
        throw new ReplayError("seed must be a finite number");
    }
    if (!Array.isArray(moves)) {
        throw new ReplayError("moves must be an array");
    }

    const random = createPrng(seed);
    let tiles = createInitialTiles(random);
    let score = 0;
    let won = false;
    let lost = false;

    yield { tiles: plainTiles(tiles), score, won, lost, moveIndex: -1 };

    for (let i = 0; i < moves.length; i++) {
        if (won || lost) {
            throw new ReplayError(`extra move after game over at index ${i}`);
        }
        const direction = moves[i];
        if (!DIRECTIONS.has(direction)) {
            throw new ReplayError(`invalid direction at index ${i}: ${direction}`);
        }
        const result = applyMove(tiles, direction, random);
        if (!result.moved) {
            throw new ReplayError(`blocked move at index ${i}: ${direction}`);
        }
        score += result.scoreGained;
        tiles = plainTiles(result.resolvedTiles);
        won = result.won;
        lost = result.lost;
        yield {
            tiles: plainTiles(tiles),
            score,
            won,
            lost,
            moveIndex: i,
            direction,
            scoreGained: result.scoreGained,
            visualTiles: result.visualTiles,
            resolvedTiles: result.resolvedTiles,
        };
    }
}
