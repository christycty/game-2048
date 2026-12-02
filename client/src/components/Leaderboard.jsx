import { useState } from "react";
import "./Leaderboard.css";

function Leaderboard({ entries }) {
    const [expanded, setExpanded] = useState(true);

    if (entries.length === 0) {
        return null;
    }

    return (
        <section className="leaderboard" aria-label="Session leaderboard">
            <button
                type="button"
                className="leaderboard-toggle"
                aria-expanded={expanded}
                aria-controls="leaderboard-panel"
                onClick={() => setExpanded((open) => !open)}
            >
                <span className="leaderboard-toggle-label">Session scores</span>
                <span className="leaderboard-chevron" aria-hidden="true">
                    {expanded ? "▾" : "▸"}
                </span>
            </button>
            {expanded && (
                <ol className="leaderboard-list" id="leaderboard-panel">
                    {entries.map((row, index) => (
                        <li key={`${row.at}-${row.score}-${index}`} className="leaderboard-row">
                            <span className="leaderboard-rank">{index + 1}</span>
                            <span className="leaderboard-score">{row.score}</span>
                        </li>
                    ))}
                </ol>
            )}
        </section>
    );
}

export default Leaderboard;
