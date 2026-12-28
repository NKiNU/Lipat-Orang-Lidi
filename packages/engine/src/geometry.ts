import { ARENA, DIVIDER_X, EDGE_MARGIN, HIT_CENTER_Y, HIT_RADIUS } from "./constants.js";
import type { Seat, StrawMan, Point } from "./types.js";

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Folding the sheet maps a point in one half onto the other.
 * The operation is its own inverse: mirror(mirror(p)) === p.
 */
export const mirrorPoint = (p: Point): Point => ({ x: ARENA.width - p.x, y: p.y });

export interface HalfBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function halfBounds(seat: Seat, margin: number = EDGE_MARGIN): HalfBounds {
  const minY = margin;
  const maxY = ARENA.height - margin;
  if (seat === "A") {
    return { minX: margin, maxX: DIVIDER_X - margin, minY, maxY };
  }
  return { minX: DIVIDER_X + margin, maxX: ARENA.width - margin, minY, maxY };
}

export function inHalf(seat: Seat, p: Point, margin: number = EDGE_MARGIN): boolean {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  const b = halfBounds(seat, margin);
  return p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
}

/**
 * A dot knocks over at most one straw man: the nearest standing one inside
 * the hit radius. The circle is centred on the torso, so a dot that visibly
 * lands on the drawn figure counts. Ties go to the first one in list order.
 */
export function resolveHit(targets: readonly StrawMan[], point: Point): StrawMan | null {
  let best: StrawMan | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const target of targets) {
    if (!target.standing) continue;
    const d = distance({ x: target.x, y: target.y + HIT_CENTER_Y }, point);
    if (d <= HIT_RADIUS && d < bestDistance) {
      best = target;
      bestDistance = d;
    }
  }
  return best;
}

export function standing(strawmen: readonly StrawMan[]): StrawMan[] {
  return strawmen.filter((s) => s.standing);
}

export function aliveCount(strawmen: readonly StrawMan[]): number {
  return standing(strawmen).length;
}
