# Overview

A local or self-hosted 2048 session with an optional AI coach. No accounts or multiplayer—just the board, score, a session top-10 of finished runs this page load, and a suggestion you can take, ignore, or auto-play.

## Goals

1. Familiar 2048 with a few rule tweaks: random count of starting **2**s (1–16), slide and merge, spawn after each successful move, hard win at **2048**.
2. Small surface: current score, session best, session leaderboard, new game.
3. Optional AI: pick a mode, ask for a move, read the hint, confirm with **Play**, or turn on **Auto Play**.

## Player journey

```mermaid
sequenceDiagram
  actor Player
  participant UI as Board UI
  participant API as Suggestion API
  participant Model as Ollama

  Player->>UI: slide / swipe
  UI->>UI: merge, score, spawn
  Player->>UI: choose mode, press AI or Auto Play
  UI->>API: board + mode
  alt LLM mode
    API->>Model: chat
    Model-->>API: move + reason
  else Expectimax
    API->>API: depth-limited search (no Ollama)
  end
  API-->>UI: suggestion
  alt confirm
    Player->>UI: Play direction — or move themselves
  else Auto Play
    UI->>UI: apply move, then suggest again until Stop
  end
```

## Modes

| Mode | Intent today |
|---|---|
| **LLM** (default) | Language model returns a legal move and a short reason. |
| **Expectimax** | Depth-limited search with spawn chance nodes; reason compares each other direction against the chosen move (`not possible` if illegal, `ties`, `wins`/`loses`, or point gap). |

## Non-goals (for now)

Undo, cloud best scores, auth, multiplayer, deep tournament-strength search, native apps.

## Success looks like

- A visitor can play, win or lose, and start over without confusion.
- Best score survives **New Game** on the same page load; a full reload resets it. Finished runs rank in a session leaderboard (up to 10); **New Game** keeps those rows; reload clears them.
- LLM or Expectimax suggest → reason → **Play** applies the move like any other input.
- **Auto Play** applies usable suggestions in a loop until Stop, win or loss, failure, or a manual move, using the currently selected mode. Capacity-busy and model-fallback responses retry briefly; spend rate limits stop the loop. Stop / takeover aborts an in-flight suggest (server cancels that run).
- A failed suggestion leaves the board unchanged with a clear message; abort / disconnect cancel is silent.

Full product rules for implementers: [agents/prd.md](agents/prd.md).
