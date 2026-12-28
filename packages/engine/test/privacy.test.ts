import { describe, expect, it } from "vitest";
import { Game } from "../src/engine.js";
import { mirrorPoint } from "../src/geometry.js";
import { enterMemorise, enterRps, enterTurn, placeAll, A_LAYOUT, bStrawMan } from "./helpers.js";

describe("hidden information", () => {
  it("keeps the opponent layout out of the placement payload", () => {
    const game = new Game();
    placeAll(game, "A", A_LAYOUT);

    const view = game.viewFor("A");
    expect(view.self.strawmen).toHaveLength(5);
    expect(view.opponent.strawmen).toBeNull();
    expect(view.opponent.placedCount).toBe(0);
  });

  it("shows both layouts during the memorise phase", () => {
    const game = enterMemorise();
    expect(game.viewFor("A").opponent.strawmen).toHaveLength(5);
    expect(game.viewFor("B").opponent.strawmen).toHaveLength(5);
  });

  it("covers the opponent again during rock-paper-scissors", () => {
    const game = enterRps();
    expect(game.viewFor("A").opponent.strawmen).toBeNull();
    expect(game.viewFor("B").opponent.strawmen).toBeNull();
  });

  it("keeps the opponent covered while marking", () => {
    const game = enterTurn("A");
    const a = game.viewFor("A");
    const b = game.viewFor("B");

    expect(a.opponent.strawmen).toBeNull();
    expect(b.opponent.strawmen).toBeNull();
    // You can always see your own straw men.
    expect(a.self.strawmen).toHaveLength(5);
    expect(b.self.strawmen).toHaveLength(5);
  });

  it("shows the aim dot only to the player marking", () => {
    const game = enterTurn("A");
    game.placeDot("A", { x: 300, y: 300 });
    expect(game.viewFor("A").dot).toEqual({ x: 300, y: 300 });
    expect(game.viewFor("B").dot).toBeNull();
  });

  it("unfolds the target half for the shooter only", () => {
    const game = enterTurn("A");
    game.placeDot("A", mirrorPoint(bStrawMan(0)));
    game.commit("A");

    const shooter = game.viewFor("A");
    const defender = game.viewFor("B");

    expect(shooter.opponent.strawmen).not.toBeNull();
    expect(shooter.lastShot?.hit).toBe(true);
    // B gets the result but not A's layout.
    expect(defender.opponent.strawmen).toBeNull();
    expect(defender.self.strawmen).not.toBeNull();
    expect(defender.lastShot?.hit).toBe(true);
  });

  it("hides the opponent pick until both have chosen", () => {
    const game = enterRps();
    game.pickRps("A", "rock");

    expect(game.viewFor("A").self.rpsPick).toBe("rock");
    expect(game.viewFor("A").opponent.rpsPick).toBeNull();
    expect(game.viewFor("B").opponent.rpsPick).toBeNull();

    game.pickRps("B", "scissors");
    expect(game.viewFor("A").opponent.rpsPick).toBe("scissors");
  });

  it("reveals everything once the match is over", () => {
    const game = enterTurn("A");
    game.forfeit("B");
    expect(game.viewFor("A").opponent.strawmen).not.toBeNull();
    expect(game.viewFor("B").opponent.strawmen).not.toBeNull();
  });
});
