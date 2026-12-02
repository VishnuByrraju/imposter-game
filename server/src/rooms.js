import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  drawWords,
  isValidCategory,
  makeHint,
  pretty,
  relatedDecoy,
  normalizeWord,
  makeCustomCategoryId,
  sanitizeCustomCategoryLabel,
  isCustomCategoryId,
} from "./words.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_FILE = process.env.ROOM_STORE_FILE || "/tmp/opencode/imposter-rooms.json";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function roomCode() {
  const len = 4 + Math.floor(Math.random() * 3); // 4..6
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export const PHASES = {
  LOBBY: "lobby",
  ROLE: "role",
  CLUE: "clue",
  DISCUSSION: "discussion",
  VOTE: "vote",
  LAST_GUESS: "last_guess",
  REVEAL: "reveal",
};

export const MODES = { DIFFERENT: "different", NOWORD: "noword" };

const MAX_PLAYERS = 20;
const MIN_PLAYERS = 3;
const MAX_IMPOSTERS = 3;

/** Max imposters that still leaves a crew majority. */
export function maxImposters(playerCount) {
  if (playerCount < 3) return 1;
  return Math.max(1, Math.min(MAX_IMPOSTERS, Math.floor((playerCount - 1) / 2)));
}

const DEFAULT_SETTINGS = {
  // Legacy settings preserved for existing UI.
  mode: MODES.DIFFERENT,
  category: "random",
  categorySelections: ["random"],
  imposterCount: 1,
  revealCategory: false,
  voiceMode: true,
  inPersonMode: false,

  // Extended functionality settings.
  maxPlayers: 10,
  publicRoom: false,
  roomLocked: false,
  customWordMode: false,
  customWord: "",
  customCategory: "Custom",
  customCategories: [], // [{ id, label }]
  customCategoryPools: {}, // { [customCategoryId]: string[] }
  showCategoryToImposter: true,
  imposterKnowsOtherImposters: true,
  decoyWordMode: false,
  hiddenImposterIdentity: false,
  clueSubmissionEnabled: true,
  clueTurnTimerSec: 30,
  discussionTimerSec: 120,
  votingTimerSec: 45,
  roleTimerSec: 45,
  roundsPerMatch: 5, // null => endless
  gracePeriodSec: 75,
  enableLastGuess: true,
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function normalizeName(name) {
  return String(name || "")
    .trim()
    .toLowerCase();
}

function now() {
  return Date.now();
}

function makeId(prefix = "") {
  return `${prefix}${Math.random().toString(36).slice(2, 10)}`;
}

class Player {
  constructor(id, name, avatar) {
    this.id = id;
    this.name = name;
    this.nameKey = normalizeName(name);
    this.avatar = avatar;
    this.connected = true;
    this.isActive = true;
    this.score = 0;
    this.socketId = null;
    this.disconnectedAt = null;
    this.ready = false;
    this.roleReady = false;
    this.stats = {
      roundsPlayed: 0,
      crewWins: 0,
      imposterWins: 0,
      survivedRounds: 0,
    };
    this.kicked = false;
    this.pendingNextRound = false;
  }

  static from(snapshot) {
    const p = new Player(snapshot.id, snapshot.name, snapshot.avatar);
    p.nameKey = snapshot.nameKey || normalizeName(snapshot.name);
    p.connected = !!snapshot.connected;
    p.isActive = snapshot.isActive !== false;
    p.score = Number(snapshot.score || 0);
    p.socketId = snapshot.socketId || null;
    p.disconnectedAt = snapshot.disconnectedAt || null;
    p.ready = !!snapshot.ready;
    p.roleReady = !!snapshot.roleReady;
    p.stats = {
      roundsPlayed: Number(snapshot.stats?.roundsPlayed || 0),
      crewWins: Number(snapshot.stats?.crewWins || 0),
      imposterWins: Number(snapshot.stats?.imposterWins || 0),
      survivedRounds: Number(snapshot.stats?.survivedRounds || 0),
    };
    p.kicked = !!snapshot.kicked;
    p.pendingNextRound = !!snapshot.pendingNextRound;
    return p;
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      nameKey: this.nameKey,
      avatar: this.avatar,
      connected: this.connected,
      isActive: this.isActive,
      score: this.score,
      socketId: this.socketId,
      disconnectedAt: this.disconnectedAt,
      ready: this.ready,
      roleReady: this.roleReady,
      stats: this.stats,
      kicked: this.kicked,
      pendingNextRound: this.pendingNextRound,
    };
  }
}

class Room {
  constructor(code) {
    this.code = code;
    this.phase = PHASES.LOBBY;
    /** @type {Map<string, Player>} */
    this.players = new Map();
    this.hostId = null;
    this.round = 0;
    this.matchOver = false;
    this.settings = { ...DEFAULT_SETTINGS };

    this.createdAt = now();
    this.updatedAt = now();

    // Per-round state
    this.category = null;
    this.commonWord = null;
    this.imposterWord = null;
    this.hint = null;
    this.imposterIds = [];
    this.order = [];
    this.turnIndex = 0;
    this.clues = new Map(); // playerId -> clue string
    this.votes = new Map(); // voterId -> targetId | "SKIP"
    this.skipped = new Set();
    this.result = null;

    this.roles = new Map(); // playerId -> "CREWMATE" | "IMPOSTER"
    this.words = new Map(); // playerId -> word|null
    this.voteRound = 1;
    this.voteCandidates = [];
    this.lastGuess = null; // {imposterId, guess, success}

    this.phaseEndsAt = null; // absolute ms
    this.paused = false;
    this.pauseStartedAt = null;
  }

  static from(snapshot) {
    const room = new Room(snapshot.code);
    room.phase = snapshot.phase;
    room.hostId = snapshot.hostId;
    room.round = Number(snapshot.round || 0);
    room.matchOver = !!snapshot.matchOver;
    room.settings = { ...DEFAULT_SETTINGS, ...(snapshot.settings || {}) };
    if (!Array.isArray(room.settings.categorySelections)) {
      room.settings.categorySelections = [room.settings.category || "random"];
    }
    if (!Array.isArray(room.settings.customCategories)) {
      room.settings.customCategories = [];
    }
    if (!room.settings.customCategoryPools || typeof room.settings.customCategoryPools !== "object") {
      room.settings.customCategoryPools = {};
    }

    room.createdAt = Number(snapshot.createdAt || now());
    room.updatedAt = Number(snapshot.updatedAt || now());

    room.category = snapshot.category || null;
    room.commonWord = snapshot.commonWord || null;
    room.imposterWord = snapshot.imposterWord || null;
    room.hint = snapshot.hint || null;
    room.imposterIds = Array.isArray(snapshot.imposterIds) ? [...snapshot.imposterIds] : [];
    room.order = Array.isArray(snapshot.order) ? [...snapshot.order] : [];
    room.turnIndex = Number(snapshot.turnIndex || 0);

    room.clues = new Map(snapshot.clues || []);
    room.votes = new Map(snapshot.votes || []);
    room.skipped = new Set(snapshot.skipped || []);
    room.result = snapshot.result || null;

    room.roles = new Map(snapshot.roles || []);
    room.words = new Map(snapshot.words || []);
    room.voteRound = Number(snapshot.voteRound || 1);
    room.voteCandidates = Array.isArray(snapshot.voteCandidates)
      ? [...snapshot.voteCandidates]
      : [];
    room.lastGuess = snapshot.lastGuess || null;

    room.phaseEndsAt = snapshot.phaseEndsAt || null;
    room.paused = !!snapshot.paused;
    room.pauseStartedAt = snapshot.pauseStartedAt || null;

    const players = snapshot.players || [];
    for (const p of players) {
      const restored = Player.from(p);
      room.players.set(restored.id, restored);
    }

    return room;
  }

  toJSON() {
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      round: this.round,
      matchOver: this.matchOver,
      settings: this.settings,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,

      category: this.category,
      commonWord: this.commonWord,
      imposterWord: this.imposterWord,
      hint: this.hint,
      imposterIds: this.imposterIds,
      order: this.order,
      turnIndex: this.turnIndex,
      clues: [...this.clues.entries()],
      votes: [...this.votes.entries()],
      skipped: [...this.skipped.values()],
      result: this.result,

      roles: [...this.roles.entries()],
      words: [...this.words.entries()],
      voteRound: this.voteRound,
      voteCandidates: this.voteCandidates,
      lastGuess: this.lastGuess,

      phaseEndsAt: this.phaseEndsAt,
      paused: this.paused,
      pauseStartedAt: this.pauseStartedAt,

      players: this.playerList.map((p) => p.toJSON()),
    };
  }

  touch() {
    this.updatedAt = now();
  }

  get playerList() {
    return [...this.players.values()];
  }

  connectedPlayers() {
    return this.playerList.filter((p) => p.connected);
  }

  activePlayers() {
    return this.playerList.filter((p) => p.isActive);
  }

  activeConnectedPlayers() {
    return this.playerList.filter((p) => p.isActive && p.connected);
  }

  addPlayer(player) {
    if (this.players.size === 0) this.hostId = player.id;
    this.players.set(player.id, player);
    this.touch();
  }

  removePlayer(id) {
    this.players.delete(id);
    this.roles.delete(id);
    this.words.delete(id);
    this.clues.delete(id);
    this.votes.delete(id);
    this.order = this.order.filter((x) => x !== id);
    this.imposterIds = this.imposterIds.filter((x) => x !== id);
    this.voteCandidates = this.voteCandidates.filter((x) => x !== id);
    this.skipped.delete(id);
    this._reassignHostIfNeeded();
    this.checkProgressAfterAbsence();
    this.touch();
  }

  findReconnectByName(name) {
    const key = normalizeName(name);
    return this.playerList.find((p) => p.nameKey === key && !p.kicked) || null;
  }

  upsertRejoin(player, { socketId, name }) {
    player.name = String(name || player.name).trim().slice(0, 16) || player.name;
    player.nameKey = normalizeName(player.name);
    player.connected = true;
    player.isActive = player.pendingNextRound ? false : true;
    player.socketId = socketId;
    player.disconnectedAt = null;
    this.touch();
  }

  setPhase(phase, timerSec = null) {
    this.phase = phase;
    this.paused = false;
    this.pauseStartedAt = null;
    if (timerSec && timerSec > 0) {
      this.phaseEndsAt = now() + timerSec * 1000;
    } else {
      this.phaseEndsAt = null;
    }
    this.touch();
  }

  _reassignHostIfNeeded() {
    const host = this.players.get(this.hostId);
    if (host && host.isActive && host.connected) return;

    const online = this.activeConnectedPlayers()[0];
    if (online) {
      this.hostId = online.id;
      return;
    }

    const active = this.activePlayers()[0];
    if (active) {
      this.hostId = active.id;
      return;
    }

    const any = this.playerList[0];
    this.hostId = any ? any.id : null;
  }

  /** Mark disconnected and keep seat/score/role for grace period. */
  markDisconnected(playerId) {
    const p = this.players.get(playerId);
    if (!p) return;
    p.connected = false;
    p.socketId = null;
    p.disconnectedAt = now();
    this._reassignHostIfNeeded();
    this.checkProgressAfterAbsence();
    this.touch();
  }

  applyGraceTimeouts() {
    const graceMs = clamp(Number(this.settings.gracePeriodSec || 75), 30, 180) * 1000;
    const t = now();
    let changed = false;

    for (const p of this.playerList) {
      if (!p.connected && p.isActive && p.disconnectedAt && t - p.disconnectedAt >= graceMs) {
        p.isActive = false;
        changed = true;
      }
    }

    if (changed) {
      this._reassignHostIfNeeded();
      this.checkProgressAfterAbsence();
      this.touch();
    }
  }

  normalizeCategorySelections(inputSelections) {
    const raw = Array.isArray(inputSelections)
      ? inputSelections
      : inputSelections
      ? [inputSelections]
      : [];

    const builtins = new Set(["random", "food_drink", "movies_tv", "places", "animals", "tech_gaming", "sports", "everyday_objects", "anime_pop"]);
    const customIds = new Set((this.settings.customCategories || []).map((c) => c.id));

    const filtered = raw
      .map((x) => String(x || "").trim())
      .filter(Boolean)
      .filter((id) => builtins.has(id) || customIds.has(id));

    if (!filtered.length) return ["random"];
    if (filtered.includes("random")) return ["random"];

    // de-dup while preserving order
    const unique = [];
    const seen = new Set();
    for (const id of filtered) {
      if (seen.has(id)) continue;
      seen.add(id);
      unique.push(id);
    }
    return unique.length ? unique : ["random"];
  }

  addCustomCategory(label, pool = []) {
    const clean = sanitizeCustomCategoryLabel(label);
    if (!clean) return { error: "Category name cannot be empty." };

    const existing = (this.settings.customCategories || []).find(
      (c) => String(c.label || "").toLowerCase() === clean.toLowerCase()
    );

    const id = existing ? existing.id : makeCustomCategoryId(clean);

    if (!existing) {
      this.settings.customCategories = [...(this.settings.customCategories || []), { id, label: clean }];
    }

    const normalizedPool = Array.isArray(pool)
      ? pool
          .map((w) => pretty(String(w || "").trim()))
          .filter(Boolean)
          .filter((w, i, arr) => arr.indexOf(w) === i)
      : [];

    if (normalizedPool.length) {
      this.settings.customCategoryPools = {
        ...(this.settings.customCategoryPools || {}),
        [id]: normalizedPool,
      };
    }

    const selected = this.normalizeCategorySelections(this.settings.categorySelections);
    if (!selected.includes(id)) {
      const withoutRandom = selected.filter((x) => x !== "random");
      this.settings.categorySelections = [...withoutRandom, id];
      this.settings.category = this.settings.categorySelections[0] || "random";
    }

    this.touch();
    return { ok: true, id, label: clean };
  }

  updateSettings(partial) {
    const s = this.settings;

    if (partial.mode && Object.values(MODES).includes(partial.mode)) {
      s.mode = partial.mode;
    }

    if (partial.category !== undefined) {
      const next = String(partial.category || "").trim();
      const customIds = new Set((s.customCategories || []).map((c) => c.id));
      if (isValidCategory(next) || customIds.has(next)) {
        s.category = next;
      }
    }

    if (partial.categorySelections !== undefined) {
      s.categorySelections = this.normalizeCategorySelections(partial.categorySelections);
      s.category = s.categorySelections[0] || "random";
    }

    if (partial.imposterCount !== undefined) {
      const n = Number(partial.imposterCount);
      if (Number.isInteger(n) && n >= 1) s.imposterCount = n;
    }

    if (partial.revealCategory !== undefined) s.revealCategory = !!partial.revealCategory;
    if (partial.voiceMode !== undefined) s.voiceMode = !!partial.voiceMode;
    if (partial.inPersonMode !== undefined) s.inPersonMode = !!partial.inPersonMode;

    if (partial.maxPlayers !== undefined) {
      s.maxPlayers = clamp(Number(partial.maxPlayers || s.maxPlayers), MIN_PLAYERS, MAX_PLAYERS);
    }
    if (partial.publicRoom !== undefined) s.publicRoom = !!partial.publicRoom;
    if (partial.roomLocked !== undefined) s.roomLocked = !!partial.roomLocked;

    if (partial.customWordMode !== undefined) s.customWordMode = !!partial.customWordMode;
    if (partial.customWord !== undefined) s.customWord = String(partial.customWord || "").trim().slice(0, 40);
    if (partial.customCategory !== undefined) {
      s.customCategory = String(partial.customCategory || "Custom").trim().slice(0, 24) || "Custom";
    }

    if (partial.showCategoryToImposter !== undefined) {
      s.showCategoryToImposter = !!partial.showCategoryToImposter;
    }
    if (partial.imposterKnowsOtherImposters !== undefined) {
      s.imposterKnowsOtherImposters = !!partial.imposterKnowsOtherImposters;
    }
    if (partial.decoyWordMode !== undefined) {
      s.decoyWordMode = !!partial.decoyWordMode;
      if (!s.decoyWordMode) s.hiddenImposterIdentity = false;
    }
    if (partial.hiddenImposterIdentity !== undefined) {
      s.hiddenImposterIdentity = !!partial.hiddenImposterIdentity;
    }
    if (partial.clueSubmissionEnabled !== undefined) s.clueSubmissionEnabled = !!partial.clueSubmissionEnabled;

    if (s.hiddenImposterIdentity && !s.decoyWordMode) {
      s.hiddenImposterIdentity = false;
    }

    if (partial.clueTurnTimerSec !== undefined) {
      s.clueTurnTimerSec = clamp(Number(partial.clueTurnTimerSec || s.clueTurnTimerSec), 10, 120);
    }
    if (partial.discussionTimerSec !== undefined) {
      s.discussionTimerSec = clamp(Number(partial.discussionTimerSec || s.discussionTimerSec), 60, 300);
    }
    if (partial.votingTimerSec !== undefined) {
      s.votingTimerSec = clamp(Number(partial.votingTimerSec || s.votingTimerSec), 30, 90);
    }
    if (partial.roleTimerSec !== undefined) {
      s.roleTimerSec = clamp(Number(partial.roleTimerSec || s.roleTimerSec), 10, 120);
    }
    if (partial.gracePeriodSec !== undefined) {
      s.gracePeriodSec = clamp(Number(partial.gracePeriodSec || s.gracePeriodSec), 30, 180);
    }

    if (partial.roundsPerMatch !== undefined) {
      if (partial.roundsPerMatch === null || partial.roundsPerMatch === "endless") {
        s.roundsPerMatch = null;
      } else {
        const n = Number(partial.roundsPerMatch);
        s.roundsPerMatch = [3, 5, 10].includes(n) ? n : s.roundsPerMatch;
      }
    }

    if (partial.enableLastGuess !== undefined) s.enableLastGuess = !!partial.enableLastGuess;

    // keep imposterCount and maxPlayers within sane range
    const cap = maxImposters(Math.max(3, this.activeConnectedPlayers().length));
    s.imposterCount = clamp(s.imposterCount, 1, cap);
    s.maxPlayers = clamp(s.maxPlayers, MIN_PLAYERS, MAX_PLAYERS);

    // Keep category + categorySelections coherent
    s.categorySelections = this.normalizeCategorySelections(s.categorySelections || [s.category || "random"]);
    if (!s.categorySelections.includes(s.category)) {
      s.category = s.categorySelections[0] || "random";
    }

    this.touch();
    return { ok: true };
  }

  roleFor(playerId) {
    if (this.phase === PHASES.LOBBY) return null;
    const role = this.roles.get(playerId);
    // Spectators / mid-round joiners are not part of the current role map yet.
    // Return null so client does not render a misleading "No word" file.
    if (!role) return null;
    const isImposter = role === "IMPOSTER";
    const hideIdentity = !!this.settings.hiddenImposterIdentity && !!this.settings.decoyWordMode && isImposter;
    const visibleIsImposter = hideIdentity ? false : isImposter;
    const visibleRole = hideIdentity ? "CREWMATE" : role;

    const allies =
      visibleIsImposter && this.settings.imposterKnowsOtherImposters && this.imposterIds.length > 1
        ? this.imposterIds
            .filter((id) => id !== playerId)
            .map((id) => this.players.get(id)?.name)
            .filter(Boolean)
        : [];

    return {
      round: this.round,
      role: visibleRole,
      mode: this.settings.mode,
      isImposter: visibleIsImposter,
      identityHidden: hideIdentity,
      word: this.words.get(playerId) || null,
      category:
        !visibleIsImposter || this.settings.showCategoryToImposter || this.settings.revealCategory
          ? this.category
          : null,
      hint: visibleIsImposter && this.settings.mode === MODES.NOWORD ? this.hint : null,
      imposterCount: this.imposterIds.length,
      allies,
    };
  }

  privateWordForRole(isImposter, commonWord, fallbackImposterWord) {
    if (!isImposter) return commonWord;

    if (this.settings.mode === MODES.NOWORD && !this.settings.decoyWordMode) {
      return null;
    }

    if (this.settings.decoyWordMode) {
      return relatedDecoy(commonWord, fallbackImposterWord || commonWord);
    }

    if (this.settings.mode === MODES.DIFFERENT) {
      return fallbackImposterWord || commonWord;
    }

    return null;
  }

  startRound() {
    // Players who joined during an active round are spectators until now.
    // Promote connected inactive players for the new round.
    for (const p of this.playerList) {
      if (p.connected && !p.kicked && (p.pendingNextRound || !p.isActive)) {
        p.isActive = true;
        p.pendingNextRound = false;
      }
    }

    const active = this.activeConnectedPlayers();
    if (active.length < MIN_PLAYERS) {
      return { error: "Need at least 3 active players to start." };
    }
    if (active.length > this.settings.maxPlayers) {
      return { error: `Reduce players or increase player limit (${this.settings.maxPlayers}).` };
    }
    if (this.matchOver) {
      return { error: "Match complete. Return to lobby to continue." };
    }

    this.round += 1;
    this.result = null;
    this.lastGuess = null;
    this.voteRound = 1;
    this.voteCandidates = [];
    this.skipped = new Set();
    this.clues = new Map();
    this.votes = new Map();
    this.roles = new Map();
    this.words = new Map();
    this.order = [];
    this.turnIndex = 0;

    const categorySelections = this.normalizeCategorySelections(
      this.settings.categorySelections && this.settings.categorySelections.length
        ? this.settings.categorySelections
        : [this.settings.category || "random"]
    );

    const draw = this.settings.customWordMode && this.settings.customWord
      ? {
          category: "custom",
          categoryLabel: this.settings.customCategory || "Custom",
          words: [
            this.settings.customWord,
            this.settings.customWord,
          ],
        }
      : drawWords(categorySelections, 2, {
          customCategories: this.settings.customCategories,
          customCategoryPools: this.settings.customCategoryPools,
        });

    this.category = this.settings.customWordMode
      ? this.settings.customCategory || "Custom"
      : isCustomCategoryId(draw.category)
      ? draw.categoryLabel || "Custom"
      : draw.category;

    this.commonWord = pretty(draw.words[0]);
    const rawAlt = pretty(draw.words[1]);
    const preferredDecoy = relatedDecoy(this.commonWord, rawAlt);
    this.imposterWord =
      this.settings.mode === MODES.DIFFERENT || this.settings.decoyWordMode
        ? pretty(preferredDecoy || rawAlt)
        : null;
    if (this.imposterWord && normalizeWord(this.imposterWord) === normalizeWord(this.commonWord)) {
      const backup = drawWords("random", 2).words.find(
        (w) => normalizeWord(w) !== normalizeWord(this.commonWord)
      );
      if (backup) this.imposterWord = pretty(backup);
    }
    this.hint = makeHint(this.commonWord);

    const cap = maxImposters(active.length);
    const count = clamp(Number(this.settings.imposterCount || 1), 1, cap);
    const ids = active.map((p) => p.id);
    this.imposterIds = shuffle(ids).slice(0, count);

    for (const p of active) {
      p.ready = false;
      p.roleReady = false;
      const isImp = this.imposterIds.includes(p.id);
      this.roles.set(p.id, isImp ? "IMPOSTER" : "CREWMATE");
      this.words.set(
        p.id,
        this.privateWordForRole(isImp, this.commonWord, this.imposterWord)
      );
    }

    this.setPhase(PHASES.ROLE, this.settings.roleTimerSec);
    return { ok: true };
  }

  startClueOrDiscussion() {
    if (this.settings.inPersonMode || !this.settings.clueSubmissionEnabled) {
      this.startDiscussion();
      return;
    }

    const ids = this.activePlayers().map((p) => p.id);
    this.order = shuffle(ids);
    this.turnIndex = 0;
    this.skipped = new Set();
    this.setPhase(PHASES.CLUE, this.settings.clueTurnTimerSec);
    this.checkProgressAfterAbsence();
  }

  startDiscussion() {
    this.setPhase(PHASES.DISCUSSION, this.settings.discussionTimerSec);
  }

  startVoting(candidates = null) {
    this.votes = new Map();
    this.voteCandidates = candidates || this.activePlayers().map((p) => p.id);
    this.setPhase(PHASES.VOTE, this.settings.votingTimerSec);
  }

  startLastGuess(imposterId) {
    this.lastGuess = {
      imposterId,
      guess: "",
      success: false,
      at: now(),
    };
    this.setPhase(PHASES.LAST_GUESS, 15);
  }

  markRoleReady(playerId) {
    const p = this.players.get(playerId);
    if (!p) return { error: "Player not found." };
    p.roleReady = true;
    this.touch();
    if (this.phase === PHASES.ROLE) {
      const everyoneReady = this.activePlayers().every((x) => x.roleReady || !x.connected);
      if (everyoneReady) this.startClueOrDiscussion();
    }
    return { ok: true };
  }

  submitClue(playerId, text) {
    if (this.phase !== PHASES.CLUE) return { error: "Not the clue phase." };
    if (this.order[this.turnIndex] !== playerId) return { error: "It is not your turn." };

    const clean = String(text || "").trim().slice(0, 60);
    if (!clean && !this.settings.voiceMode) return { error: "Clue cannot be empty." };

    if (clean) {
      const c = normalizeWord(clean);
      const w = normalizeWord(this.commonWord || "");
      if (c === w || (w && c.includes(w))) {
        return { error: "Clue cannot contain the secret word." };
      }
    }

    this.clues.set(playerId, clean);
    this.turnIndex += 1;
    this.checkProgressAfterAbsence();
    this.touch();
    return { ok: true };
  }

  skipCurrentTurn(requesterId) {
    if (requesterId !== this.hostId) return { error: "Only the case officer can skip a turn." };
    if (this.phase !== PHASES.CLUE) return { error: "Not the clue phase." };
    const current = this.order[this.turnIndex];
    if (!current) return { error: "No active turn." };
    this.skipped.add(current);
    this.turnIndex += 1;
    this.checkProgressAfterAbsence();
    this.touch();
    return { ok: true };
  }

  submitVote(voterId, targetId) {
    if (this.phase !== PHASES.VOTE) return { error: "Not the voting phase." };

    const voter = this.players.get(voterId);
    if (!voter || !voter.isActive || !voter.connected) {
      return { error: "You can't vote right now." };
    }

    const target = targetId === "SKIP" ? "SKIP" : String(targetId || "");

    if (target !== "SKIP") {
      const targetPlayer = this.players.get(target);
      if (!targetPlayer || !targetPlayer.isActive) return { error: "Invalid vote target." };
      if (target === voterId) return { error: "You cannot vote for yourself." };
      if (this.voteCandidates.length > 0 && !this.voteCandidates.includes(target)) {
        return { error: "You can only vote between tied players in this revote." };
      }
    }

    this.votes.set(voterId, target);
    this.checkProgressAfterAbsence();
    this.touch();
    return { ok: true };
  }

  submitLastGuess(playerId, guess) {
    if (this.phase !== PHASES.LAST_GUESS) return { error: "Not the last guess phase." };
    if (!this.lastGuess || this.lastGuess.imposterId !== playerId) {
      return { error: "Only the eliminated imposter can guess." };
    }

    const clean = String(guess || "").trim().slice(0, 40);
    if (!clean) return { error: "Guess cannot be empty." };

    this.lastGuess.guess = clean;
    this.lastGuess.success = normalizeWord(clean) === normalizeWord(this.commonWord || "");
    this.finishRound();
    this.touch();
    return { ok: true };
  }

  /** Handles drops/removals mid-round so game cannot deadlock. */
  checkProgressAfterAbsence() {
    if (this.phase === PHASES.CLUE) {
      while (
        this.turnIndex < this.order.length &&
        !this.players.get(this.order[this.turnIndex])?.isActive
      ) {
        this.skipped.add(this.order[this.turnIndex]);
        this.turnIndex += 1;
      }
      if (this.turnIndex >= this.order.length) {
        this.startDiscussion();
      }
    }

    if (this.phase === PHASES.VOTE) {
      const voters = this.activeConnectedPlayers().map((p) => p.id);
      if (voters.length > 0 && voters.every((id) => this.votes.has(id))) {
        this.resolveVote();
      }
    }
  }

  pauseDiscussion(requesterId) {
    if (requesterId !== this.hostId) return { error: "Only host can pause." };
    if (this.phase !== PHASES.DISCUSSION) return { error: "Not discussion phase." };
    if (this.paused) return { ok: true };
    this.paused = true;
    this.pauseStartedAt = now();
    this.touch();
    return { ok: true };
  }

  resumeDiscussion(requesterId) {
    if (requesterId !== this.hostId) return { error: "Only host can resume." };
    if (this.phase !== PHASES.DISCUSSION) return { error: "Not discussion phase." };
    if (!this.paused) return { ok: true };
    if (this.phaseEndsAt && this.pauseStartedAt) {
      this.phaseEndsAt += now() - this.pauseStartedAt;
    }
    this.paused = false;
    this.pauseStartedAt = null;
    this.touch();
    return { ok: true };
  }

  addDiscussionTime(requesterId, seconds = 30) {
    if (requesterId !== this.hostId) return { error: "Only host can add time." };
    if (this.phase !== PHASES.DISCUSSION) return { error: "Not discussion phase." };
    if (!this.phaseEndsAt) return { error: "No active timer." };
    const add = clamp(Number(seconds || 30), 5, 120);
    this.phaseEndsAt += add * 1000;
    this.touch();
    return { ok: true };
  }

  startVotingNow(requesterId) {
    if (requesterId !== this.hostId) return { error: "Only host can start voting." };
    if (this.phase !== PHASES.DISCUSSION) {
      return { error: "Voting can only be started during discussion." };
    }
    this.startVoting();
    this.touch();
    return { ok: true };
  }

  resolveVote() {
    const counts = new Map();
    for (const p of this.voteCandidates.length
      ? this.voteCandidates
      : this.activePlayers().map((x) => x.id)) {
      counts.set(p, 0);
    }

    for (const target of this.votes.values()) {
      if (target !== "SKIP") {
        counts.set(target, (counts.get(target) || 0) + 1);
      }
    }

    const tally = [...counts.entries()].map(([id, count]) => ({ id, count }));
    const top = Math.max(0, ...tally.map((x) => x.count));
    const tied = tally.filter((x) => x.count === top && top > 0).map((x) => x.id);

    if (top === 0) {
      this.result = {
        mode: this.settings.mode,
        imposterIds: [...this.imposterIds],
        imposterWord: this.imposterWord,
        commonWord: this.commonWord,
        category: this.category,
        hint: this.hint,
        votedOutId: null,
        tie: true,
        caught: false,
        tally,
        voteDetails: [...this.votes.entries()].map(([voterId, targetId]) => ({ voterId, targetId })),
        winner: "IMPOSTERS",
        scoreDeltas: {},
      };
      this.finishRound();
      return;
    }

    if (tied.length > 1) {
      if (this.voteRound === 1) {
        this.voteRound = 2;
        this.startVoting(tied);
        return;
      }

      // Tie after revote -> no elimination.
      this.result = {
        mode: this.settings.mode,
        imposterIds: [...this.imposterIds],
        imposterWord: this.imposterWord,
        commonWord: this.commonWord,
        category: this.category,
        hint: this.hint,
        votedOutId: null,
        tie: true,
        caught: false,
        tally,
        voteDetails: [...this.votes.entries()].map(([voterId, targetId]) => ({ voterId, targetId })),
        winner: "IMPOSTERS",
        scoreDeltas: {},
      };
      this.finishRound();
      return;
    }

    const votedOutId = tied[0];
    const votedOutImposter = this.imposterIds.includes(votedOutId);

    if (votedOutImposter && this.settings.enableLastGuess) {
      // Pre-stage result metadata, settle after last guess.
      this.result = {
        mode: this.settings.mode,
        imposterIds: [...this.imposterIds],
        imposterWord: this.imposterWord,
        commonWord: this.commonWord,
        category: this.category,
        hint: this.hint,
        votedOutId,
        tie: false,
        caught: true,
        tally,
        voteDetails: [...this.votes.entries()].map(([voterId, targetId]) => ({ voterId, targetId })),
        winner: null,
        scoreDeltas: {},
      };
      this.startLastGuess(votedOutId);
      return;
    }

    this.result = {
      mode: this.settings.mode,
      imposterIds: [...this.imposterIds],
      imposterWord: this.imposterWord,
      commonWord: this.commonWord,
      category: this.category,
      hint: this.hint,
      votedOutId,
      tie: false,
      caught: votedOutImposter,
      tally,
      voteDetails: [...this.votes.entries()].map(([voterId, targetId]) => ({ voterId, targetId })),
      winner: null,
      scoreDeltas: {},
    };

    this.finishRound();
  }

  finishRound() {
    if (!this.result) return;

    // Last-stand guess can steal win.
    const stole = !!this.lastGuess?.success;
    const crewCaught = !!this.result.caught && !stole;
    const winner = crewCaught ? "CREW" : "IMPOSTERS";

    const deltas = {};
    for (const p of this.activePlayers()) deltas[p.id] = 0;

    if (crewCaught) {
      for (const p of this.activePlayers()) {
        const role = this.roles.get(p.id);
        if (role === "CREWMATE") {
          deltas[p.id] += 2;
          p.stats.crewWins += 1;
          if (p.id !== this.result.votedOutId) {
            deltas[p.id] += 1;
            p.stats.survivedRounds += 1;
          }
        }
      }

      for (const [voterId, targetId] of this.votes.entries()) {
        if (targetId === this.result.votedOutId && this.roles.get(voterId) === "CREWMATE") {
          deltas[voterId] += 1;
        }
      }
    } else {
      for (const impId of this.imposterIds) {
        const p = this.players.get(impId);
        if (!p) continue;
        deltas[impId] += 3;
        p.stats.imposterWins += 1;
        if (p.id !== this.result.votedOutId) deltas[impId] += 1;
      }
      if (stole && this.lastGuess?.imposterId) {
        deltas[this.lastGuess.imposterId] += 2;
      }
    }

    for (const p of this.activePlayers()) {
      p.score += deltas[p.id] || 0;
      p.stats.roundsPlayed += 1;
    }

    this.result = {
      ...this.result,
      winner,
      scoreDeltas: deltas,
      lastGuess: this.lastGuess
        ? {
            imposterId: this.lastGuess.imposterId,
            guess: this.lastGuess.guess,
            success: this.lastGuess.success,
          }
        : null,
      roles: [...this.roles.entries()].map(([id, role]) => ({ id, role })),
    };

    if (this.settings.roundsPerMatch && this.round >= this.settings.roundsPerMatch) {
      this.matchOver = true;
    }

    this.setPhase(PHASES.REVEAL);
  }

  tick() {
    this.applyGraceTimeouts();

    if (!this.phaseEndsAt || this.paused) return;
    if (now() < this.phaseEndsAt) return;

    if (this.phase === PHASES.ROLE) {
      this.startClueOrDiscussion();
      return;
    }

    if (this.phase === PHASES.CLUE) {
      // auto-skip current stalled turn
      const cur = this.order[this.turnIndex];
      if (cur) this.skipped.add(cur);
      this.turnIndex += 1;
      this.checkProgressAfterAbsence();
      if (this.phase === PHASES.CLUE) {
        this.phaseEndsAt = now() + this.settings.clueTurnTimerSec * 1000;
      }
      this.touch();
      return;
    }

    if (this.phase === PHASES.DISCUSSION) {
      this.startVoting();
      return;
    }

    if (this.phase === PHASES.VOTE) {
      this.resolveVote();
      return;
    }

    if (this.phase === PHASES.LAST_GUESS) {
      this.finishRound();
    }
  }

  resetScores() {
    for (const p of this.playerList) {
      p.score = 0;
      p.stats = {
        roundsPlayed: 0,
        crewWins: 0,
        imposterWins: 0,
        survivedRounds: 0,
      };
    }
    this.matchOver = false;
    this.touch();
  }

  backToLobby() {
    this.phase = PHASES.LOBBY;
    this.category = null;
    this.commonWord = null;
    this.imposterWord = null;
    this.hint = null;
    this.imposterIds = [];
    this.order = [];
    this.turnIndex = 0;
    this.clues = new Map();
    this.votes = new Map();
    this.skipped = new Set();
    this.result = null;
    this.roles = new Map();
    this.words = new Map();
    this.voteRound = 1;
    this.voteCandidates = [];
    this.lastGuess = null;
    this.phaseEndsAt = null;
    this.paused = false;
    this.pauseStartedAt = null;
    this.matchOver = false;
    this.settings.roomLocked = false;

    for (const p of this.playerList) {
      p.isActive = !!p.connected && !p.kicked;
      p.pendingNextRound = false;
      p.ready = false;
      p.roleReady = false;
    }

    this.touch();
  }

  publicState() {
    const revealing = this.phase === PHASES.REVEAL;
    const showCat = this.settings.revealCategory && this.phase !== PHASES.LOBBY;
    const revealResult = revealing
      ? this.result || {
          mode: this.settings.mode,
          imposterIds: [...this.imposterIds],
          imposterWord: this.imposterWord,
          commonWord: this.commonWord,
          category: this.category,
          hint: this.hint,
          votedOutId: null,
          tie: false,
          caught: false,
          tally: [],
          voteDetails: [...this.votes.entries()].map(([voterId, targetId]) => ({ voterId, targetId })),
          winner: null,
          scoreDeltas: {},
          incomplete: true,
        }
      : null;

    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      round: this.round,
      matchOver: this.matchOver,
      maxPlayers: this.settings.maxPlayers,
      settings: this.settings,
      maxImposters: maxImposters(Math.max(3, this.activePlayers().length)),
      category: showCat || revealing ? this.category : null,
      players: this.playerList.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        connected: p.connected,
        isActive: p.isActive,
        score: p.score,
        stats: p.stats,
        isHost: p.id === this.hostId,
        ready: p.ready,
        roleReady: p.roleReady,
        hasClued: this.clues.has(p.id),
        hasVoted: this.votes.has(p.id),
      })),
      order: this.order,
      turnId: this.order[this.turnIndex] || null,
      skippedIds: [...this.skipped],
      clues: [...this.clues.entries()].map(([playerId, text]) => ({ playerId, text })),
      votesCount: this.votes.size,
      votes: revealing
        ? [...this.votes.entries()].map(([voterId, targetId]) => ({ voterId, targetId }))
        : [],
      voteRound: this.voteRound,
      voteCandidates: this.voteCandidates,
      result: revealResult,
      pendingResult:
        this.phase === PHASES.LAST_GUESS && this.result
          ? {
              votedOutId: this.result.votedOutId,
              caught: this.result.caught,
              tie: this.result.tie,
            }
          : null,
      lastGuessImposterId:
        this.phase === PHASES.LAST_GUESS && this.lastGuess
          ? this.lastGuess.imposterId
          : null,
      phaseEndsAt: this.phaseEndsAt,
      paused: this.paused,
    };
  }
}

class RoomRepository {
  constructor() {
    this.rooms = new Map();
    this.lastSaveAt = 0;
    this.loadFromDisk();
  }

  createRoom() {
    let code = roomCode();
    while (this.rooms.has(code)) code = roomCode();
    const room = new Room(code);
    this.rooms.set(code, room);
    this.saveToDiskSoon();
    return room;
  }

  getRoom(code) {
    if (!code) return null;
    const room = this.rooms.get(String(code).toUpperCase()) || null;
    if (!room) return null;

    const ttlMs = Number(process.env.ROOM_TTL_SECONDS || 8 * 60 * 60) * 1000;
    if (now() - room.updatedAt > ttlMs) {
      this.rooms.delete(room.code);
      this.saveToDiskSoon();
      return null;
    }

    return room;
  }

  deleteRoom(code) {
    this.rooms.delete(String(code || "").toUpperCase());
    this.saveToDiskSoon();
  }

  listRooms() {
    const out = [];
    const ttlMs = Number(process.env.ROOM_TTL_SECONDS || 8 * 60 * 60) * 1000;
    for (const room of this.rooms.values()) {
      if (now() - room.updatedAt > ttlMs) {
        this.rooms.delete(room.code);
        continue;
      }
      out.push(room);
    }
    return out;
  }

  listPublicRooms(limit = 40) {
    return this.listRooms()
      .filter((r) => r.settings.publicRoom && !r.settings.roomLocked)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit)
      .map((r) => ({
        code: r.code,
        phase: r.phase,
        players: r.activePlayers().length,
        connected: r.activeConnectedPlayers().length,
        maxPlayers: r.settings.maxPlayers,
        round: r.round,
      }));
  }

  tickAll() {
    let changed = false;

    for (const room of this.rooms.values()) {
      const before = room.updatedAt;
      room.tick();
      if (!room.activePlayers().length) {
        this.rooms.delete(room.code);
        changed = true;
        continue;
      }
      if (room.updatedAt !== before) changed = true;
    }

    if (changed) this.saveToDiskSoon();
    return changed;
  }

  toSnapshot() {
    return {
      savedAt: now(),
      rooms: [...this.rooms.values()].map((r) => r.toJSON()),
    };
  }

  loadFromDisk() {
    try {
      if (!fs.existsSync(STORE_FILE)) return;
      const raw = fs.readFileSync(STORE_FILE, "utf8");
      if (!raw) return;
      const data = JSON.parse(raw);
      const rooms = Array.isArray(data.rooms) ? data.rooms : [];
      for (const snap of rooms) {
        const room = Room.from(snap);
        this.rooms.set(room.code, room);
      }
      // Socket IDs are stale after process restart.
      for (const room of this.rooms.values()) {
        for (const p of room.playerList) {
          p.socketId = null;
          p.connected = false;
          if (p.isActive) p.disconnectedAt = now();
        }
        room._reassignHostIfNeeded();
      }
    } catch (e) {
      console.warn("[rooms] Failed to load persisted store:", e?.message || e);
    }
  }

  saveToDiskSoon() {
    const minInterval = 750;
    if (now() - this.lastSaveAt < minInterval) return;
    this.lastSaveAt = now();

    try {
      fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
      fs.writeFileSync(STORE_FILE, JSON.stringify(this.toSnapshot()), "utf8");
    } catch (e) {
      console.warn("[rooms] Failed to persist store:", e?.message || e);
    }
  }
}

const repo = new RoomRepository();

export function createRoom() {
  return repo.createRoom();
}

export function getRoom(code) {
  return repo.getRoom(code);
}

export function deleteRoom(code) {
  return repo.deleteRoom(code);
}

export function makePlayer(id, name, avatar) {
  return new Player(id, name, avatar);
}

export function listPublicRooms(limit = 40) {
  return repo.listPublicRooms(limit);
}

export function tickRooms() {
  return repo.tickAll();
}

export function listRooms() {
  return repo.listRooms();
}

export function saveRooms() {
  return repo.saveToDiskSoon();
}

export { MAX_PLAYERS, MIN_PLAYERS };
