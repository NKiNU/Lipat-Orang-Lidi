import type { RpsPick } from "./types.js";

const BEATS: Record<RpsPick, RpsPick> = {
  rock: "scissors",
  paper: "rock",
  scissors: "paper",
};

export const isRpsPick = (v: unknown): v is RpsPick =>
  v === "rock" || v === "paper" || v === "scissors";

/** 1 = a wins, 2 = b wins, 0 = tie. */
export function rpsResult(a: RpsPick, b: RpsPick): 0 | 1 | 2 {
  if (a === b) return 0;
  return BEATS[a] === b ? 1 : 2;
}

export function randomPick(rng: () => number): RpsPick {
  const picks: RpsPick[] = ["rock", "paper", "scissors"];
  return picks[Math.floor(rng() * picks.length) % picks.length] ?? "rock";
}
