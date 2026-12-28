import {
  DOT_MARGIN,
  DURATION,
  MIN_REVEAL_MS,
  RPS_TIE_MAX_ROUNDS,
  STRAW_MEN_PER_PLAYER,
} from "./constants.js";
import { aliveCount, inHalf, mirrorPoint, resolveHit } from "./geometry.js";
import { randomLegalPlacement, validatePlacement } from "./placement.js";
import { isRpsPick, randomPick, rpsResult } from "./rps.js";
import type {
  ActionResult,
  GameState,
  Phase,
  Point,
  RpsPick,
  Seat,
  Shot,
} from "./types.js";
import { fail, ok, other } from "./types.js";
import { viewFor, type ClientView } from "./view.js";

export interface GameOptions {
  /** Injectable RNG (auto-fill, RPS timeout picks). Deterministic in tests. */
  rng?: () => number;
}

/**
 * Authoritative game state machine. The server owns one instance per room and
 * is the only writer; clients only ever see `viewFor`.
 *
 * Time is driven by `tick(dtMs)` so it can be tested without real clocks.
 */
export class Game {
  readonly state: GameState;
  private readonly rng: () => number;
  private phaseElapsedMs = 0;
  private clockMs = 0;
  private seq: Record<Seat, number> = { A: 0, B: 0 };

  constructor(opts: GameOptions = {}) {
    this.rng = opts.rng ?? Math.random;
    this.state = {
      phase: "placement",
      timeLeftMs: DURATION.placement,
      players: {
        A: { seat: "A", strawmen: [], ready: false, rpsPick: null },
        B: { seat: "B", strawmen: [], ready: false, rpsPick: null },
      },
      turn: "A",
      rpsRound: 1,
      dot: null,
      lastShot: null,
      winner: null,
      events: [],
    };
  }

  // ---------------------------------------------------------------- placement

  place(seat: Seat, point: Point): ActionResult {
    const s = this.state;
    if (s.phase !== "placement") return fail("not in the placement phase");
    const p = s.players[seat];
    if (p.ready) return fail("already ready");
    if (p.strawmen.length >= STRAW_MEN_PER_PLAYER) return fail("all straw men are placed");

    const check = validatePlacement(p.strawmen, seat, point);
    if (!check.ok) return check;

    p.strawmen.push({ id: this.nextId(seat), x: point.x, y: point.y, standing: true });
    return ok;
  }

  moveStrawMan(seat: Seat, id: string, point: Point): ActionResult {
    const s = this.state;
    if (s.phase !== "placement") return fail("not in the placement phase");
    const p = s.players[seat];
    if (p.ready) return fail("already ready");
    const strawman = p.strawmen.find((x) => x.id === id);
    if (!strawman) return fail("no such straw man");

    const check = validatePlacement(p.strawmen, seat, point, id);
    if (!check.ok) return check;

    strawman.x = point.x;
    strawman.y = point.y;
    return ok;
  }

  removeStrawMan(seat: Seat, id: string): ActionResult {
    const s = this.state;
    if (s.phase !== "placement") return fail("not in the placement phase");
    const p = s.players[seat];
    if (p.ready) return fail("already ready");
    const index = p.strawmen.findIndex((x) => x.id === id);
    if (index === -1) return fail("no such straw man");
    p.strawmen.splice(index, 1);
    return ok;
  }

  setReady(seat: Seat, ready: boolean): ActionResult {
    const s = this.state;
    if (s.phase !== "placement") return fail("not in the placement phase");
    const p = s.players[seat];
    if (ready && p.strawmen.length < STRAW_MEN_PER_PLAYER) {
      return fail("place all five straw men first");
    }
    p.ready = ready;
    if (ready) s.events.push({ type: "ready", seat });

    if (s.players.A.ready && s.players.B.ready) this.toMemorise();
    return ok;
  }

  // --------------------------------------------------------------------- rps

  pickRps(seat: Seat, pick: RpsPick): ActionResult {
    const s = this.state;
    if (s.phase !== "rps") return fail("not the rock-paper-scissors phase");
    if (!isRpsPick(pick)) return fail("invalid pick");
    const p = s.players[seat];
    if (p.rpsPick) return fail("already picked this round");
    p.rpsPick = pick;

    if (s.players.A.rpsPick && s.players.B.rpsPick) this.resolveRps();
    return ok;
  }

  // -------------------------------------------------------------------- turn

  placeDot(seat: Seat, point: Point): ActionResult {
    const s = this.state;
    if (s.phase !== "turn") return fail("not the marking phase");
    if (s.turn !== seat) return fail("not your turn");
    if (!inHalf(seat, point, DOT_MARGIN)) return fail("the dot must be on your own half");
    s.dot = { x: point.x, y: point.y };
    return ok;
  }

  clearDot(seat: Seat): ActionResult {
    const s = this.state;
    if (s.phase !== "turn") return fail("not the marking phase");
    if (s.turn !== seat) return fail("not your turn");
    s.dot = null;
    return ok;
  }

  commit(seat: Seat): ActionResult {
    const s = this.state;
    if (s.phase !== "turn") return fail("not the marking phase");
    if (s.turn !== seat) return fail("not your turn");
    if (!s.dot) return fail("place a dot first");

    const dot = s.dot;
    const mirrored = mirrorPoint(dot);
    const targetSeat = other(seat);
    const target = resolveHit(s.players[targetSeat].strawmen, mirrored);
    if (target) target.standing = false;

    if (aliveCount(s.players[targetSeat].strawmen) === 0) {
      s.winner = seat;
      s.events.push({ type: "win", seat });
    }

    this.beginReveal({
      by: seat,
      dot,
      mirrored,
      hit: target !== null,
      targetId: target?.id ?? null,
      reason: "commit",
    });
    return ok;
  }

  /**
   * Either player can tap to continue, but not before the reveal has had a
   * moment to be read.
   */
  revealDone(_seat: Seat): ActionResult {
    const s = this.state;
    if (s.phase !== "reveal") return fail("not in the reveal phase");
    if (this.phaseElapsedMs < MIN_REVEAL_MS) return fail("reveal is still playing");
    this.endReveal();
    return ok;
  }

  forfeit(seat: Seat): void {
    const s = this.state;
    if (s.phase === "over") return;
    s.winner = other(seat);
    s.timeLeftMs = 0;
    this.setPhase("over", 0);
    s.events.push({ type: "win", seat: s.winner });
  }

  // -------------------------------------------------------------------- time

  tick(dtMs: number): void {
    const s = this.state;
    if (s.phase === "over") return;
    if (!Number.isFinite(dtMs) || dtMs <= 0) return;

    this.clockMs += dtMs;
    this.phaseElapsedMs += dtMs;
    s.timeLeftMs = Math.max(0, s.timeLeftMs - dtMs);
    if (s.timeLeftMs > 0) return;

    switch (s.phase) {
      case "placement":
        this.toMemorise();
        break;
      case "memorise":
        this.toRps();
        break;
      case "rps":
        this.resolveRps(true);
        break;
      case "turn":
        this.beginReveal({
          by: s.turn,
          dot: null,
          mirrored: null,
          hit: false,
          targetId: null,
          reason: "timeout",
        });
        break;
      case "reveal":
        this.endReveal();
        break;
    }
  }

  viewFor(seat: Seat): ClientView {
    return viewFor(this.state, seat);
  }

  lives(seat: Seat): number {
    return aliveCount(this.state.players[seat].strawmen);
  }

  // -------------------------------------------------------------- transitions

  private toMemorise(): void {
    const s = this.state;
    for (const seat of ["A", "B"] as const) this.fillToFive(seat);

    s.players.A.ready = true;
    s.players.B.ready = true;
    s.dot = null;
    this.setPhase("memorise", DURATION.memorise);
  }

  private toRps(): void {
    const s = this.state;
    s.rpsRound = 1;
    s.players.A.rpsPick = null;
    s.players.B.rpsPick = null;
    this.setPhase("rps", DURATION.rps);
  }

  private resolveRps(fillMissing = false): void {
    const s = this.state;
    if (fillMissing) {
      s.players.A.rpsPick ??= randomPick(this.rng);
      s.players.B.rpsPick ??= randomPick(this.rng);
    }
    const a = s.players.A.rpsPick;
    const b = s.players.B.rpsPick;
    if (!a || !b) return;

    const result = rpsResult(a, b);
    s.events.push({
      type: "rps",
      a,
      b,
      winner: result === 0 ? "tie" : result === 1 ? "A" : "B",
    });

    if (result === 0) {
      if (s.rpsRound >= RPS_TIE_MAX_ROUNDS) {
        // Practically unreachable; avoid an infinite tie loop.
        this.startTurn("A");
        return;
      }
      s.rpsRound += 1;
      s.players.A.rpsPick = null;
      s.players.B.rpsPick = null;
      this.setPhase("rps", DURATION.rpsTie);
      return;
    }

    this.startTurn(result === 1 ? "A" : "B");
  }

  private startTurn(seat: Seat): void {
    const s = this.state;
    s.turn = seat;
    s.dot = null;
    s.lastShot = null;
    this.setPhase("turn", DURATION.turn);
  }

  private beginReveal(shot: Shot): void {
    const s = this.state;
    s.dot = null;
    s.lastShot = shot;
    s.events.push({ type: "shot", shot });
    this.setPhase("reveal", DURATION.reveal);
  }

  private endReveal(): void {
    const s = this.state;
    if (s.winner) {
      this.setPhase("over", 0);
      return;
    }
    this.startTurn(other(s.turn));
  }

  private setPhase(phase: Phase, timeLeftMs: number): void {
    const s = this.state;
    s.phase = phase;
    s.timeLeftMs = timeLeftMs;
    this.phaseElapsedMs = 0;
    s.events.push({ type: "phase", phase, at: this.clockMs });
  }

  private fillToFive(seat: Seat): void {
    const p = this.state.players[seat];
    while (p.strawmen.length < STRAW_MEN_PER_PLAYER) {
      const point = randomLegalPlacement(seat, p.strawmen, this.rng);
      p.strawmen.push({ id: this.nextId(seat), x: point.x, y: point.y, standing: true });
    }
  }

  private nextId(seat: Seat): string {
    this.seq[seat] += 1;
    return `${seat}${this.seq[seat]}`;
  }
}

