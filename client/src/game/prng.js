// Mulberry32: deterministic [0, 1) floats from a uint32 seed (same seed ⇒ same sequence).
export function createPrng(seed) {
    let t = seed >>> 0;
    return function random() {
        t = (t + 0x6d2b79f5) >>> 0;
        let r = Math.imul(t ^ (t >>> 15), 1 | t);
        r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
        return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
}

// Fresh uint32 for a new game. Prefer CSPRNG when available.
export function newSeed() {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        return buf[0] >>> 0;
    }
    return (Math.floor(Math.random() * 0x1_0000_0000) >>> 0);
}
