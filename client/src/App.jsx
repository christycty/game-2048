import { useEffect, useRef, useState } from "react";
import Board from "./components/Board";
import ScoreCard from "./components/ScoreCard";
import ActionPanel from "./components/ActionPanel";
import Leaderboard from "./components/Leaderboard";
import { createInitialTiles, hasMoves } from "./game/game";
import { recordFinish } from "./game/leaderboard";
import { loadPersistedSession, savePersistedSession } from "./game/leaderboardStorage";
import { useAutoPlayController } from "./hooks/useAutoPlayController";
import { useKeyboardMoves } from "./hooks/useKeyboardMoves";
import { useMoveController } from "./hooks/useMoveController";
import { useSuggestSession } from "./hooks/useSuggestSession";
import { HINT_SUGGEST_FAILED } from "./suggest/suggestHints";
import "./App.css";

function App() {
    const [gameId, setGameId] = useState(0);
    const [currentScore, setCurrentScore] = useState(0);
    const [persisted] = useState(() => loadPersistedSession());
    const [bestScore, setBestScore] = useState(persisted.bestScore);
    const [tiles, setTiles] = useState(createInitialTiles);
    const [lost, setLost] = useState(false);
    const [won, setWon] = useState(false);
    // Tracks a slide or an in-flight suggestion so the AI control can look inactive.
    const [busy, setBusy] = useState(false);
    const [aiMode, setAiMode] = useState("llm");
    const [pendingMove, setPendingMove] = useState(null);
    const [hint, setHint] = useState(null);
    const [leaderboardEntries, setLeaderboardEntries] = useState(persisted.entries);
    const [playerName, setPlayerName] = useState(persisted.playerName);

    // Shared refs: keyboard + async suggest/move/auto read these; hooks assign the cross-call slots.
    const tilesRef = useRef(tiles);
    const scoreRef = useRef(0);
    const lostRef = useRef(false);
    const wonRef = useRef(false);
    const animatingRef = useRef(false);
    const autoPlayingRef = useRef(false);
    const autoApplyingRef = useRef(false);
    const aiModeRef = useRef(aiMode);
    const playerNameRef = useRef(playerName);
    const stopAutoPlayRef = useRef(() => {});
    const handleMoveRef = useRef(() => false);
    const handleSuggestRef = useRef(async () => {});

    useEffect(() => {
        playerNameRef.current = playerName;
    }, [playerName]);

    useEffect(() => {
        savePersistedSession({
            entries: leaderboardEntries,
            bestScore,
            playerName,
        });
    }, [leaderboardEntries, bestScore, playerName]);

    // Trim so controlled state matches what storage persists; keep blank as "" (not "Player").
    function handlePlayerNameChange(value) {
        setPlayerName(typeof value === "string" ? value.trim() : "");
    }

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

    function handleGameFinish({ score }) {
        setLeaderboardEntries((entries) =>
            recordFinish(entries, {
                score,
                name: playerNameRef.current,
                at: new Date().toISOString(),
            }),
        );
    }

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
        onGameFinish: handleGameFinish,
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
        handleMoveRef.current = handleMove;
        handleSuggestRef.current = handleSuggest;
    });

    function startGame() {
        setGameId((id) => id + 1);
        resetSuggestSession();
        resetAutoPlay();
        resetMoves(createInitialTiles());
        setBusy(false);
        clearSuggestion();
    }

    function handleApplySuggestion() {
        if (!pendingMove || animatingRef.current || lostRef.current || wonRef.current) return;
        const moved = handleMove(pendingMove);
        if (!moved) {
            setPendingMove(null);
            setHint(HINT_SUGGEST_FAILED);
        }
    }

    function handleModeChange(mode) {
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

    useKeyboardMoves({ onMove: handleMove });

    const canSuggest = !lost && !won && !busy && !autoPlaying && hasMoves(tiles);
    const canApplySuggestion = Boolean(pendingMove) && !lost && !won && !busy;
    const canToggleAutoPlay =
        autoPlaying || (!lost && !won && !busy && (Boolean(pendingMove) || hasMoves(tiles)));

    return (
        <div className="app">
            <ScoreCard
                score={currentScore}
                bestScore={bestScore}
                playerName={playerName}
                onPlayerNameChange={handlePlayerNameChange}
            ></ScoreCard>
            <Board key={gameId} tiles={tiles} lost={lost} won={won} onSwipe={handleMove}></Board>
            <ActionPanel
                onNewGame={startGame}
                onSuggest={handleSuggest}
                canSuggest={canSuggest}
                suggesting={suggesting}
                autoPlaying={autoPlaying}
                onAutoPlayToggle={handleAutoPlayToggle}
                canToggleAutoPlay={canToggleAutoPlay}
                mode={aiMode}
                onModeChange={handleModeChange}
                pendingMove={pendingMove}
                onApplySuggestion={handleApplySuggestion}
                canApplySuggestion={canApplySuggestion}
                hint={hint}
            ></ActionPanel>
            <Leaderboard entries={leaderboardEntries}></Leaderboard>
        </div>
    );
}

export default App;
