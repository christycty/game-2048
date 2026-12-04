import "./ReplayBanner.css";

function ReplayBanner({ mode }) {
    if (mode !== "watch" && mode !== "loading") return null;
    const label = mode === "loading" ? "Loading replay…" : "Watching replay";
    return (
        <p className="replay-banner" role="status">
            {label}
        </p>
    );
}

export default ReplayBanner;
