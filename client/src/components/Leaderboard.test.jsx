import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import Leaderboard from "./Leaderboard.jsx";

afterEach(cleanup);

test("renders nothing when there are no entries", () => {
    const { container } = render(<Leaderboard entries={[]} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole("button", { name: /Session scores/i })).toBeNull();
});

test("shows rank and score in score order", () => {
    const entries = [
        { score: 500, name: "Player", at: "2025-01-01T10:00:00.000Z" },
        { score: 120, name: "Player", at: "2025-01-01T11:00:00.000Z" },
        { score: 40, name: "Player", at: "2025-01-01T12:00:00.000Z" },
    ];
    render(<Leaderboard entries={entries} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("1");
    expect(rows[0].textContent).toContain("500");
    expect(rows[1].textContent).toContain("2");
    expect(rows[1].textContent).toContain("120");
    expect(rows[2].textContent).toContain("3");
    expect(rows[2].textContent).toContain("40");
});

test("toggle sets aria-expanded and hides or shows the list", () => {
    const entries = [{ score: 88, name: "Player", at: "2025-01-01T10:00:00.000Z" }];
    render(<Leaderboard entries={entries} />);
    const toggle = screen.getByRole("button", { name: /Session scores/i });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("list")).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("list")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("list")).toBeTruthy();
});
