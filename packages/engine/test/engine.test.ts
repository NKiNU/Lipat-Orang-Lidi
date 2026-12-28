import { describe, expect, it } from "vitest";
import { DURATION } from "../src/constants.js";
import { Game } from "../src/engine.js";
import { mirrorPoint } from "../src/geometry.js";
import { other } from "../src/types.js";
import { A_LAYOUT, B_LAYOUT, bStrawMan, enterMemorise, enterRps, enterTurn } from "./helpers.js";

describe("phases", () => {
  it("starts in placement with 45 seconds", () => {
    const game = new Game();
    expect(game.state.phase).toBe("placement");
    expect(game.state.timeLeftMs).toBe(DURATION.placement);
    expect(game.lives("A")).toBe(0);
  });

  it("refuses READY before five straw men are down", () => {
    const game = new Game();
    game.place("A", A_LAYOUT[0]!);
    const result = game.setReady("A", true);
    expect(result.ok).toBe(false);
  });

  it("starts the 10 second memorise when both are ready", () => {
    const game = enterMemorise();
    expect(game.state.phase).toBe("memorise");
    expect(game.state.timeLeftMs).toBe(DURATION.memorise);
    expect(game.lives("A")).toBe(5);
    expect(game.lives("B")).toBe(5);
  });

  it("moves to rock-paper-scissors when memorising ends", () => {
    const game = enterRps();
    expect(game.state.phase).toBe("rps");
    expect(game.state.timeLeftMs).toBe(DURATION.rps);
    expect(game.state.players.A.rpsPick).toBeNull();
  });

  it("does not skip two phases with one oversized tick", () => {
    const game = new Game();
    game.tick(10 * 60_000);
    expect(game.state.phase).toBe("memorise");
    expect(game.state.timeLeftMs).toBe(DURATION.memorise);
  });

  it("auto-fills five straw men per side on the placement timeout", () => {
    const game = new Game();
    game.tick(DURATION.placement);
    expect(game.state.phase).toBe("memorise");
    expect(game.state.players.A.strawmen).toHaveLength(5);
    expect(game.state.players.B.strawmen).toHaveLength(5);
    for (const s of game.state.players.A.strawmen) {
      expect(game.viewFor("A").self.strawmen).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: s.id })]),
      );
    }
  });

  it("only allows one dot and no more per turn", () => {
    const game = enterTurn("A");
    expect(game.placeDot("A", { x: 200, y: 200 }).ok).toBe(true);
    expect(game.placeDot("A", { x: 300, y: 300 }).ok).toBe(true);
    expect(game.state.dot).toEqual({ x: 300, y: 300 });
  });
});

describe("rock-paper-scissors", () => {
  it("lets the winner mark first", () => {
    expect(enterTurn("A").state.turn).toBe("A");
    expect(enterTurn("B").state.turn).toBe("B");
  });

  it("replays on a tie with a shorter clock and cleared picks", () => {
    const game = enterRps();
    game.pickRps("A", "rock");
    game.pickRps("B", "rock");
    expect(game.state.phase).toBe("rps");
    expect(game.state.rpsRound).toBe(2);
    expect(game.state.timeLeftMs).toBe(DURATION.rpsTie);
    expect(game.state.players.A.rpsPick).toBeNull();
    expect(game.state.players.B.rpsPick).toBeNull();
  });

  it("still resolves when the clock runs out", () => {
    const game = enterRps();
    game.tick(DURATION.rps);
    for (let i = 0; i < 5 && game.state.phase === "rps"; i++) {
      game.tick(DURATION.rpsTie);
    }
    expect(game.state.phase).toBe("turn");
    expect(game.state.players.A.rpsPick).not.toBeNull();
    expect(game.state.players.B.rpsPick).not.toBeNull();
  });

  it("refuses a second pick in the same round", () => {
    const game = enterRps();
    expect(game.pickRps("A", "rock").ok).toBe(true);
    expect(game.pickRps("A", "paper").ok).toBe(false);
  });
});

describe("marking", () => {
  it("refuses a dot on the opponent half", () => {
    const game = enterTurn("A");
    expect(game.placeDot("A", { x: 700, y: 300 }).ok).toBe(false);
    expect(game.placeDot("A", { x: 400, y: 300 }).ok).toBe(true);
  });

  it("refuses a dot from the player who is not on turn", () => {
    const game = enterTurn("A");
    expect(game.placeDot("B", { x: 700, y: 300 }).ok).toBe(false);
  });

  it("refuses to fold without a dot", () => {
    const game = enterTurn("A");
    expect(game.commit("A").ok).toBe(false);
  });

  it("knocks a straw man over and costs a life", () => {
    const game = enterTurn("A");
    const target = bStrawMan(0);
    expect(game.placeDot("A", mirrorPoint(target)).ok).toBe(true);
    expect(game.commit("A").ok).toBe(true);

    expect(game.state.phase).toBe("reveal");
    expect(game.state.lastShot?.hit).toBe(true);
    expect(game.state.lastShot?.targetId).toBe("B1");
    expect(game.lives("B")).toBe(4);
    expect(game.lives("A")).toBe(5);
  });

  it("counts a miss without touching lives", () => {
    const game = enterTurn("A");
    game.placeDot("A", { x: 50, y: 700 });
    game.commit("A");
    expect(game.state.lastShot?.hit).toBe(false);
    expect(game.lives("B")).toBe(5);
  });

  it("turns a timeout into a miss", () => {
    const game = enterTurn("A");
    game.tick(DURATION.turn);
    expect(game.state.phase).toBe("reveal");
    expect(game.state.lastShot).toMatchObject({ by: "A", hit: false, reason: "timeout", dot: null });
  });

  it("alternates the turn after the reveal", () => {
    const game = enterTurn("A");
    game.placeDot("A", { x: 50, y: 700 });
    game.commit("A");
    game.tick(DURATION.reveal);
    expect(game.state.phase).toBe("turn");
    expect(game.state.turn).toBe("B");
  });

  it("will not let the reveal be skipped instantly", () => {
    const game = enterTurn("A");
    game.placeDot("A", { x: 50, y: 700 });
    game.commit("A");
    expect(game.revealDone("A").ok).toBe(false);
    game.tick(1500);
    expect(game.revealDone("A").ok).toBe(true);
  });
});

describe("match end", () => {
  it("ends after five hits and declares the winner", () => {
    const game = enterTurn("A");
    for (let hit = 0; hit < 5; hit++) {
      if (game.state.phase === "over") break;
      expect(game.state.turn).toBe("A");

      const target = bStrawMan(hit);
      expect(game.placeDot("A", mirrorPoint(target)).ok).toBe(true);
      expect(game.commit("A").ok).toBe(true);
      game.tick(DURATION.reveal);

      if (hit < 4) {
        expect(game.state.phase).toBe("turn");
        expect(game.state.turn).toBe("B");
        // B shoots into an empty corner on purpose.
        expect(game.placeDot("B", { x: 950, y: 700 }).ok).toBe(true);
        expect(game.commit("B").ok).toBe(true);
        game.tick(DURATION.reveal);
      }
    }

    expect(game.state.phase).toBe("over");
    expect(game.state.winner).toBe("A");
    expect(game.lives("B")).toBe(0);
  });

  it("forfeits a seat", () => {
    const game = new Game();
    game.forfeit("A");
    expect(game.state.phase).toBe("over");
    expect(game.state.winner).toBe("B");
  });
});

describe("placement editing", () => {
  it("moves and removes straw men before READY", () => {
    const game = new Game();
    expect(game.place("A", { x: 100, y: 100 }).ok).toBe(true);
    expect(game.place("A", { x: 120, y: 120 }).ok).toBe(false);
    const id = game.state.players.A.strawmen[0]!.id;
    expect(game.moveStrawMan("A", id, { x: 300, y: 300 }).ok).toBe(true);
    expect(game.state.players.A.strawmen[0]).toMatchObject({ x: 300, y: 300 });
    expect(game.removeStrawMan("A", id).ok).toBe(true);
    expect(game.state.players.A.strawmen).toHaveLength(0);
  });

  it("locks editing after READY", () => {
    const game = enterMemorise();
    expect(game.place("A", { x: 100, y: 500 }).ok).toBe(false);
  });

  it("puts both seats on opposite sides", () => {
    const game = enterMemorise();
    for (const s of game.state.players.A.strawmen) expect(s.x).toBeLessThan(500);
    for (const s of game.state.players.B.strawmen) expect(s.x).toBeGreaterThan(500);
    expect(other("A")).toBe("B");
    expect(B_LAYOUT.every((p) => p.x > 500)).toBe(true);
  });
});
