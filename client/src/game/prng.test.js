import assert from "node:assert/strict";
import test from "node:test";
import { createPrng, newSeed } from "./prng.js";

test("createPrng is deterministic for the same seed", () => {
    const a = createPrng(42);
    const b = createPrng(42);
    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());
    assert.deepEqual(seqA, seqB);
});

test("createPrng yields values in [0, 1)", () => {
    const random = createPrng(1);
    for (let i = 0; i < 1000; i++) {
        const x = random();
        assert.ok(x >= 0 && x < 1, `out of range: ${x}`);
    }
});

test("different seeds diverge", () => {
    const a = createPrng(1);
    const b = createPrng(2);
    const seqA = Array.from({ length: 8 }, () => a());
    const seqB = Array.from({ length: 8 }, () => b());
    assert.notDeepEqual(seqA, seqB);
});

test("seed is coerced to uint32", () => {
    const a = createPrng(-1);
    const b = createPrng(0xffffffff);
    assert.equal(a(), b());
});

test("newSeed returns a uint32", () => {
    const seed = newSeed();
    assert.equal(seed, seed >>> 0);
    assert.ok(seed >= 0 && seed <= 0xffffffff);
});
