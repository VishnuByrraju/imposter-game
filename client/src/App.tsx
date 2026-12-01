import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  Clock3,
  Copy,
  Crown,
  DoorOpen,
  Lock,
  LockOpen,
  Mic,
  Play,
  RefreshCcw,
  Settings2,
  ShieldQuestion,
  UserRoundX,
  Volume2,
  VolumeX,
  Vote,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { playPhaseChime, playVictoryChime, playWarningTick } from './lib/audio';
import { emitAck, socket } from './lib/socket';
import {
  clearSavedRoomCode,
  getPlayerId,
  getPlayerName,
  getSavedRoomCode,
  getSoundEnabled,
  setPlayerId,
  setPlayerName,
  setSavedRoomCode,
  setSoundEnabled,
} from './lib/storage';
import type { ChatMessage, PrivatePlayerState, PublicPlayerState, PublicRoomState, VoteTarget } from './types';

interface AckResponse {
  ok?: boolean;
  error?: string;
  roomCode?: string;
  playerId?: string;
  inviteLink?: string;
  reconnected?: boolean;
}

const phaseLabel: Record<PublicRoomState['phase'], string> = {
  LOBBY: 'Lobby',
  ROLE_REVEAL: 'Role Reveal',
  CLUE_ROUND: 'Clue Round',
  DISCUSSION: 'Discussion',
  VOTING: 'Voting',
  LAST_GUESS: 'Imposter Last Guess',
  ROUND_SUMMARY: 'Round Summary',
};

const avatarOptions = ['🦊', '🐼', '🐸', '🦁', '🐵', '🐙', '🦉', '🐯', '🐨', '🦄', '🐷', '🐢', '🐧', '🐺', '🐝'];
const colorOptions = ['#a78bfa', '#f97316', '#22c55e', '#06b6d4', '#eab308', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#3b82f6', '#84cc16', '#f43f5e'];

export default function App() {
  const [connected, setConnected] = useState(socket.connected);
  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [privateState, setPrivateState] = useState<PrivatePlayerState | null>(null);
  const [playerId, setPlayerIdState] = useState(getPlayerId());
  const [playerName, setPlayerNameState] = useState(getPlayerName());
  const [joinCode, setJoinCode] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [revealRoles, setRevealRoles] = useState<Record<string, 'CREWMATE' | 'IMPOSTER'> | null>(null);
  const [notice, setNotice] = useState<string>('');
  const [chatText, setChatText] = useState('');
  const [clueText, setClueText] = useState('');
  const [lastGuess, setLastGuess] = useState('');
  const [soundEnabled, setSound] = useState(getSoundEnabled());
  const [showWord, setShowWord] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [publicRooms, setPublicRooms] = useState<Array<{ code: string; phase: string; playersOnline: number; playersActive: number; maxPlayers: number; round: number }>>([]);
  const [inviteLink, setInviteLink] = useState('');

  const restoreTriedRef = useRef(false);
  const prevPhaseRef = useRef<string>('');

  const me = useMemo(() => room?.players.find((p) => p.id === playerId) ?? null, [room, playerId]);
  const isHost = me?.id === room?.hostId;

  const timerMs = room?.phaseEndsAt ? Math.max(0, room.phaseEndsAt - nowMs) : 0;
  const timerSec = Math.ceil(timerMs / 1000);

  async function refreshPublicRooms(): Promise<void> {
    try {
      const res = await fetch('/api/public-rooms');
      const json = (await res.json()) as { rooms: typeof publicRooms };
      setPublicRooms(json.rooms ?? []);
    } catch {
      // ignore
    }
  }

  function toast(msg: string): void {
    setNotice(msg);
    setTimeout(() => setNotice(''), 2800);
  }

  async function guardedEmit(event: string, payload?: unknown): Promise<AckResponse> {
    const response = await emitAck<AckResponse>(event, payload);
    if (response.error) toast(response.error);
    return response;
  }

  async function attemptRestoreOrQueryJoin(): Promise<void> {
    if (!socket.connected || restoreTriedRef.current) return;
    restoreTriedRef.current = true;

    const queryCode = new URLSearchParams(window.location.search).get('room')?.toUpperCase() ?? '';
    const savedCode = getSavedRoomCode();
    const roomCode = savedCode || queryCode;
    const name = getPlayerName();
    if (!roomCode || !name) return;

    const res = await guardedEmit('room:join', {
      roomCode,
      name,
      playerId,
    });

    if (res.ok && res.roomCode) {
      setSavedRoomCode(res.roomCode);
      if (res.playerId && res.playerId !== playerId) {
        setPlayerId(res.playerId);
        setPlayerIdState(res.playerId);
      }
    } else {
      clearSavedRoomCode();
    }
  }

  useEffect(() => {
    const onConnect = (): void => {
      setConnected(true);
      attemptRestoreOrQueryJoin();
    };
    const onDisconnect = (): void => setConnected(false);
    const onState = (payload: { room: PublicRoomState; categories: string[]; revealRoles: Record<string, 'CREWMATE' | 'IMPOSTER'> | null }): void => {
      setRoom(payload.room);
      setCategories(payload.categories ?? []);
      setRevealRoles(payload.revealRoles);
      if (!inviteLink) {
        setInviteLink(`${window.location.origin}/?room=${payload.room.code}`);
      }
    };
    const onPrivate = (payload: PrivatePlayerState): void => setPrivateState(payload);
    const onKicked = (): void => {
      toast('You were removed from the room.');
      setRoom(null);
      setPrivateState(null);
      clearSavedRoomCode();
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('state:update', onState);
    socket.on('state:private', onPrivate);
    socket.on('room:kicked', onKicked);

    if (socket.connected) attemptRestoreOrQueryJoin();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('state:update', onState);
      socket.off('state:private', onPrivate);
      socket.off('room:kicked', onKicked);
    };
  }, [playerId, inviteLink]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    refreshPublicRooms();
    const id = setInterval(refreshPublicRooms, 10000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!room) return;

    if (prevPhaseRef.current && prevPhaseRef.current !== room.phase && soundEnabled) {
      playPhaseChime();
      if (room.phase === 'ROUND_SUMMARY') playVictoryChime();
    }

    prevPhaseRef.current = room.phase;
  }, [room?.phase, soundEnabled]);

  useEffect(() => {
    if (!room?.phaseEndsAt || room.paused || !soundEnabled) return;
    if (timerSec <= 5 && timerSec > 0) {
      playWarningTick();
    }
  }, [timerSec, room?.phaseEndsAt, room?.paused, soundEnabled]);

  async function createRoom(): Promise<void> {
    const name = playerName.trim();
    if (!name) return toast('Enter your display name.');
    setPlayerName(name);
    const res = await guardedEmit('room:create', {
      name,
      playerId,
      publicRoom: false,
    });

    if (res.ok && res.roomCode) {
      setSavedRoomCode(res.roomCode);
      if (res.playerId && res.playerId !== playerId) {
        setPlayerId(res.playerId);
        setPlayerIdState(res.playerId);
      }
      if (res.inviteLink) setInviteLink(res.inviteLink);
    }
  }

  async function joinRoom(code?: string): Promise<void> {
    const name = playerName.trim();
    const finalCode = (code ?? joinCode).trim().toUpperCase();
    if (!name || !finalCode) return toast('Enter name and room code.');

    setPlayerName(name);
    const res = await guardedEmit('room:join', {
      roomCode: finalCode,
      name,
      playerId,
    });

    if (res.ok && res.roomCode) {
      setSavedRoomCode(res.roomCode);
      if (res.playerId && res.playerId !== playerId) {
        setPlayerId(res.playerId);
        setPlayerIdState(res.playerId);
      }
      setInviteLink(`${window.location.origin}/?room=${res.roomCode}`);
    }
  }

  async function leaveRoom(): Promise<void> {
    await guardedEmit('room:leave');
    clearSavedRoomCode();
    setRoom(null);
    setPrivateState(null);
    setRevealRoles(null);
  }

  const chat = room?.chat ?? [];
  const canChat = Boolean(room && me);

  async function sendChat(): Promise<void> {
    if (!chatText.trim()) return;
    await guardedEmit('chat:send', { text: chatText });
    setChatText('');
  }

  return (
    <div className="mx-auto min-h-full w-full max-w-7xl px-3 py-4 sm:px-6 lg:px-8">
      <header className="mb-4 flex items-center justify-between panel">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Guess the Imposter</h1>
          <p className="text-xs text-slate-400">Server-authoritative, reconnect-safe multiplayer</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="badge inline-flex items-center gap-1">
            {connected ? <Wifi size={14} className="text-emerald-400" /> : <WifiOff size={14} className="text-rose-400" />}
            {connected ? 'Connected' : 'Reconnecting'}
          </span>
          <button
            className="btn btn-ghost"
            onClick={() => {
              const next = !soundEnabled;
              setSound(next);
              setSoundEnabled(next);
            }}
          >
            {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
          {room ? (
            <button className="btn btn-ghost" onClick={leaveRoom}>
              <DoorOpen size={16} className="mr-1" /> Leave
            </button>
          ) : null}
        </div>
      </header>

      {notice ? (
        <div className="mb-3 rounded-lg border border-amber-500/60 bg-amber-500/10 p-2 text-sm text-amber-200">
          {notice}
        </div>
      ) : null}

      {!room ? (
        <HomeScreen
          playerName={playerName}
          setPlayerName={setPlayerNameState}
          joinCode={joinCode}
          setJoinCode={setJoinCode}
          onCreate={createRoom}
          onJoin={() => joinRoom()}
          publicRooms={publicRooms}
          joinPublic={(code) => joinRoom(code)}
          refreshPublicRooms={refreshPublicRooms}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.65fr,1fr]">
          <section className="space-y-4">
            <GameHeader room={room} me={me} timerSec={timerSec} inviteLink={inviteLink} />

            {room.phase === 'LOBBY' ? (
              <LobbyPanel
                room={room}
                me={me}
                isHost={Boolean(isHost)}
                categories={categories}
                onEmit={guardedEmit}
              />
            ) : (
              <GamePanel
                room={room}
                me={me}
                isHost={Boolean(isHost)}
                privateState={privateState}
                revealRoles={revealRoles}
                clueText={clueText}
                setClueText={setClueText}
                lastGuess={lastGuess}
                setLastGuess={setLastGuess}
                showWord={showWord}
                setShowWord={setShowWord}
                onEmit={guardedEmit}
              />
            )}
          </section>

          <aside className="panel flex h-[68vh] flex-col lg:h-[78vh]">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Room Chat</h3>
              <span className="text-xs text-slate-400">{chat.length} msgs</span>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto rounded-lg border border-slate-700/70 bg-slate-900/50 p-2">
              {chat.map((m: ChatMessage) => (
                <div key={m.id} className="rounded border border-slate-700/60 bg-slate-800/60 p-2 text-xs">
                  <div className="mb-0.5 flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-200">{m.playerName}</span>
                    <span className="text-[10px] text-slate-500">{new Date(m.at).toLocaleTimeString()}</span>
                  </div>
                  <p className="break-words text-slate-300">{m.text}</p>
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                className="input"
                placeholder="Send message..."
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void sendChat();
                }}
                disabled={!canChat}
              />
              <button className="btn btn-primary" onClick={() => void sendChat()} disabled={!canChat}>
                Send
              </button>
            </div>
          </aside>
        </div>
      )}

      <AnimatePresence>
        {room?.phase === 'ROUND_SUMMARY' ? (
          <motion.div
            key="celebrate"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none fixed inset-0 z-30"
          >
            <div className="absolute inset-0 bg-gradient-to-b from-transparent to-violet-900/20" />
            <div className="absolute inset-0 flex items-center justify-center text-6xl opacity-30">🎉🎉🎉</div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function HomeScreen(props: {
  playerName: string;
  setPlayerName: (name: string) => void;
  joinCode: string;
  setJoinCode: (code: string) => void;
  onCreate: () => void;
  onJoin: () => void;
  publicRooms: Array<{ code: string; phase: string; playersOnline: number; playersActive: number; maxPlayers: number; round: number }>;
  joinPublic: (code: string) => void;
  refreshPublicRooms: () => void;
}) {
  const {
    playerName,
    setPlayerName,
    joinCode,
    setJoinCode,
    onCreate,
    onJoin,
    publicRooms,
    joinPublic,
    refreshPublicRooms,
  } = props;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section className="panel space-y-3">
        <h2 className="text-lg font-semibold">Join the Party</h2>
        <input
          className="input"
          placeholder="Display name"
          maxLength={20}
          value={playerName}
          onChange={(e) => setPlayerName(e.target.value)}
        />
        <div className="flex gap-2">
          <button className="btn btn-primary flex-1" onClick={onCreate}>
            Create Room
          </button>
        </div>
        <div className="pt-1">
          <label className="mb-1 block text-xs text-slate-400">Have a room code?</label>
          <div className="flex gap-2">
            <input
              className="input uppercase"
              placeholder="ABCD"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            />
            <button className="btn btn-primary" onClick={onJoin}>
              Join
            </button>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Public Rooms</h2>
          <button className="btn btn-ghost" onClick={refreshPublicRooms}>
            <RefreshCcw size={14} />
          </button>
        </div>
        <div className="space-y-2">
          {publicRooms.length === 0 ? (
            <p className="text-sm text-slate-400">No public rooms right now.</p>
          ) : (
            publicRooms.map((r) => (
              <div key={r.code} className="flex items-center justify-between rounded-lg border border-slate-700/70 p-2 text-sm">
                <div>
                  <p className="font-semibold">{r.code}</p>
                  <p className="text-xs text-slate-400">
                    {r.playersActive}/{r.maxPlayers} active · {r.phase} · Round {r.round}
                  </p>
                </div>
                <button className="btn btn-primary" onClick={() => joinPublic(r.code)}>
                  Join
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

function GameHeader(props: { room: PublicRoomState; me: PublicPlayerState | null; timerSec: number; inviteLink: string }) {
  const { room, me, timerSec, inviteLink } = props;
  return (
    <div className="panel">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-wider text-slate-400">Room {room.code}</p>
          <h2 className="text-xl font-semibold">{phaseLabel[room.phase]}</h2>
        </div>
        <div className="flex items-center gap-2">
          {room.phaseEndsAt ? (
            <span className="badge inline-flex items-center gap-1 border-violet-500/70 bg-violet-600/20">
              <Clock3 size={12} /> {timerSec}s
            </span>
          ) : null}
          {me?.isHost ? (
            <span className="badge inline-flex items-center gap-1 border-amber-500/60 bg-amber-500/20 text-amber-200">
              <Crown size={12} /> Host
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
        <span className="badge">Round {room.roundIndex}</span>
        <span className="badge">Players: {room.players.filter((p) => p.presence !== 'inactive').length}</span>
        {room.categoryLabel ? <span className="badge">Category: {room.categoryLabel}</span> : null}
        <button
          className="btn btn-ghost py-1"
          onClick={() => {
            navigator.clipboard.writeText(inviteLink);
          }}
        >
          <Copy size={14} className="mr-1" /> Invite link
        </button>
      </div>
    </div>
  );
}

function LobbyPanel(props: {
  room: PublicRoomState;
  me: PublicPlayerState | null;
  isHost: boolean;
  categories: string[];
  onEmit: (event: string, payload?: unknown) => Promise<AckResponse>;
}) {
  const { room, me, isHost, categories, onEmit } = props;
  const [draft, setDraft] = useState(room.settings);

  useEffect(() => {
    setDraft(room.settings);
  }, [room.settings]);

  async function pushSettings(): Promise<void> {
    await onEmit('lobby:updateSettings', draft);
  }

  return (
    <div className="space-y-4">
      <section className="panel">
        {me ? (
          <div className="mb-3 grid grid-cols-2 gap-2 rounded-lg border border-slate-700/70 bg-slate-900/40 p-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Your avatar</label>
              <select
                className="input"
                value={me.avatar}
                onChange={(e) => void onEmit('player:updateProfile', { avatar: e.target.value })}
              >
                {avatarOptions.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Your color</label>
              <div className="grid grid-cols-6 gap-1 rounded-lg border border-slate-700/70 bg-slate-900 p-2">
                {colorOptions.map((color) => (
                  <button
                    key={color}
                    className="h-5 w-5 rounded-full border border-slate-500"
                    style={{ backgroundColor: color }}
                    onClick={() => void onEmit('player:updateProfile', { color })}
                  />
                ))}
              </div>
            </div>
          </div>
        ) : null}

        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-semibold">Players</h3>
          {isHost ? (
            <button
              className="btn btn-ghost"
              onClick={() => void onEmit('lobby:lockRoom', { locked: !room.settings.roomLocked })}
            >
              {room.settings.roomLocked ? <Lock size={15} /> : <LockOpen size={15} />}
              <span className="ml-1">{room.settings.roomLocked ? 'Locked' : 'Unlocked'}</span>
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {room.players.map((p) => (
            <div key={p.id} className="rounded-lg border border-slate-700/80 bg-slate-900/40 p-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span>{p.avatar}</span>
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                  <span className="font-medium">{p.name}</span>
                  {p.isHost ? <Crown size={13} className="text-amber-300" /> : null}
                </div>
                <span
                  className={`badge ${
                    p.presence === 'online'
                      ? 'border-emerald-500/60 text-emerald-200'
                      : p.presence === 'offline'
                        ? 'border-orange-500/60 text-orange-200'
                        : 'border-slate-600 text-slate-400'
                  }`}
                >
                  {p.presence}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                <span>Score: {p.score}</span>
                <span>{p.isReady ? '✅ Ready' : '⏳ Not ready'}</span>
              </div>
              {isHost && me?.id !== p.id ? (
                <button
                  className="mt-2 btn btn-ghost w-full text-rose-300"
                  onClick={() => void onEmit('host:kickPlayer', { playerId: p.id })}
                >
                  <UserRoundX size={14} className="mr-1" /> Kick
                </button>
              ) : null}
            </div>
          ))}
        </div>

        <div className="mt-3 flex gap-2">
          <button className="btn btn-primary" onClick={() => void onEmit('lobby:toggleReady')}>
            {me?.isReady ? 'Unready' : 'Ready Up'}
          </button>
          {isHost ? (
            <button className="btn btn-primary" onClick={() => void onEmit('lobby:startGame')}>
              <Play size={14} className="mr-1" /> Start Game
            </button>
          ) : null}
        </div>
      </section>

      <section className="panel">
        <h3 className="mb-2 inline-flex items-center text-base font-semibold">
          <Settings2 size={16} className="mr-1" /> Settings
        </h3>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-slate-400">Max players</label>
            <input
              className="input"
              type="number"
              min={3}
              max={15}
              value={draft.maxPlayers}
              onChange={(e) => setDraft((s) => ({ ...s, maxPlayers: Number(e.target.value) }))}
              disabled={!isHost}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-400">Imposters</label>
            <input
              className="input"
              type="number"
              min={1}
              max={3}
              value={draft.imposterCount}
              onChange={(e) => setDraft((s) => ({ ...s, imposterCount: Number(e.target.value) }))}
              disabled={!isHost}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-400">Category</label>
            <select
              className="input"
              value={draft.category}
              onChange={(e) => setDraft((s) => ({ ...s, category: e.target.value }))}
              disabled={!isHost}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c === 'ALL_RANDOM' ? 'All Categories (Random)' : c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs text-slate-400">Rounds</label>
            <select
              className="input"
              value={draft.roundsPerMatch ?? 'endless'}
              onChange={(e) =>
                setDraft((s) => ({
                  ...s,
                  roundsPerMatch: e.target.value === 'endless' ? null : Number(e.target.value),
                }))
              }
              disabled={!isHost}
            >
              <option value="3">3</option>
              <option value="5">5</option>
              <option value="10">10</option>
              <option value="endless">Endless</option>
            </select>
          </div>

          <Toggle label="Custom Word Mode" checked={draft.customWordMode} disabled={!isHost} onChange={(checked) => setDraft((s) => ({ ...s, customWordMode: checked }))} />
          <Toggle label="Decoy Word Mode" checked={draft.decoyWordMode} disabled={!isHost} onChange={(checked) => setDraft((s) => ({ ...s, decoyWordMode: checked }))} />
          <Toggle label="Show Category to Imposter" checked={draft.showCategoryToImposter} disabled={!isHost} onChange={(checked) => setDraft((s) => ({ ...s, showCategoryToImposter: checked }))} />
          <Toggle label="Imposters Know Each Other" checked={draft.imposterKnowsOtherImposters} disabled={!isHost} onChange={(checked) => setDraft((s) => ({ ...s, imposterKnowsOtherImposters: checked }))} />
          <Toggle label="Turn-by-turn clues" checked={draft.clueSubmissionEnabled} disabled={!isHost} onChange={(checked) => setDraft((s) => ({ ...s, clueSubmissionEnabled: checked }))} />
          <Toggle label="Enable Last Guess" checked={draft.enableLastGuess} disabled={!isHost} onChange={(checked) => setDraft((s) => ({ ...s, enableLastGuess: checked }))} />
          <Toggle label="Public Room" checked={draft.publicRoom} disabled={!isHost} onChange={(checked) => setDraft((s) => ({ ...s, publicRoom: checked }))} />

          {draft.customWordMode ? (
            <>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Custom category</label>
                <input className="input" value={draft.customCategory} onChange={(e) => setDraft((s) => ({ ...s, customCategory: e.target.value }))} disabled={!isHost} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">Custom secret word</label>
                <input className="input" value={draft.customWord} onChange={(e) => setDraft((s) => ({ ...s, customWord: e.target.value }))} disabled={!isHost} />
              </div>
            </>
          ) : null}

          <div>
            <label className="mb-1 block text-xs text-slate-400">Clue turn timer (s)</label>
            <input className="input" type="number" min={10} max={120} value={draft.clueTurnTimerSec} onChange={(e) => setDraft((s) => ({ ...s, clueTurnTimerSec: Number(e.target.value) }))} disabled={!isHost} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Discussion timer (s)</label>
            <input className="input" type="number" min={60} max={300} value={draft.discussionTimerSec} onChange={(e) => setDraft((s) => ({ ...s, discussionTimerSec: Number(e.target.value) }))} disabled={!isHost} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Voting timer (s)</label>
            <input className="input" type="number" min={30} max={90} value={draft.votingTimerSec} onChange={(e) => setDraft((s) => ({ ...s, votingTimerSec: Number(e.target.value) }))} disabled={!isHost} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Reconnect grace (s)</label>
            <input className="input" type="number" min={30} max={180} value={draft.gracePeriodSec} onChange={(e) => setDraft((s) => ({ ...s, gracePeriodSec: Number(e.target.value) }))} disabled={!isHost} />
          </div>
        </div>

        {isHost ? (
          <button className="mt-4 btn btn-primary" onClick={() => void pushSettings()}>
            Save Settings
          </button>
        ) : (
          <p className="mt-3 text-xs text-slate-400">Only host can update settings.</p>
        )}
      </section>
    </div>
  );
}

function Toggle(props: { label: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  const { label, checked, onChange, disabled } = props;
  return (
    <label className="flex items-center justify-between rounded-lg border border-slate-700/70 bg-slate-900/40 px-3 py-2 text-sm">
      <span>{label}</span>
      <button
        type="button"
        className={`btn ${checked ? 'btn-primary' : 'btn-ghost'} px-2 py-1 text-xs`}
        onClick={() => onChange(!checked)}
        disabled={disabled}
      >
        {checked ? <Check size={12} /> : 'Off'}
      </button>
    </label>
  );
}

function GamePanel(props: {
  room: PublicRoomState;
  me: PublicPlayerState | null;
  isHost: boolean;
  privateState: PrivatePlayerState | null;
  revealRoles: Record<string, 'CREWMATE' | 'IMPOSTER'> | null;
  clueText: string;
  setClueText: (value: string) => void;
  lastGuess: string;
  setLastGuess: (value: string) => void;
  showWord: boolean;
  setShowWord: (value: boolean) => void;
  onEmit: (event: string, payload?: unknown) => Promise<AckResponse>;
}) {
  const {
    room,
    me,
    isHost,
    privateState,
    revealRoles,
    clueText,
    setClueText,
    lastGuess,
    setLastGuess,
    showWord,
    setShowWord,
    onEmit,
  } = props;

  const turnPlayerId = room.currentTurnPlayerId;
  const isMyTurn = me?.id && turnPlayerId === me.id;

  async function submitClueAction(): Promise<void> {
    if (!clueText.trim()) return;
    await onEmit('clue:submit', { text: clueText });
    setClueText('');
  }

  async function submitLastGuessAction(): Promise<void> {
    if (!lastGuess.trim()) return;
    await onEmit('imposter:lastGuess', { guess: lastGuess });
    setLastGuess('');
  }

  const votesByMe = room.outcome?.voteDetails.find((v) => v.voterId === me?.id)?.target;

  return (
    <div className="space-y-4">
      <section className="panel">
        <h3 className="mb-2 text-base font-semibold">Your Secret Card</h3>
        <div
          className="rounded-lg border border-violet-500/40 bg-violet-950/30 p-4 text-center"
          onMouseDown={() => setShowWord(true)}
          onMouseUp={() => setShowWord(false)}
          onMouseLeave={() => setShowWord(false)}
          onTouchStart={() => setShowWord(true)}
          onTouchEnd={() => setShowWord(false)}
        >
          {privateState?.role ? (
            <>
              <p className="text-xs uppercase tracking-wide text-violet-300">Role</p>
              <p className="text-xl font-bold">{privateState.role}</p>
              <motion.p
                key={showWord ? 'shown' : 'hidden'}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="mt-2 text-sm text-slate-300"
              >
                {showWord
                  ? privateState.word || 'You are the imposter. No word shown.'
                  : 'Press and hold to peek your word'}
              </motion.p>
              <p className="mt-1 text-xs text-slate-400">Category: {privateState.category ?? 'Hidden'}</p>
              {privateState.teammateNames.length ? (
                <p className="mt-1 text-xs text-amber-300">Imposter allies: {privateState.teammateNames.join(', ')}</p>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-slate-400">Waiting for role assignment…</p>
          )}
        </div>

        {room.phase === 'ROLE_REVEAL' ? (
          <button className="mt-3 btn btn-primary" onClick={() => void onEmit('role:ready')}>
            Ready for Clues
          </button>
        ) : null}
      </section>

      {room.phase === 'CLUE_ROUND' ? (
        <section className="panel">
          <h3 className="mb-2 inline-flex items-center text-base font-semibold">
            <Mic size={16} className="mr-1" /> Clue Round
          </h3>
          <p className="mb-2 text-sm text-slate-300">
            Turn: <strong>{room.players.find((p) => p.id === turnPlayerId)?.name ?? 'Unknown'}</strong>
          </p>

          {isMyTurn ? (
            <div className="flex gap-2">
              <input className="input" value={clueText} onChange={(e) => setClueText(e.target.value)} placeholder="Enter one-word or short clue" />
              <button className="btn btn-primary" onClick={() => void submitClueAction()}>
                Submit
              </button>
            </div>
          ) : (
            <p className="text-sm text-slate-400">Waiting for current player to submit clue.</p>
          )}

          {isHost ? (
            <button className="mt-3 btn btn-ghost" onClick={() => void onEmit('clue:skipTurn')}>
              Skip AFK Turn
            </button>
          ) : null}

          <div className="mt-3 space-y-2">
            {room.clues.map((c) => (
              <div key={`${c.playerId}-${c.at}`} className="rounded border border-slate-700/70 p-2 text-sm">
                <span className="text-slate-400">{room.players.find((p) => p.id === c.playerId)?.name}: </span>
                <span>{c.text}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {room.phase === 'DISCUSSION' ? (
        <section className="panel">
          <h3 className="mb-2 text-base font-semibold">Discussion</h3>
          <p className="text-sm text-slate-300">Discuss clues and suspects. Host can pause/resume or add +30s.</p>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {room.clues.map((c) => (
              <div key={`${c.playerId}-${c.at}`} className="rounded border border-slate-700/70 p-2 text-sm">
                <span className="text-slate-400">{room.players.find((p) => p.id === c.playerId)?.name}: </span>
                {c.text}
              </div>
            ))}
          </div>

          <div className="mt-3 rounded-lg border border-slate-700/70 bg-slate-900/40 p-2">
            <p className="mb-2 text-xs uppercase tracking-wide text-slate-400">Quick suspicion tags</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {room.players
                .filter((p) => p.id !== me?.id && p.presence !== 'inactive')
                .map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded border border-slate-700/70 p-2 text-sm">
                    <span>{p.avatar} {p.name}</span>
                    <div className="flex gap-1">
                      <button className="btn btn-ghost px-2 py-1 text-[11px]" onClick={() => void onEmit('discussion:tag', { toPlayerId: p.id, label: 'SUS' })}>
                        SUS
                      </button>
                      <button className="btn btn-ghost px-2 py-1 text-[11px]" onClick={() => void onEmit('discussion:tag', { toPlayerId: p.id, label: 'SAFE' })}>
                        SAFE
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          {room.suspicionTags.length ? (
            <div className="mt-3 space-y-1 rounded-lg border border-slate-700/70 bg-slate-900/40 p-2 text-xs">
              {room.suspicionTags.slice(-8).map((tag) => {
                const from = room.players.find((p) => p.id === tag.fromPlayerId)?.name ?? 'Unknown';
                const to = room.players.find((p) => p.id === tag.toPlayerId)?.name ?? 'Unknown';
                return (
                  <div key={`${tag.fromPlayerId}-${tag.toPlayerId}-${tag.at}`}>
                    <span className="text-slate-400">{from}</span> tagged{' '}
                    <span className="font-medium">{to}</span> as{' '}
                    <span className={tag.label === 'SUS' ? 'text-rose-300' : 'text-emerald-300'}>{tag.label}</span>
                  </div>
                );
              })}
            </div>
          ) : null}

          {isHost ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn btn-ghost" onClick={() => void onEmit('discussion:pause')}>
                Pause
              </button>
              <button className="btn btn-ghost" onClick={() => void onEmit('discussion:resume')}>
                Resume
              </button>
              <button className="btn btn-ghost" onClick={() => void onEmit('discussion:addTime', { seconds: 30 })}>
                +30s
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {room.phase === 'VOTING' ? (
        <section className="panel">
          <h3 className="mb-2 inline-flex items-center text-base font-semibold">
            <Vote size={16} className="mr-1" /> Secret Ballot {room.voteRound > 1 ? `(Revote)` : ''}
          </h3>
          <p className="text-sm text-slate-400">Cast your vote privately. Others only see that you voted.</p>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {room.voteCandidates.map((candidateId) => {
              const candidate = room.players.find((p) => p.id === candidateId);
              if (!candidate) return null;
              return (
                <button key={candidate.id} className="btn btn-ghost justify-start" onClick={() => void onEmit('vote:cast', { target: candidate.id as VoteTarget })}>
                  {candidate.avatar} {candidate.name}
                </button>
              );
            })}
            <button className="btn btn-ghost justify-start" onClick={() => void onEmit('vote:cast', { target: 'SKIP' as VoteTarget })}>
              Skip Vote
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {room.players
              .filter((p) => p.presence !== 'inactive')
              .map((p) => (
                <span key={p.id} className="badge">
                  {p.name}: {p.hasVoted ? '✅ voted' : '…'}
                </span>
              ))}
          </div>

          {votesByMe ? <p className="mt-2 text-xs text-slate-400">Your vote is locked in.</p> : null}
        </section>
      ) : null}

      {room.phase === 'LAST_GUESS' ? (
        <section className="panel">
          <h3 className="mb-2 inline-flex items-center text-base font-semibold">
            <ShieldQuestion size={16} className="mr-1" /> Imposter Last Guess
          </h3>

          {room.elimination?.eliminatedId === me?.id && privateState?.role === 'IMPOSTER' ? (
            <div className="space-y-2">
              <p className="text-sm text-slate-300">You were caught. Guess the secret word to steal the win.</p>
              <div className="flex gap-2">
                <input className="input" value={lastGuess} onChange={(e) => setLastGuess(e.target.value)} />
                <button className="btn btn-primary" onClick={() => void submitLastGuessAction()}>
                  Submit Guess
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-400">Waiting for eliminated imposter to guess…</p>
          )}
        </section>
      ) : null}

      {room.phase === 'ROUND_SUMMARY' ? (
        <section className="panel">
          <h3 className="mb-2 text-base font-semibold">Round Summary</h3>
          <p className="text-sm">
            Winner: <strong>{room.outcome?.winner}</strong>
          </p>
          <p className="text-sm text-slate-300">
            Secret word: <strong>{room.outcome?.secretWord ?? '—'}</strong> · Category:{' '}
            <strong>{room.outcome?.categoryLabel ?? '—'}</strong>
          </p>
          <p className="text-sm text-slate-300">
            {room.outcome?.caughtImposter ? 'Crew caught an imposter.' : 'Imposters survived this round.'}
          </p>
          {room.outcome?.imposterLastGuess ? (
            <p className="mt-1 text-sm text-amber-300">
              Last guess: "{room.outcome.imposterLastGuess.guess}" {room.outcome.imposterLastGuess.success ? '✅ Correct' : '❌ Wrong'}
            </p>
          ) : null}

          <div className="mt-3 rounded-lg border border-slate-700/80 p-2 text-sm">
            <p className="mb-2 font-semibold">Roles</p>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {room.players.map((p) => (
                <div key={p.id}>
                  {p.name}: <span className={revealRoles?.[p.id] === 'IMPOSTER' ? 'text-rose-300' : 'text-emerald-300'}>{revealRoles?.[p.id] ?? 'Unknown'}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-3 rounded-lg border border-slate-700/80 p-2 text-sm">
            <p className="mb-2 font-semibold">Vote Tally</p>
            {Object.entries(room.outcome?.voteCounts ?? {}).map(([pid, count]) => (
              <div key={pid} className="flex justify-between">
                <span>{room.players.find((p) => p.id === pid)?.name ?? pid}</span>
                <span>{count}</span>
              </div>
            ))}
          </div>

          <div className="mt-3 rounded-lg border border-slate-700/80 p-2 text-sm">
            <p className="mb-2 font-semibold">Score Changes</p>
            {room.players
              .slice()
              .sort((a, b) => b.score - a.score)
              .map((p) => (
                <div key={p.id} className="flex justify-between">
                  <span>{p.name}</span>
                  <span>
                    {room.outcome?.scoreDeltas[p.id] ? `+${room.outcome.scoreDeltas[p.id]}` : '+0'} · Total {p.score}
                  </span>
                </div>
              ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {isHost ? (
              <>
                <button className="btn btn-primary" onClick={() => void onEmit('round:next')} disabled={room.matchOver}>
                  Next Round
                </button>
                <button className="btn btn-ghost" onClick={() => void onEmit('scoreboard:reset')}>
                  Reset Scores
                </button>
                <button className="btn btn-ghost" onClick={() => void onEmit('round:backToLobby')}>
                  Back to Lobby
                </button>
              </>
            ) : (
              <p className="text-sm text-slate-400">Waiting for host to continue…</p>
            )}
            {room.matchOver ? (
              <span className="inline-flex items-center text-xs text-amber-300">
                <AlertTriangle size={13} className="mr-1" /> Match rounds complete
              </span>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
