import { describe, expect, it } from "vitest";
import { MIN_SPACING } from "../src/constants.js";
import { randomLegalPlacement, validatePlacement } from "../src/placement.js";
import type { StrawMan } from "../src/types.js";
import { mulberry32 } from "./helpers.js";

const existing: StrawMan[] = [{ id: "a1", x: 200, y: 200, standing: true }];

describe("validatePlacement", () => {
  it("accepts a legal point", () => {
    expect(validatePlacement(existing, "A", { x: 100, y: 100 })).toEqual({ ok: true });
  });

  it("rejects points on the opponent half", () => {
    const result = validatePlacement(existing, "A", { x: 700, y: 200 });
    expect(result.ok).toBe(false);
  });

  it("rejects points outside the edge margin", () => {
    expect(validatePlacement([], "A", { x: 20, y: 200 }).ok).toBe(false);
    expect(validatePlacement([], "B", { x: 980, y: 200 }).ok).toBe(false);
  });

  it("enforces the minimum spacing, but allows exactly the minimum", () => {
    expect(validatePlacement(existing, "A", { x: 200 + MIN_SPACING - 0.1, y: 200 }).ok).toBe(false);
    expect(validatePlacement(existing, "A", { x: 200 + MIN_SPACING, y: 200 }).ok).toBe(true);
  });

  it("can ignore the straw man being moved", () => {
    const result = validatePlacement(existing, "A", { x: 210, y: 200 }, "a1");
    expect(result.ok).toBe(true);
  });
});

describe("randomLegalPlacement", () => {
  it("always returns a legal point, five times over", () => {
    const rng = mulberry32(7);
    const placed: StrawMan[] = [];
    for (let i = 0; i < 5; i++) {
      const p = randomLegalPlacement("A", placed, rng);
      expect(validatePlacement(placed, "A", p).ok).toBe(true);
      placed.push({ id: `a${i}`, x: p.x, y: p.y, standing: true });
    }
    expect(placed).toHaveLength(5);
  });
});
