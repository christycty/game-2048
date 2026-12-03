import { useEffect, useRef } from "react";
import { SETTLE_MS } from "../game/game";
import { iterateRun } from "../game/replay";

/**
 * Step through a recorded run for watch mode. Calls onStep for opening + each move;
 * onDone when finished or aborted.
 */
export function useReplayPlayer({
    active,
    seed,
    moves,
    onStep,
    onDone,
    gapMs = SETTLE_MS,
}) {
    const onStepRef = useRef(onStep);
    const onDoneRef = useRef(onDone);

    useEffect(() => {
        onStepRef.current = onStep;
        onDoneRef.current = onDone;
    });

    useEffect(() => {
        if (!active || seed == null || !Array.isArray(moves)) return undefined;

        let cancelled = false;
        const timers = [];
        const steps = [...iterateRun(seed, moves)];

        function schedule(index) {
            if (cancelled) return;
            if (index >= steps.length) {
                onDoneRef.current?.();
                return;
            }
            onStepRef.current?.(steps[index]);
            if (index + 1 >= steps.length) {
                onDoneRef.current?.();
                return;
            }
            const id = window.setTimeout(() => schedule(index + 1), gapMs);
            timers.push(id);
        }

        schedule(0);
        return () => {
            cancelled = true;
            for (const id of timers) window.clearTimeout(id);
        };
    }, [active, seed, moves, gapMs]);
}
