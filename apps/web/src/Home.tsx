import { useState } from "react";
import type { Difficulty, GameApi } from "./useGame";
import { validName } from "./useGame";

function MiniMan({ x, y, colour, tilt = 0 }: { x: number; y: number; colour: string; tilt?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt})`} stroke={colour} strokeWidth={2.6} strokeLinecap="round" fill="none">
      <ellipse cy={1} rx={11} ry={3.5} strokeDasharray="2 4" opacity={0.4} />
      <circle cy={-26} r={4.5} />
      <line y1={-21.5} y2={-9} />
      <line x1={-7} y1={-17} x2={7} y2={-17} />
      <line y1={-9} x2={-5.5} y2={0} />
      <line y1={-9} x2={5.5} y2={0} />
    </g>
  );
}

function Vignette() {
  return (
    <svg viewBox="0 0 360 170" className="vignette" aria-hidden>
      <rect x="1" y="1" width="358" height="168" rx="12" fill="#fffdf6" stroke="#e2d6bf" />
      <line x1="180" y1="12" x2="180" y2="158" stroke="#c9bca6" strokeWidth="1.6" strokeDasharray="6 6" />
      <MiniMan x={52} y={134} colour="#2f6f8f" tilt={-6} />
      <MiniMan x={92} y={142} colour="#2f6f8f" tilt={4} />
      <MiniMan x={130} y={132} colour="#2f6f8f" tilt={-2} />
      <MiniMan x={230} y={136} colour="#bc5f2c" tilt={5} />
      <MiniMan x={270} y={144} colour="#bc5f2c" tilt={-5} />
      <MiniMan x={310} y={132} colour="#bc5f2c" tilt={2} />
      <circle cx="120" cy="58" r="6" fill="#2a2620" />
      <circle cx="120" cy="58" r="12" fill="none" stroke="#2a2620" strokeWidth="1.4" opacity="0.35" />
      <path d="M 132 50 Q 180 18 216 48" fill="none" stroke="#2a2620" strokeWidth="1.6" strokeDasharray="4 5" opacity="0.55" />
      <circle cx="240" cy="58" r="6" fill="none" stroke="#2a2620" strokeWidth="1.6" strokeDasharray="3 3" opacity="0.55" />
      <text x="180" y="26" textAnchor="middle" className="vignette-label">
        fold
      </text>
    </svg>
  );
}

export function Home({ api }: { api: GameApi }) {
  const fromUrl = new URLSearchParams(location.search).get("room")?.toUpperCase() ?? "";
  const [mode, setMode] = useState<"create" | "join">(fromUrl ? "join" : "create");
  const [code, setCode] = useState(fromUrl);
  const [busy, setBusy] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const nameOk = validName(api.name);

  const create = async () => {
    setBusy(true);
    await api.createRoom();
    setBusy(false);
  };

  const playComputer = async () => {
    setBusy(true);
    await api.playComputer(difficulty);
    setBusy(false);
  };

  return (
    <main className="home">
      <header className="hero">
        <p className="eyebrow">a two-player paper game</p>
        <h1>
          Lipat
          <br />
          Orang Lidi
        </h1>
        <p className="tagline">Folding straw man. One sheet, two players, ten seconds to remember.</p>
      </header>

      <div className="card vignette-card">
        <Vignette />
        <p className="caption">Mark your half. Fold. The ink lands mirrored — on a straw man, if you remembered well.</p>
      </div>

      <div className="card setup">
        <label className="field">
          <span className="field-label">Your name</span>
          <input
            value={api.name}
            onChange={(event) => api.setName(event.target.value)}
            placeholder="e.g. kin"
            maxLength={16}
            autoComplete="nickname"
            spellCheck={false}
          />
          <span className="field-hint">3–16 letters, numbers or _</span>
        </label>

        {fromUrl ? (
          <div className="join-row">
            <input
              className="code-input"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5))}
              placeholder="CODE"
              maxLength={5}
              autoCapitalize="characters"
              spellCheck={false}
              aria-label="Room code"
            />
            <button className="btn primary" disabled={!nameOk || code.length !== 5} onClick={() => api.joinRoom(code)}>
              Join
            </button>
          </div>
        ) : (
          <>
            <div className="versus-row">
              <span className="field-label">Computer</span>
              <div className="seg" role="group" aria-label="Difficulty">
                {(["easy", "normal", "hard"] as Difficulty[]).map((level) => (
                  <button
                    key={level}
                    className={difficulty === level ? "on" : ""}
                    onClick={() => setDifficulty(level)}
                    type="button"
                  >
                    {level[0]!.toUpperCase() + level.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            <button className="btn primary wide" disabled={!nameOk || busy} onClick={() => void playComputer()}>
              {busy ? "Dealing…" : "Play the computer"}
            </button>

            <div className="or">
              <span>or play a friend</span>
            </div>

            {mode === "create" ? (
              <button className="btn wide" disabled={!nameOk || busy} onClick={() => void create()}>
                {busy ? "Opening a room…" : "Create a room"}
              </button>
            ) : (
              <div className="join-row">
                <input
                  className="code-input"
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5))}
                  placeholder="CODE"
                  maxLength={5}
                  autoCapitalize="characters"
                  spellCheck={false}
                  aria-label="Room code"
                />
                <button className="btn primary" disabled={!nameOk || code.length !== 5} onClick={() => api.joinRoom(code)}>
                  Join
                </button>
              </div>
            )}

            <button className="linkish" onClick={() => setMode(mode === "create" ? "join" : "create")}>
              {mode === "create" ? "I have a room code" : "Create a room instead"}
            </button>
          </>
        )}
      </div>

      <ol className="steps">
        <li>
          <span>
            <strong>Place.</strong> Five straw men, anywhere on your half, hidden.
          </span>
        </li>
        <li>
          <span>
            <strong>Memorise.</strong> Both sides open for ten seconds. Then their half is covered.
          </span>
        </li>
        <li>
          <span>
            <strong>Fold.</strong> Mark a dot, fold the sheet, knock their straw men down. Five lives each.
          </span>
        </li>
      </ol>
    </main>
  );
}
