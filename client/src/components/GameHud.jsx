import { useEffect, useMemo, useState } from "react";
import { Panel, Avatar } from "./ui.jsx";

function formatClock(totalSeconds) {
  const s = Math.max(0, Number(totalSeconds || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export default function GameHud({ room, playerId }) {
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(t);
  }, [room?.phase, room?.phaseEndsAt, room?.paused]);

  const players = Array.isArray(room?.players) ? room.players : [];
  const standings = useMemo(
    () => [...players].sort((a, b) => Number(b.score || 0) - Number(a.score || 0)),
    [players]
  );

  const hasTimer = !!room?.phaseEndsAt;
  const secondsLeft = hasTimer
    ? Math.max(0, Math.ceil((Number(room.phaseEndsAt) - nowMs) / 1000))
    : null;

  const timerTone = room?.paused ? "text-ink-faint" : (secondsLeft ?? 0) <= 10 ? "text-danger" : "text-gold";

  return (
    <div className="grid gap-3 lg:grid-cols-[220px_minmax(0,1fr)]">
      <Panel tab="Round Timer" tabTone={room?.paused ? "gold" : "danger"}>
        {hasTimer ? (
          <>
            <div className={`font-display text-4xl leading-none ${timerTone}`}>
              {formatClock(secondsLeft)}
            </div>
            <div className="mt-2 label !tracking-[0.14em]">
              {room?.paused ? "paused" : "time left"}
            </div>
          </>
        ) : (
          <>
            <div className="font-display text-3xl leading-none text-ink-faint">--:--</div>
            <div className="mt-2 label !tracking-[0.14em]">no active timer</div>
          </>
        )}
      </Panel>

      <Panel tab="Live Scoreboard" tabTone="gold">
        <div className="grid gap-1.5 sm:grid-cols-2">
          {standings.map((p, i) => (
            <div
              key={p.id}
              className={`flex items-center gap-2 border px-2.5 py-2 ${
                i === 0 ? "border-gold/50 bg-gold/[0.06]" : "border-line bg-panel-2"
              } ${p.connected ? "" : "opacity-60"}`}
            >
              <span className="mono w-5 text-center text-xs text-ink-faint">
                {String(i + 1).padStart(2, "0")}
              </span>
              <Avatar emoji={p.avatar} size={28} corner={i === 0 ? "★" : null} dim={!p.connected} />
              <span className="truncate text-sm font-medium">
                {p.name}
                {p.id === playerId && <span className="label ml-1 !text-[0.58rem] !text-safe">you</span>}
              </span>
              <span className="ml-auto font-display text-xl text-gold">{Number(p.score || 0)}</span>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
