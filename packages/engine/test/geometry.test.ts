import { describe, expect, it } from "vitest";
import { DIVIDER_X, HIT_CENTER_Y, HIT_RADIUS } from "../src/constants.js";
import { inHalf, mirrorPoint, resolveHit } from "../src/geometry.js";
import type { StrawMan } from "../src/types.js";

const man = (id: string, x: number, y: number, standing = true): StrawMan => ({
  id,
  x,
  y,
  standing,
});

describe("mirrorPoint", () => {
  it("is its own inverse", () => {
    for (const point of [
      { x: 0, y: 0 },
      { x: 123.4, y: 567.8 },
      { x: 499, y: 750 },
    ]) {
      const back = mirrorPoint(mirrorPoint(point));
      expect(back.x).toBeCloseTo(point.x, 10);
      expect(back.y).toBeCloseTo(point.y, 10);
    }
  });

  it("always crosses the divider", () => {
    for (const x of [40, 200, 499.9]) {
      expect(mirrorPoint({ x, y: 300 }).x).toBeGreaterThan(DIVIDER_X);
    }
    for (const x of [500.1, 700, 960]) {
      expect(mirrorPoint({ x, y: 300 }).x).toBeLessThan(DIVIDER_X);
    }
  });

  it("keeps the same distance from the crease on the other side", () => {
    const p = { x: 120, y: 300 };
    const m = mirrorPoint(p);
    expect(DIVIDER_X - p.x).toBeCloseTo(m.x - DIVIDER_X);
  });
});

describe("inHalf", () => {
  it("rejects the wrong side and the outer margin", () => {
    expect(inHalf("A", { x: 100, y: 100 })).toBe(true);
    expect(inHalf("A", { x: 500, y: 100 })).toBe(false);
    expect(inHalf("A", { x: 39, y: 100 })).toBe(false);
    expect(inHalf("A", { x: 100, y: 720 })).toBe(false);
    expect(inHalf("B", { x: 900, y: 100 })).toBe(true);
    expect(inHalf("B", { x: 900, y: 100 }, 10)).toBe(true);
  });

  it("rejects non-finite coordinates", () => {
    expect(inHalf("A", { x: Number.NaN, y: 100 })).toBe(false);
  });
});

describe("resolveHit", () => {
  const targets = [man("b1", 600, 300), man("b2", 700, 300)];

  it("hits at exactly the radius and misses just outside", () => {
    const cy = 300 + HIT_CENTER_Y;
    expect(resolveHit(targets, { x: 600 + HIT_RADIUS, y: cy })?.id).toBe("b1");
    expect(resolveHit(targets, { x: 600 + HIT_RADIUS + 0.01, y: cy })).toBeNull();
  });

  it("counts a dot on the drawn body, not just at the feet", () => {
    expect(resolveHit(targets, { x: 600, y: 300 + HIT_CENTER_Y })?.id).toBe("b1");
    expect(resolveHit(targets, { x: 600, y: 262 })?.id).toBe("b1");
  });

  it("returns only the nearest standing straw man", () => {
    const close = [man("near", 600, 300), man("also-near", 600, 315)];
    expect(resolveHit(close, { x: 600, y: 265 })?.id).toBe("near");
  });

  it("ignores straw men that are already down", () => {
    const down = [man("down", 600, 300, false), man("up", 620, 300)];
    expect(resolveHit(down, { x: 600, y: 290 })?.id).toBe("up");
    expect(resolveHit([man("down", 600, 300, false)], { x: 600, y: 300 })).toBeNull();
  });
});
