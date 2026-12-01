import {
  AVATARS,
  CLUE_TIMER_MAX,
  CLUE_TIMER_MIN,
  DEFAULT_SETTINGS,
  DISCUSSION_TIMER_MAX,
  DISCUSSION_TIMER_MIN,
  IMPOSTER_MAX,
  IMPOSTER_MIN,
  LAST_GUESS_TIMEOUT_SEC,
  MAX_CHAT_MESSAGES,
  PLAYER_COLORS,
  PLAYER_LIMIT_MAX,
  PLAYER_LIMIT_MIN,
  REVEAL_READY_TIMEOUT_SEC,
  VOTING_TIMER_MAX,
  VOTING_TIMER_MIN,
} from '../config.js';
import type {
  ChatMessage,
  GameSettings,
  Phase,
  PlayerPresence,
  PlayerRecord,
  PrivatePlayerState,
  PublicPlayerState,
  PublicRoomState,
  Role,
  RoomRecord,
  RoundOutcome,
  RoundState,
  VoteTarget,
} from '../types.js';
import { randomId, shuffle } from '../utils/random.js';
import { CATEGORY_LABELS, isValidCategory, normalizeWord, pickRelatedDecoy, resolveWordSelection } from './words.js';

const ROUND_PHASES_WITH_TIMER: Phase[] = ['ROLE_REVEAL', 'CLUE_ROUND', 'DISCUSSION', 'VOTING', 'LAST_GUESS'];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function now(): number {
  return Date.now();
}

export function toNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function maxImpostersForCount(playerCount: number): number {
  const safeByMajority = Math.max(1, Math.floor((playerCount - 1) / 2));
  return Math.min(IMPOSTER_MAX, safeByMajority);
}

export function defaultRoundState(): RoundState {
  return {
    index: 0,
    phase: 'LOBBY',
    secretWord: null,
    decoyWord: null,
    categoryLabel: null,
    imposters: [],
    clueOrder: [],
    currentTurnIndex: 0,
    skippedTurns: [],
    clues: [],
    suspicionTags: [],
    votes: {},
    voteRound: 1,
    voteCandidates: [],
    phaseEndsAt: null,
    paused: false,
    pauseStartedAt: null,
    elimination: null,
    lastGuess: null,
    outcome: null,
    playerRoles: {},
    playerWords: {},
  };
}

export function createPlayer(input: {
  id: string;
  name: string;
  avatar?: string;
  color?: string;
}): PlayerRecord {
  const ts = now();
  return {
    id: input.id,
    name: input.name.trim().slice(0, 20),
    nameKey: toNameKey(input.name),
    avatar: input.avatar ?? AVATARS[Math.floor(Math.random() * AVATARS.length)],
    color: input.color ?? PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)],
    score: 0,
    stats: {
      roundsPlayed: 0,
      crewWins: 0,
      imposterWins: 0,
      survivedRounds: 0,
    },
    isReady: false,
    isRoleReady: false,
    connected: true,
    isActive: true,
    socketId: null,
    disconnectedAt: null,
    joinedAt: ts,
    lastSeenAt: ts,
  };
}

export function createRoom(code: string, hostPlayer: PlayerRecord, publicRoom = false): RoomRecord {
  const ts = now();
  const room: RoomRecord = {
    code,
    createdAt: ts,
    updatedAt: ts,
    hostId: hostPlayer.id,
    phase: 'LOBBY',
    started: false,
    matchOver: false,
    settings: {
      ...DEFAULT_SETTINGS,
      publicRoom,
    },
    players: {
      [hostPlayer.id]: hostPlayer,
    },
    chat: [],
    round: defaultRoundState(),
  };
  return room;
}

export function playerList(room: RoomRecord): PlayerRecord[] {
  return Object.values(room.players);
}

export function activePlayers(room: RoomRecord): PlayerRecord[] {
  return playerList(room).filter((p) => p.isActive);
}

export function connectedActivePlayers(room: RoomRecord): PlayerRecord[] {
  return playerList(room).filter((p) => p.isActive && p.connected);
}

export function pickAvailableAvatar(room: RoomRecord): string {
  const used = new Set(playerList(room).map((p) => p.avatar));
  const free = AVATARS.filter((a) => !used.has(a));
  const source = free.length ? free : AVATARS;
  return source[Math.floor(Math.random() * source.length)];
}

export function pickAvailableColor(room: RoomRecord): string {
  const used = new Set(playerList(room).map((p) => p.color));
  const free = PLAYER_COLORS.filter((c) => !used.has(c));
  const source = free.length ? free : PLAYER_COLORS;
  return source[Math.floor(Math.random() * source.length)];
}

export function ensureHost(room: RoomRecord): void {
  const host = room.players[room.hostId];
  if (host && host.isActive) return;

  const onlineCandidate = connectedActivePlayers(room)[0];
  if (onlineCandidate) {
    room.hostId = onlineCandidate.id;
    return;
  }

  const anyActive = activePlayers(room)[0];
  if (anyActive) {
    room.hostId = anyActive.id;
  }
}

export function markDisconnected(room: RoomRecord, playerId: string): void {
  const p = room.players[playerId];
  if (!p) return;
  p.connected = false;
  p.socketId = null;
  p.disconnectedAt = now();
  p.lastSeenAt = now();
  room.updatedAt = now();
}

export function reconnectPlayer(room: RoomRecord, playerId: string, socketId: string): void {
  const p = room.players[playerId];
  if (!p) return;
  p.connected = true;
  p.isActive = true;
  p.socketId = socketId;
  p.disconnectedAt = null;
  p.lastSeenAt = now();
  room.updatedAt = now();
}

export function findReconnectCandidate(room: RoomRecord, playerId: string, name: string): PlayerRecord | null {
  const byId = room.players[playerId];
  if (byId && !byId.wasKicked) return byId;

  const nameKey = toNameKey(name);
  return (
    playerList(room).find((p) => p.nameKey === nameKey && !p.wasKicked && !p.connected) ?? null
  );
}

export function validateLobbySettings(room: RoomRecord, partial: Partial<GameSettings>): void {
  const s = room.settings;

  if (partial.maxPlayers !== undefined) {
    s.maxPlayers = clamp(Number(partial.maxPlayers), PLAYER_LIMIT_MIN, PLAYER_LIMIT_MAX);
  }

  if (partial.imposterCount !== undefined) {
    s.imposterCount = clamp(Number(partial.imposterCount), IMPOSTER_MIN, IMPOSTER_MAX);
  }

  if (partial.category !== undefined && isValidCategory(String(partial.category))) {
    s.category = String(partial.category);
  }

  if (partial.customWordMode !== undefined) s.customWordMode = Boolean(partial.customWordMode);
  if (partial.customWord !== undefined) s.customWord = String(partial.customWord).slice(0, 40);
  if (partial.customCategory !== undefined) s.customCategory = String(partial.customCategory).slice(0, 30);
  if (partial.showCategoryToImposter !== undefined) s.showCategoryToImposter = Boolean(partial.showCategoryToImposter);
  if (partial.imposterKnowsOtherImposters !== undefined) s.imposterKnowsOtherImposters = Boolean(partial.imposterKnowsOtherImposters);
  if (partial.decoyWordMode !== undefined) s.decoyWordMode = Boolean(partial.decoyWordMode);
  if (partial.clueSubmissionEnabled !== undefined) s.clueSubmissionEnabled = Boolean(partial.clueSubmissionEnabled);

  if (partial.clueTurnTimerSec !== undefined) {
    s.clueTurnTimerSec = clamp(Number(partial.clueTurnTimerSec), CLUE_TIMER_MIN, CLUE_TIMER_MAX);
  }
  if (partial.discussionTimerSec !== undefined) {
    s.discussionTimerSec = clamp(Number(partial.discussionTimerSec), DISCUSSION_TIMER_MIN, DISCUSSION_TIMER_MAX);
  }
  if (partial.votingTimerSec !== undefined) {
    s.votingTimerSec = clamp(Number(partial.votingTimerSec), VOTING_TIMER_MIN, VOTING_TIMER_MAX);
  }

  if (partial.roundsPerMatch !== undefined) {
    if (partial.roundsPerMatch === null) {
      s.roundsPerMatch = null;
    } else {
      const val = Number(partial.roundsPerMatch);
      s.roundsPerMatch = [3, 5, 10].includes(val) ? val : null;
    }
  }

  if (partial.enableLastGuess !== undefined) s.enableLastGuess = Boolean(partial.enableLastGuess);
  if (partial.gracePeriodSec !== undefined) s.gracePeriodSec = clamp(Number(partial.gracePeriodSec), 30, 180);
  if (partial.publicRoom !== undefined) s.publicRoom = Boolean(partial.publicRoom);
  if (partial.roomLocked !== undefined) s.roomLocked = Boolean(partial.roomLocked);

  const currentCount = activePlayers(room).length;
  const imposterCap = maxImpostersForCount(Math.max(3, currentCount));
  s.imposterCount = Math.min(s.imposterCount, imposterCap);

  if (!CATEGORY_LABELS.includes(s.category) && s.category !== 'ALL_RANDOM') {
    s.category = 'ALL_RANDOM';
  }

  room.updatedAt = now();
}

function setPhase(room: RoomRecord, phase: Phase, durationSec?: number): void {
  room.phase = phase;
  room.round.phase = phase;
  room.round.paused = false;
  room.round.pauseStartedAt = null;
  if (durationSec && ROUND_PHASES_WITH_TIMER.includes(phase)) {
    room.round.phaseEndsAt = now() + durationSec * 1000;
  } else {
    room.round.phaseEndsAt = null;
  }
  room.updatedAt = now();
}

export function startRound(room: RoomRecord): { ok: true } | { error: string } {
  const players = activePlayers(room);
  if (players.length < 3) return { error: 'Need at least 3 active players.' };
  if (players.length > room.settings.maxPlayers) return { error: 'Too many active players for current room limit.' };
  if (room.matchOver) return { error: 'Match is complete. Reset scores or return to lobby.' };

  const round = defaultRoundState();
  round.index = room.round.index + 1;

  const imposterCap = maxImpostersForCount(players.length);
  const imposterCount = Math.min(room.settings.imposterCount, imposterCap);
  const shuffled = shuffle(players.map((p) => p.id));
  round.imposters = shuffled.slice(0, imposterCount);

  const words = resolveWordSelection({
    category: room.settings.category,
    customWordMode: room.settings.customWordMode,
    customWord: room.settings.customWord,
    customCategory: room.settings.customCategory,
  });

  round.secretWord = words.secretWord;
  round.decoyWord = room.settings.decoyWordMode ? pickRelatedDecoy(words.secretWord, words.decoyWord) : null;
  round.categoryLabel = words.categoryLabel;

  round.clueOrder = shuffle(players.map((p) => p.id));
  round.currentTurnIndex = 0;
  round.voteCandidates = players.map((p) => p.id);

  players.forEach((p) => {
    p.isReady = false;
    p.isRoleReady = false;
    p.lastSeenAt = now();
    const role: Role = round.imposters.includes(p.id) ? 'IMPOSTER' : 'CREWMATE';
    round.playerRoles[p.id] = role;
    round.playerWords[p.id] = role === 'CREWMATE' ? words.secretWord : room.settings.decoyWordMode ? round.decoyWord : null;
  });

  room.round = round;
  room.started = true;
  room.settings.roomLocked = true;

  setPhase(room, 'ROLE_REVEAL', REVEAL_READY_TIMEOUT_SEC);
  return { ok: true };
}

export function beginClueOrDiscussion(room: RoomRecord): void {
  if (!room.settings.clueSubmissionEnabled) {
    startDiscussion(room);
    return;
  }

  const active = activePlayers(room).map((p) => p.id);
  room.round.clueOrder = room.round.clueOrder.filter((id) => active.includes(id));
  room.round.currentTurnIndex = 0;
  room.round.skippedTurns = [];
  setPhase(room, 'CLUE_ROUND', room.settings.clueTurnTimerSec);
}

function advanceClueTurn(room: RoomRecord): void {
  const order = room.round.clueOrder;
  while (room.round.currentTurnIndex < order.length) {
    const pid = order[room.round.currentTurnIndex];
    if (!room.players[pid]?.isActive) {
      room.round.skippedTurns.push(pid);
      room.round.currentTurnIndex += 1;
      continue;
    }
    const already = room.round.clues.some((c) => c.playerId === pid);
    if (already) {
      room.round.currentTurnIndex += 1;
      continue;
    }
    break;
  }

  if (room.round.currentTurnIndex >= order.length) {
    startDiscussion(room);
  } else {
    room.round.phaseEndsAt = now() + room.settings.clueTurnTimerSec * 1000;
  }
}

export function submitClue(room: RoomRecord, playerId: string, clueText: string): { ok: true } | { error: string } {
  if (room.phase !== 'CLUE_ROUND') return { error: 'Not in clue phase.' };
  const turnPlayerId = room.round.clueOrder[room.round.currentTurnIndex];
  if (turnPlayerId !== playerId) return { error: 'It is not your turn.' };

  const text = clueText.trim().slice(0, 80);
  if (!text) return { error: 'Clue cannot be empty.' };

  const normalized = normalizeWord(text);
  const word = room.round.secretWord ? normalizeWord(room.round.secretWord) : '';
  if (normalized === word || normalized.includes(word)) {
    return { error: 'Clue cannot contain the secret word.' };
  }

  room.round.clues.push({ playerId, text, at: now() });
  room.round.currentTurnIndex += 1;
  advanceClueTurn(room);
  room.updatedAt = now();
  return { ok: true };
}

export function skipCurrentTurn(room: RoomRecord): void {
  if (room.phase !== 'CLUE_ROUND') return;
  const turnPlayerId = room.round.clueOrder[room.round.currentTurnIndex];
  if (turnPlayerId) {
    room.round.skippedTurns.push(turnPlayerId);
    room.round.currentTurnIndex += 1;
  }
  advanceClueTurn(room);
  room.updatedAt = now();
}

export function startDiscussion(room: RoomRecord): void {
  setPhase(room, 'DISCUSSION', room.settings.discussionTimerSec);
}

export function pauseDiscussion(room: RoomRecord): { ok: true } | { error: string } {
  if (room.phase !== 'DISCUSSION') return { error: 'Not in discussion phase.' };
  if (room.round.paused) return { error: 'Already paused.' };
  room.round.paused = true;
  room.round.pauseStartedAt = now();
  room.updatedAt = now();
  return { ok: true };
}

export function resumeDiscussion(room: RoomRecord): { ok: true } | { error: string } {
  if (room.phase !== 'DISCUSSION') return { error: 'Not in discussion phase.' };
  if (!room.round.paused || !room.round.pauseStartedAt) return { error: 'Discussion is not paused.' };
  if (room.round.phaseEndsAt) {
    const pausedFor = now() - room.round.pauseStartedAt;
    room.round.phaseEndsAt += pausedFor;
  }
  room.round.paused = false;
  room.round.pauseStartedAt = null;
  room.updatedAt = now();
  return { ok: true };
}

export function addDiscussionTime(room: RoomRecord, seconds = 30): { ok: true } | { error: string } {
  if (room.phase !== 'DISCUSSION') return { error: 'Not in discussion phase.' };
  if (!room.round.phaseEndsAt) return { error: 'No active discussion timer.' };
  room.round.phaseEndsAt += seconds * 1000;
  room.updatedAt = now();
  return { ok: true };
}

export function startVoting(room: RoomRecord): void {
  room.round.votes = {};
  room.round.voteRound = room.round.voteRound || 1;
  if (!room.round.voteCandidates.length) {
    room.round.voteCandidates = activePlayers(room).map((p) => p.id);
  }
  setPhase(room, 'VOTING', room.settings.votingTimerSec);
}

export function submitVote(room: RoomRecord, voterId: string, target: VoteTarget): { ok: true } | { error: string } {
  if (room.phase !== 'VOTING') return { error: 'Not in voting phase.' };
  const voter = room.players[voterId];
  if (!voter || !voter.isActive) return { error: 'Voter is not active.' };

  const candidates = room.round.voteCandidates;
  if (target !== 'SKIP') {
    if (!candidates.includes(target)) return { error: 'Invalid vote target.' };
    if (target === voterId) return { error: 'You cannot vote for yourself.' };
  }

  room.round.votes[voterId] = target;
  room.updatedAt = now();
  return { ok: true };
}

function buildVoteCounts(votes: Record<string, VoteTarget>, candidates: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  candidates.forEach((id) => {
    counts[id] = 0;
  });

  Object.values(votes).forEach((target) => {
    if (target !== 'SKIP' && counts[target] !== undefined) {
      counts[target] += 1;
    }
  });

  return counts;
}

function allEligibleVoted(room: RoomRecord): boolean {
  const eligible = activePlayers(room).map((p) => p.id);
  if (!eligible.length) return false;
  return eligible.every((id) => room.round.votes[id]);
}

export function shouldFinalizeVote(room: RoomRecord): boolean {
  if (room.phase !== 'VOTING') return false;
  if (allEligibleVoted(room)) return true;
  return Boolean(room.round.phaseEndsAt && now() >= room.round.phaseEndsAt);
}

export function finalizeVoting(room: RoomRecord): void {
  const candidates = room.round.voteCandidates;
  const counts = buildVoteCounts(room.round.votes, candidates);

  const entries = Object.entries(counts);
  const max = Math.max(0, ...entries.map(([, count]) => count));
  const tied = entries.filter(([, count]) => count === max && max > 0).map(([id]) => id);

  if (max === 0) {
    room.round.elimination = {
      eliminatedId: null,
      tie: true,
      tiedIds: [],
      voteCounts: counts,
    };
    finishRound(room);
    return;
  }

  if (tied.length > 1) {
    if (room.round.voteRound === 1) {
      room.round.voteRound = 2;
      room.round.voteCandidates = tied;
      room.round.votes = {};
      setPhase(room, 'VOTING', room.settings.votingTimerSec);
      return;
    }

    room.round.elimination = {
      eliminatedId: null,
      tie: true,
      tiedIds: tied,
      voteCounts: counts,
    };
    finishRound(room);
    return;
  }

  const eliminatedId = tied[0] ?? null;
  room.round.elimination = {
    eliminatedId,
    tie: false,
    tiedIds: [],
    voteCounts: counts,
  };

  const eliminatedRole = eliminatedId ? room.round.playerRoles[eliminatedId] : null;
  if (eliminatedRole === 'IMPOSTER' && room.settings.enableLastGuess) {
    room.round.lastGuess = {
      imposterId: eliminatedId,
      guess: '',
      success: false,
    };
    setPhase(room, 'LAST_GUESS', LAST_GUESS_TIMEOUT_SEC);
    return;
  }

  finishRound(room);
}

export function submitLastGuess(room: RoomRecord, playerId: string, guess: string): { ok: true } | { error: string } {
  if (room.phase !== 'LAST_GUESS') return { error: 'Not in last guess phase.' };
  if (!room.round.lastGuess || room.round.lastGuess.imposterId !== playerId) {
    return { error: 'Only the eliminated imposter can submit a guess.' };
  }

  const cleanGuess = guess.trim().slice(0, 40);
  room.round.lastGuess.guess = cleanGuess;
  room.round.lastGuess.success = Boolean(room.round.secretWord && normalizeWord(cleanGuess) === normalizeWord(room.round.secretWord));
  finishRound(room);
  room.updatedAt = now();
  return { ok: true };
}

function scoreRound(room: RoomRecord): RoundOutcome {
  const elimination = room.round.elimination;
  const eliminatedId = elimination?.eliminatedId ?? null;
  const eliminatedWasImposter = eliminatedId ? room.round.playerRoles[eliminatedId] === 'IMPOSTER' : false;
  const stolen = Boolean(room.round.lastGuess?.success);
  const caughtImposter = Boolean(eliminatedWasImposter && !stolen);

  const winner: 'CREWMATES' | 'IMPOSTERS' = caughtImposter ? 'CREWMATES' : 'IMPOSTERS';
  const deltas: Record<string, number> = {};

  const voteDetails = Object.entries(room.round.votes).map(([voterId, target]) => ({ voterId, target }));

  const active = activePlayers(room);
  active.forEach((p) => {
    deltas[p.id] = 0;
    p.stats.roundsPlayed += 1;

    const role = room.round.playerRoles[p.id];
    if (winner === 'CREWMATES') {
      if (role === 'CREWMATE') {
        deltas[p.id] += 2;
        p.stats.crewWins += 1;
        if (eliminatedId !== p.id) {
          deltas[p.id] += 1;
          p.stats.survivedRounds += 1;
        }
      }

      const votedTarget = room.round.votes[p.id];
      if (votedTarget && votedTarget === eliminatedId && role === 'CREWMATE') {
        deltas[p.id] += 1;
      }
    } else {
      if (role === 'IMPOSTER') {
        deltas[p.id] += 3;
        p.stats.imposterWins += 1;
      }
    }

    p.score += deltas[p.id];
  });

  if (stolen && room.round.lastGuess?.imposterId) {
    const impId = room.round.lastGuess.imposterId;
    deltas[impId] = (deltas[impId] ?? 0) + 2;
    if (room.players[impId]) room.players[impId].score += 2;
  }

  return {
    secretWord: room.round.secretWord,
    categoryLabel: room.round.categoryLabel,
    eliminatedId,
    tie: Boolean(elimination?.tie),
    tiedIds: elimination?.tiedIds ?? [],
    voteCounts: elimination?.voteCounts ?? {},
    voteDetails,
    caughtImposter,
    imposterLastGuess: room.round.lastGuess
      ? {
          imposterId: room.round.lastGuess.imposterId,
          guess: room.round.lastGuess.guess,
          success: room.round.lastGuess.success,
        }
      : undefined,
    winner,
    scoreDeltas: deltas,
  };
}

export function finishRound(room: RoomRecord): void {
  const outcome = scoreRound(room);
  room.round.outcome = outcome;
  setPhase(room, 'ROUND_SUMMARY');

  if (room.settings.roundsPerMatch && room.round.index >= room.settings.roundsPerMatch) {
    room.matchOver = true;
  }
}

export function allRoleReady(room: RoomRecord): boolean {
  const active = activePlayers(room);
  return active.length > 0 && active.every((p) => p.isRoleReady);
}

export function addChat(room: RoomRecord, message: ChatMessage): void {
  room.chat.push(message);
  if (room.chat.length > MAX_CHAT_MESSAGES) {
    room.chat = room.chat.slice(room.chat.length - MAX_CHAT_MESSAGES);
  }
  room.updatedAt = now();
}

export function makeChatMessage(room: RoomRecord, playerId: string, text: string): ChatMessage | null {
  const p = room.players[playerId];
  if (!p) return null;
  const clean = text.trim().slice(0, 200);
  if (!clean) return null;
  return {
    id: randomId('m_'),
    playerId,
    playerName: p.name,
    text: clean,
    at: now(),
  };
}

export function handleMaintenance(room: RoomRecord): boolean {
  let changed = false;
  const nowMs = now();

  for (const p of playerList(room)) {
    if (!p.connected && p.isActive && p.disconnectedAt) {
      const elapsed = (nowMs - p.disconnectedAt) / 1000;
      if (elapsed >= room.settings.gracePeriodSec) {
        p.isActive = false;
        changed = true;
      }
    }
  }

  ensureHost(room);

  if (room.phase === 'ROLE_REVEAL') {
    if (allRoleReady(room) || (room.round.phaseEndsAt && nowMs >= room.round.phaseEndsAt)) {
      beginClueOrDiscussion(room);
      changed = true;
    }
  } else if (room.phase === 'CLUE_ROUND') {
    if (room.round.phaseEndsAt && nowMs >= room.round.phaseEndsAt) {
      skipCurrentTurn(room);
      changed = true;
    }
  } else if (room.phase === 'DISCUSSION') {
    if (!room.round.paused && room.round.phaseEndsAt && nowMs >= room.round.phaseEndsAt) {
      startVoting(room);
      changed = true;
    }
  } else if (room.phase === 'VOTING') {
    if (shouldFinalizeVote(room)) {
      finalizeVoting(room);
      changed = true;
    }
  } else if (room.phase === 'LAST_GUESS') {
    if (room.round.phaseEndsAt && nowMs >= room.round.phaseEndsAt) {
      finishRound(room);
      changed = true;
    }
  }

  if (changed) room.updatedAt = now();
  return changed;
}

function presenceFor(player: PlayerRecord): PlayerPresence {
  if (!player.isActive) return 'inactive';
  return player.connected ? 'online' : 'offline';
}

export function publicState(room: RoomRecord): PublicRoomState {
  const players: PublicPlayerState[] = playerList(room).map((p) => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    color: p.color,
    score: p.score,
    stats: p.stats,
    isReady: p.isReady,
    isRoleReady: p.isRoleReady,
    isHost: p.id === room.hostId,
    presence: presenceFor(p),
    hasSubmittedClue: room.round.clues.some((c) => c.playerId === p.id),
    hasVoted: Boolean(room.round.votes[p.id]),
  }));

  return {
    code: room.code,
    phase: room.phase,
    started: room.started,
    hostId: room.hostId,
    matchOver: room.matchOver,
    settings: room.settings,
    roundIndex: room.round.index,
    phaseEndsAt: room.round.phaseEndsAt,
    paused: room.round.paused,
    categoryLabel: room.phase === 'ROUND_SUMMARY' || room.phase === 'DISCUSSION' || room.phase === 'VOTING' || room.phase === 'LAST_GUESS'
      ? room.round.categoryLabel
      : null,
    clueOrder: room.round.clueOrder,
    currentTurnPlayerId: room.phase === 'CLUE_ROUND' ? room.round.clueOrder[room.round.currentTurnIndex] ?? null : null,
    voteRound: room.round.voteRound,
    voteCandidates: room.round.voteCandidates,
    players,
    clues: room.round.clues,
    suspicionTags: room.round.suspicionTags,
    elimination: room.round.elimination,
    outcome: room.phase === 'ROUND_SUMMARY' ? room.round.outcome : null,
    chat: room.chat,
  };
}

export function addSuspicionTag(
  room: RoomRecord,
  fromPlayerId: string,
  toPlayerId: string,
  label: 'SUS' | 'SAFE',
): { ok: true } | { error: string } {
  if (!room.players[fromPlayerId] || !room.players[toPlayerId]) {
    return { error: 'Invalid player(s).' };
  }
  if (fromPlayerId === toPlayerId) return { error: 'Cannot tag yourself.' };
  if (!['SUS', 'SAFE'].includes(label)) return { error: 'Invalid tag.' };

  room.round.suspicionTags.push({
    fromPlayerId,
    toPlayerId,
    label,
    at: Date.now(),
  });
  if (room.round.suspicionTags.length > 200) {
    room.round.suspicionTags = room.round.suspicionTags.slice(-200);
  }
  room.updatedAt = Date.now();
  return { ok: true };
}

export function privateStateFor(room: RoomRecord, playerId: string): PrivatePlayerState {
  const role = room.round.playerRoles[playerId] ?? null;
  const playerWord = room.round.playerWords[playerId] ?? null;
  const isImposter = role === 'IMPOSTER';

  let teammates: string[] = [];
  if (isImposter && room.settings.imposterKnowsOtherImposters && room.round.imposters.length > 1) {
    teammates = room.round.imposters
      .filter((id) => id !== playerId)
      .map((id) => room.players[id]?.name)
      .filter(Boolean) as string[];
  }

  return {
    playerId,
    role,
    word: role === 'CREWMATE' ? playerWord : room.settings.decoyWordMode ? playerWord : null,
    category:
      role === 'CREWMATE' || room.settings.showCategoryToImposter
        ? room.round.categoryLabel
        : null,
    teammateNames: teammates,
  };
}

export function resetScores(room: RoomRecord): void {
  playerList(room).forEach((p) => {
    p.score = 0;
    p.stats = {
      roundsPlayed: 0,
      crewWins: 0,
      imposterWins: 0,
      survivedRounds: 0,
    };
  });
  room.matchOver = false;
  room.updatedAt = now();
}

export function backToLobby(room: RoomRecord): void {
  room.phase = 'LOBBY';
  room.round = defaultRoundState();
  room.matchOver = false;
  room.started = false;
  room.settings.roomLocked = false;
  playerList(room).forEach((p) => {
    p.isReady = false;
    p.isRoleReady = false;
  });
  room.updatedAt = now();
}

export function addOrReactivatePlayer(room: RoomRecord, player: PlayerRecord): void {
  room.players[player.id] = player;
  room.updatedAt = now();
}

export function removePlayerHard(room: RoomRecord, playerId: string): void {
  delete room.players[playerId];
  ensureHost(room);
  room.updatedAt = now();
}

export function markPlayerReady(room: RoomRecord, playerId: string, ready: boolean): void {
  const p = room.players[playerId];
  if (!p) return;
  p.isReady = ready;
  p.lastSeenAt = now();
  room.updatedAt = now();
}

export function markRoleReady(room: RoomRecord, playerId: string, ready: boolean): void {
  const p = room.players[playerId];
  if (!p) return;
  p.isRoleReady = ready;
  p.lastSeenAt = now();
  room.updatedAt = now();
}

export function allLobbyReady(room: RoomRecord): boolean {
  const participants = connectedActivePlayers(room);
  if (participants.length < 3) return false;
  return participants.every((p) => p.isReady);
}

export function roomHasAnyConnected(room: RoomRecord): boolean {
  return playerList(room).some((p) => p.connected);
}

export function roomHasAnyActive(room: RoomRecord): boolean {
  return activePlayers(room).length > 0;
}

export function availableCategories(): string[] {
  return ['ALL_RANDOM', ...CATEGORY_LABELS];
}

export function canJoinAsNew(room: RoomRecord): boolean {
  return activePlayers(room).length < room.settings.maxPlayers;
}

export function makeSystemInvite(baseUrl: string, roomCode: string): string {
  return `${baseUrl.replace(/\/$/, '')}/?room=${encodeURIComponent(roomCode)}`;
}

export function buildRoundSummaryRoles(room: RoomRecord): Record<string, Role> {
  return room.round.playerRoles;
}

export function touchRoom(room: RoomRecord): void {
  room.updatedAt = now();
}
