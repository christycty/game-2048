import { useCallback, useEffect, useRef, useState } from "react";
import { SETTLE_MS } from "../game/game";
import { iterateRun } from "../game/replay";

export const REPLAY_SPEEDS = [0.5, 1, 2];

/**
 * Watch-mode step player with pause, seek, and speed.
 * Precomputes boards once; timer advances while playing.
 */
export function useReplayPlayer({ active, seed, moves, onStep, onError }) {
    const [steps, setSteps] = useState(null);
    const [index, setIndex] = useState(0);
    const [paused, setPaused] = useState(false);
    const [speed, setSpeed] = useState(1);
    const onStepRef = useRef(onStep);
    const onErrorRef = useRef(onError);
    const indexRef = useRef(0);

    useEffect(() => {
        onStepRef.current = onStep;
        onErrorRef.current = onError;
    });

    useEffect(() => {
        indexRef.current = index;
    }, [index]);

    useEffect(() => {
        if (!active || seed == null || !Array.isArray(moves)) {
            setSteps(null);
            setIndex(0);
            setPaused(false);
            setSpeed(1);
            return undefined;
        }

        try {
            // Server does not re-sim; corrupt logs must soft-fail like resume hydrate.
            const built = [...iterateRun(seed, moves)];
            setSteps(built);
            setIndex(0);
            setPaused(false);
            setSpeed(1);
            onStepRef.current?.(built[0]);
        } catch (error) {
            setSteps(null);
            onErrorRef.current?.(error);
        }
        return undefined;
    }, [active, seed, moves]);

    useEffect(() => {
        if (!active || !steps || paused) return undefined;
        if (index >= steps.length - 1) return undefined;

        const gapMs = Math.max(40, Math.round(SETTLE_MS / speed));
        const id = window.setTimeout(() => {
            setIndex((i) => {
                const next = Math.min(i + 1, steps.length - 1);
                onStepRef.current?.(steps[next]);
                return next;
            });
        }, gapMs);
        return () => window.clearTimeout(id);
    }, [active, steps, paused, speed, index]);

    const togglePause = useCallback(() => {
        if (!steps) return;
        // At the final frame, Play/Replay restarts from the opening board.
        if (indexRef.current >= steps.length - 1) {
            setIndex(0);
            onStepRef.current?.(steps[0]);
            setPaused(false);
            return;
        }
        setPaused((p) => !p);
    }, [steps]);

    const stepBack = useCallback(() => {
        if (!steps) return;
        setPaused(true);
        setIndex((i) => {
            const next = Math.max(0, i - 1);
            if (next !== i) onStepRef.current?.(steps[next]);
            return next;
        });
    }, [steps]);

    const stepForward = useCallback(() => {
        if (!steps) return;
        setPaused(true);
        setIndex((i) => {
            const next = Math.min(steps.length - 1, i + 1);
            if (next !== i) onStepRef.current?.(steps[next]);
            return next;
        });
    }, [steps]);

    const cycleSpeed = useCallback(() => {
        setSpeed((current) => {
            const at = REPLAY_SPEEDS.indexOf(current);
            return REPLAY_SPEEDS[(at + 1) % REPLAY_SPEEDS.length];
        });
    }, []);

    const atStart = !steps || index <= 0;
    const atEnd = !steps || index >= steps.length - 1;
    const ready = Boolean(active && steps);

    return {
        ready,
        index,
        totalSteps: steps?.length ?? 0,
        paused: paused || atEnd,
        speed,
        atStart,
        atEnd,
        togglePause,
        stepBack,
        stepForward,
        cycleSpeed,
    };
}
