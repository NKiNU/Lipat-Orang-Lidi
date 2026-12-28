import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { ClientView, Point, Seat, StrawMan as StrawManData } from "./types";
import { ARENA, HIT, other } from "./types";

const COLOUR: Record<Seat, string> = { A: "#2f6f8f", B: "#bc5f2c" };
const HALF: Record<Seat, number> = { A: 0, B: 500 };

function StrawMan({
  strawman,
  colour,
  radius = false,
}: {
  strawman: StrawManData;
  colour: string;
  radius?: boolean;
}) {
  const fallen = !strawman.standing;
  return (
    <g transform={`translate(${strawman.x} ${strawman.y})`}>
      {radius && !fallen && (
        <circle
          cy={HIT.centerY}
          r={HIT.radius}
          fill={colour}
          fillOpacity={0.05}
          stroke={colour}
          strokeWidth={2}
          strokeDasharray="5 6"
          opacity={0.5}
        />
      )}
      <ellipse rx={26} ry={8} cy={2} fill="none" stroke={colour} strokeWidth={2} strokeDasharray="3 5" opacity={0.35} />
      <g
        transform={fallen ? "rotate(-74) translate(-4 0)" : undefined}
        opacity={fallen ? 0.32 : 1}
        style={fallen ? { transition: "opacity .4s ease" } : undefined}
      >
        <circle cy={-62} r={10} fill="none" stroke={colour} strokeWidth={4} />
        <line x1={0} y1={-52} x2={0} y2={-22} stroke={colour} strokeWidth={4} strokeLinecap="round" />
        <line x1={-17} y1={-41} x2={17} y2={-41} stroke={colour} strokeWidth={4} strokeLinecap="round" />
        <line x1={0} y1={-22} x2={-12} y2={0} stroke={colour} strokeWidth={4} strokeLinecap="round" />
        <line x1={0} y1={-22} x2={12} y2={0} stroke={colour} strokeWidth={4} strokeLinecap="round" />
      </g>
    </g>
  );
}

interface ArenaProps {
  view: ClientView;
  onPoint?: (point: Point) => void;
  highlightHalf?: boolean;
}

export function Arena({ view, onPoint, highlightHalf = false }: ArenaProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const you = view.you;
  const them = other(you);
  const lastShot = view.lastShot;
  const revealing = view.phase === "reveal" && lastShot !== null;
  const target = revealing && lastShot ? other(lastShot.by) : null;

  // The fold: the shooter's half lifts over the crease, the target is under it.
  const [lifted, setLifted] = useState(false);
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    if (view.phase !== "reveal") {
      setLifted(false);
      setOpened(false);
      return;
    }
    setLifted(false);
    setOpened(false);
    const raf = requestAnimationFrame(() => setLifted(true));
    const timer = window.setTimeout(() => setOpened(true), 620);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [view.phase, lastShot?.by]);

  // Drag-to-aim. On touch the ink floats above the finger so it is not hidden;
  // with a mouse the point stays exactly under the cursor.
  const [aim, setAim] = useState<Point | null>(null);
  const aimRef = useRef<Point | null>(null);
  const draggingRef = useRef(false);

  const liftPx = 30;

  const toArena = (event: ReactPointerEvent<SVGSVGElement>): { point: Point; scale: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0) return null;
    const scale = rect.width / ARENA.width;
    return {
      point: {
        x: (event.clientX - rect.left) / scale,
        y: (event.clientY - rect.top) / scale,
      },
      scale,
    };
  };

  const clampAim = (p: Point): Point => {
    const margin = view.phase === "placement" ? 40 : 10;
    const minX = you === "A" ? margin : 500 + margin;
    const maxX = you === "A" ? 500 - margin : ARENA.width - margin;
    return {
      x: Math.min(maxX, Math.max(minX, p.x)),
      y: Math.min(ARENA.height - margin, Math.max(margin, p.y)),
    };
  };

  const startAim = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!onPoint) return;
    const hit = toArena(event);
    if (!hit) return;

    // No lift when the five are down: that press means "pick this one up".
    const picking = view.phase === "placement" && (view.self.strawmen?.length ?? 0) >= 5;
    const lift = event.pointerType === "mouse" || picking ? 0 : liftPx / hit.scale;
    const lifted = { x: hit.point.x, y: hit.point.y - lift };

    const own = you === "A" ? lifted.x < 500 : lifted.x > 500;
    if (!own) return;

    const clamped = clampAim(lifted);
    draggingRef.current = true;
    aimRef.current = clamped;
    setAim(clamped);
    try {
      svgRef.current?.setPointerCapture(event.pointerId);
    } catch {
      /* capture is a nicety, not a requirement */
    }
    event.preventDefault();
  };

  const moveAim = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    const hit = toArena(event);
    if (!hit) return;
    const lift =
      event.pointerType === "mouse" || (view.phase === "placement" && (view.self.strawmen?.length ?? 0) >= 5)
        ? 0
        : liftPx / hit.scale;
    const clamped = clampAim({ x: hit.point.x, y: hit.point.y - lift });
    aimRef.current = clamped;
    setAim(clamped);
  };

  const endAim = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const point = aimRef.current;
    aimRef.current = null;
    setAim(null);
    try {
      svgRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      /* already released */
    }
    if (point && onPoint) onPoint(point);
  };

  const cancelAim = () => {
    draggingRef.current = false;
    aimRef.current = null;
    setAim(null);
  };

  const flapSeat = revealing && lastShot ? lastShot.by : null;
  const coverTarget = revealing && !opened && target !== null;
  const coverOpponent = view.opponent.strawmen === null;

  return (
    <div className="arena">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${ARENA.width} ${ARENA.height}`}
        className={onPoint ? "arena-svg interactive" : "arena-svg"}
        onPointerDown={onPoint ? startAim : undefined}
        onPointerMove={onPoint ? moveAim : undefined}
        onPointerUp={onPoint ? endAim : undefined}
        onPointerCancel={onPoint ? cancelAim : undefined}
        role={onPoint ? "application" : "img"}
        aria-label="The sheet"
      >
        <defs>
          <pattern id="coverHatch" width="18" height="18" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
            <rect width="18" height="18" fill="#ece2cd" />
            <line x1="0" y1="0" x2="0" y2="18" stroke="#dccdb1" strokeWidth="6" />
          </pattern>
          <filter id="softShadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="6" stdDeviation="8" floodColor="#6b5638" floodOpacity="0.18" />
          </filter>
        </defs>

        <rect width={ARENA.width} height={ARENA.height} fill="#fffdf6" />

        {/* half tints */}
        <rect x={0} y={0} width={500} height={ARENA.height} fill={COLOUR.A} opacity={highlightHalf && you === "A" ? 0.1 : 0.05} />
        <rect x={500} y={0} width={500} height={ARENA.height} fill={COLOUR.B} opacity={highlightHalf && you === "B" ? 0.1 : 0.05} />

        {/* straw men */}
        {view.self.strawmen?.map((s) => (
          <StrawMan key={s.id} strawman={s} colour={COLOUR[you]} radius />
        ))}
        {view.opponent.strawmen?.map((s) => (
          <StrawMan key={s.id} strawman={s} colour={COLOUR[them]} radius />
        ))}

        {/* crease */}
        <line x1={500} y1={10} x2={500} y2={ARENA.height - 10} stroke="#b6a88f" strokeWidth={2} strokeDasharray="9 7" />

        {/* the opponent's half, covered */}
        {coverOpponent && (
          <g>
            <rect
              x={HALF[them]}
              y={0}
              width={500}
              height={ARENA.height}
              fill="url(#coverHatch)"
              opacity={0.94}
            />
            <rect x={HALF[them]} y={0} width={500} height={ARENA.height} fill="none" stroke="#d8cbb4" />
          </g>
        )}

        {/* the target half during the fold */}
        {coverTarget && target && (
          <rect
            x={HALF[target]}
            y={0}
            width={500}
            height={ARENA.height}
            fill="url(#coverHatch)"
            opacity={0.94}
          />
        )}

        {/* the dragged preview */}
        {aim && (
          <g pointerEvents="none">
            {view.phase === "turn" ? (
              <>
                <circle cx={aim.x} cy={aim.y} r={22} fill="none" stroke="#2a2620" strokeWidth={2} opacity={0.3} />
                <circle cx={aim.x} cy={aim.y} r={11} fill="#2a2620" opacity={0.85} />
              </>
            ) : (
              <>
                <circle
                  cx={aim.x}
                  cy={aim.y + HIT.centerY}
                  r={HIT.radius}
                  fill={COLOUR[you]}
                  fillOpacity={0.08}
                  stroke={COLOUR[you]}
                  strokeWidth={2}
                  strokeDasharray="5 6"
                  opacity={0.8}
                />
                <circle cx={aim.x} cy={aim.y} r={5} fill={COLOUR[you]} opacity={0.8} />
              </>
            )}
          </g>
        )}

        {/* your dot while aiming */}
        {view.phase === "turn" && view.dot && !aim && (
          <g>
            <circle cx={view.dot.x} cy={view.dot.y} r={22} fill="none" stroke="#2a2620" strokeWidth={2} opacity={0.35} />
            <circle cx={view.dot.x} cy={view.dot.y} r={11} fill="#2a2620" />
          </g>
        )}

        {/* the shot, once the fold is done */}
        {revealing && opened && lastShot?.mirrored && (
          <g
            style={{
              animation: "stamp .32s cubic-bezier(.2,1.4,.4,1) both",
              transformBox: "fill-box",
              transformOrigin: "center",
            }}
          >
            <circle
              cx={lastShot.mirrored.x}
              cy={lastShot.mirrored.y}
              r={lastShot.hit ? 30 : 22}
              fill="none"
              stroke={lastShot.hit ? "#a83a2c" : "#6f6353"}
              strokeWidth={lastShot.hit ? 4 : 2.5}
              strokeDasharray={lastShot.hit ? undefined : "5 5"}
            />
            <circle cx={lastShot.mirrored.x} cy={lastShot.mirrored.y} r={11} fill="#2a2620" />
          </g>
        )}

      </svg>

      {/* the folding flap */}
      {revealing && flapSeat && (
        <div
          className={[
            "flap",
            flapSeat === "A" ? "flap-left" : "flap-right",
            lifted ? "lifted" : "",
          ].join(" ")}
          aria-hidden
        />
      )}
    </div>
  );
}
