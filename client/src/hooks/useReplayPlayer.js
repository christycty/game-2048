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
    onError,
    gapMs = SETTLE_MS,
}) {
    const onStepRef = useRef(onStep);
    const onDoneRef = useRef(onDone);
    const onErrorRef = useRef(onError);

    useEffect(() => {
        onStepRef.current = onStep;
        onDoneRef.current = onDone;
        onErrorRef.current = onError;
    });

    useEffect(() => {
        if (!active || seed == null || !Array.isArray(moves)) return undefined;

        let cancelled = false;
        const timers = [];
        let steps;
        try {
            // Server does not re-sim; corrupt logs must soft-fail like resume hydrate.
            steps = [...iterateRun(seed, moves)];
        } catch (error) {
            onErrorRef.current?.(error);
            return undefined;
        }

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
