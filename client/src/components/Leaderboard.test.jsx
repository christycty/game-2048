import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import Leaderboard from "./Leaderboard.jsx";

afterEach(cleanup);

test("renders nothing when there are no entries", () => {
    const { container } = render(<Leaderboard entries={[]} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole("button", { name: "Top scores" })).toBeNull();
});

test("shows rank, name, and score in the given array order", () => {
    // Deliberately not score-sorted: this component is presentational.
    // Sorting belongs to recordFinish/topN (covered in leaderboard.test.js).
    const entries = [
        { score: 40, name: "Low", at: "2025-01-01T12:00:00.000Z" },
        { score: 500, name: "Top", at: "2025-01-01T10:00:00.000Z" },
        { score: 120, name: "Mid", at: "2025-01-01T11:00:00.000Z" },
    ];
    render(<Leaderboard entries={entries} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("1");
    expect(rows[0].textContent).toContain("Low");
    expect(rows[0].textContent).toContain("40");
    expect(rows[1].textContent).toContain("2");
    expect(rows[1].textContent).toContain("Top");
    expect(rows[1].textContent).toContain("500");
    expect(rows[2].textContent).toContain("3");
    expect(rows[2].textContent).toContain("Mid");
    expect(rows[2].textContent).toContain("120");
});

test("toggle sets aria-expanded and keeps the controlled panel mounted", () => {
    const entries = [{ score: 88, name: "Player", at: "2025-01-01T10:00:00.000Z" }];
    render(<Leaderboard entries={entries} />);
    const toggle = screen.getByRole("button", { name: "Top scores" });
    const panel = document.getElementById("leaderboard-panel");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("aria-controls")).toBe("leaderboard-panel");
    expect(panel).toBeTruthy();
    expect(panel.hidden).toBe(false);
    expect(screen.getByRole("list")).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById("leaderboard-panel")).toBe(panel);
    expect(panel.hidden).toBe(true);
    expect(screen.queryByRole("list")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    expect(screen.getByRole("list")).toBeTruthy();
});
