import { MIN_SPACING } from "./constants.js";
import { distance, halfBounds, inHalf } from "./geometry.js";
import type { ActionResult, Point, Seat, StrawMan } from "./types.js";
import { fail, ok } from "./types.js";

export function validatePlacement(
  strawmen: readonly StrawMan[],
  seat: Seat,
  p: Point,
  ignoreId?: string,
): ActionResult {
  if (!inHalf(seat, p)) return fail("outside your half");
  for (const s of strawmen) {
    if (s.id === ignoreId) continue;
    if (distance(s, p) < MIN_SPACING) return fail("too close to another straw man");
  }
  return ok;
}

/**
 * Rejection sampling inside the legal half, with a deterministic grid
 * fallback so auto-fill can never dead-end.
 */
export function randomLegalPlacement(
  seat: Seat,
  strawmen: readonly StrawMan[],
  rng: () => number,
): Point {
  const b = halfBounds(seat);
  for (let attempt = 0; attempt < 400; attempt++) {
    const p: Point = {
      x: b.minX + rng() * (b.maxX - b.minX),
      y: b.minY + rng() * (b.maxY - b.minY),
    };
    if (validatePlacement(strawmen, seat, p).ok) return p;
  }
  for (let x = b.minX; x <= b.maxX; x += MIN_SPACING / 2) {
    for (let y = b.minY; y <= b.maxY; y += MIN_SPACING / 2) {
      const p = { x, y };
      if (validatePlacement(strawmen, seat, p).ok) return p;
    }
  }
  throw new Error("no legal placement available");
}
