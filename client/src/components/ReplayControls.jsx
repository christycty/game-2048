import "./ReplayControls.css";

function ReplayControls({
    ready,
    paused,
    atStart,
    atEnd,
    speed,
    index,
    totalSteps,
    onTogglePause,
    onStepBack,
    onStepForward,
    onCycleSpeed,
}) {
    if (!ready) return null;

    const moveLabel =
        totalSteps <= 1 ? "Opening" : `Move ${Math.max(0, index)} / ${totalSteps - 1}`;

    return (
        <div className="replay-controls" role="group" aria-label="Replay controls">
            <div className="replay-controls-row">
                <button
                    type="button"
                    className="action-button replay-control-button"
                    onClick={onStepBack}
                    disabled={atStart}
                    aria-label="Previous move"
                >
                    ‹
                </button>
                <button
                    type="button"
                    className="action-button replay-control-button replay-control-play"
                    onClick={onTogglePause}
                    aria-pressed={!paused}
                >
                    {paused ? (atEnd ? "Replay" : "Play") : "Pause"}
                </button>
                <button
                    type="button"
                    className="action-button replay-control-button"
                    onClick={onStepForward}
                    disabled={atEnd}
                    aria-label="Next move"
                >
                    ›
                </button>
            </div>
            <div className="replay-controls-meta">
                <button
                    type="button"
                    className="action-button replay-control-speed"
                    onClick={onCycleSpeed}
                    aria-label={`Playback speed ${speed}×. Click to change.`}
                >
                    {speed}×
                </button>
                <span className="replay-controls-progress" aria-live="polite">
                    {moveLabel}
                </span>
            </div>
        </div>
    );
}

export default ReplayControls;
