import { DOT_MARGIN, HIT_CENTER_Y } from "./constants.js";
import { halfBounds, mirrorPoint } from "./geometry.js";
import { randomLegalPlacement } from "./placement.js";
import { clamp, gaussian } from "./rng.js";
import { randomPick } from "./rps.js";
import type { Point, RpsPick, Seat, StrawMan } from "./types.js";
import type { ClientView } from "./view.js";

interface Memory {
  x: number;
  y: number;
  standing: boolean;
}

/**
 * A player that can only act on what a real client is allowed to see.
 * Used by the headless simulation and by the server's test client — the same
 * code path a future "practice vs CPU" mode would use.
 */
export class MemoryBot {
  private memory = new Map<string, Memory>();

  constructor(
    readonly seat: Seat,
    private readonly rng: () => number,
    /** Aim error in arena units (sigma). The hit radius is 30. */
    private readonly aimSigma = 26,
  ) {}

  /** Refresh memory whenever the sheet is open in front of this seat. */
  observe(view: ClientView): void {
    const seen = view.opponent.strawmen;
    if (!seen) return;
    this.memory = new Map(seen.map((s) => [s.id, { x: s.x, y: s.y, standing: s.standing }]));
  }

  /**
   * Legal random placement, so the layout is not the same five dots every
   * game. `existing` is the seat's own straw men already on the sheet.
   */
  placement(index: number, existing: readonly StrawMan[] = []): Point {
    try {
      return randomLegalPlacement(this.seat, existing, this.rng);
    } catch {
      // Extremely unlikely: fall back to the old fixed spread.
      const spread: Array<[number, number]> = [
        [90, 110],
        [210, 110],
        [330, 110],
        [90, 330],
        [210, 330],
      ];
      const spot = spread[index] ?? [120 + index * 60, 420];
      return {
        x: spot[0] + (this.seat === "B" ? 500 : 0) + (this.rng() - 0.5) * 24,
        y: spot[1] + (this.rng() - 0.5) * 24,
      };
    }
  }

  chooseRps(): RpsPick {
    return randomPick(this.rng);
  }

  /** A dot on our own half that mirrors onto a remembered straw man. */
  aim(): Point | null {
    const targets = [...this.memory.values()].filter((t) => t.standing);
    if (targets.length === 0) return null;

    const target = targets[Math.floor(this.rng() * targets.length)];
    if (!target) return null;

    // Aim at the torso, which is where the hit circle is centred.
    const landing = mirrorPoint({ x: target.x, y: target.y + HIT_CENTER_Y });
    const bounds = halfBounds(this.seat, DOT_MARGIN);
    return {
      x: clamp(landing.x + gaussian(this.rng) * this.aimSigma, bounds.minX, bounds.maxX),
      y: clamp(landing.y + gaussian(this.rng) * this.aimSigma, bounds.minY, bounds.maxY),
    };
  }

  blindShot(): Point {
    const bounds = halfBounds(this.seat, DOT_MARGIN);
    return {
      x: bounds.minX + this.rng() * (bounds.maxX - bounds.minX),
      y: bounds.minY + this.rng() * (bounds.maxY - bounds.minY),
    };
  }

  remembered(): number {
    return [...this.memory.values()].filter((t) => t.standing).length;
  }

  /** Forget everything, e.g. at the start of a rematch. */
  forget(): void {
    this.memory.clear();
  }
}
