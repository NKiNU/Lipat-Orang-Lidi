/**
 * M1 review harness: plays complete matches headlessly with two bots that can
 * only shoot at what they remember from the memorise / reveal phases.
 *
 *   npm run sim
 *   npm run sim -- 7 42 2026
 *   npm run sim -- --stats 300
 */
import { ARENA, DURATION, STRAW_MEN_PER_PLAYER } from "../constants.js";
import { Game } from "../engine.js";
import { MemoryBot } from "../bot.js";
import { mulberry32 } from "../rng.js";
import type { Point, RpsPick, Seat } from "../types.js";

const SEATS: Seat[] = ["A", "B"];

const fmt = (p: Point | null): string =>
  p ? `(${Math.round(p.x)},${Math.round(p.y)})` : "(none)";

export interface MatchSummary {
  seed: number;
  winner: Seat;
  turns: number;
  hits: Record<Seat, number>;
  shots: Record<Seat, number>;
  starter: Seat | null;
  lines: string[];
}

export function playMatch(seed: number): MatchSummary {
  const game = new Game({ rng: mulberry32(seed) });
  const bots: Record<Seat, MemoryBot> = {
    A: new MemoryBot("A", mulberry32(seed + 101)),
    B: new MemoryBot("B", mulberry32(seed + 202)),
  };
  const lines: string[] = [`── seed ${seed} ──────────────────────────────`];
  const hits: Record<Seat, number> = { A: 0, B: 0 };
  const shots: Record<Seat, number> = { A: 0, B: 0 };
  let starter: Seat | null = null;
  let turnNo = 0;
  let guard = 0;

  while (game.state.phase !== "over" && guard++ < 500) {
    const phase = game.state.phase;

    if (phase === "placement") {
      for (const seat of SEATS) {
        for (let i = 0; i < STRAW_MEN_PER_PLAYER; i++) {
          let placed = false;
          for (let attempt = 0; attempt < 60 && !placed; attempt++) {
            placed = game.place(seat, bots[seat].placement(i, game.state.players[seat].strawmen)).ok;
          }
          if (!placed) throw new Error(`seed ${seed}: could not place for ${seat}`);
        }
        const ready = game.setReady(seat, true);
        if (!ready.ok) throw new Error(`seed ${seed}: ${ready.error}`);
      }
      lines.push("place      A 5 · B 5 — both ready, nothing visible");
      continue;
    }

    if (phase === "memorise") {
      for (const seat of SEATS) bots[seat].observe(game.viewFor(seat));
      game.tick(DURATION.memorise);
      lines.push("memorise   10 s — one look at the whole sheet, then covered");
      continue;
    }

    if (phase === "rps") {
      const picks: Record<Seat, RpsPick> = {
        A: bots.A.chooseRps(),
        B: bots.B.chooseRps(),
      };
      game.pickRps("A", picks.A);
      game.pickRps("B", picks.B);
      if (game.state.phase === "rps") {
        lines.push(`rps        A ${picks.A} · B ${picks.B} — tie, again`);
      } else {
        starter ??= game.state.turn;
        lines.push(`rps        A ${picks.A} · B ${picks.B} → ${game.state.turn} marks first`);
      }
      continue;
    }

    if (phase === "turn") {
      const seat = game.state.turn;
      const dot = bots[seat].aim() ?? bots[seat].blindShot();
      const placed = game.placeDot(seat, dot);
      if (!placed.ok) throw new Error(`seed ${seed}: ${placed.error}`);
      const committed = game.commit(seat);
      if (!committed.ok) throw new Error(`seed ${seed}: ${committed.error}`);

      const shot = game.state.lastShot;
      turnNo += 1;
      shots[seat] += 1;
      if (shot?.hit) hits[seat] += 1;
      lines.push(
        `turn ${String(turnNo).padStart(2)}    ${seat} ${fmt(shot?.dot ?? null)} → ${fmt(shot?.mirrored ?? null)}  ` +
          `${shot?.hit ? "HIT " + shot.targetId : "MISS"}   A ${game.lives("A")} · B ${game.lives("B")}`,
      );
      continue;
    }

    if (phase === "reveal") {
      for (const seat of SEATS) bots[seat].observe(game.viewFor(seat));
      game.tick(DURATION.reveal);
      continue;
    }
  }

  if (game.state.phase !== "over") throw new Error(`match ${seed} did not finish`);

  const winner = game.state.winner ?? "A";
  const loser = winner === "A" ? "B" : "A";
  lines.push(
    `over       ${winner} wins with ${game.lives(winner)} standing (${loser} ${game.lives(loser)}) · ` +
      `${turnNo} turns · hits A ${hits.A}/${shots.A}, B ${hits.B}/${shots.B}`,
  );

  return { seed, winner, turns: turnNo, hits, shots, starter, lines };
}

function main(): void {
  const args = process.argv.slice(2);

  if (args[0] === "--stats") {
    const count = Math.min(1000, Number(args[1] ?? 200) || 200);
    let turns = 0;
    let shots = 0;
    let hits = 0;
    let starterWins = 0;
    let counted = 0;
    for (let seed = 1; seed <= count; seed++) {
      const m = playMatch(seed);
      turns += m.turns;
      shots += m.shots.A + m.shots.B;
      hits += m.hits.A + m.hits.B;
      if (m.starter) {
        counted += 1;
        if (m.starter === m.winner) starterWins += 1;
      }
    }
    console.log(
      `${count} matches · avg ${(turns / count).toFixed(1)} turns · ` +
        `hit rate ${Math.round((hits / shots) * 100)}% · ` +
        `first-mover won ${starterWins}/${counted} (${Math.round((starterWins / counted) * 100)}%)`,
    );
    return;
  }

  const seeds = args.map(Number).filter((n) => Number.isFinite(n));
  const list = seeds.length > 0 ? seeds : [7, 42, 2026];

  let totalTurns = 0;
  let totalShots = 0;
  let totalHits = 0;
  let starterWins = 0;
  let countedStarter = 0;

  for (const seed of list) {
    const summary = playMatch(seed);
    console.log(summary.lines.join("\n"));
    console.log("");
    totalTurns += summary.turns;
    totalShots += summary.shots.A + summary.shots.B;
    totalHits += summary.hits.A + summary.hits.B;
    if (summary.starter) {
      countedStarter += 1;
      if (summary.starter === summary.winner) starterWins += 1;
    }
  }

  const hitRate = totalShots > 0 ? Math.round((totalHits / totalShots) * 100) : 0;
  console.log(
    `${list.length} matches · avg ${(totalTurns / list.length).toFixed(1)} turns · ` +
      `hit rate ${hitRate}% · first-mover won ${starterWins}/${countedStarter}`,
  );
  console.log(`arena ${ARENA.width}×${ARENA.height} · hit radius 30 · 5 lives each`);
}

main();
