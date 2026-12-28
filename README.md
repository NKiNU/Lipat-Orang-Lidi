# Lipat Orang Lidi

A turn-based paper-folding duel for two players. Place five straw men in secret,
memorise the sheet for ten seconds, then take turns folding a dot onto the other half.

## Play

**https://hill-stem-david-highest.trycloudflare.com** — open it and either play the
computer (easy / normal / hard) or create a room and send the code to a friend.
Hosting and hardening notes: [deploy/README.md](deploy/README.md).

The computer is a real seat on the server: it uses the same rules, the same clocks and
the same fog of war — it only knows what it saw during the memorise phase and the
reveals, with aim error by difficulty.

## Status

- **M1 done** — authoritative rules engine, headless match simulation, 49 tests.
- **M2 done** — real WebSocket rooms, server-owned clocks, reconnect and rematch, 6
  integration tests over the wire (55 tests total).
- **M3 done** — the React client: eight screens, SVG arena, the fold, mobile layout.
  Screenshots in `shots/`.
- **M4 next** — polish: sound, paper texture, the toss banner, a slower reveal beat.

## Run it

```bash
npm install
npm test                  # all tests (engine + server)
npm run typecheck
npm run sim               # three seeded matches, no server
npm run sim -- --stats 300
npm run play               # boots a server, two clients, a full match over WS
npm run dev:server         # http://localhost:8787, rooms in memory
npm run dev:web            # http://localhost:5173, proxying /api and /ws to 8787
```

`npm run play` writes a transcript like:

```
room JFFCY · http://127.0.0.1:36763
phase  placement
phase  memorise
phase  rps
phase  turn
phase  reveal
turn  1  B  HIT A2  A 4 · B 5
...
phase  over — winner A
```

## The loop

| Phase | Clock | What happens |
|---|---|---|
| Placement | 45 s | Five straw men, own half only, hidden |
| Memorise | 10 s | Both layouts shown, then the opponent is covered |
| RPS | 30 s | Secret picks, tie repeats at 15 s, winner marks first |
| Turn | 20 s | Mark a dot on your own half, then FOLD |
| Reveal | 5 s | Target half uncovered, hit or miss, then covered again |
| Over | — | A side has no straw men left |

The fold mirrors the dot across the divider (`x' = 1000 − x`) and a hit knocks over
the nearest standing straw man whose figure is within 38 units of the dot.

## Layout

```
packages/engine/src/constants.ts   arena size, timers, spacing, hit radius
packages/engine/src/geometry.ts    mirror + hit resolution (pure)
packages/engine/src/placement.ts   legality + auto-fill
packages/engine/src/rps.ts         rock-paper-scissors
packages/engine/src/engine.ts      phase machine, timers, shots
packages/engine/src/view.ts        per-player snapshot with hidden info removed
packages/engine/src/bot.ts         memory-only bot, used by the sim and the demo
packages/engine/test/              unit + privacy tests

apps/server/src/room.ts            seats, tokens, clock loop, rematch, grace period
apps/server/src/server.ts          HTTP API + WebSocket upgrade + rate limits
apps/server/src/protocol.ts        wire messages and validation
apps/server/test/                  two-client integration tests
docs/PROTOCOL.md                   the contract the web client will implement
```

The server is a thin loop around `Game`: one instance per room, `tick(dt)` every
100 ms, `viewFor(seat)` as the only thing sent over the wire. Rooms live in memory.
