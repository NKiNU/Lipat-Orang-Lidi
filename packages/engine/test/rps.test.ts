import { describe, expect, it } from "vitest";
import { isRpsPick, randomPick, rpsResult } from "../src/rps.js";
import { mulberry32 } from "./helpers.js";

describe("rpsResult", () => {
  it("knows the three outcomes", () => {
    expect(rpsResult("rock", "scissors")).toBe(1);
    expect(rpsResult("scissors", "rock")).toBe(2);
    expect(rpsResult("paper", "rock")).toBe(1);
    expect(rpsResult("paper", "scissors")).toBe(2);
    expect(rpsResult("scissors", "paper")).toBe(1);
  });

  it("calls a tie", () => {
    expect(rpsResult("rock", "rock")).toBe(0);
    expect(rpsResult("paper", "paper")).toBe(0);
    expect(rpsResult("scissors", "scissors")).toBe(0);
  });
});

describe("randomPick", () => {
  it("only ever returns a legal pick", () => {
    const rng = mulberry32(11);
    for (let i = 0; i < 200; i++) {
      expect(isRpsPick(randomPick(rng))).toBe(true);
    }
  });
});
