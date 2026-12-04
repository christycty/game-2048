import { useState } from "react";
import "./Leaderboard.css";

function Leaderboard({ entries }) {
    const [expanded, setExpanded] = useState(true);

    if (entries.length === 0) {
        return null;
    }

    return (
        <section className="leaderboard" aria-label="Top scores">
            <button
                type="button"
                className="leaderboard-toggle"
                aria-expanded={expanded}
                aria-controls="leaderboard-panel"
                onClick={() => setExpanded((open) => !open)}
            >
                <span className="leaderboard-toggle-label">Top scores</span>
                <span className="leaderboard-chevron" aria-hidden="true">
                    {expanded ? "▾" : "▸"}
                </span>
            </button>
            <ol className="leaderboard-list" id="leaderboard-panel" hidden={!expanded}>
                {entries.map((row, index) => (
                    <li key={`${row.at}-${row.score}-${index}`} className="leaderboard-row">
                        <span className="leaderboard-rank">{index + 1}</span>
                        <span className="leaderboard-name">{row.name}</span>
                        <span className="leaderboard-score">{row.score}</span>
                    </li>
                ))}
            </ol>
        </section>
    );
}

export default Leaderboard;
