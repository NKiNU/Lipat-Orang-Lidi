# Lipat Orang Lidi — development plan (v2)

Status: approved. M1 (engine), M2 (rooms + server) and M3 (web client) are complete.
v2 change: added the 10-second memorise phase and the per-turn hit reveal.

## 1. What the reference game actually is (reverse-engineered)

bolatepuk.com is an Expo / React Native Web app (single 2.2 MB JS bundle) rendering a
3D paper-football table with react-three-fiber.

Online architecture (read from the bundle, not guessed):
- WebSocket lobby: `/ws/lobby` — queue message `{t:'queue', v:PROTOCOL}` → `{t:'matched', code}`.
- WebSocket room: `/ws/room/{CODE}?token=…` — first message is `{t:'join', profile, rules, v}`.
- A plain HTTP GET on the same room URL returns 404 (no room) / 409 (full) before connecting.
- Turn deadlines are server-driven: the room sends `left` (ms) and `rules.turnLimit`; the
  client stores `deadlineAt = performance.now() + left`. Default turn limit is 15 s.
- Both peers run the same deterministic engine. Clients send `{t:'action', a}`; the server
  relays/validates; a periodic checksum detects desync and forces a replay from the log.
- Flow messages seen: `waiting`, `draft` (pre-match setup), `ready`, `rematch`, `err`
  (`update`, `no-username`), plus reconnect with exponential backoff.

What we copy: room codes, explicit ready state, server-owned timers, rematch, reconnect,
hidden-information authority. What we do NOT copy: 3D physics, client prediction and
checksums — this game is turn-based, so the server can simply be the truth.

## 2. The game in one paragraph

Two players share one sheet of paper. Each secretly places 5 straw men on their own half
(45 s). The sheet is opened: both layouts are visible for 10 seconds to memorise, then the
opponent's half is covered and stays covered. Rock–paper–scissors decides who marks first
(30 s). On your turn you tap one dot on your own half (20 s), then the sheet folds along the
middle: the ink transfers, mirrored, onto the opponent's half. The opponent's side is
uncovered and you see where the dot landed — hit or miss — for a few seconds, then it is
covered again. A hit knocks a straw man over and costs that player a life. Turns alternate.
First to knock over all 5 of the opponent's straw men wins.

The cover is the whole game: after the first 10 seconds you are shooting from memory, and
every shot buys you one more look.

## 3. Rules spec (the thing I will code against)

Arena & coordinates
- Logical arena 1000 × 750 units, divider at x = 500. Left half = seat A, right half = seat B.
- All positions stored server-side in these units; the client scales to any screen.

Phase 1 — Placement (45 s)
- 5 straw men, inside your own half only, ≥ 40 u from any arena edge, ≥ 90 u apart.
- Optional READY; both ready ends the phase immediately.
- At 0 s any unplaced straw man auto-places at a random legal spot.
- Opponent coordinates are not sent to your client at all during this phase.

Phase 2 — Memorise (10 s, fixed)
- Both layouts revealed on one sheet, with a countdown. No interaction.
- Not skippable in v1 (both players get the same look). Skip-for-both can be added later.
- At 0 s the opponent's half is covered. Your own half stays visible to you.

Phase 3 — Rock–paper–scissors (30 s, tie round 15 s)
- Secret picks, revealed together. Tie → another round. Timeout → random pick.
- Winner marks first.

Phase 4 — Turn (20 s)
- Your half is visible; the opponent's half is covered (paper flap). No opponent coordinates
  in the payload — not merely hidden with CSS.
- Tap to place a dot anywhere on your own half, drag to adjust, FOLD to commit.
- Timeout or no dot = miss; turn passes.

Phase 5 — Fold & reveal (5 s, tap to continue)
- The sheet folds along the crease; the dot mirrors: x' = 1000 − x, y' = y.
- The target half is uncovered: every standing straw man, the dot, and the result are shown.
- Hit if the dot is within 38 u of a standing straw man's torso (the ring drawn on the sheet);
  2 × 38 < the 90 u spacing, so one hit max still holds.
- A hit knocks that straw man over permanently and costs one life.
- Then the target half is covered again and the turn passes.

Match & edge cases
- Lives = standing straw men, 5 each.
- Disconnect: 45 s grace to resume. Missing your turn deadline is a miss; three missed turns
  in a row = forfeit.
- Rematch: same room, fresh placement, new memorise phase, new RPS.

Privacy note: after the memorise phase the positions live on the player's machine for a few
seconds, so a determined player could read memory or take a screenshot. Unavoidable in any
"memorise it" design; the server still refuses to send coordinates during turns, which stops
the casual devtools cheat.

## 4. Screens

1. Home — name, Create room, Join with code, Play random.
2. Room — code to share, opponent joined, start when both present.
3. Placement — your half, tray of 5 straw men, drag to place, 45 s ring, READY.
4. Memorise — full sheet, both layouts, big 10 s countdown, "memorise this".
5. RPS — three large buttons, hands revealed, winner "marks first".
6. Battle — turn banner, 20 s ring, your half live, opponent's half covered, FOLD button.
7. Fold & reveal — fold animation, ink transfers, target half uncovered, HIT or MISS,
   straw man knocked over, 5 s or tap to continue.
8. Result — winner, rematch, leave.

A one-line rule reminder sits under the arena at all times ("Mark your half. The paper folds.
If the ink lands on a straw man, it falls.") so nobody needs the rules explained.

## 5. Technical plan

Stack
- npm-workspaces monorepo (pnpm is not installed on the VPS): `packages/engine` (types,
  constants, fold math), later `apps/server` (Node 22, `ws`) and `apps/web` (React 19 +
  Vite + TypeScript, SVG arena).
- SVG, not canvas/WebGL: crisp hand-drawn straw men, and the fold is a CSS 3D transform on
  the half-sheet group. Cheap on phones, no asset pipeline.
- Server authoritative: owns both placements, validates every dot, runs every timer,
  broadcasts snapshots. Clients never compute results.
- The server sends opponent coordinates only in `memorise` and `reveal` payloads — never
  during `turn`.
- Rooms in memory (a match is minutes long); 5-char codes, collision-checked. No database.
- Session token in localStorage for reconnect; same token reattaches to the same seat.

Deployment
- One Node process serving the built client + WebSocket on the same origin, behind Caddy
  for TLS, systemd unit, `/health` endpoint, structured logs, auto-restart.
- Runs on the existing VPS. No paid services.

## 6. Build order and what you can review

M0 — Spec lock (now): this document + storyboard. You approve or correct.
M1 — Rules engine, no UI (DONE): phase machine, fold math, cover/reveal visibility rules,
     49 unit/privacy tests, and a terminal simulation of a full match. Review: tests + transcript.
M2 — Server & rooms (DONE): real HTTP + WebSocket server, seats/tokens, reconnect,
     grace forfeit, rematch, rate limits, 6 two-client integration tests. Review: npm run play.
M3 — Client flow (DONE): eight screens in React + SVG, fold animation, live match over the
     wire. Review: screenshots in shots/, one per phase.
M4 — Look & feel (2 days): paper texture, ink, cover flap, fold animation, sound, mobile.
     Review: a short screen recording of a full match.
M5 — Hardening (1–2 days): reconnect, timeouts, rate limits, two-context Playwright E2E.
M6 — Deploy (1 day): live URL, TLS, logs, restart test.

Roughly 10 focused working days end to end.

## 7. Test plan

- Unit: fold math (property test — folding twice returns the original point), hit boundary
  (29.9 u vs 30.1 u), placement legality, phase transitions, timer edges, and the visibility
  rules per phase.
- Integration: two real WebSocket clients play a scripted match including an RPS tie,
  placement timeout, turn timeout, disconnect/reconnect, and a miss followed by a hit.
- Privacy test: assert the `turn` payload contains no opponent coordinates, and that
  `memorise` / `reveal` payloads do.
- E2E: Playwright with two isolated browser contexts; screenshot each phase.
- Load: 50 concurrent rooms, memory and timer drift check.

## 8. Decisions I need from you (defaults in bold)

1. Memorise phase: **10 s fixed for both** — or skippable when both press ready?
2. Post-shot reveal: **5 s, tap to continue** — or fixed 5 s, or 10 s?
3. Reveal shows **the whole target half** — or only the dot and the straw man it hit?
4. Placement zone: **own half only** — or anywhere on the sheet?
5. Placement timeout: **auto-fill the rest randomly** — or unplaced straw men are lost lives?

## 9. Out of scope for v1

Spectators, chat, accounts and history, rankings, CPU practice, cosmetics, tournaments.
All are add-ons once the core loop feels right.
