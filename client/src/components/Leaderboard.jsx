import { useState } from "react";
import "./Leaderboard.css";

const EMPTY_COPY = "No finished games yet. Win or lose to record a score.";

function Leaderboard({ entries }) {
    const [expanded, setExpanded] = useState(true);

    return (
        <section className="leaderboard" aria-label="Session leaderboard">
            <button
                type="button"
                className="leaderboard-toggle"
                aria-expanded={expanded}
                aria-controls="leaderboard-panel"
                onClick={() => setExpanded((open) => !open)}
            >
                Leaderboard
            </button>
            {expanded && (
                <div className="leaderboard-panel" id="leaderboard-panel">
                    {entries.length === 0 ? (
                        <p className="leaderboard-empty">{EMPTY_COPY}</p>
                    ) : (
                        <ol className="leaderboard-list">
                            {entries.map((row, index) => (
                                <li key={`${row.at}-${row.score}-${index}`} className="leaderboard-row">
                                    <span className="leaderboard-rank">{index + 1}</span>
                                    <span className="leaderboard-name">{row.name}</span>
                                    <span className="leaderboard-score">{row.score}</span>
                                </li>
                            ))}
                        </ol>
                    )}
                </div>
            )}
        </section>
    );
}

export default Leaderboard;
export { EMPTY_COPY };