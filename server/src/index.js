import express from "express";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import cors from "cors";
import { Server } from "socket.io";
import {
  createRoom,
  getRoom,
  deleteRoom,
  makePlayer,
  MAX_PLAYERS,
  PHASES,
  MIN_PLAYERS,
  listPublicRooms,
  listRooms,
  saveRooms,
} from "./rooms.js";
import {
  drawWords,
  generateCustomCategoryPoolDetailed,
  customCategoryFallbackNotice,
  makeCustomCategoryId,
  sanitizeCustomCategoryLabel,
  normalizeWord,
} from "./words.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || true; // reflect origin in dev
const DEBUG_RUNTIME = process.env.DEBUG_RUNTIME !== "false";

function dlog(...args) {
  if (!DEBUG_RUNTIME) return;
  console.log("[runtime][server]", ...args);
}

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.get("/health", (_req, res) => res.json({ ok: true }));

app.get("/api/public-rooms", (_req, res) => {
  res.json({ rooms: listPublicRooms(40) });
});

app.post("/api/scrambler/custom-category", async (req, res) => {
  const raw = String(req.body?.label || "").trim();
  const label = sanitizeCustomCategoryLabel(raw);
  if (!label) return res.status(400).json({ error: "Category name cannot be empty." });

  const size = Math.max(12, Math.min(64, Number(req.body?.size || 24)));
  const generated = await generateCustomCategoryPoolDetailed(label, size);
  const pool = generated.pool;
  const warning = customCategoryFallbackNotice(label, generated);

  return res.json({
    ok: true,
    category: {
      id: makeCustomCategoryId(label),
      label,
      pool,
    },
    ...(warning ? { warning } : {}),
  });
});

app.post("/api/scrambler/queue", async (req, res) => {
  const count = Math.max(5, Math.min(30, Number(req.body?.count || 10)));

  const selectionsRaw = Array.isArray(req.body?.categorySelections)
    ? req.body.categorySelections
    : ["random"];
  const categorySelections = selectionsRaw
    .map((x) => String(x || "").trim())
    .filter(Boolean);

  const customCategories = Array.isArray(req.body?.customCategories)
    ? req.body.customCategories
        .map((c) => ({
          id: String(c?.id || "").trim(),
          label: sanitizeCustomCategoryLabel(c?.label || ""),
        }))
        .filter((c) => c.id && c.label)
    : [];

  const customCategoryPoolsInput =
    req.body?.customCategoryPools && typeof req.body.customCategoryPools === "object"
      ? req.body.customCategoryPools
      : {};

  const customCategoryPools = { ...customCategoryPoolsInput };
  const warnings = new Set();

  // Robustness: if selected custom categories are missing/empty on client state,
  // rebuild them server-side via the same generator used by Imposter mode.
  const customById = new Map(customCategories.map((c) => [c.id, c]));
  const selectedCustomIds = categorySelections
    .filter((id) => String(id).startsWith("custom::"));

  for (const id of selectedCustomIds) {
    if (!customById.has(id)) {
      const fallbackLabel = sanitizeCustomCategoryLabel(
        String(id).replace(/^custom::/, "").replace(/-/g, " ")
      );
      if (fallbackLabel) {
        const c = { id, label: fallbackLabel };
        customCategories.push(c);
        customById.set(id, c);
      }
    }

    const existingPool = Array.isArray(customCategoryPools[id])
      ? customCategoryPools[id].filter(Boolean)
      : [];
    if (existingPool.length >= 8) continue;

    const label = customById.get(id)?.label;
    if (!label) continue;
    const generated = await generateCustomCategoryPoolDetailed(label, 24);
    customCategoryPools[id] = generated.pool;
    const warning = customCategoryFallbackNotice(label, generated);
    if (warning) warnings.add(warning);
    dlog(
      `scrambler: regenerated pool id=${id} label="${label}" size=${generated.pool.length} source=${generated.source} reason=${generated.reason || "ok"}`
    );
  }

  const words = [];
  const seen = new Set();
  const maxTries = count * 8;
  let tries = 0;

  while (words.length < count && tries < maxTries) {
    tries += 1;
    const draw = drawWords(categorySelections, 1, {
      customCategories,
      customCategoryPools,
    });
    const w = String(draw.words?.[0] || "").trim();
    const key = normalizeWord(w);
    if (!w || !key || seen.has(key)) continue;
    seen.add(key);
    words.push(w);
  }

  // Fill if uniqueness was exhausted.
  while (words.length < count) {
    const draw = drawWords(categorySelections, 1, {
      customCategories,
      customCategoryPools,
    });
    const w = String(draw.words?.[0] || "").trim() || "Mystery";
    words.push(w);
  }

  return res.json({ ok: true, words, warnings: [...warnings] });
});

// Serve the built client (npm run build) in production, if present.
const clientDist = path.resolve(__dirname, "../../client/dist");
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get("*", (_req, res) => res.sendFile(path.join(clientDist, "index.html")));
}

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: CLIENT_ORIGIN, methods: ["GET", "POST"] },
  transports: ["websocket", "polling"],
  pingTimeout: 25000,
  pingInterval: 10000,
});

const AVATARS = [
  "🦊",
  "🐼",
  "🐸",
  "🦁",
  "🐵",
  "🐙",
  "🦉",
  "🐯",
  "🐨",
  "🦄",
  "🐷",
  "🐢",
  "🐧",
  "🐺",
  "🐝",
];

function pickAvatar(room) {
  const used = new Set(room.playerList.map((p) => p.avatar));
  const free = AVATARS.filter((a) => !used.has(a));
  const pool = free.length ? free : AVATARS;
  return pool[Math.floor(Math.random() * pool.length)];
}

/** Broadcast public state + deliver private roles to each connected player. */
function sync(room) {
  if (!room) return;
  const state = room.publicState();
  room._lastBroadcastAt = Date.now();
  dlog(`sync room=${room.code} phase=${room.phase} players=${state.players.length}`);
  io.to(room.code).emit("room:state", state);

  for (const p of room.playerList) {
    if (!p.socketId) continue;
    io.to(p.socketId).emit("room:role", room.roleFor(p.id));
  }
}

function syncSocket(room, socketId, playerId) {
  if (!room || !socketId) return;
  io.to(socketId).emit("room:state", room.publicState());
  io.to(socketId).emit("room:role", room.roleFor(playerId));
}

function cleanName(value) {
  return String(value || "").trim().slice(0, 16);
}

io.on("connection", (socket) => {
  // Track which room/player this socket belongs to.
  socket.data.roomCode = null;
  socket.data.playerId = null;

  function currentRoom() {
    return socket.data.roomCode ? getRoom(socket.data.roomCode) : null;
  }

  function attach(room, player) {
    socket.data.roomCode = room.code;
    socket.data.playerId = player.id;
    player.socketId = socket.id;
    player.connected = true;
    if (player.isActive !== false) player.isActive = true;
    player.disconnectedAt = null;
    socket.join(room.code);
    room.touch();
    saveRooms();
    // Send immediate state to the newly attached socket so UI updates instantly,
    // even if a room-wide broadcast is delayed or missed.
    syncSocket(room, socket.id, player.id);
  }

  socket.on("room:create", ({ name, playerId, publicRoom }, cb) => {
    const clean = cleanName(name);
    if (!clean) return cb?.({ error: "Please enter a name." });

    const room = createRoom();
    if (publicRoom !== undefined) room.settings.publicRoom = !!publicRoom;

    const id = String(playerId || "").trim() || `p_${Math.random().toString(36).slice(2, 10)}`;
    const player = makePlayer(id, clean, pickAvatar(room));
    room.addPlayer(player);
    attach(room, player);

    cb?.({ ok: true, code: room.code });
    dlog(`room:create code=${room.code} host=${player.id} name=${player.name}`);
    sync(room);
  });

  socket.on("room:join", ({ code, name, playerId }, cb) => {
    const room = getRoom(code);
    if (!room) return cb?.({ error: "Room not found." });

    const clean = cleanName(name);
    if (!clean) return cb?.({ error: "Please enter a name." });

    // 1) Strongest: reconnect by same playerId
    const byId = room.players.get(String(playerId || ""));
    if (byId && !byId.kicked) {
      room.upsertRejoin(byId, { socketId: socket.id, name: clean });
      attach(room, byId);
      cb?.({ ok: true, code: room.code });
      dlog(`room:join reconnect-by-id code=${room.code} player=${byId.id}`);
      return sync(room);
    }

    // 2) Fallback: reconnect by same name (case-insensitive)
    const byName = room.findReconnectByName(clean);
    if (byName && !byName.kicked) {
      if (byName.connected && byName.socketId && byName.socketId !== socket.id) {
        const old = io.sockets.sockets.get(byName.socketId);
        if (old) {
          io.to(old.id).emit("room:kicked", { reason: "reconnected_elsewhere" });
          old.leave(room.code);
          old.data.roomCode = null;
          old.data.playerId = null;
        }
      }
      room.upsertRejoin(byName, { socketId: socket.id, name: clean });
      attach(room, byName);
      cb?.({ ok: true, code: room.code });
      dlog(`room:join reconnect-by-name code=${room.code} player=${byName.id}`);
      return sync(room);
    }

    if (room.settings.roomLocked) {
      return cb?.({ error: "Room is locked." });
    }

    const activeCount = room.playerList.length;
    const cap = Math.min(MAX_PLAYERS, room.settings.maxPlayers || MAX_PLAYERS);
    if (activeCount >= cap) {
      return cb?.({ error: "Room is full." });
    }

    const joiningMidGame = room.phase !== PHASES.LOBBY;

    const id = String(playerId || "").trim() || `p_${Math.random().toString(36).slice(2, 10)}`;
    const player = makePlayer(id, clean, pickAvatar(room));
    if (joiningMidGame) {
      // Join as spectator for fairness. They become active next round.
      player.isActive = false;
      player.pendingNextRound = true;
    }
    room.addPlayer(player);
    attach(room, player);

    cb?.({ ok: true, code: room.code, waitingNextRound: joiningMidGame });
    dlog(
      `room:join fresh code=${room.code} player=${player.id} name=${player.name} midgame=${joiningMidGame}`
    );
    sync(room);
  });

  socket.on("room:sync", (_p, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    syncSocket(room, socket.id, socket.data.playerId);
    cb?.({ ok: true });
  });

  socket.on("game:start", (_p, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    if (room.hostId !== socket.data.playerId) return cb?.({ error: "Only the host can start." });

    const connectedCount = room.activeConnectedPlayers().length;
    if (connectedCount < MIN_PLAYERS) {
      return cb?.({ error: `Need at least ${MIN_PLAYERS} connected players.` });
    }

    const res = room.startRound();
    if (res.error) return cb?.(res);

    cb?.({ ok: true });
    dlog(`game:start code=${room.code} round=${room.round}`);
    saveRooms();
    sync(room);
  });

  socket.on("game:roleReady", (_p, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    const res = room.markRoleReady(socket.data.playerId);
    if (res.error) return cb?.(res);
    cb?.({ ok: true });
    saveRooms();
    sync(room);
  });

  socket.on("room:settings", async (settings, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    if (room.hostId !== socket.data.playerId) return cb?.({ error: "Only the host can change settings." });

    const payload = settings || {};
    const keys = Object.keys(payload);

    if (room.phase !== PHASES.LOBBY) {
      const allowedDuringGame = new Set([
        "category",
        "categorySelections",
        "addCustomCategoryLabel",
      ]);
      const blocked = keys.filter((k) => !allowedDuringGame.has(k));
      if (blocked.length) {
        return cb?.({
          error: "Only category selection can be changed mid-game.",
        });
      }
    }

    if (payload.addCustomCategoryLabel !== undefined) {
      const label = String(payload.addCustomCategoryLabel || "").trim();
      if (!label) return cb?.({ error: "Custom category name cannot be empty." });

      const generated = await generateCustomCategoryPoolDetailed(label, 24);
      const pool = generated.pool;
      const warning = customCategoryFallbackNotice(label, generated);
      dlog(
        `room:settings addCustomCategory label="${label}" poolSize=${pool.length} source=${generated.source} reason=${generated.reason || "ok"}`
      );
      const addRes = room.addCustomCategory(label, pool);
      if (addRes.error) return cb?.(addRes);
      if (warning) {
        room.updateSettings(payload);
        dlog(`room:settings code=${room.code} keys=${Object.keys(payload).join(",")}`);
        cb?.({ ok: true, warning });
        saveRooms();
        sync(room);
        return;
      }
    }

    room.updateSettings(payload);
    dlog(`room:settings code=${room.code} keys=${Object.keys(payload).join(",")}`);
    cb?.({ ok: true });
    saveRooms();
    sync(room);
  });

  socket.on("room:lock", ({ locked }, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    if (room.hostId !== socket.data.playerId) return cb?.({ error: "Only the host can lock room." });
    room.settings.roomLocked = !!locked;
    room.touch();
    dlog(`room:lock code=${room.code} locked=${!!locked}`);
    cb?.({ ok: true });
    saveRooms();
    sync(room);
  });

  socket.on("room:kick", ({ playerId }, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    if (room.hostId !== socket.data.playerId) return cb?.({ error: "Only the host can kick players." });
    if (playerId === socket.data.playerId) return cb?.({ error: "You can't kick yourself." });

    const target = room.players.get(playerId);
    if (!target) return cb?.({ error: "Player not found." });

    if (target.socketId) {
      io.to(target.socketId).emit("room:kicked");
      const s = io.sockets.sockets.get(target.socketId);
      if (s) {
        s.leave(room.code);
        s.data.roomCode = null;
        s.data.playerId = null;
      }
    }

    target.kicked = true;
    room.removePlayer(playerId);
    dlog(`room:kick code=${room.code} target=${playerId}`);

    if (room.players.size === 0) {
      deleteRoom(room.code);
    } else {
      sync(room);
    }

    saveRooms();
    cb?.({ ok: true });
  });

  socket.on("game:skipTurn", (_p, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    const res = room.skipCurrentTurn(socket.data.playerId);
    if (res.error) return cb?.(res);

    cb?.({ ok: true });
    saveRooms();
    sync(room);
  });

  socket.on("game:discussionPause", (_p, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    const res = room.pauseDiscussion(socket.data.playerId);
    if (res.error) return cb?.(res);
    cb?.({ ok: true });
    dlog(`discussion:pause code=${room.code}`);
    saveRooms();
    sync(room);
  });

  socket.on("game:discussionResume", (_p, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    const res = room.resumeDiscussion(socket.data.playerId);
    if (res.error) return cb?.(res);
    cb?.({ ok: true });
    dlog(`discussion:resume code=${room.code}`);
    saveRooms();
    sync(room);
  });

  socket.on("game:discussionAddTime", ({ seconds }, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    const res = room.addDiscussionTime(socket.data.playerId, Number(seconds || 30));
    if (res.error) return cb?.(res);
    cb?.({ ok: true });
    dlog(`discussion:addTime code=${room.code} seconds=${Number(seconds || 30)}`);
    saveRooms();
    sync(room);
  });

  socket.on("game:startVoting", (_p, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    const res = room.startVotingNow(socket.data.playerId);
    if (res.error) return cb?.(res);
    cb?.({ ok: true });
    dlog(`discussion:startVoting code=${room.code} by=${socket.data.playerId}`);
    saveRooms();
    sync(room);
  });

  socket.on("game:emote", ({ emote }, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    const allowed = ["👍", "😂", "🤔", "😱", "🔥", "❤️", "🤨", "🎉"];
    if (!allowed.includes(emote)) return cb?.({ error: "Unknown emote." });

    io.to(room.code).emit("room:emote", {
      playerId: socket.data.playerId,
      emote,
      at: Date.now(),
    });

    cb?.({ ok: true });
  });

  socket.on("game:clue", ({ text }, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    const res = room.submitClue(socket.data.playerId, text);
    if (res.error) return cb?.(res);

    cb?.({ ok: true });
    saveRooms();
    sync(room);
  });

  socket.on("game:vote", ({ targetId }, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    const res = room.submitVote(socket.data.playerId, targetId);
    if (res.error) return cb?.(res);

    cb?.({ ok: true });
    saveRooms();
    sync(room);
  });

  socket.on("game:lastGuess", ({ guess }, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    const res = room.submitLastGuess(socket.data.playerId, guess);
    if (res.error) return cb?.(res);

    cb?.({ ok: true });
    dlog(`game:lastGuess code=${room.code} player=${socket.data.playerId}`);
    saveRooms();
    sync(room);
  });

  socket.on("game:next", (_p, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    if (room.hostId !== socket.data.playerId) return cb?.({ error: "Only the host can continue." });

    const res = room.startRound();
    if (res.error) return cb?.(res);

    cb?.({ ok: true });
    dlog(`game:next code=${room.code} round=${room.round}`);
    saveRooms();
    sync(room);
  });

  socket.on("game:lobby", (_p, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    if (room.hostId !== socket.data.playerId) return cb?.({ error: "Only the host can do that." });

    room.backToLobby();
    cb?.({ ok: true });
    dlog(`game:lobby code=${room.code}`);
    saveRooms();
    sync(room);
  });

  socket.on("game:resetScores", (_p, cb) => {
    const room = currentRoom();
    if (!room) return cb?.({ error: "Not in a room." });
    if (room.hostId !== socket.data.playerId) return cb?.({ error: "Only the host can reset scores." });

    room.resetScores();
    cb?.({ ok: true });
    dlog(`game:resetScores code=${room.code}`);
    saveRooms();
    sync(room);
  });

  socket.on("room:leave", () => {
    const room = currentRoom();
    if (!room) return;

    room.removePlayer(socket.data.playerId);
    dlog(`room:leave code=${room.code} player=${socket.data.playerId}`);
    socket.leave(room.code);
    socket.data.roomCode = null;
    socket.data.playerId = null;

    if (room.players.size === 0) {
      deleteRoom(room.code);
    } else {
      sync(room);
    }

    saveRooms();
  });

  socket.on("disconnect", () => {
    const room = currentRoom();
    if (!room) return;

    room.markDisconnected(socket.data.playerId);
    room._reassignHostIfNeeded();
    dlog(`disconnect code=${room.code} player=${socket.data.playerId}`);

    if (room.activePlayers().length === 0) {
      setTimeout(() => {
        const r = getRoom(room.code);
        if (r && r.activePlayers().length === 0) {
          deleteRoom(room.code);
          saveRooms();
        }
      }, 120_000);
    }

    saveRooms();
    sync(room);
  });
});

// Timer/maintenance loop: handles phase transitions, timer expiry, grace periods.
setInterval(() => {
  let changed = false;
  const nowMs = Date.now();

  for (const room of listRooms()) {
    const before = `${room.phase}:${room.updatedAt}`;
    room.tick();

    if (room.players.size === 0 || room.activePlayers().length === 0) {
      deleteRoom(room.code);
      changed = true;
      continue;
    }

    const after = `${room.phase}:${room.updatedAt}`;
    if (before !== after) {
      changed = true;
      dlog(`tick transition code=${room.code} phase=${room.phase} round=${room.round}`);
      sync(room);
      continue;
    }

    // Safety heartbeat: rebroadcast state periodically so clients recover
    // from missed packets without manual refresh.
    if (!room._lastBroadcastAt || nowMs - room._lastBroadcastAt > 2500) {
      sync(room);
    }
  }

  if (changed) saveRooms();
}, 1000);

server.listen(PORT, () => {
  console.log(`⚡ Imposter server listening on http://localhost:${PORT}`);
});
