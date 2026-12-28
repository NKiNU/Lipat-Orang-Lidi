import { aliveCount } from "./geometry.js";
import type { GameState, Phase, Point, RpsPick, Seat, Shot, StrawMan } from "./types.js";
import { other } from "./types.js";

/**
 * Read-only, per-player snapshot. Opponent coordinates are null whenever the
 * sheet is supposed to cover that half.
 */
export interface PlayerView {
  seat: Seat;
  lives: number;
  placedCount: number;
  ready: boolean;
  rpsPick: RpsPick | null;
  strawmen: StrawMan[] | null;
}

export interface ClientView {
  phase: Phase;
  timeLeftMs: number;
  you: Seat;
  turn: Seat;
  winner: Seat | null;
  rpsRound: number;
  self: PlayerView;
  opponent: PlayerView;
  /** Only present for the actor while aiming. */
  dot: Point | null;
  /** Only present during reveal and after the game. */
  lastShot: Shot | null;
}

export function viewFor(state: GameState, seat: Seat): ClientView {
  const opponentSeat = other(seat);
  const bothPicked = Boolean(state.players.A.rpsPick && state.players.B.rpsPick);

  // Both layouts are visible during memorise and at the end; during reveal
  // only the shooter gets the target half (the defender already knows theirs).
  const opponentVisible =
    state.phase === "memorise" ||
    state.phase === "over" ||
    (state.phase === "reveal" && state.lastShot?.by === seat);

  return {
    phase: state.phase,
    timeLeftMs: state.timeLeftMs,
    you: seat,
    turn: state.turn,
    winner: state.winner,
    rpsRound: state.rpsRound,
    self: playerView(state, seat, true, true),
    opponent: playerView(state, opponentSeat, opponentVisible, bothPicked),
    dot: state.phase === "turn" && state.turn === seat ? state.dot : null,
    lastShot: state.phase === "reveal" || state.phase === "over" ? state.lastShot : null,
  };
}

function playerView(
  state: GameState,
  seat: Seat,
  strawmenVisible: boolean,
  bothPicked: boolean,
): PlayerView {
  const p = state.players[seat];
  return {
    seat,
    lives: aliveCount(p.strawmen),
    placedCount: p.strawmen.length,
    ready: p.ready,
    rpsPick: bothPicked || state.phase !== "rps" ? p.rpsPick : null,
    strawmen: strawmenVisible ? p.strawmen.map((s) => ({ ...s })) : null,
  };
}
