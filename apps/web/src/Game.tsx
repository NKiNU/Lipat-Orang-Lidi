import { useEffect, useRef, useState, type ReactNode } from "react";
import { Arena } from "./Arena";
import type { GameApi } from "./useGame";
import type { Phase, Point, RpsPick, Seat } from "./types";
import { other } from "./types";

const COLOUR: Record<Seat, string> = { A: "#2f6f8f", B: "#bc5f2c" };
const PHASE_SECONDS: Record<Phase, number> = {
  placement: 45,
  memorise: 10,
  rps: 30,
  turn: 20,
  reveal: 5,
  over: 0,
};

const PICKS: Array<{ id: RpsPick; label: string }> = [
  { id: "rock", label: "Rock" },
  { id: "paper", label: "Paper" },
  { id: "scissors", label: "Scissors" },
];

function Lives({ count, colour }: { count: number; colour: string }) {
  return (
    <span className="lives" aria-label={`${count} lives`}>
      {Array.from({ length: 5 }, (_, i) => (
        <i key={i} style={{ background: i < count ? colour : "transparent", borderColor: colour }} />
      ))}
    </span>
  );
}

export function Game({ api }: { api: GameApi }) {
  const view = api.view;
  const players = api.players;
  if (!view || !players) return null;

  const you = view.you;
  const them = other(you);
  const opponent = view.opponent;
  const self = view.self;
  const nameOf = (seat: Seat): string => players[seat]?.name ?? (seat === you ? "you" : "them");

  // Local countdown anchored to the last server snapshot, so a phase change
  // never inherits the previous phase's clock.
  const [now, setNow] = useState(() => Date.now());
  const snapshotAt = useRef(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    snapshotAt.current = Date.now();
  }, [view.timeLeftMs, view.phase, view.turn]);
  const ms = Math.max(0, view.timeLeftMs - Math.max(0, now - snapshotAt.current));

  const [full, setFull] = useState(false);
  useEffect(() => {
    const sync = () => {
      const active = document.fullscreenElement !== null;
      setFull(active);
      document.body.classList.toggle("focus", active);
    };
    document.addEventListener("fullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.body.classList.remove("focus");
    };
  }, []);

  const toggleFull = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // iPhone Safari has no page fullscreen: fall back to a roomier layout.
      const next = !document.body.classList.contains("focus");
      document.body.classList.toggle("focus", next);
      setFull(next);
    }
  };

  const [toss, setToss] = useState<string | null>(null);
  const previousPhase = useRef<Phase>(view.phase);
  useEffect(() => {
    const previous = previousPhase.current;
    previousPhase.current = view.phase;
    if (view.phase === "turn" && previous === "rps") {
      setToss(view.turn === you ? "You won the toss — you mark first" : "They won the toss — they mark first");
      const timer = window.setTimeout(() => setToss(null), 3200);
      return () => window.clearTimeout(timer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.phase]);

  const [canContinue, setCanContinue] = useState(false);
  useEffect(() => {
    if (view.phase !== "reveal") {
      setCanContinue(false);
      return;
    }
    setCanContinue(false);
    const timer = window.setTimeout(() => setCanContinue(true), 1600);
    return () => window.clearTimeout(timer);
  }, [view.phase, view.lastShot?.by]);

  const onPoint = (point: Point) => {
    if (view.phase === "placement") {
      const mine = self.strawmen ?? [];
      if (mine.length >= 5) {
        const near = mine.find((s) => Math.hypot(s.x - point.x, s.y - point.y) < 48);
        if (near) api.actions.remove(near.id);
        return;
      }
      if (mine.some((s) => Math.hypot(s.x - point.x, s.y - point.y) < 90)) return;
      api.actions.place(point.x, point.y);
      return;
    }
    if (view.phase === "turn" && view.turn === you) {
      api.actions.dot(point.x, point.y);
    }
  };

  const interactive =
    view.phase === "placement" || (view.phase === "turn" && view.turn === you);

  const seconds = Math.ceil(ms / 1000);
  const total = PHASE_SECONDS[view.phase] * 1000;
  const progress = total > 0 ? Math.max(0, Math.min(1, ms / total)) : 0;
  const yourTurn = view.phase === "turn" && view.turn === you;
  const revealing = view.phase === "reveal";

  let panel: ReactNode = null;

  if (view.phase === "placement") {
    const count = self.strawmen?.length ?? 0;
    panel = (
      <>
        <div className="panel-head">
          <h2>Place your straw men</h2>
          <span className="muted">{count} / 5 · {seconds}s</span>
        </div>
        <p className="hint">
          {count < 5
            ? "Tap or drag on your half. Spread them out."
            : "Tap one to pick it up, or lock them in."}
        </p>
        <button
          className="btn primary"
          disabled={count < 5 || self.ready}
          onClick={() => api.actions.ready(true)}
        >
          {self.ready ? "Ready — waiting" : "I'm ready"}
        </button>
      </>
    );
  } else if (view.phase === "memorise") {
    panel = (
      <>
        <div className="panel-head">
          <h2>Memorise the sheet</h2>
          <span className="big-count">{seconds}</span>
        </div>
        <p className="hint">
          Both layouts, one look. After this the other half is covered and you shoot from memory.
        </p>
      </>
    );
  } else if (view.phase === "rps") {
    panel = (
      <>
        <div className="panel-head">
          <h2>Who marks first?</h2>
          <span className="muted">{view.rpsRound > 1 ? `round ${view.rpsRound}` : "rock · paper · scissors"}</span>
        </div>
        <div className="picks">
          {PICKS.map((pick) => (
            <button
              key={pick.id}
              className={`pick ${self.rpsPick === pick.id ? "chosen" : ""}`}
              disabled={self.rpsPick !== null}
              onClick={() => api.actions.rps(pick.id)}
            >
              {pick.label}
            </button>
          ))}
        </div>
        <p className="hint">
          {self.rpsPick ? `You picked ${self.rpsPick}. Waiting for ${nameOf(them)}…` : "Secret picks. Ties go again."}
        </p>
      </>
    );
  } else if (view.phase === "turn") {
    panel = (
      <>
        <div className="panel-head">
          <h2>{yourTurn ? "Your turn" : `${nameOf(them)} is marking`}</h2>
          <span className="big-count">{seconds}</span>
        </div>
        <p className="hint">
          {yourTurn
            ? view.dot
              ? "Happy with the dot? Fold the sheet."
              : "Drag to aim — the ink floats above your finger. It lands mirrored."
            : "Watch their half. Your straw men are safe until the fold."}
        </p>
        {yourTurn && (
          <div className="row">
            <button className="btn primary" disabled={!view.dot} onClick={() => api.actions.fold()}>
              Fold
            </button>
            {view.dot && (
              <button className="btn ghost" onClick={() => api.actions.clear()}>
                Clear
              </button>
            )}
          </div>
        )}
      </>
    );
  } else if (revealing && view.lastShot) {
    const shot = view.lastShot;
    panel = (
      <>
        <div className="panel-head">
          <h2 className={shot.hit ? "hit-text" : ""}>
            {shot.reason === "timeout" ? "No dot in time" : shot.hit ? "Hit" : "Miss"}
          </h2>
          <span className="muted">{shot.by === you ? "your shot" : "their shot"}</span>
        </div>
        <p className="hint">
          {shot.hit
            ? `A straw man falls. ${nameOf(other(shot.by))} has ${other(shot.by) === you ? self.lives : opponent.lives} left.`
            : "The ink lands on bare paper."}
        </p>
        <button className="btn primary" disabled={!canContinue} onClick={() => api.actions.cont()}>
          Continue
        </button>
      </>
    );
  }

  return (
    <div className="game">
      <header className="topbar">
        <button className="chip" onClick={api.leave} title="Leave the room">
          ← {api.code}
        </button>
        <div className="top-right">
          <span className={`link-state ${api.status}`}>
            {api.status === "open" ? "live" : api.status === "connecting" ? "connecting…" : "reconnecting…"}
          </span>
          <button
            className="icon-btn"
            onClick={() => void toggleFull()}
            aria-label={full ? "Exit full screen" : "Full screen"}
            title={full ? "Exit full screen" : "Full screen"}
            type="button"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <path d="M1 5V1h4M9 1h4v4M13 9v4H9M5 13H1V9" />
            </svg>
          </button>
        </div>
      </header>

      <div className="hud">
        <div className={`player ${view.turn === you && view.phase === "turn" ? "active" : ""}`}>
          <span className="dot-mark" style={{ background: COLOUR[you] }} />
          <span className="player-name">{nameOf(you)} <em>you</em></span>
          <Lives count={self.lives} colour={COLOUR[you]} />
        </div>
        <div className={`player ${view.turn === them && view.phase === "turn" ? "active" : ""}`}>
          <span className="dot-mark" style={{ background: COLOUR[them] }} />
          <span className="player-name">{nameOf(them)}</span>
          <Lives count={opponent.lives} colour={COLOUR[them]} />
        </div>
      </div>

      <div className="half-labels">
        <span>
          {you === "A" ? "Your half" : "Their half"}
          {you === "B" && opponent.strawmen === null && <em> · covered</em>}
        </span>
        <span>
          {you === "B" ? "Your half" : "Their half"}
          {you === "A" && opponent.strawmen === null && <em> · covered</em>}
        </span>
      </div>

      <div className="sheet-wrap">
        <Arena view={view} onPoint={interactive ? onPoint : undefined} highlightHalf={interactive} />
      </div>

      {view.phase !== "over" && (
        <div className="timer" aria-hidden>
          <span style={{ width: `${progress * 100}%` }} />
        </div>
      )}

      <section className="panel">
        {toss && <p className="commentary">{toss}</p>}
        {panel}
      </section>

      {view.phase === "over" && (
        <div className="overlay">
          <div className="result">
            <p className="eyebrow">match over</p>
            <h2>{view.winner === you ? "You win" : "You lose"}</h2>
            <p className="muted">
              {self.lives} straw men standing · {opponent.lives} for {nameOf(them)}
            </p>
            {api.rematch?.votes.includes(them) && !api.rematch.you && (
              <p className="hint">{nameOf(them)} wants a rematch.</p>
            )}
            <button className="btn primary" disabled={api.rematch?.you} onClick={() => api.actions.rematch()}>
              {api.rematch?.you ? "Waiting…" : "Rematch"}
            </button>
            <button className="btn ghost" onClick={api.leave}>
              Leave
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
