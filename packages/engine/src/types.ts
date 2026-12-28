export type Seat = "A" | "B";
export type RpsPick = "rock" | "paper" | "scissors";

/**
 * place     – both players hide 5 straw men on their own half
 * memorise  – both layouts shown for 10 s
 * rps       – rock/paper/scissors for the first mark
 * turn      – the actor marks a dot on their own half
 * reveal    – the target half is uncovered, hit or miss
 * over      – someone has no straw men left
 */
export type Phase = "placement" | "memorise" | "rps" | "turn" | "reveal" | "over";

export interface Point {
  x: number;
  y: number;
}

export interface StrawMan {
  id: string;
  x: number;
  y: number;
  standing: boolean;
}

export interface Shot {
  by: Seat;
  /** null when the turn timed out with no dot placed. */
  dot: Point | null;
  mirrored: Point | null;
  hit: boolean;
  targetId: string | null;
  reason: "commit" | "timeout";
}

export interface PlayerState {
  seat: Seat;
  strawmen: StrawMan[];
  ready: boolean;
  rpsPick: RpsPick | null;
}

export interface GameState {
  phase: Phase;
  timeLeftMs: number;
  players: Record<Seat, PlayerState>;
  /** Whose turn it is during `turn`, and who shot during `reveal`. */
  turn: Seat;
  rpsRound: number;
  /** Tentative dot while the actor is still aiming. */
  dot: Point | null;
  lastShot: Shot | null;
  winner: Seat | null;
  events: EngineEvent[];
}

export type EngineEvent =
  | { type: "phase"; phase: Phase; at: number }
  | { type: "ready"; seat: Seat }
  | { type: "rps"; a: RpsPick; b: RpsPick; winner: Seat | "tie" }
  | { type: "shot"; shot: Shot }
  | { type: "win"; seat: Seat };

export type ActionResult = { ok: true } | { ok: false; error: string };

export const ok: ActionResult = { ok: true };
export const fail = (error: string): ActionResult => ({ ok: false, error });

export const other = (seat: Seat): Seat => (seat === "A" ? "B" : "A");
