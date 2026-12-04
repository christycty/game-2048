import assert from "node:assert/strict";
import test from "node:test";
import {
    applyMove,
    createInitialTiles,
    GRID_COUNT,
    GRID_SIZE,
    hasMoves,
    hasWon,
    MAX_START_TILES,
    MIN_START_TILES,
    tilesToBoard,
    WIN_TILE,
} from "./game.js";

// One line of the array is one row of the board, from the top. A 0 is an empty cell.
// "wall" is the obstacle occupant. A number is a tile value.
function wallBoard(rows) {
    let id = 1;
    const tiles = [];
    rows.forEach((line, row) => {
        line.forEach((cell, col) => {
            if (cell === "wall") tiles.push({ id: id++, row, col, obstacle: true });
            else if (cell) tiles.push({ id: id++, row, col, value: cell });
        });
    });
    return tiles;
}

// Full board: the obstacle on cell 0, and 2/4 elsewhere so numbered neighbors differ.
function alternatingBoardWithObstacle() {
    const tiles = [];
    let id = 1;
    for (let index = 0; index < GRID_COUNT; index++) {
        const row = Math.floor(index / GRID_SIZE);
        const col = index % GRID_SIZE;
        if (index === 0) tiles.push({ id: id++, row, col, obstacle: true });
        else tiles.push({ id: id++, row, col, value: (row + col) % 2 === 0 ? 2 : 4 });
    }
    return tiles;
}

function board(rows) {
    let id = 1;
    const tiles = [];
    rows.forEach((line, row) => {
        line.forEach((value, col) => {
            if (value) tiles.push({ id: id++, row, col, value });
        });
    });
    return tiles;
}

// Fails when two tiles sit on the same cell.
function assertNoOverlap(tiles) {
    const grid = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
    for (const tile of tiles) {
        assert.equal(grid[tile.row][tile.col], 0, `two tiles occupy ${tile.row},${tile.col}`);
        grid[tile.row][tile.col] = tile.value;
    }
}

// () => 0.5 spawns a 2. Empty cells in `expected` are the only places that spawn may land.
function expectMove(start, direction, expected, score) {
    const result = applyMove(board(start), direction, () => 0.5);
    assert.equal(result.moved, true, `${direction} should change the board`);
    assert.equal(result.scoreGained, score);
    // The picture during the slide has one tile for each tile that was already there. The new tile is not in it yet.
    assert.equal(
        result.visualTiles.length,
        start.flat().filter(Boolean).length,
        "the spawned tile appears after the slide",
    );

    assertNoOverlap(result.resolvedTiles);
    const spawned = result.resolvedTiles.filter((tile) => tile.isNew);
    assert.equal(spawned.length, 1, "a valid move spawns one tile");
    const spawn = spawned[0];
    assert.ok(spawn.value === 2 || spawn.value === 4, "spawn is a 2 or a 4");

    for (let row = 0; row < GRID_SIZE; row++) {
        for (let col = 0; col < GRID_SIZE; col++) {
            const occupant = result.resolvedTiles.find((tile) => tile.row === row && tile.col === col);
            if (expected[row][col]) {
                assert.equal(occupant?.value, expected[row][col], `${direction} at ${row},${col}`);
                assert.equal(occupant.isNew, false, `${direction} at ${row},${col} is not the spawn`);
            } else if (occupant) {
                assert.equal(occupant, spawn, `${direction} leaves only the spawn at ${row},${col}`);
            }
        }
    }

    assert.equal(result.lost, false, "a board with room left is not a loss");
    assert.equal(result.won, false, `a board without ${WIN_TILE} is not a win`);
    // During the slide the numbers still add up to the board from before the move.
    const startSum = start.flat().reduce((sum, value) => sum + value, 0);
    const visualSum = result.visualTiles.reduce((sum, tile) => sum + tile.value, 0);
    assert.equal(visualSum, startSum, "sliding tiles still show the old numbers");

    const ids = result.visualTiles.map((tile) => tile.id);
    assert.equal(new Set(ids).size, ids.length, "visual tiles keep distinct ids");
    return result;
}

test("a new game deals one obstacle and a random count of distinct 2s", () => {
    // () => 0 → wall on cell 0, count = MIN_START_TILES, and the 2 takes the first empty cell.
    const few = createInitialTiles(() => 0);
    const fewNumbers = few.filter((tile) => !tile.obstacle);
    const fewWall = few.find((tile) => tile.obstacle);
    assert.equal(few.filter((tile) => tile.obstacle).length, 1);
    assert.equal(fewNumbers.length, MIN_START_TILES);
    assert.ok(fewNumbers.every((tile) => tile.value === 2));
    assert.deepEqual([fewWall.row, fewWall.col], [0, 0]);
    assert.deepEqual(fewNumbers.map((tile) => [tile.row, tile.col]), [[0, 1]]);
    assert.deepEqual(fewNumbers.map((tile) => tile.id), [1]);
    assert.equal(fewWall.id, fewNumbers.length + 1);
    assert.equal(new Set(few.map((tile) => `${tile.row},${tile.col}`)).size, few.length);

    // () => 0.99 → wall on the last cell, count = MAX_START_TILES, so 15 twos fill the rest.
    const many = createInitialTiles(() => 0.99);
    const manyNumbers = many.filter((tile) => !tile.obstacle);
    const manyWall = many.find((tile) => tile.obstacle);
    assert.equal(many.filter((tile) => tile.obstacle).length, 1);
    assert.equal(manyNumbers.length, GRID_COUNT - 1);
    assert.ok(manyNumbers.every((tile) => tile.value === 2));
    assert.deepEqual([manyWall.row, manyWall.col], [GRID_SIZE - 1, GRID_SIZE - 1]);
    assert.ok(manyNumbers.every((tile) => tile.row !== manyWall.row || tile.col !== manyWall.col));
    const cells = new Set(many.map((tile) => `${tile.row},${tile.col}`));
    assert.equal(cells.size, GRID_COUNT);
});

test("every opening count places that many 2s on the cells the obstacle left empty", () => {
    const span = MAX_START_TILES - MIN_START_TILES + 1;
    for (let count = MIN_START_TILES; count <= MAX_START_TILES; count++) {
        // Call 0 is the wall cell. Call 1 is the count bucket. Later rolls pick the first empty cell.
        const countRoll = (count - MIN_START_TILES + 0.5) / span;
        let calls = 0;
        const random = () => {
            const call = calls++;
            if (call === 0) return 0;
            if (call === 1) return countRoll;
            return 0;
        };
        const tiles = createInitialTiles(random);
        const numbers = tiles.filter((tile) => !tile.obstacle);
        const placed = Math.min(count, GRID_COUNT - 1);
        assert.equal(numbers.length, placed, `count ${count}`);
        assert.ok(numbers.every((tile) => tile.value === 2));
        assert.equal(tiles.filter((tile) => tile.obstacle).length, 1);
        assert.equal(new Set(tiles.map((tile) => `${tile.row},${tile.col}`)).size, placed + 1);
        const wall = tiles.find((tile) => tile.obstacle);
        assert.equal(wall.id, numbers.length + 1);
        assert.deepEqual(numbers.map((tile) => tile.id), Array.from({ length: placed }, (_, index) => index + 1));
        assert.ok(numbers.every((tile) => tile.row !== wall.row || tile.col !== wall.col));
    }
});

test("tile ids come from the tiles in play, not from earlier games", () => {
    const empty = [0, 0, 0, 0];
    // Play a move first. The game after it must still number its tiles from 1.
    applyMove(board([[2, 0, 0, 0], empty, empty, empty]), "right", () => 0);
    // Wall on cell 0, then two 2s. The wall sits to the left of the merge.
    const span = MAX_START_TILES - MIN_START_TILES + 1;
    const twoRoll = (2 - MIN_START_TILES + 0.5) / span;
    let calls = 0;
    const random = () => {
        const call = calls++;
        if (call === 0) return 0;
        if (call === 1) return twoRoll;
        return 0;
    };
    const tiles = createInitialTiles(random);
    const numbers = tiles.filter((tile) => !tile.obstacle);
    assert.deepEqual(numbers.map((tile) => tile.id), [1, 2]);
    assert.equal(tiles.find((tile) => tile.obstacle).id, 3);

    // Those two 2s combine toward the right. The new tile is the next id after the wall.
    const moved = applyMove(tiles, "right", () => 0);
    const spawn = moved.resolvedTiles.find((tile) => tile.isNew);
    assert.equal(spawn.id, 4);
});

test("tiles slide and merge once in every direction", () => {
    const empty = [0, 0, 0, 0];
    // The last number is the score added by the combinations. The second left move combines across a gap.
    expectMove([[2, 2, 0, 0], empty, empty, empty], "left", [[4, 0, 0, 0], empty, empty, empty], 4);
    expectMove([[2, 0, 0, 2], empty, empty, empty], "left", [[4, 0, 0, 0], empty, empty, empty], 4);
    expectMove([[2, 0, 0, 2], empty, empty, empty], "right", [[0, 0, 0, 4], empty, empty, empty], 4);
    expectMove([[2, 0, 0, 0], empty, empty, [2, 0, 0, 0]], "down", [empty, empty, empty, [4, 0, 0, 0]], 4);
    expectMove([empty, empty, [2, 0, 0, 0], [2, 0, 0, 0]], "up", [[4, 0, 0, 0], empty, empty, empty], 4);
});

test("a tile slides without merging, including across the reversed scan", () => {
    const empty = [0, 0, 0, 0];
    expectMove([[2, 0, 0, 0], empty, empty, empty], "right", [[0, 0, 0, 2], empty, empty, empty], 0);
    // Up scans from the bottom, so this 2 is the first tile visited.
    expectMove([empty, empty, empty, [0, 0, 0, 2]], "up", [[0, 0, 0, 2], empty, empty, empty], 0);
});

test("a line of tiles merges once when the scan starts at the far side", () => {
    const empty = [0, 0, 0, 0];
    // Right and down look at the destination side first, so the pairs form on that side.
    expectMove([[2, 2, 2, 2], empty, empty, empty], "right", [[0, 0, 4, 4], empty, empty, empty], 8);
    expectMove([[2, 2, 2, 0], empty, empty, empty], "right", [[0, 0, 2, 4], empty, empty, empty], 4);
    expectMove(
        [[2, 0, 0, 0], [2, 0, 0, 0], [2, 0, 0, 0], [2, 0, 0, 0]],
        "down",
        [empty, empty, [4, 0, 0, 0], [4, 0, 0, 0]],
        8,
    );
});

test("a row of four 2s becomes two 4s and does not merge again", () => {
    const result = expectMove(
        [[2, 2, 2, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        "left",
        [[4, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        8,
    );
    // Both results are combinations, so both tiles are marked merged.
    assert.equal(result.resolvedTiles.filter((tile) => tile.isMerged).length, 2);
});

test("three 2s merge the leading pair and leave the third 2", () => {
    expectMove(
        [[2, 2, 2, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        "left",
        [[4, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        4,
    );
});

test("a merged tile does not merge again on the same move", () => {
    // The new 8, made from the two 4s, must sit beside the old 8 and not combine with it.
    expectMove(
        [[4, 4, 8, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        "left",
        [[8, 8, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        8,
    );
});

test("a blocked move does not spawn or change the score", () => {
    const start = board([[2, 4, 8, 16], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
    const result = applyMove(start, "left");
    assert.equal(result.moved, false);
    assert.equal(result.scoreGained, 0);
    // The same array comes back, so the board was not copied or changed.
    assert.equal(result.resolvedTiles, start);
});

test("a merge keeps the old numbers sliding into the result cell", () => {
    // The 2 on the right slides into the 2 on the left. That cell then shows 4.
    const result = applyMove(board([[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), "left");
    const absorbed = result.visualTiles.find((tile) => tile.absorbing);
    const survivor = result.resolvedTiles.find((tile) => tile.isMerged);

    assert.equal(absorbed.value, 2);
    assert.deepEqual([absorbed.fromRow, absorbed.fromCol], [0, 1]);
    assert.deepEqual([absorbed.row, absorbed.col], [0, 0]);
    assert.equal(survivor.value, 4);
    assert.deepEqual([survivor.row, survivor.col], [0, 0]);
});

test("hasMoves is false only when every cell is filled and nothing matches", () => {
    const full = [];
    let id = 1;
    for (let row = 0; row < GRID_SIZE; row++) {
        for (let col = 0; col < GRID_SIZE; col++) {
            // Alternating 2 and 4, so no two neighbors match.
            full.push({ id: id++, row, col, value: (row + col) % 2 === 0 ? 2 : 4 });
        }
    }
    assert.equal(hasMoves(full), false);

    // Make the second tile a 2 as well, matching the tile on its left.
    full[1].value = 2;
    assert.equal(hasMoves(full), true);
    // A missing tile is a gap, so a slide is still possible.
    assert.equal(hasMoves(full.slice(0, 15)), true);
});

test("hasMoves sees a vertical match on an otherwise stuck board", () => {
    const tiles = [];
    let id = 1;
    for (let row = 0; row < GRID_SIZE; row++) {
        for (let col = 0; col < GRID_SIZE; col++) {
            tiles.push({ id: id++, row, col, value: (row + col) % 2 === 0 ? 2 : 4 });
        }
    }
    // Break the sideways match, and make this tile match the 2 above it.
    tiles.find((tile) => tile.row === 1 && tile.col === 0).value = 2;
    tiles.find((tile) => tile.row === 1 && tile.col === 1).value = 8;
    assert.equal(hasMoves(tiles), true);
});

// Moving up leaves one empty cell at the bottom-right, beside two 4s.
// () => 0.5 spawns a 2 there and the game is lost. () => 0 spawns a 4 and it is not.
const almostFull = [
    [2, 4, 2, 4],
    [4, 2, 4, 8],
    [2, 4, 8, 0],
    [4, 2, 4, 4],
];

test("a spawn of 2 that fills the board with no matches is a loss", () => {
    const result = applyMove(board(almostFull), "up", () => 0.5);
    assert.equal(result.moved, true);
    assert.equal(result.scoreGained, 0);
    assert.equal(result.lost, true);
    assert.equal(result.won, false);
    assert.equal(result.resolvedTiles.length, GRID_SIZE * GRID_SIZE);
    const spawn = result.resolvedTiles.find((tile) => tile.isNew);
    assert.equal(spawn.value, 2);
    assert.deepEqual([spawn.row, spawn.col], [3, 3]);
    assert.equal(result.visualTiles.some((tile) => tile.isNew), false);
});

test("a spawn of 4 that matches a neighbor keeps the game going", () => {
    const result = applyMove(board(almostFull), "up", () => 0);
    const spawn = result.resolvedTiles.find((tile) => tile.isNew);
    assert.equal(spawn.value, 4);
    assert.deepEqual([spawn.row, spawn.col], [3, 3]);
    assert.equal(result.lost, false);
    assert.equal(result.won, false);
});

test("merging two 1024s wins", () => {
    const empty = [0, 0, 0, 0];
    const half = WIN_TILE / 2;
    const result = applyMove(
        board([[half, half, 0, 0], empty, empty, empty]),
        "left",
        () => 0.5,
    );
    assert.equal(result.moved, true);
    assert.equal(result.scoreGained, WIN_TILE);
    assert.equal(result.won, true);
    assert.equal(result.lost, false);
    assert.equal(hasWon(result.resolvedTiles), true);
    assert.ok(result.resolvedTiles.some((tile) => tile.value === WIN_TILE && tile.isMerged));
});

test("reaching WIN_TILE wins even when the spawn leaves no moves", () => {
    // Left merges to WIN_TILE and opens (0,3); spawn fills it → full board with no matches.
    const half = WIN_TILE / 2;
    const start = [
        [half, half, 2, 4],
        [8, 16, 32, 64],
        [128, 256, 512, 8],
        [16, 32, 64, 128],
    ];
    const result = applyMove(board(start), "left", () => 0.5);
    assert.equal(result.moved, true);
    assert.equal(result.won, true);
    assert.equal(result.lost, false);
    assert.equal(hasMoves(result.resolvedTiles), false);
});

// Documented example board (null cells become 0 here).
const EXAMPLE_S = [
    [0, 8, 2, 2],
    [4, 2, 0, 2],
    [0, 0, 0, 0],
    [0, 0, 0, 2],
];

test("documented examples: moves from the example board", () => {
    const empty = [0, 0, 0, 0];
    expectMove(EXAMPLE_S, "left", [[8, 4, 0, 0], [4, 4, 0, 0], empty, [2, 0, 0, 0]], 8);
    expectMove(EXAMPLE_S, "right", [[0, 0, 8, 4], [0, 0, 4, 4], empty, [0, 0, 0, 2]], 8);
    expectMove(
        EXAMPLE_S,
        "up",
        [[4, 8, 2, 4], [0, 2, 0, 2], empty, empty],
        4,
    );
    // No published Down example; derived by the same slide/merge rules as the server.
    expectMove(
        EXAMPLE_S,
        "down",
        [empty, empty, [0, 8, 0, 2], [4, 2, 2, 4]],
        4,
    );
});

test("documented examples: Move Up then spawn 2 at bottom-left", () => {
    let calls = 0;
    // Ten empties after up; row-major index 6 is (3, 0). Second roll is not 0 mod 10 → spawn 2.
    const random = () => (calls++ === 0 ? 0.65 : 0.5);
    const result = applyMove(board(EXAMPLE_S), "up", random);
    assert.equal(result.scoreGained, 4);
    assert.deepEqual(
        result.resolvedTiles
            .filter((tile) => !tile.isNew)
            .map((tile) => [tile.row, tile.col, tile.value])
            .sort((a, b) => a[0] - b[0] || a[1] - b[1]),
        [
            [0, 0, 4],
            [0, 1, 8],
            [0, 2, 2],
            [0, 3, 4],
            [1, 1, 2],
            [1, 3, 2],
        ],
    );
    const spawn = result.resolvedTiles.find((tile) => tile.isNew);
    assert.equal(spawn.value, 2);
    assert.deepEqual([spawn.row, spawn.col], [3, 0]);
});

test("documented examples: full alternating board has no moves", () => {
    const lose = [
        [2, 4, 2, 4],
        [4, 2, 4, 2],
        [2, 4, 2, 4],
        [4, 2, 4, 2],
    ];
    assert.equal(hasMoves(board(lose)), false);
});

test("documented examples: a 2048 on the board is a win", () => {
    const win = [
        [4, 0, 0, 2],
        [2048, 0, 0, 0],
        [4, 2, 0, 0],
        [4, 0, 0, 0],
    ];
    assert.equal(hasWon(board(win)), true);
});

test("tilesToBoard fills empty cells with 0 for the suggestion API", () => {
    assert.deepEqual(tilesToBoard(board([[2, 0, 0, 4], [0, 0, 0, 0], [0, 0, 0, 0], [0, 8, 0, 0]])), [
        [2, 0, 0, 4],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 8, 0, 0],
    ]);
});

test("visualTiles marks moved tiles as sliding and resolvedTiles clears active slide flags", () => {
    // Row 0 has a stationary 4 at (0,0) and a 2 at (0,3) that slides left to (0,1).
    // Row 1 has two 2s at (1,0) and (1,2) where (1,2) slides and merges into stationary (1,0).
    const start = board([
        [4, 0, 0, 2],
        [2, 0, 2, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
    ]);
    const result = applyMove(start, "left", () => 0.5);

    const stationary = result.visualTiles.find((tile) => tile.row === 0 && tile.col === 0);
    const mover = result.visualTiles.find((tile) => tile.row === 0 && tile.col === 1);
    const mergeTarget = result.visualTiles.find((tile) => tile.row === 1 && tile.col === 0 && !tile.absorbing);
    const absorbed = result.visualTiles.find((tile) => tile.absorbing);

    assert.equal(stationary.sliding, false);
    assert.equal(stationary.absorbing, false);
    assert.deepEqual([stationary.fromRow, stationary.fromCol], [0, 0]);

    assert.equal(mover.sliding, true);
    assert.equal(mover.absorbing, false);
    assert.deepEqual([mover.fromRow, mover.fromCol], [0, 3]);

    assert.equal(mergeTarget.sliding, false);
    assert.equal(mergeTarget.absorbing, false);
    assert.equal(absorbed.sliding, true);
    assert.equal(absorbed.absorbing, true);
    assert.deepEqual([absorbed.fromRow, absorbed.fromCol], [1, 2]);

    // After settle, no resolved tile remains sliding or absorbing, and tilesToBoard strips all animation fields.
    assert.equal(result.resolvedTiles.some((tile) => tile.sliding || tile.absorbing), false);
    const matrix = tilesToBoard(result.resolvedTiles);
    assert.ok(matrix.flat().every((cell) => typeof cell === "number"));
});

test("applyMove does not mutate the caller's tiles array or tile objects", () => {
    const start = board([
        [2, 2, 0, 4],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
    ]);
    const snapshot = structuredClone(start);

    const result = applyMove(start, "left", () => 0.5);

    assert.equal(result.moved, true);
    assert.deepEqual(start, snapshot);
    assert.notEqual(result.visualTiles, start);
    assert.notEqual(result.resolvedTiles, start);
});

test("applyMove ignores an unknown direction without spawning", () => {
    const start = board([[2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
    const result = applyMove(start, "invalid", () => {
        assert.fail("random must not run on an invalid direction");
    });

    assert.equal(result.moved, false);
    assert.equal(result.scoreGained, 0);
    assert.equal(result.visualTiles, start);
    assert.equal(result.resolvedTiles, start);
    assert.equal(result.won, false);
    assert.equal(result.lost, false);
});

// A moving pack checks the cells that are numbers or the wall. A 0 is empty or the one spawn.
function assertPacked(start, direction, expected, score) {
    const startTiles = wallBoard(start);
    const result = applyMove(startTiles, direction, () => 0.5);
    const blocked = start.every((line, row) => line.every((cell, col) => cell === expected[row][col]));
    if (blocked) {
        assert.equal(result.moved, false, `${direction} does not change the board`);
        assert.equal(result.scoreGained, 0);
        assert.equal(result.resolvedTiles, startTiles, "a blocked move does not spawn");
        return result;
    }

    assert.equal(result.moved, true, `${direction} should change the board`);
    assert.equal(result.scoreGained, score);
    assertNoOverlap(result.resolvedTiles);
    const spawned = result.resolvedTiles.filter((tile) => tile.isNew);
    assert.equal(spawned.length, 1, "a valid move spawns one tile");
    const spawn = spawned[0];
    const wall = result.resolvedTiles.find((tile) => tile.obstacle);
    assert.ok(wall, "the obstacle is still on the board");
    assert.ok(spawn.row !== wall.row || spawn.col !== wall.col, "the spawn is not on the obstacle");

    for (let row = 0; row < GRID_SIZE; row++) {
        for (let col = 0; col < GRID_SIZE; col++) {
            const cell = expected[row][col];
            const occupant = result.resolvedTiles.find((tile) => tile.row === row && tile.col === col);
            if (cell === "wall") {
                assert.equal(occupant?.obstacle, true, `${direction} wall at ${row},${col}`);
                assert.notEqual(occupant, spawn);
            } else if (cell) {
                assert.equal(occupant?.value, cell, `${direction} at ${row},${col}`);
                assert.equal(occupant.obstacle, undefined);
                assert.notEqual(occupant, spawn, `${direction} at ${row},${col} is not the spawn`);
            } else if (occupant) {
                assert.equal(occupant, spawn, `${direction} leaves only the spawn at ${row},${col}`);
            }
        }
    }
    return result;
}

test("tiles pack against the obstacle and do not merge across it", () => {
    const empty = [0, 0, 0, 0];
    assertPacked([["wall", 0, 2, 4], empty, empty, empty], "left", [["wall", 2, 4, 0], empty, empty, empty], 0);
    assertPacked([[2, 2, "wall", 4], empty, empty, empty], "left", [[4, 0, "wall", 4], empty, empty, empty], 4);
    assertPacked([[2, "wall", 2, 0], empty, empty, empty], "left", [[2, "wall", 2, 0], empty, empty, empty], 0);
    assertPacked([[2, 0, 4, "wall"], empty, empty, empty], "right", [[0, 2, 4, "wall"], empty, empty, empty], 0);
    assertPacked(
        [["wall", 0, 0, 0], [0, 0, 0, 0], [2, 0, 0, 0], [4, 0, 0, 0]],
        "up",
        [["wall", 0, 0, 0], [2, 0, 0, 0], [4, 0, 0, 0], empty],
        0,
    );
});

test("a spawn never lands on the obstacle cell", () => {
    const dealt = createInitialTiles(() => 0);
    const dealtWall = dealt.find((tile) => tile.obstacle);
    assert.ok(
        dealt.every((tile) => tile.obstacle || tile.row !== dealtWall.row || tile.col !== dealtWall.col),
        "the opening 2s skip the obstacle cell",
    );

    const empty = [0, 0, 0, 0];
    // () => 0 picks the first empty cell. That would be the wall cell if the wall did not already fill it.
    const result = applyMove(wallBoard([["wall", 0, 2, 0], empty, empty, empty]), "left", () => 0);
    const spawn = result.resolvedTiles.find((tile) => tile.isNew);
    const wall = result.resolvedTiles.find((tile) => tile.obstacle);
    assert.deepEqual([wall.row, wall.col], [0, 0]);
    assert.deepEqual([spawn.row, spawn.col], [0, 2]);
});

test("fifteen stuck numbers plus the obstacle is a loss", () => {
    const tiles = alternatingBoardWithObstacle();
    assert.equal(tiles.length, GRID_COUNT);
    assert.equal(hasMoves(tiles), false);
});

test("equal numbered neighbors still count when the obstacle fills the board", () => {
    const tiles = alternatingBoardWithObstacle();
    const match = tiles.find((tile) => tile.row === 0 && tile.col === 2);
    match.value = tiles.find((tile) => tile.row === 0 && tile.col === 1).value;
    assert.equal(hasMoves(tiles), true);
});

test("a new deal can place the obstacle on a different cell", () => {
    const first = createInitialTiles(() => 0);
    let calls = 0;
    const second = createInitialTiles(() => (calls++ === 0 ? 0.99 : 0));
    const wallOf = (tiles) => tiles.find((tile) => tile.obstacle);
    assert.deepEqual([wallOf(first).row, wallOf(first).col], [0, 0]);
    assert.deepEqual([wallOf(second).row, wallOf(second).col], [GRID_SIZE - 1, GRID_SIZE - 1]);
});

test("tilesToBoard writes -1 for the obstacle", () => {
    assert.deepEqual(tilesToBoard(wallBoard([
        [2, 0, 0, 4],
        ["wall", 0, 0, 0],
        [0, 0, 0, 0],
        [0, 8, 0, 0],
    ])), [
        [2, 0, 0, 4],
        [-1, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 8, 0, 0],
    ]);
});

test("after a move the obstacle stays on its cell", () => {
    const empty = [0, 0, 0, 0];
    const start = wallBoard([["wall", 0, 0, 2], empty, empty, empty]);
    const result = applyMove(start, "left", () => 0);
    assert.equal(result.moved, true);
    for (const boardTiles of [result.visualTiles, result.resolvedTiles]) {
        const walls = boardTiles.filter((tile) => tile.obstacle);
        assert.equal(walls.length, 1);
        assert.equal(walls[0].obstacle, true);
        assert.deepEqual([walls[0].row, walls[0].col], [0, 0]);
        assert.deepEqual([walls[0].fromRow, walls[0].fromCol], [0, 0]);
        assert.equal(walls[0].value, undefined);
    }

    // The next move reads the resolved tile. Without the flag, the wall slides into the gap.
    const again = applyMove(result.resolvedTiles, "right", () => 0);
    const wall = again.resolvedTiles.filter((tile) => tile.row === 0 && tile.col === 0);
    assert.equal(wall.length, 1);
    assert.equal(wall[0].obstacle, true);
});

test("hasWon ignores the obstacle", () => {
    const empty = [0, 0, 0, 0];
    assert.equal(hasWon(wallBoard([["wall", 2, 0, 0], empty, empty, empty])), false);
    assert.equal(hasWon(wallBoard([["wall", WIN_TILE, 0, 0], empty, empty, empty])), true);
});

test("hasWon checks tiles below, at, and above WIN_TILE", () => {
    const empty = [0, 0, 0, 0];
    assert.equal(hasWon(board([[WIN_TILE / 2, 0, 0, 0], empty, empty, empty])), false);
    assert.equal(hasWon(board([[WIN_TILE, 0, 0, 0], empty, empty, empty])), true);
    assert.equal(hasWon(board([[WIN_TILE * 2, 0, 0, 0], empty, empty, empty])), true);
});
