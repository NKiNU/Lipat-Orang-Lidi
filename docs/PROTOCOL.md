# Wire protocol (v1)

The server is authoritative. A client only ever sends intents and receives
`viewFor(seat)` snapshots; it never computes hits or owns a timer.

## Joining

1. `POST /api/rooms` with an optional JSON body → `201 {"code":"JFFCY"}`

   ```json
   {"mode": "pvp"}
   {"mode": "cpu", "difficulty": "easy | normal | hard"}
   ```

   A `cpu` room seats the server itself at seat B as “Computer”; the room is full,
   so no second human can join. The CPU acts through the same engine calls and the
   same view filtering as a human client.
2. Open `ws://host/ws/room/JFFCY?token=…` (token optional; required to reconnect)
3. Send `{"t":"join","name":"alpha","token":"…","v":1}`

The socket is accepted immediately; the seat is assigned by the `join` message.
The upgrade is refused with `404` for an unknown room and `409` when both seats
are taken and the token does not match either of them.

`welcome` always arrives before the first `state`:

```json
{"t":"welcome","code":"JFFCY","seat":"A","token":"k3…"}
```

Store the token. Reconnecting with it reattaches the same seat and closes any
older socket (`4002 replaced`).

## Client → server

Every message is JSON. Coordinates are arena units (1000 × 750).

| `t` | Fields | Allowed when |
|---|---|---|
| `place` | `x, y` | placement, fewer than 5 placed |
| `move` | `id, x, y` | placement, not ready |
| `remove` | `id` | placement, not ready |
| `ready` | `ready` | placement, all five placed |
| `rps` | `pick: rock\|paper\|scissors` | rps, once per round |
| `dot` | `x, y` | your turn, your half |
| `clear` | — | your turn |
| `fold` | — | your turn, dot placed |
| `continue` | — | reveal, after 1.5 s |
| `rematch` | — | over |
| `ping` | — | any time |

Illegal messages are answered with `{"t":"error","code":"dot","message":"…"}`
and change nothing.

## Server → client

`state` is sent on every accepted action, on every phase change, and at most
every 250 ms while a clock is running.

```json
{
  "t": "state",
  "code": "JFFCY",
  "seat": "A",
  "view": {
    "phase": "turn",
    "timeLeftMs": 17432,
    "you": "A",
    "turn": "A",
    "winner": null,
    "rpsRound": 1,
    "self":      { "seat": "A", "lives": 5, "placedCount": 5, "ready": true, "rpsPick": "rock", "strawmen": [ … ] },
    "opponent":  { "seat": "B", "lives": 4, "placedCount": 5, "ready": true, "rpsPick": "scissors", "strawmen": null },
    "dot": { "x": 312, "y": 288 },
    "lastShot": null
  },
  "players": { "A": {"name":"alpha","connected":true}, "B": {"name":"beta","connected":true} },
  "rematch": { "votes": [], "you": false }
}
```

### Visibility

| Phase | Opponent `strawmen` |
|---|---|
| placement | `null` |
| memorise | visible |
| rps | `null` |
| turn | `null` (the dot is shown only to the actor) |
| reveal | visible to the shooter only |
| over | visible |

`lastShot` is present only in `reveal` and `over`. This is enforced server-side:
during a turn the opponent's coordinates are not in the payload at all.

## Errors and closes

| Code | Meaning |
|---|---|
| `4003` | no `join` within 5 s |
| `4004` | room full / name rejected |
| `4006` | protocol mismatch — reload |
| `4008` | rate limited (60 messages/s) |
| `4009` | malformed or oversized message |
| `4002` | replaced by a newer connection for the same seat |

Disconnects: the seat is held for 45 s. Reconnect with the token; if the grace
period expires the match is forfeited to the other player.

## Dev helpers

`GET /health`, `GET /api/rooms/:code`. The server has a `speed` option used by
tests and the demo (`npm run play`), which multiplies the game clock — always 1
in production.
