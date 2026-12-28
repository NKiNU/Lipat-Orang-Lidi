/**
 * Arena geometry and all tunable numbers for Lipat Orang Lidi.
 * Positions are in logical arena units; the client scales them to pixels.
 */

export const ARENA = { width: 1000, height: 750 } as const;
export const DIVIDER_X = ARENA.width / 2;

/** Straw men must sit at least this far from any arena edge. */
export const EDGE_MARGIN = 40;
/** Two straw men of the same player must be at least this far apart. */
export const MIN_SPACING = 90;
/**
 * A dot hits a straw man whose drawn figure is within this distance.
 * 2 × 38 < MIN_SPACING (90), so one dot can never fell two figures.
 */
export const HIT_RADIUS = 38;
/** The hit circle is centred on the torso, not the feet. */
export const HIT_CENTER_Y = -30;
export const STRAW_MEN_PER_PLAYER = 5;

/** A dot may not be placed right against the outer edge of the sheet. */
export const DOT_MARGIN = 10;
/** The reveal can be skipped by tapping, but not before this long. */
export const MIN_REVEAL_MS = 1500;

export const DURATION = {
  placement: 45_000,
  memorise: 10_000,
  rps: 30_000,
  rpsTie: 15_000,
  turn: 20_000,
  reveal: 5_000,
} as const;

export const RPS_TIE_MAX_ROUNDS = 20;
