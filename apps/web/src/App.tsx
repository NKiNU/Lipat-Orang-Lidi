import { useEffect, useState } from "react";
import { Game } from "./Game";
import { Home } from "./Home";
import { Room } from "./Room";
import { useGame } from "./useGame";

function Connecting({ label, onLeave }: { label: string; onLeave: () => void }) {
  return (
    <main className="room">
      <div className="card room-card">
        <p className="eyebrow">joining</p>
        <h1 className="room-code">{label}</h1>
        <div className="waiting-line">
          <span className="pulse" />
          Connecting to the sheet…
        </div>
        <button className="linkish" onClick={onLeave}>
          Back
        </button>
      </div>
    </main>
  );
}

export default function App() {
  const api = useGame();
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!api.error) return;
    setToast(api.error);
    const timer = window.setTimeout(() => {
      setToast(null);
      api.dismissError();
    }, 3800);
    return () => window.clearTimeout(timer);
  }, [api.error]);

  let screen = null;
  if (!api.code) {
    screen = <Home api={api} />;
  } else if (!api.view) {
    screen = <Connecting label={api.code} onLeave={api.leave} />;
  } else if (!api.players?.A || !api.players?.B) {
    screen = <Room api={api} />;
  } else {
    screen = <Game api={api} />;
  }

  return (
    <div className="app">
      {screen}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
