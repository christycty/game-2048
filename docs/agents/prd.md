# Product: 2048 with AI suggestions

A single-player 2048 game in the browser. The player slides tiles to merge matching numbers, tracks score, and can ask for an AI suggestion for the next move—then confirm it, ignore it, or turn on Auto Play to apply suggestions in a loop.

Product rules for implementers and agents. Human-oriented narrative: [../overview.md](../overview.md). Implementation detail: [client.md](client.md), [server.md](server.md), [runtime.md](runtime.md).

## Goals

1. Play 2048 per the product rules: start with a random count of 2s (1–16), slide and merge, spawn after each successful move, hard win at 2048 / lose when no moves.
2. Keep the surface small: current score, device-local best, top-10 finished scores (this browser), and new game. No undo or accounts.
3. Offer optional AI help: the player picks a suggestion style, asks for a move, sees the recommendation, and either confirms with **Play** or starts **Auto Play**.

## Who it is for

Someone who wants a local or self-hosted 2048 session with an optional coach. There is no multiplayer, login, or ranking shared across devices or sessions.

## Core game

| Behavior | Detail |
|---|---|
| Board | 4×4 grid. |
| Start | A random count (1–16) of tiles valued **2** appear on random empty cells. |
| Controls | Arrow keys or swipe on the board. |
| Slide | All tiles move as far as they can in that direction. |
| Merge | Two equal tiles that collide combine into one tile with double the value. Each tile merges at most once per move. Score increases by the new value. |
| After a successful move | One new tile appears on a random empty cell: usually a **2**, sometimes a **4**. A move that does not change the board does nothing. |
| Win | Any tile reaches **2048**. The board shows **You win!** and input stops; win takes precedence over loss if the spawn fills the board. |
| Loss | No empty cell and no two equal neighbors can merge. The board shows game over. Input no longer moves tiles. |
| New Game | Clears the board and current score, deals a fresh start, keeps device-local BEST, top-score rows, and the player name. |

Help on the page explains arrow keys or swipe, AI preview (Expectimax without setup; LLM uses Ollama), and Auto Play. BEST, top scores, and the last player name persist in this browser via `localStorage` (not cloud).

## Scoring

- **SCORE** is the sum of merge values in the current game.
- **BEST** is the highest SCORE reached on this device (survives reload and New Game).
- Starting a new game does not lower BEST.

## Top scores (device-local)

- **Scope:** Up to **10** finished runs in **this browser** (`localStorage`; survives reload). No server API, accounts, or cloud sync.
- **Row:** Final **score**, a short **name** (header field, max 12 characters trimmed; empty defaults to **Player** when recording), and an **ISO timestamp**. Tied scores sort above lower scores; same score ranks earlier finish above later finish.
- **When to record:** Once per finished run, when win or loss **settles** (same moment score is final for that run)—not on every move and not when starting New Game mid-run.
- **Dedup:** Each finished run adds one row (even when scores tie).
- **New Game** clears the board and current score but **does not** clear top-score rows or the name field.
- **UI:** Compact **Name** field under the title/score header; quiet **Top scores** disclosure below the action panel (text + chevron); **hidden while empty**; rank · name · score; toggle exposes `aria-expanded`.

## AI suggestions

Suggestions are optional. The player always keeps control of the board: they can ignore a hint, stop Auto Play, or take a manual move at any time.

### Modes

| Mode | Product intent today |
|---|---|
| **LLM** (default) | Ask a language model for a legal next move and a short reason. |
| **Expectimax** | Ask for a move from depth-limited expectimax search. The hint compares each other direction against the chosen move (`not possible` when illegal, `ties`, `wins` / `loses`, or point gap). |

The player can switch modes before asking. Changing mode drops any suggestion that was waiting for confirmation. Mode radios are locked while Auto Play is running.

### Confirm flow

1. Player chooses a mode.
2. Player presses **AI**. While waiting, the control shows **Thinking…** and cannot be pressed again.
3. On success, the page shows the suggested direction and, when available, a short reason. A **Play {Direction}** control appears.
4. Nothing moves until the player presses **Play**, or until they ignore the suggestion and move themselves (keys/swipe). Taking their own move clears the pending suggestion.
5. If the suggestion cannot be used (service failure, or a fallback that is not treated as a real recommendation), the page says **AI could not suggest a move. Try again in a moment.** and does not offer **Play** (manual AI does not auto-retry; the player can press **AI** again later).
6. If the API hits the **spend** hard ceiling (`429` / `too many suggestions`), the page says **Too many suggestions. Wait a moment and try again.** and does not offer **Play**.
7. If the API hits the **capacity** gate (`429` / `model busy`), the page says **Model busy. Wait a moment and try again.** and does not offer **Play** (manual AI does not auto-retry).

AI is unavailable when the game is over, while a move animation is playing, while a request is already in flight, while Auto Play is running, or when the board has no legal move.

### Auto Play

1. Player presses **Auto Play**. The control becomes **Stop** (`aria-pressed` true). Auto Play uses the currently selected mode (**LLM** or **Expectimax**).
2. If a usable suggestion is already pending, Auto Play applies it immediately. Otherwise it requests one.
3. On a usable suggestion, the client applies the move without waiting for **Play**, keeps the hint visible during the slide, waits a short pause after the slide settles, then requests the next suggestion.
4. Auto Play stops when the player presses **Stop**, starts **New Game**, wins or loses, takes a manual key/swipe move, or when a suggestion is unusable after retries (exhausted fallback retries, spend hard ceiling, exhausted capacity retries, or transport failure). **Stop** (and other takeover paths) abort an in-flight suggest so the client does not wait on a late response and the server can cancel that run. Abort is silent (no failure hint); a server-side cancel that still reaches the client as abort (e.g. HTTP `499`) also ends Auto Play so the loop cannot stall. Fallback (model miss) shows **AI could not suggest a move. Retrying…** and retries a few times with a short pause before stopping with **AI could not suggest a move. Try again in a moment.** Transport failure uses the same stop copy without Auto Play retry. Spend ceiling shows **Too many suggestions. Wait a moment and try again.** Capacity busy shows **Model busy. Retrying…** and retries a few times with short backoff before stopping with **Model busy. Wait a moment and try again.** The board is unchanged for that step.
5. Auto Play does not invent moves on a timer without asking the API. Each applied move comes from a fresh suggestion for the current board.

### Product rules for suggestions

- The API only returns a usable suggestion (`source` other than `fallback`) after server-side legality checks. The client offers **Play** or Auto Play applies from that response without re-validating the direction locally.
- The player is never forced to accept a suggestion or keep Auto Play running; Stop and manual moves always reclaim control.
- There are no user accounts; suggestions are not tied to identity or saved history.

## What we are not building (for now)

- Undo / redo
- Cloud-saved or cross-device leaderboards or best scores
- Accounts, auth, or billing
- Multiplayer or shared rooms
- Deep tournament-strength search (expectimax stays shallow for a fast suggestion)
- Mobile app stores or native shells (browser only)

## Success criteria

A release matches this product when:

- A new visitor can start a game, move with keys or swipe, see score update, win or lose, and start over without confusion.
- Best score and top-score rows survive New Game and full reload in the same browser; at most 10 rows, ranked by score with name.
- After a win or loss settles, the finished run appears under **Top scores** (rank, name, score); New Game keeps prior rows and the typed name.
- The player can request an LLM or Expectimax suggestion, read the reason when one is returned, confirm with **Play**, and see that move applied like any other move.
- The player can start **Auto Play** in the selected mode, watch usable suggestions apply in a loop, and stop with **Stop**, New Game, a manual move, win or loss, or a failed suggestion. Abort / server cancel during Thinking ends the loop without a failure hint.
- A failed or unusable suggestion leaves the board unchanged and shows a clear failure message (including a distinct rate-limit message). Abort is silent (not a failure message).
- Expectimax returns a legal search move with a short reason comparing each other direction to the chosen move (`not possible`, score gap, `ties`, `wins`, or `loses`).

## Open product decisions

- Whether expectimax should search deeper (or expose more of the heuristic) for stronger play.
- Whether a future host should add auth or a public demo URL—rate limiting already bounds model spend; auth and a public URL are still out of scope.
