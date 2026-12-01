import type { Server, Socket } from 'socket.io';
import type { RoomRepository } from '../repositories/RoomRepository.js';
import {
  addChat,
  addOrReactivatePlayer,
  allLobbyReady,
  allRoleReady,
  availableCategories,
  backToLobby,
  beginClueOrDiscussion,
  buildRoundSummaryRoles,
  canJoinAsNew,
  createPlayer,
  createRoom,
  ensureHost,
  finalizeVoting,
  findReconnectCandidate,
  makeChatMessage,
  makeSystemInvite,
  markDisconnected,
  markPlayerReady,
  markRoleReady,
  pauseDiscussion,
  pickAvailableAvatar,
  pickAvailableColor,
  privateStateFor,
  publicState,
  reconnectPlayer,
  removePlayerHard,
  resetScores,
  resumeDiscussion,
  roomHasAnyActive,
  roomHasAnyConnected,
  startRound,
  startVoting,
  submitClue,
  submitLastGuess,
  submitVote,
  addDiscussionTime,
  addSuspicionTag,
  skipCurrentTurn,
  toNameKey,
  touchRoom,
  validateLobbySettings,
} from '../game/engine.js';
import { randomCode, randomId } from '../utils/random.js';

interface Ack {
  (payload: Record<string, unknown>): void;
}

function cleanName(value: unknown): string {
  return String(value ?? '').trim().slice(0, 20);
}

function cleanCode(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

export function registerSocketHandlers(io: Server, repo: RoomRepository): void {
  async function emitRoomState(roomCode: string): Promise<void> {
    const room = await repo.getRoom(roomCode);
    if (!room) return;

    const pub = publicState(room);
    io.to(room.code).emit('state:update', {
      room: pub,
      categories: availableCategories(),
      revealRoles: room.phase === 'ROUND_SUMMARY' ? buildRoundSummaryRoles(room) : null,
    });

    for (const player of Object.values(room.players)) {
      if (!player.socketId) continue;
      io.to(player.socketId).emit('state:private', privateStateFor(room, player.id));
    }
  }

  async function saveAndEmit(roomCode: string, roomMutator: (room: Awaited<ReturnType<RoomRepository['getRoom']>>) => void): Promise<void> {
    const room = await repo.getRoom(roomCode);
    if (!room) return;
    roomMutator(room);
    await repo.saveRoom(room);
    await emitRoomState(roomCode);
  }

  async function assignUniqueRoomCode(): Promise<string> {
    for (let i = 0; i < 20; i += 1) {
      const code = randomCode();
      const exists = await repo.getRoom(code);
      if (!exists) return code;
    }
    return randomCode(6);
  }

  function bindSocketToRoom(socket: Socket, roomCode: string, playerId: string): void {
    socket.data.roomCode = roomCode;
    socket.data.playerId = playerId;
    socket.join(roomCode);
  }

  io.on('connection', (socket) => {
    socket.data.roomCode = null;
    socket.data.playerId = null;

    socket.on('room:create', async (payload: { name: string; playerId: string; publicRoom?: boolean }, ack?: Ack) => {
      const name = cleanName(payload?.name);
      const playerId = String(payload?.playerId ?? '').trim() || randomId('p_');
      if (!name) {
        ack?.({ error: 'Please enter a display name.' });
        return;
      }

      const code = await assignUniqueRoomCode();
      const player = createPlayer({ id: playerId, name });
      const room = createRoom(code, player, Boolean(payload?.publicRoom));
      player.avatar = pickAvailableAvatar(room);
      player.color = pickAvailableColor(room);
      player.socketId = socket.id;

      await repo.saveRoom(room);
      bindSocketToRoom(socket, room.code, player.id);

      const origin = socket.handshake.headers.origin || '';
      ack?.({
        ok: true,
        roomCode: room.code,
        playerId: player.id,
        inviteLink: makeSystemInvite(String(origin || 'http://localhost:5173'), room.code),
      });
      await emitRoomState(room.code);
    });

    socket.on('room:join', async (payload: { roomCode: string; name: string; playerId: string }, ack?: Ack) => {
      const roomCode = cleanCode(payload?.roomCode);
      const name = cleanName(payload?.name);
      const playerId = String(payload?.playerId ?? '').trim();

      const room = await repo.getRoom(roomCode);
      if (!room) {
        ack?.({ error: 'Room not found.' });
        return;
      }

      if (!name) {
        ack?.({ error: 'Please enter a display name.' });
        return;
      }

      const existing = findReconnectCandidate(room, playerId, name);
      if (existing) {
        if (existing.wasKicked) {
          ack?.({ error: 'You were removed from this room by the host.' });
          return;
        }

        existing.name = name;
        existing.nameKey = toNameKey(name);
        reconnectPlayer(room, existing.id, socket.id);
        bindSocketToRoom(socket, room.code, existing.id);
        await repo.saveRoom(room);
        ack?.({ ok: true, roomCode: room.code, playerId: existing.id, reconnected: true });
        await emitRoomState(room.code);
        return;
      }

      if (room.settings.roomLocked) {
        ack?.({ error: 'Room is locked by host.' });
        return;
      }
      if (!canJoinAsNew(room)) {
        ack?.({ error: 'Room is full.' });
        return;
      }

      const newPlayerId = playerId || randomId('p_');
      const player = createPlayer({
        id: newPlayerId,
        name,
        avatar: pickAvailableAvatar(room),
        color: pickAvailableColor(room),
      });
      player.socketId = socket.id;
      addOrReactivatePlayer(room, player);

      bindSocketToRoom(socket, room.code, player.id);
      await repo.saveRoom(room);
      ack?.({ ok: true, roomCode: room.code, playerId: player.id, reconnected: false });
      await emitRoomState(room.code);
    });

    socket.on('player:updateProfile', async (payload: { avatar?: string; color?: string }, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      await saveAndEmit(roomCode, (room) => {
        if (!room) return;
        const p = room.players[playerId];
        if (!p) return;
        if (payload.avatar) p.avatar = String(payload.avatar).slice(0, 4);
        if (payload.color) p.color = String(payload.color).slice(0, 20);
        touchRoom(room);
      });
      ack?.({ ok: true });
    });

    socket.on('lobby:toggleReady', async (_payload: unknown, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      await saveAndEmit(roomCode, (room) => {
        if (!room || room.phase !== 'LOBBY') return;
        const p = room.players[playerId];
        if (!p) return;
        markPlayerReady(room, playerId, !p.isReady);
      });
      ack?.({ ok: true });
    });

    socket.on('lobby:updateSettings', async (payload: Record<string, unknown>, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });
      if (room.hostId !== playerId) return ack?.({ error: 'Only host can change settings.' });
      if (room.phase !== 'LOBBY') return ack?.({ error: 'Settings can only change in lobby.' });

      validateLobbySettings(room, payload as never);
      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('lobby:lockRoom', async (payload: { locked: boolean }, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      await saveAndEmit(roomCode, (room) => {
        if (!room) return;
        if (room.hostId !== playerId) return;
        room.settings.roomLocked = Boolean(payload?.locked);
        touchRoom(room);
      });
      ack?.({ ok: true });
    });

    socket.on('lobby:startGame', async (_payload: unknown, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });
      if (room.hostId !== playerId) return ack?.({ error: 'Only host can start the game.' });
      if (!allLobbyReady(room)) return ack?.({ error: 'At least 3 active players must be ready.' });

      const started = startRound(room);
      if ('error' in started) {
        ack?.(started);
        return;
      }

      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('role:ready', async (_payload: unknown, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      await saveAndEmit(roomCode, (room) => {
        if (!room || room.phase !== 'ROLE_REVEAL') return;
        markRoleReady(room, playerId, true);
        if (allRoleReady(room)) beginClueOrDiscussion(room);
      });

      ack?.({ ok: true });
    });

    socket.on('clue:submit', async (payload: { text: string }, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });

      const result = submitClue(room, playerId, String(payload?.text ?? ''));
      if ('error' in result) return ack?.(result);

      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('discussion:pause', async (_payload: unknown, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });
      if (room.hostId !== playerId) return ack?.({ error: 'Only host can pause.' });

      const result = pauseDiscussion(room);
      if ('error' in result) return ack?.(result);
      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('discussion:resume', async (_payload: unknown, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });
      if (room.hostId !== playerId) return ack?.({ error: 'Only host can resume.' });

      const result = resumeDiscussion(room);
      if ('error' in result) return ack?.(result);
      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('discussion:addTime', async (payload: { seconds?: number }, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });
      if (room.hostId !== playerId) return ack?.({ error: 'Only host can add time.' });

      const result = addDiscussionTime(room, Number(payload?.seconds ?? 30));
      if ('error' in result) return ack?.(result);
      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('discussion:tag', async (payload: { toPlayerId: string; label: 'SUS' | 'SAFE' }, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });
      if (room.phase !== 'DISCUSSION') return ack?.({ error: 'Tags only in discussion phase.' });

      const result = addSuspicionTag(room, playerId, String(payload?.toPlayerId), payload?.label ?? 'SUS');
      if ('error' in result) return ack?.(result);

      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('vote:cast', async (payload: { target: string | 'SKIP' }, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });

      const result = submitVote(room, playerId, (payload?.target as string | 'SKIP') ?? 'SKIP');
      if ('error' in result) return ack?.(result);

      // Fast path: if everyone has voted, immediately finalize.
      if (room.phase === 'VOTING') {
        const activeIds = Object.values(room.players)
          .filter((p) => p.isActive)
          .map((p) => p.id);
        const done = activeIds.every((id) => room.round.votes[id]);
        if (done) finalizeVoting(room);
      }

      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('imposter:lastGuess', async (payload: { guess: string }, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });

      const result = submitLastGuess(room, playerId, String(payload?.guess ?? ''));
      if ('error' in result) return ack?.(result);
      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('round:next', async (_payload: unknown, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });
      if (room.hostId !== playerId) return ack?.({ error: 'Only host can start next round.' });
      if (room.phase !== 'ROUND_SUMMARY') return ack?.({ error: 'Round is not finished yet.' });

      const result = startRound(room);
      if ('error' in result) return ack?.(result);
      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('round:backToLobby', async (_payload: unknown, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      await saveAndEmit(roomCode, (room) => {
        if (!room) return;
        if (room.hostId !== playerId) return;
        backToLobby(room);
      });
      ack?.({ ok: true });
    });

    socket.on('scoreboard:reset', async (_payload: unknown, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      await saveAndEmit(roomCode, (room) => {
        if (!room) return;
        if (room.hostId !== playerId) return;
        resetScores(room);
      });
      ack?.({ ok: true });
    });

    socket.on('host:kickPlayer', async (payload: { playerId: string }, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const requesterId = socket.data.playerId as string | null;
      if (!roomCode || !requesterId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });
      if (room.hostId !== requesterId) return ack?.({ error: 'Only host can kick players.' });

      const targetId = String(payload?.playerId ?? '');
      const target = room.players[targetId];
      if (!target) return ack?.({ error: 'Player not found.' });
      if (targetId === requesterId) return ack?.({ error: 'Cannot kick yourself.' });

      target.wasKicked = true;
      target.isActive = false;
      target.connected = false;

      if (target.socketId) {
        io.to(target.socketId).emit('room:kicked');
      }
      target.socketId = null;
      ensureHost(room);

      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('chat:send', async (payload: { text: string }, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });
      const msg = makeChatMessage(room, playerId, String(payload?.text ?? ''));
      if (!msg) return ack?.({ error: 'Empty message.' });

      addChat(room, msg);
      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('clue:skipTurn', async (_payload: unknown, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ error: 'Not in room.' });

      const room = await repo.getRoom(roomCode);
      if (!room) return ack?.({ error: 'Room missing.' });
      if (room.hostId !== playerId) return ack?.({ error: 'Only host can skip turns.' });

      skipCurrentTurn(room);
      await repo.saveRoom(room);
      await emitRoomState(room.code);
      ack?.({ ok: true });
    });

    socket.on('room:leave', async (_payload: unknown, ack?: Ack) => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return ack?.({ ok: true });

      const room = await repo.getRoom(roomCode);
      if (room) {
        const p = room.players[playerId];
        if (p) {
          p.connected = false;
          p.socketId = null;
          p.isActive = false;
          p.disconnectedAt = Date.now();
        }
        ensureHost(room);
        if (!roomHasAnyActive(room)) {
          await repo.deleteRoom(room.code);
        } else {
          await repo.saveRoom(room);
          await emitRoomState(room.code);
        }
      }

      socket.leave(roomCode);
      socket.data.roomCode = null;
      socket.data.playerId = null;
      ack?.({ ok: true });
    });

    socket.on('disconnect', async () => {
      const roomCode = socket.data.roomCode as string | null;
      const playerId = socket.data.playerId as string | null;
      if (!roomCode || !playerId) return;

      const room = await repo.getRoom(roomCode);
      if (!room) return;

      markDisconnected(room, playerId);
      ensureHost(room);

      if (!roomHasAnyConnected(room) && !roomHasAnyActive(room)) {
        await repo.deleteRoom(room.code);
        return;
      }

      await repo.saveRoom(room);
      await emitRoomState(room.code);
    });
  });
}
