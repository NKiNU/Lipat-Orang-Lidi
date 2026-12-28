import { useState } from "react";
import type { GameApi } from "./useGame";
import { other } from "./types";

export function Room({ api }: { api: GameApi }) {
  const [copied, setCopied] = useState(false);
  const you = api.seat;
  if (!you || !api.players) return null;

  const them = other(you);
  const opponent = api.players[them];
  const link = `${location.origin}${location.pathname}?room=${api.code}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="room">
      <div className="card room-card">
        <p className="eyebrow">room code</p>
        <h1 className="room-code">{api.code}</h1>
        <p className="hint">Give this code to the other player. The sheet stays shut until they join.</p>

        <div className="share">
          <code>{link.replace(/^https?:\/\//, "")}</code>
          <button className="btn small" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>

        <ul className="seats">
          <li>
            <span className="dot-mark" data-colour={you} />
            <span className="seat-name">{api.players[you]?.name ?? "you"}</span>
            <span className="seat-state">you</span>
          </li>
          <li className={opponent ? "" : "waiting"}>
            <span className="dot-mark" data-colour={them} />
            <span className="seat-name">{opponent?.name ?? "waiting for opponent"}</span>
            <span className="seat-state">{opponent ? "joined" : "…"}</span>
          </li>
        </ul>

        <div className="waiting-line">
          <span className="pulse" />
          {opponent ? "Starting…" : "Waiting for the other player"}
        </div>

        <button className="linkish" onClick={api.leave}>
          Leave room
        </button>
      </div>
    </main>
  );
}
