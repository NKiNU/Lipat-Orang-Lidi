export type Seat = "A" | "B";
export type Phase = "placement" | "memorise" | "rps" | "turn" | "reveal" | "over";
export type RpsPick = "rock" | "paper" | "scissors";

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
  dot: Point | null;
  mirrored: Point | null;
  hit: boolean;
  targetId: string | null;
  reason: "commit" | "timeout";
}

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
  dot: Point | null;
  lastShot: Shot | null;
}

export interface PlayerMeta {
  name: string;
  connected: boolean;
}

export type ServerMessage =
  | { t: "welcome"; code: string; seat: Seat; token: string }
  | {
      t: "state";
      code: string;
      seat: Seat;
      view: ClientView;
      players: Record<Seat, PlayerMeta | null>;
      rematch: { votes: Seat[]; you: boolean };
    }
  | { t: "error"; code: string; message: string }
  | { t: "pong" };

export type ClientMessage =
  | { t: "place"; x: number; y: number }
  | { t: "move"; id: string; x: number; y: number }
  | { t: "remove"; id: string }
  | { t: "ready"; ready: boolean }
  | { t: "rps"; pick: RpsPick }
  | { t: "dot"; x: number; y: number }
  | { t: "clear" }
  | { t: "fold" }
  | { t: "continue" }
  | { t: "rematch" }
  | { t: "ping" };

export const ARENA = { width: 1000, height: 750 } as const;

/** Must match packages/engine/src/constants.ts. */
export const HIT = { radius: 38, centerY: -30 } as const;

export const other = (seat: Seat): Seat => (seat === "A" ? "B" : "A");
