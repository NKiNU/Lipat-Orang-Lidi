import { Game } from "../src/engine.js";
import type { Point, Seat } from "../src/types.js";
import { other } from "../src/types.js";

/** Small deterministic PRNG so auto-fill and RPS timeouts are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const A_LAYOUT: Point[] = [
  { x: 100, y: 100 },
  { x: 220, y: 100 },
  { x: 340, y: 100 },
  { x: 100, y: 300 },
  { x: 220, y: 300 },
];

export const B_LAYOUT: Point[] = A_LAYOUT.map((p) => ({ x: p.x + 500, y: p.y }));

export function placeAll(game: Game, seat: Seat, layout: Point[]): void {
  for (const point of layout) {
    const result = game.place(seat, point);
    if (!result.ok) throw new Error(`could not place for ${seat}: ${result.error}`);
  }
}

/** Fresh game taken through placement into the memorise phase. */
export function enterMemorise(seed = 1): Game {
  const game = new Game({ rng: mulberry32(seed) });
  placeAll(game, "A", A_LAYOUT);
  placeAll(game, "B", B_LAYOUT);
  const readyA = game.setReady("A", true);
  const readyB = game.setReady("B", true);
  if (!readyA.ok) throw new Error(readyA.error);
  if (!readyB.ok) throw new Error(readyB.error);
  return game;
}

export function enterRps(seed = 1): Game {
  const game = enterMemorise(seed);
  game.tick(10_000);
  return game;
}

/** `first` wins the RPS and therefore marks first. */
export function enterTurn(first: Seat = "A", seed = 1): Game {
  const game = enterRps(seed);
  const second = other(first);
  const a = game.pickRps(first, "rock");
  const b = game.pickRps(second, "scissors");
  if (!a.ok) throw new Error(a.error);
  if (!b.ok) throw new Error(b.error);
  return game;
}

export function bStrawMan(index: number): Point {
  const point = B_LAYOUT[index];
  if (!point) throw new Error("no such straw man");
  return point;
}
