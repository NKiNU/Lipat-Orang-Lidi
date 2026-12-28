import { MemoryBot, type Game, type Seat } from "@lol/engine";

export type Difficulty = "easy" | "normal" | "hard";

export const isDifficulty = (value: unknown): value is Difficulty =>
  value === "easy" || value === "normal" || value === "hard";

interface Tuning {
  /** Aim error in arena units. The hit radius is 30. */
  sigma: number;
  /** Pause between actions, so the computer feels like a player. */
  pace: number;
}

const TUNING: Record<Difficulty, Tuning> = {
  easy: { sigma: 58, pace: 1200 },
  normal: { sigma: 30, pace: 850 },
  hard: { sigma: 18, pace: 520 },
};

/**
 * Drives one seat with the same memory bot the headless simulation uses.
 * It only ever reads `game.viewFor(seat)`, so it cannot cheat: during a turn
 * the opponent's half is not in the view.
 */
export class CpuPlayer {
  readonly bot: MemoryBot;
  private readonly pace: number;
  private nextAt = 0;

  constructor(
    readonly seat: Seat,
    difficulty: Difficulty,
    rng: () => number,
    /** Matches the room's clock multiplier so tests stay fast. */
    speed = 1,
  ) {
    const tuning = TUNING[difficulty];
    this.pace = tuning.pace / Math.max(1, speed);
    this.bot = new MemoryBot(seat, rng, tuning.sigma);
  }

  update(game: Game, now: number): void {
    this.bot.observe(game.viewFor(this.seat));
    if (now < this.nextAt) return;

    const state = game.state;
    const mine = state.players[this.seat];

    if (state.phase === "placement") {
      if (mine.strawmen.length < 5) {
        const placed = game.place(this.seat, this.bot.placement(mine.strawmen.length, mine.strawmen));
        this.nextAt = now + (placed.ok ? this.pace : 150);
        return;
      }
      if (!mine.ready) {
        game.setReady(this.seat, true);
        this.nextAt = now + this.pace;
      }
      return;
    }

    if (state.phase === "rps") {
      if (!mine.rpsPick) {
        game.pickRps(this.seat, this.bot.chooseRps());
        this.nextAt = now + this.pace;
      }
      return;
    }

    if (state.phase === "turn" && state.turn === this.seat) {
      if (!state.dot) {
        game.placeDot(this.seat, this.bot.aim() ?? this.bot.blindShot());
        this.nextAt = now + this.pace;
        return;
      }
      game.commit(this.seat);
      this.nextAt = now + this.pace;
    }
  }

  forget(): void {
    this.bot.forget();
  }
}
