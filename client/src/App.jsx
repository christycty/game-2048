import { useEffect, useRef, useState } from "react";
import Board from "./components/Board";
import ScoreCard from "./components/ScoreCard";
import ActionPanel from "./components/ActionPanel";
import ReplayBanner from "./components/ReplayBanner";
import ReplayControls from "./components/ReplayControls";
import { createInitialTiles, hasMoves } from "./game/game";
import { createPrng, newSeed } from "./game/prng";
import { hydrateRun } from "./game/replay";
import { useAutoPlayController } from "./hooks/useAutoPlayController";
import { useKeyboardMoves } from "./hooks/useKeyboardMoves";
import { useMoveController } from "./hooks/useMoveController";
import { useReplayPlayer } from "./hooks/useReplayPlayer";
import { useSuggestSession } from "./hooks/useSuggestSession";
import {
    copyText,
    createReplay,
    fetchReplay,
    replayResumeUrl,
    replayWatchUrl,
} from "./replay/api";
import { HINT_SUGGEST_FAILED } from "./suggest/suggestHints";
import "./App.css";

function dealNewGame() {
    const seed = newSeed();
    const random = createPrng(seed);
    return { seed, random, tiles: createInitialTiles(random) };
}

function parseReplayQuery() {
    const params = new URLSearchParams(window.location.search);
    const resume = params.get("resume");
    if (resume) return { kind: "resume", id: resume };
    const replay = params.get("replay");
    if (replay) return { kind: "watch", id: replay };
    return null;
}

function stripReplayQuery() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("resume") && !url.searchParams.has("replay")) return;
    url.searchParams.delete("resume");
    url.searchParams.delete("replay");
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, "", next);
}

function App() {
    const boot = useRef(null);
    if (boot.current === null) {
        boot.current = dealNewGame();
    }

    const [gameId, setGameId] = useState(0);
    const [currentScore, setCurrentScore] = useState(0);
    const [bestScore, setBestScore] = useState(0);
    const [tiles, setTiles] = useState(() => boot.current.tiles);
    const [lost, setLost] = useState(false);
    const [won, setWon] = useState(false);
    // Tracks a slide or an in-flight suggestion so the AI control can look inactive.
    const [busy, setBusy] = useState(false);
    const [aiMode, setAiMode] = useState("llm");
    const [pendingMove, setPendingMove] = useState(null);
    const [hint, setHint] = useState(null);
    const [moveCount, setMoveCount] = useState(0);
    const [replayMessage, setReplayMessage] = useState(null);
    const [replayBusy, setReplayBusy] = useState(false);
    // play | loading | watch — lock input immediately when a deep link is present.
    const [sessionMode, setSessionMode] = useState(() => (parseReplayQuery() ? "loading" : "play"));
    const [watchRun, setWatchRun] = useState(null);

    // Shared refs: keyboard + async suggest/move/auto read these; hooks assign the cross-call slots.
    const tilesRef = useRef(tiles);
    const scoreRef = useRef(0);
    const lostRef = useRef(false);
    const wonRef = useRef(false);
    const animatingRef = useRef(false);
    const autoPlayingRef = useRef(false);
    const autoApplyingRef = useRef(false);
    const aiModeRef = useRef(aiMode);
    const stopAutoPlayRef = useRef(() => {});
    const handleMoveRef = useRef(() => false);
    const handleSuggestRef = useRef(async () => {});
    const seedRef = useRef(boot.current.seed);
    const randomRef = useRef(boot.current.random);
    const movesRef = useRef([]);
    const sessionModeRef = useRef(sessionMode);
    sessionModeRef.current = sessionMode;
    // Bumped by New Game so a late deep-link fetch cannot overwrite a fresh deal.
    const loadGenRef = useRef(0);

    function clearSuggestion() {
        setPendingMove(null);
        setHint(null);
    }

    const {
        suggesting,
        suggestingRef,
        abortInFlightSuggest,
        resetCapacityRetries,
        resetSuggestSession,
        handleSuggest,
    } = useSuggestSession({
        animatingRef,
        lostRef,
        wonRef,
        tilesRef,
        autoPlayingRef,
        autoApplyingRef,
        aiModeRef,
        setBusy,
        setPendingMove,
        setHint,
        clearSuggestion,
        stopAutoPlayRef,
        handleMoveRef,
    });

    const { handleMove, clearGapTimer, resetMoves } = useMoveController({
        tilesRef,
        scoreRef,
        lostRef,
        wonRef,
        animatingRef,
        suggestingRef,
        autoPlayingRef,
        autoApplyingRef,
        setTiles,
        setCurrentScore,
        setBestScore,
        setLost,
        setWon,
        setBusy,
        setPendingMove,
        clearSuggestion,
        abortInFlightSuggest,
        stopAutoPlayRef,
        handleSuggestRef,
        randomRef,
        onSuccessfulMove(direction) {
            movesRef.current = [...movesRef.current, direction];
            setMoveCount(movesRef.current.length);
        },
    });

    const { autoPlaying, stopAutoPlay, resetAutoPlay, handleAutoPlayToggle } =
        useAutoPlayController({
            animatingRef,
            suggestingRef,
            autoPlayingRef,
            autoApplyingRef,
            lostRef,
            wonRef,
            tilesRef,
            pendingMove,
            setBusy,
            setPendingMove,
            setHint,
            abortInFlightSuggest,
            resetCapacityRetries,
            clearGapTimer,
            handleMove,
            handleSuggest,
        });

    useEffect(() => {
        stopAutoPlayRef.current = stopAutoPlay;
        handleMoveRef.current = (direction) => {
            if (sessionModeRef.current !== "play") return false;
            return handleMove(direction);
        };
        handleSuggestRef.current = handleSuggest;
    });

    function playerMove(direction) {
        if (sessionModeRef.current !== "play") return false;
        return handleMove(direction);
    }

    function applyHydrated(seed, moves, hydrated) {
        seedRef.current = seed;
        randomRef.current = hydrated.random;
        movesRef.current = [...moves];
        setMoveCount(moves.length);
        tilesRef.current = hydrated.tiles;
        scoreRef.current = hydrated.score;
        lostRef.current = hydrated.lost;
        wonRef.current = hydrated.won;
        setTiles(hydrated.tiles);
        setCurrentScore(hydrated.score);
        setLost(hydrated.lost);
        setWon(hydrated.won);
        // Do not lift BEST from a shared/resume payload — only live play updates best.
        setGameId((id) => id + 1);
        setBusy(false);
        clearSuggestion();
    }

    function abortDeepLinkLoad() {
        loadGenRef.current += 1;
        setWatchRun(null);
        setSessionMode("play");
        stripReplayQuery();
    }

    function startGame() {
        abortDeepLinkLoad();
        const next = dealNewGame();
        seedRef.current = next.seed;
        randomRef.current = next.random;
        movesRef.current = [];
        setMoveCount(0);
        setReplayMessage(null);
        setGameId((id) => id + 1);
        resetSuggestSession();
        resetAutoPlay();
        resetMoves(next.tiles);
        setBusy(false);
        clearSuggestion();
    }

    useEffect(() => {
        const query = parseReplayQuery();
        if (!query) return undefined;

        const gen = loadGenRef.current;
        setSessionMode("loading");
        setReplayMessage(null);

        void (async () => {
            try {
                const payload = await fetchReplay(query.id);
                if (gen !== loadGenRef.current) return;
                if (query.kind === "resume") {
                    const hydrated = hydrateRun(payload.seed, payload.moves);
                    if (gen !== loadGenRef.current) return;
                    resetSuggestSession();
                    resetAutoPlay();
                    applyHydrated(payload.seed, payload.moves, hydrated);
                    stripReplayQuery();
                    setSessionMode("play");
                    return;
                }
                // Watch even if status is in_progress — recorded moves only.
                if (gen !== loadGenRef.current) return;
                setWatchRun({ seed: payload.seed, moves: payload.moves });
                setSessionMode("watch");
                resetSuggestSession();
                resetAutoPlay();
                clearSuggestion();
                setBusy(false);
            } catch {
                if (gen !== loadGenRef.current) return;
                setReplayMessage("Replay not found.");
                stripReplayQuery();
                setWatchRun(null);
                setSessionMode("play");
            }
        })();

        return () => {
            // Unmount or Strict Mode remount: invalidate this generation.
            loadGenRef.current += 1;
        };
    }, []);

    const replayPlayer = useReplayPlayer({
        active: sessionMode === "watch" && Boolean(watchRun),
        seed: watchRun?.seed ?? null,
        moves: watchRun?.moves ?? null,
        onStep(step) {
            tilesRef.current = step.tiles;
            scoreRef.current = step.score;
            lostRef.current = step.lost;
            wonRef.current = step.won;
            setTiles(step.tiles);
            setCurrentScore(step.score);
            setLost(step.lost);
            setWon(step.won);
        },
        onError() {
            setReplayMessage("Could not play replay.");
            setWatchRun(null);
            setSessionMode("play");
            stripReplayQuery();
        },
    });

    async function handleSave() {
        if (sessionMode !== "play" || replayBusy || won || lost || movesRef.current.length < 1) {
            return;
        }
        setReplayBusy(true);
        setReplayMessage(null);
        try {
            const { id } = await createReplay({
                seed: seedRef.current,
                moves: movesRef.current,
                status: "in_progress",
                score: scoreRef.current,
            });
            const url = replayResumeUrl(id);
            try {
                await copyText(url);
                setReplayMessage(`Resume link copied — ${url}`);
            } catch {
                // Clipboard may be denied (automation / permissions); still surface the URL.
                setReplayMessage(`Saved — ${url}`);
            }
        } catch {
            setReplayMessage("Could not save. Try again.");
        } finally {
            setReplayBusy(false);
        }
    }

    async function handleShare() {
        if (sessionMode !== "play" || replayBusy || (!won && !lost) || movesRef.current.length < 1) {
            return;
        }
        setReplayBusy(true);
        setReplayMessage(null);
        try {
            const { id } = await createReplay({
                seed: seedRef.current,
                moves: movesRef.current,
                status: won ? "won" : "lost",
                score: scoreRef.current,
            });
            const url = replayWatchUrl(id);
            try {
                await copyText(url);
                setReplayMessage(`Share link copied — ${url}`);
            } catch {
                setReplayMessage(`Shared — ${url}`);
            }
        } catch {
            setReplayMessage("Could not share. Try again.");
        } finally {
            setReplayBusy(false);
        }
    }

    function handleApplySuggestion() {
        if (sessionMode !== "play") return;
        if (!pendingMove || animatingRef.current || lostRef.current || wonRef.current) return;
        const moved = handleMove(pendingMove);
        if (!moved) {
            setPendingMove(null);
            setHint(HINT_SUGGEST_FAILED);
        }
    }

    function handleModeChange(mode) {
        if (sessionMode !== "play") return;
        if (mode === aiModeRef.current) return;
        if (autoPlayingRef.current) return;
        aiModeRef.current = mode;
        setAiMode(mode);
        // Previous mode's in-flight fetch or pending Play must not land.
        if (abortInFlightSuggest() && !animatingRef.current) {
            setBusy(false);
        }
        clearSuggestion();
    }

    useKeyboardMoves({ onMove: playerMove });

    const inputLocked = sessionMode !== "play";
    const canSuggest =
        !inputLocked && !lost && !won && !busy && !autoPlaying && hasMoves(tiles);
    const canApplySuggestion =
        !inputLocked && Boolean(pendingMove) && !lost && !won && !busy;
    const canToggleAutoPlay =
        !inputLocked &&
        (autoPlaying || (!lost && !won && !busy && (Boolean(pendingMove) || hasMoves(tiles))));
    const canSave =
        sessionMode === "play" &&
        !lost &&
        !won &&
        !autoPlaying &&
        !busy &&
        moveCount >= 1 &&
        !replayBusy;
    const canShare =
        sessionMode === "play" && (won || lost) && moveCount >= 1 && !replayBusy;

    return (
        <div className="app">
            <ScoreCard score={currentScore} bestScore={bestScore}></ScoreCard>
            <ReplayBanner mode={sessionMode} />
            <Board
                key={gameId}
                tiles={tiles}
                lost={lost}
                won={won}
                onSwipe={inputLocked ? () => {} : playerMove}
            ></Board>
            {sessionMode === "watch" && (
                <ReplayControls
                    ready={replayPlayer.ready}
                    paused={replayPlayer.paused}
                    atStart={replayPlayer.atStart}
                    atEnd={replayPlayer.atEnd}
                    speed={replayPlayer.speed}
                    index={replayPlayer.index}
                    totalSteps={replayPlayer.totalSteps}
                    onTogglePause={replayPlayer.togglePause}
                    onStepBack={replayPlayer.stepBack}
                    onStepForward={replayPlayer.stepForward}
                    onCycleSpeed={replayPlayer.cycleSpeed}
                />
            )}
            <ActionPanel
                onNewGame={startGame}
                onSuggest={handleSuggest}
                canSuggest={canSuggest}
                suggesting={suggesting}
                autoPlaying={autoPlaying}
                onAutoPlayToggle={inputLocked ? () => {} : handleAutoPlayToggle}
                canToggleAutoPlay={canToggleAutoPlay}
                mode={aiMode}
                onModeChange={handleModeChange}
                pendingMove={inputLocked ? null : pendingMove}
                onApplySuggestion={handleApplySuggestion}
                canApplySuggestion={canApplySuggestion}
                hint={hint}
                canSave={canSave}
                onSave={handleSave}
                canShare={canShare}
                onShare={handleShare}
                replayBusy={replayBusy}
                replayMessage={replayMessage}
            ></ActionPanel>
        </div>
    );
}

export default App;
