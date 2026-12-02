import { useEffect, useState, useCallback, createContext, useContext, Component } from "react";
import { motion } from "framer-motion";
import { socket, getPlayerId, getSavedName, saveName, emit, saveRoom, clearSavedRoom, getSavedRoom } from "./socket.js";
import Home from "./components/Home.jsx";
import WaitingRoom from "./components/WaitingRoom.jsx";
import CluePhase from "./components/CluePhase.jsx";
import VotePhase from "./components/VotePhase.jsx";
import RevealPhase from "./components/RevealPhase.jsx";
import WordScrambler from "./components/WordScrambler.jsx";
import Toasts from "./components/Toasts.jsx";
import EmoteLayer from "./components/EmoteLayer.jsx";

export const GameCtx = createContext(null);
export const useGame = () => useContext(GameCtx);

let toastId = 0;
let emoteId = 0;

export default function App() {
  const [connected, setConnected] = useState(socket.connected);
  const [room, setRoom] = useState(null); // public state
  const [role, setRole] = useState(null); // private word/role
  const [name, setName] = useState(getSavedName());
  const [toasts, setToasts] = useState([]);
  const [emotes, setEmotes] = useState([]); // floating reactions
  const [restoring, setRestoring] = useState(!!getSavedRoom());
  const [busy, setBusy] = useState(false); // guards double-tap create/join
  const [lastStateAt, setLastStateAt] = useState(Date.now());
  const [miniGame, setMiniGame] = useState(null); // "scrambler" | null
  const playerId = getPlayerId();

  const pushToast = useCallback((message, type = "info") => {
    const id = ++toastId;
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  useEffect(() => {
    // Try to restore our seat after a refresh or a dropped connection.
    const attemptRejoin = async () => {
      const linkCode = new URLSearchParams(window.location.search).get("room") || "";
      const code = getSavedRoom() || linkCode.toUpperCase();
      if (!code) {
        setRestoring(false);
        return;
      }
      const res = await emit("room:join", {
        code,
        name: getSavedName(),
        playerId,
      });
      if (res.error) {
        // Room is gone (e.g. everyone left) — forget the stale code.
        clearSavedRoom();
        if (linkCode) {
          window.history.replaceState({}, "", window.location.pathname);
        }
        setRoom(null);
        setRole(null);
      } else {
        window.history.replaceState({}, "", `${window.location.pathname}?room=${code}`);
      }
      setRestoring(false);
    };

    const onConnect = () => {
      setConnected(true);
      attemptRejoin();
    };
    const onDisconnect = () => setConnected(false);
    const onState = (s) => {
      setRoom(s);
      setLastStateAt(Date.now());
      setRestoring(false);
    };
    const onRole = (r) => setRole(r);
    const onEmote = ({ playerId: pid, emote }) => {
      const id = ++emoteId;
      setEmotes((e) => [...e, { id, playerId: pid, emote }]);
      setTimeout(() => setEmotes((e) => e.filter((x) => x.id !== id)), 2600);
    };
    const onKicked = () => {
      clearSavedRoom();
      setRoom(null);
      setRole(null);
      pushToast("You were removed from the room", "error");
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("room:state", onState);
    socket.on("room:role", onRole);
    socket.on("room:emote", onEmote);
    socket.on("room:kicked", onKicked);

    // If the socket connected before this effect ran (autoConnect), rejoin now.
    if (socket.connected) attemptRejoin();

    // Safety net: never get stuck on the restoring screen.
    const t = setTimeout(() => setRestoring(false), 4500);

    return () => {
      clearTimeout(t);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("room:state", onState);
      socket.off("room:role", onRole);
      socket.off("room:emote", onEmote);
      socket.off("room:kicked", onKicked);
    };
  }, [pushToast, playerId]);

  // Reset private role whenever we go back to lobby.
  useEffect(() => {
    if (room?.phase === "lobby") setRole(null);
  }, [room?.phase]);

  // During reveal, aggressively resync until result arrives to avoid blank/late result screens.
  useEffect(() => {
    if (!connected || !room?.code) return;
    if (room.phase !== "reveal" || room.result) return;
    const t = setInterval(() => {
      socket.emit("room:sync");
    }, 900);
    return () => clearInterval(t);
  }, [connected, room?.code, room?.phase, room?.result]);

  // Recover quickly if a state event is missed, without requiring manual reload.
  useEffect(() => {
    if (!connected || !room?.code) return;
    const t = setInterval(() => {
      socket.emit("room:sync");
    }, 4000);
    return () => clearInterval(t);
  }, [connected, room?.code]);

  // If state stream is stale, force a re-join attach in background.
  useEffect(() => {
    if (!connected || !room?.code) return;
    let running = false;
    const t = setInterval(async () => {
      if (running) return;
      const staleMs = Date.now() - lastStateAt;
      if (staleMs < 7000) return;
      running = true;
      try {
        await emit("room:join", {
          code: room.code,
          name: getSavedName() || name || "Agent",
          playerId,
        });
      } finally {
        running = false;
      }
    }, 2500);
    return () => clearInterval(t);
  }, [connected, room?.code, lastStateAt, name, playerId]);

  const players = Array.isArray(room?.players) ? room.players : [];
  const me = players.find((p) => p.id === playerId) || null;
  const isHost = me?.isHost;

  const actions = {
    async create() {
      if (busy) return;
      if (!name.trim()) return pushToast("Enter a name first", "error");
      setBusy(true);
      saveName(name.trim());
      const res = await emit("room:create", { name: name.trim(), playerId });
      setBusy(false);
      if (res.error) pushToast(res.error, "error");
      else {
        saveRoom(res.code);
        window.history.replaceState({}, "", `${window.location.pathname}?room=${res.code}`);
        if (res.waitingNextRound) {
          pushToast("Joined mid-game. You will play from next round.");
        }
        socket.emit("room:sync");
      }
    },
    async join(code) {
      if (busy) return;
      if (!name.trim()) return pushToast("Enter a name first", "error");
      if (!code?.trim()) return pushToast("Enter a room code", "error");
      setBusy(true);
      saveName(name.trim());
      const res = await emit("room:join", {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        playerId,
      });
      setBusy(false);
      if (res.error) pushToast(res.error, "error");
      else {
        saveRoom(res.code);
        window.history.replaceState({}, "", `${window.location.pathname}?room=${res.code}`);
        if (res.waitingNextRound) {
          pushToast("Joined mid-game. You will play from next round.");
        }
        socket.emit("room:sync");
      }
    },
    openScrambler() {
      setMiniGame("scrambler");
    },
    closeMiniGame() {
      setMiniGame(null);
    },
    async start() {
      const res = await emit("game:start");
      if (res.error) pushToast(res.error, "error");
      else socket.emit("room:sync");
    },
    async clue(text) {
      const res = await emit("game:clue", { text });
      if (res.error) pushToast(res.error, "error");
    },
    async vote(targetId) {
      const res = await emit("game:vote", { targetId });
      if (res.error) pushToast(res.error, "error");
      else socket.emit("room:sync");
    },
    async roleReady() {
      const res = await emit("game:roleReady");
      if (res.error) pushToast(res.error, "error");
    },
    async discussionPause() {
      const res = await emit("game:discussionPause");
      if (res.error) pushToast(res.error, "error");
    },
    async discussionResume() {
      const res = await emit("game:discussionResume");
      if (res.error) pushToast(res.error, "error");
    },
    async discussionAddTime(seconds = 30) {
      const res = await emit("game:discussionAddTime", { seconds });
      if (res.error) pushToast(res.error, "error");
    },
    async startVoting() {
      const res = await emit("game:startVoting");
      if (res.error) pushToast(res.error, "error");
      else socket.emit("room:sync");
    },
    async lastGuess(guess) {
      const res = await emit("game:lastGuess", { guess });
      if (res.error) pushToast(res.error, "error");
      else socket.emit("room:sync");
    },
    async resetScores() {
      const res = await emit("game:resetScores");
      if (res.error) pushToast(res.error, "error");
    },
    async lockRoom(locked) {
      const res = await emit("room:lock", { locked });
      if (res.error) pushToast(res.error, "error");
    },
    async next() {
      const res = await emit("game:next");
      if (res.error) pushToast(res.error, "error");
      else socket.emit("room:sync");
    },
    async toLobby() {
      const res = await emit("game:lobby");
      if (res.error) pushToast(res.error, "error");
      else socket.emit("room:sync");
    },
    async settings(partial) {
      const res = await emit("room:settings", partial);
      if (res.error) pushToast(res.error, "error");
      else if (res.warning) pushToast(res.warning, "info");
    },
    async sync() {
      await emit("room:sync");
    },
    async kick(id) {
      const res = await emit("room:kick", { playerId: id });
      if (res.error) pushToast(res.error, "error");
    },
    async skipTurn() {
      const res = await emit("game:skipTurn");
      if (res.error) pushToast(res.error, "error");
    },
    emote(e) {
      socket.emit("game:emote", { emote: e });
    },
    leave() {
      socket.emit("room:leave");
      clearSavedRoom();
      window.history.replaceState({}, "", window.location.pathname);
      setRoom(null);
      setRole(null);
    },
  };

  const ctx = {
    connected,
    room,
    role,
    me,
    isHost,
    playerId,
    name,
    setName,
    pushToast,
    actions,
    emotes,
    busy,
    miniGame,
  };

  const phaseToScreen = (phase) => {
    if (phase === "role" || phase === "clue" || phase === "discussion") return "clue";
    if (phase === "vote" || phase === "last_guess") return "vote";
    if (phase === "reveal") return "reveal";
    return "lobby";
  };

  const screen = restoring && !room ? "restoring" : !room ? (miniGame === "scrambler" ? "scrambler" : "home") : phaseToScreen(room.phase);

  const renderScreen = () => {
    if (screen === "restoring") return <Restoring />;
    if (screen === "home") return <Home />;
    if (screen === "lobby") return <WaitingRoom />;
    if (screen === "clue") return <CluePhase />;
    if (screen === "vote") return <VotePhase />;
    if (screen === "reveal") return <RevealPhase />;
    if (screen === "scrambler") return <WordScrambler />;
    return <ScreenRecovery phase={room?.phase} onRetry={actions.sync} onLeave={actions.leave} />;
  };

  return (
    <GameCtx.Provider value={ctx}>
      <div className="backdrop" />
      <div className="backdrop-glow" />
      <div className="backdrop-grid" />
      <div className="grain" />
      <ConnBadge connected={connected} />
      {room && room.phase !== "lobby" && <ExitControl />}
      <Toasts toasts={toasts} />
      <EmoteLayer emotes={emotes} players={room?.players} />

      <main className="relative mx-auto flex min-h-full w-full max-w-4xl flex-col px-4 py-6 pb-24 sm:px-6 sm:pb-6">
        <motion.div
          key={`${screen}:${room?.phase || "none"}:${room?.round || 0}`}
          initial={{ opacity: 0.95 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.14 }}
          className="flex flex-1 flex-col"
        >
          <ScreenBoundary
            resetKey={`${screen}:${room?.phase || "none"}:${room?.round || 0}`}
            onRetry={actions.sync}
            onLeave={actions.leave}
          >
            {renderScreen()}
          </ScreenBoundary>
        </motion.div>
      </main>
    </GameCtx.Provider>
  );
}

function Restoring() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-20 text-center">
      <div className="grid h-14 w-14 place-items-center border border-line bg-panel-2 text-2xl">
        🕵️
      </div>
      <div className="flex items-center gap-2">
        <span className="h-1.5 w-1.5 animate-blink rounded-full bg-gold" />
        <span className="label">restoring your session</span>
      </div>
    </div>
  );
}

function ConnBadge({ connected }) {
  return (
    <div className="safe-top-left fixed z-40 flex items-center gap-2 border border-line bg-panel px-2.5 py-1">
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          connected ? "bg-safe" : "animate-blink bg-danger"
        }`}
      />
      <span className="label !text-[0.6rem] !tracking-[0.2em]">
        {connected ? "secure line" : "reconnecting"}
      </span>
    </div>
  );
}

// Requires a second tap within 3s to actually leave — guards against
// accidentally ending your participation in a live round.
function ExitControl() {
  const { actions } = useGame();
  const [confirmArmed, setConfirmArmed] = useState(false);

  useEffect(() => {
    if (!confirmArmed) return;
    const t = setTimeout(() => setConfirmArmed(false), 3000);
    return () => clearTimeout(t);
  }, [confirmArmed]);

  return (
    <button
      onClick={() => (confirmArmed ? actions.leave() : setConfirmArmed(true))}
      className={`safe-top-right fixed z-40 border px-2.5 py-1 text-[0.6rem] font-mono uppercase tracking-[0.2em] transition ${
        confirmArmed
          ? "border-danger bg-danger/10 text-danger"
          : "border-line bg-panel text-ink-dim hover:text-ink"
      }`}
    >
      {confirmArmed ? "tap to confirm" : "leave"}
    </button>
  );
}

function ScreenRecovery({ phase, onRetry, onLeave }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
      <div className="card max-w-lg p-6">
        <div className="font-display text-3xl uppercase text-gold">Syncing game state…</div>
        <p className="mt-2 text-sm text-ink-dim">
          We detected an unexpected screen state{phase ? ` (${phase})` : ""}. Retrying live sync.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button className="btn-primary" onClick={onRetry}>Retry sync</button>
          <button className="btn-ghost" onClick={onLeave}>Leave room</button>
        </div>
      </div>
    </div>
  );
}

class ScreenBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false, message: "" };
  }

  static getDerivedStateFromError(error) {
    return { failed: true, message: String(error?.message || "render_error") };
  }

  componentDidCatch(error) {
    console.error("[screen-boundary]", error);
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.failed) {
      this.setState({ failed: false, message: "" });
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 py-10 text-center">
        <div className="card max-w-lg p-6">
          <div className="font-display text-3xl uppercase text-danger">Screen recovery</div>
          <p className="mt-2 text-sm text-ink-dim">
            A temporary render error occurred. Retrying sync usually resolves it.
          </p>
          <p className="mono mt-2 text-xs text-ink-faint">{this.state.message}</p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button className="btn-primary" onClick={this.props.onRetry}>Retry sync</button>
            <button className="btn-ghost" onClick={this.props.onLeave}>Leave room</button>
          </div>
        </div>
      </div>
    );
  }
}
