import { useState } from "react";
import { motion } from "framer-motion";
import { useGame } from "../App.jsx";
import { Logo, Panel, Avatar, PhaseBadge } from "./ui.jsx";
import { CATEGORIES, MODES } from "../constants.js";

export default function WaitingRoom() {
  const { room, isHost, playerId, actions, pushToast } = useGame();
  const [copied, setCopied] = useState(false);
  const players = room.players;
  const connectedCount = players.filter((p) => p.connected && p.isActive !== false).length;
  const canStart = connectedCount >= 3;
  const s = room.settings;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}?room=${room.code}`);
      setCopied(true);
      pushToast("Invite link copied", "success");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      pushToast("Couldn't copy", "error");
    }
  };

  const set = (partial) => actions.settings(partial);

  return (
    <div className="flex flex-1 flex-col gap-4 pt-12">
      <div className="flex items-center justify-between">
        <Logo small />
        <PhaseBadge phase="lobby" round={0} />
      </div>

      {/* Case code */}
      <Panel raised tab="Case #" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <button onClick={copyCode} className="group block text-left">
            <div className="font-display text-5xl leading-none tracking-[0.2em] sm:text-6xl">
              {room.code}
            </div>
            <div className="label mt-2 group-hover:text-ink-dim">
              {copied ? "✓ link copied" : "tap to copy invite link"}
            </div>
          </button>
        </div>
        <div className="text-right">
          <div className="font-display text-4xl leading-none text-ink-dim">
            {players.length}
            <span className="text-ink-faint">/{room.maxPlayers}</span>
          </div>
          <div className="label mt-1">{canStart ? "ready" : "min 3"}</div>
          {isHost && (
            <button
              onClick={() => actions.lockRoom(!s.roomLocked)}
              className="mt-2 border border-line px-2 py-1 text-[10px] uppercase tracking-[0.2em] text-ink-dim hover:text-ink"
            >
              {s.roomLocked ? "room locked" : "room open"}
            </button>
          )}
        </div>
      </Panel>

      <Settings s={s} isHost={isHost} set={set} maxImposters={room.maxImposters} />

      {/* Suspects */}
      <div>
        <div className="mb-2 flex items-center gap-3">
          <span className="label">Suspects on file</span>
          <span className="perf flex-1" />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {players.map((p, i) => (
            <motion.div
              key={p.id}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.03 }}
              className="card group flex items-center gap-3 p-3"
            >
              <span className="mono w-6 text-center text-sm text-ink-faint">
                {String(i + 1).padStart(2, "0")}
              </span>
              <Avatar emoji={p.avatar} dim={!p.connected} corner={p.isHost ? "★" : null} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{p.name}</div>
                  <div className="label !tracking-[0.15em]">
                    {p.isHost
                      ? "case officer"
                      : p.isActive === false
                      ? "inactive"
                      : p.connected
                      ? "present"
                      : "reconnecting"}
                  </div>
                </div>
              {isHost && p.id !== playerId && (
                <button
                  onClick={() => actions.kick(p.id)}
                  title="Remove player"
                  className="border border-line px-2 py-1 text-xs text-ink-faint opacity-0 transition hover:border-danger/60 hover:text-danger group-hover:opacity-100"
                >
                  eject
                </button>
              )}
            </motion.div>
          ))}
          {Array.from({ length: Math.max(0, 3 - players.length) }).map((_, i) => (
            <div
              key={`empty-${i}`}
              className="flex items-center gap-3 border border-dashed border-line/60 p-3 text-ink-faint"
            >
              <span className="mono w-6 text-center text-sm">
                {String(players.length + i + 1).padStart(2, "0")}
              </span>
              <div className="grid h-11 w-11 place-items-center border border-dashed border-line/60">
                ?
              </div>
              <span className="label">awaiting suspect</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-auto flex flex-col gap-3 pb-4 sm:flex-row">
        <button className="btn-ghost sm:w-36" onClick={actions.leave}>
          Leave
        </button>
        {isHost ? (
          <button
            className="btn-primary flex-1 text-lg"
            disabled={!canStart}
            onClick={actions.start}
          >
            Begin interrogation
          </button>
        ) : (
          <div className="flex flex-1 items-center justify-center gap-2 border border-line py-3 text-ink-dim">
            <span className="h-1.5 w-1.5 animate-blink rounded-full bg-gold" />
            <span className="label">waiting for case officer</span>
          </div>
        )}
      </div>
    </div>
  );
}

function Settings({ s, isHost, set, maxImposters }) {
  const [customCategoryLabel, setCustomCategoryLabel] = useState("");
  const selected = Array.isArray(s.categorySelections) && s.categorySelections.length
    ? s.categorySelections
    : [s.category || "random"];

  const toggleCategory = (id) => {
    if (!isHost) return;
    const current = new Set(selected);

    if (id === "random") {
      set({ categorySelections: ["random"], category: "random" });
      return;
    }

    current.delete("random");
    if (current.has(id)) current.delete(id);
    else current.add(id);

    const next = [...current];
    if (!next.length) {
      set({ categorySelections: ["random"], category: "random" });
      return;
    }
    set({ categorySelections: next, category: next[0] });
  };

  const addCustomCategory = () => {
    if (!isHost) return;
    const label = customCategoryLabel.trim();
    if (!label) return;
    set({ addCustomCategoryLabel: label });
    setCustomCategoryLabel("");
  };

  const customCats = Array.isArray(s.customCategories) ? s.customCategories : [];

  return (
    <Panel tab="Parameters" tabTone="gold">
      {!isHost && (
        <p className="label mb-3">Set by the case officer</p>
      )}

      {/* Mode */}
      <div className="mb-4 grid grid-cols-2 gap-2">
        {Object.values(MODES).map((m) => {
          const active = s.mode === m.id;
          return (
            <button
              key={m.id}
              disabled={!isHost}
              onClick={() => set({ mode: m.id })}
              className={`border p-3 text-left transition ${
                active
                  ? "border-danger bg-danger/10"
                  : "border-line bg-panel-2 hover:border-line"
              } ${!isHost && "cursor-default"}`}
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold">{m.label}</span>
                <span
                  className={`h-2.5 w-2.5 rounded-full border ${
                    active ? "border-danger bg-danger" : "border-ink-faint"
                  }`}
                />
              </div>
              <div className="mt-1 text-xs text-ink-dim">{m.desc}</div>
            </button>
          );
        })}
      </div>

      {/* Voice mode */}
      <button
        disabled={!isHost}
        onClick={() => set({ voiceMode: !s.voiceMode })}
        className={`mb-4 flex w-full items-center justify-between border p-3 text-left transition ${
          s.voiceMode ? "border-gold/50 bg-gold/[0.06]" : "border-line bg-panel-2"
        } ${!isHost && "cursor-default"}`}
      >
        <div className="flex items-center gap-3">
          <span className="text-xl">🎙️</span>
          <div>
            <div className="font-semibold">Voice call mode</div>
            <div className="text-xs text-ink-dim">
              Describe aloud — typing a clue is optional
            </div>
          </div>
        </div>
        <Toggle on={s.voiceMode} />
      </button>

      {/* In-person mode */}
      <button
        disabled={!isHost}
        onClick={() => set({ inPersonMode: !s.inPersonMode })}
        className={`mb-4 flex w-full items-center justify-between border p-3 text-left transition ${
          s.inPersonMode ? "border-safe/50 bg-safe/5" : "border-line bg-panel-2"
        } ${!isHost && "cursor-default"}`}
      >
        <div className="flex items-center gap-3">
          <span className="text-xl">🧑‍🤝‍🧑</span>
          <div>
            <div className="font-semibold">In-person mode (no typed clues)</div>
            <div className="text-xs text-ink-dim">
              Skip clue typing; discuss physically
            </div>
          </div>
        </div>
        <Toggle on={!!s.inPersonMode} />
      </button>

      {/* Public room listing */}
      <button
        disabled={!isHost}
        onClick={() => set({ publicRoom: !s.publicRoom })}
        className={`mb-4 flex w-full items-center justify-between border p-3 text-left transition ${
          s.publicRoom ? "border-safe/50 bg-safe/5" : "border-line bg-panel-2"
        } ${!isHost && "cursor-default"}`}
      >
        <div className="flex items-center gap-3">
          <span className="text-xl">🌐</span>
          <div>
            <div className="font-semibold">Public room listing</div>
            <div className="text-xs text-ink-dim">
              Show this open case on Home page public list
            </div>
          </div>
        </div>
        <Toggle on={!!s.publicRoom} />
      </button>

      {/* Category */}
      <label className="label mb-2 block">Category</label>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => {
          const active = selected.includes(c.id);
          return (
            <button
              key={c.id}
              disabled={!isHost}
              onClick={() => toggleCategory(c.id)}
              className={`flex items-center gap-1.5 border px-2.5 py-1.5 text-sm transition ${
                active
                  ? "border-gold bg-gold/10 text-ink"
                  : "border-line text-ink-dim hover:border-ink-faint"
              } ${!isHost && "cursor-default"}`}
            >
              <span>{c.emoji}</span>
              {c.label}
            </button>
          );
        })}
        {customCats.map((c) => {
          const active = selected.includes(c.id);
          return (
            <button
              key={c.id}
              disabled={!isHost}
              onClick={() => toggleCategory(c.id)}
              className={`flex items-center gap-1.5 border px-2.5 py-1.5 text-sm transition ${
                active
                  ? "border-gold bg-gold/10 text-ink"
                  : "border-line text-ink-dim hover:border-ink-faint"
              } ${!isHost && "cursor-default"}`}
              title={c.label}
            >
              <span>🏷️</span>
              {c.label}
            </button>
          );
        })}
      </div>

      <div className="mb-4 flex gap-2">
        <input
          className="input"
          placeholder="Add custom category"
          disabled={!isHost}
          value={customCategoryLabel}
          maxLength={24}
          onChange={(e) => setCustomCategoryLabel(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addCustomCategory()}
        />
        <button
          className="btn-ghost"
          disabled={!isHost || !customCategoryLabel.trim()}
          onClick={addCustomCategory}
        >
          Add
        </button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {/* Max players */}
        <div className="border border-line bg-panel-2 p-3">
          <div className="label mb-2">Player limit</div>
          <div className="flex items-center gap-3">
            <Stepper
              value={s.maxPlayers || 10}
              min={3}
              max={20}
              disabled={!isHost}
              onChange={(v) => set({ maxPlayers: v })}
            />
            <span className="label">3-20</span>
          </div>
        </div>

        {/* Imposter count */}
        <div className="border border-line bg-panel-2 p-3">
          <div className="label mb-2">Imposters</div>
          <div className="flex items-center gap-3">
            <Stepper
              value={s.imposterCount}
              min={1}
              max={maxImposters}
              disabled={!isHost}
              onChange={(v) => set({ imposterCount: v })}
            />
            <span className="label">max {maxImposters}</span>
          </div>
        </div>

        {/* Reveal category */}
        <button
          disabled={!isHost}
          onClick={() => set({ revealCategory: !s.revealCategory })}
          className={`flex items-center justify-between border p-3 text-left transition ${
            s.revealCategory ? "border-safe/50 bg-safe/5" : "border-line bg-panel-2"
          } ${!isHost && "cursor-default"}`}
        >
          <div>
            <div className="label">Show category</div>
            <div className="mt-1 text-sm text-ink-dim">Reveal to everyone</div>
          </div>
          <Toggle on={s.revealCategory} />
        </button>

        {/* Discussion timer */}
        <div className="border border-line bg-panel-2 p-3">
          <div className="label mb-2">Discussion timer</div>
          <div className="flex items-center gap-3">
            <Stepper
              value={Math.round((s.discussionTimerSec || 120) / 30) * 30}
              min={60}
              max={300}
              disabled={!isHost}
              onChange={(v) => set({ discussionTimerSec: v })}
              step={30}
            />
            <span className="label">sec</span>
          </div>
        </div>

        {/* Voting timer */}
        <div className="border border-line bg-panel-2 p-3">
          <div className="label mb-2">Voting timer</div>
          <div className="flex items-center gap-3">
            <Stepper
              value={Math.round((s.votingTimerSec || 45) / 5) * 5}
              min={30}
              max={90}
              disabled={!isHost}
              onChange={(v) => set({ votingTimerSec: v })}
              step={5}
            />
            <span className="label">sec</span>
          </div>
        </div>

        {/* Last Guess */}
        <button
          disabled={!isHost}
          onClick={() => set({ enableLastGuess: !s.enableLastGuess })}
          className={`flex items-center justify-between border p-3 text-left transition ${
            s.enableLastGuess ? "border-danger/50 bg-danger/5" : "border-line bg-panel-2"
          } ${!isHost && "cursor-default"}`}
        >
          <div>
            <div className="label">Imposter last guess</div>
            <div className="mt-1 text-sm text-ink-dim">Steal win with correct word guess</div>
          </div>
          <Toggle on={!!s.enableLastGuess} />
        </button>

        {/* Decoy word mode */}
      <button
        disabled={!isHost}
        onClick={() =>
          set(
            s.decoyWordMode
              ? { decoyWordMode: false, hiddenImposterIdentity: false }
              : { decoyWordMode: true }
          )
        }
        className={`flex items-center justify-between border p-3 text-left transition ${
          s.decoyWordMode ? "border-gold/50 bg-gold/5" : "border-line bg-panel-2"
        } ${!isHost && "cursor-default"}`}
      >
          <div>
            <div className="label">Decoy word mode</div>
            <div className="mt-1 text-sm text-ink-dim">Imposter gets related word</div>
          </div>
          <Toggle on={!!s.decoyWordMode} />
      </button>

      {/* Hidden imposter identity (undercover) */}
      <button
        disabled={!isHost || !s.decoyWordMode}
        onClick={() => set({ hiddenImposterIdentity: !s.hiddenImposterIdentity })}
        className={`mt-2 flex items-center justify-between border p-3 text-left transition ${
          s.hiddenImposterIdentity ? "border-safe/50 bg-safe/5" : "border-line bg-panel-2"
        } ${(!isHost || !s.decoyWordMode) && "cursor-default opacity-60"}`}
      >
        <div>
          <div className="label">Undercover identity</div>
          <div className="mt-1 text-sm text-ink-dim">
            Imposter gets decoy word but sees normal role file (doesn't know they are imposter)
          </div>
          {!s.decoyWordMode && (
            <div className="mt-1 text-xs text-ink-faint">Enable decoy word mode first</div>
          )}
        </div>
        <Toggle on={!!s.hiddenImposterIdentity} />
      </button>
      </div>

      {/* Custom word mode */}
      <button
        disabled={!isHost}
        onClick={() => set({ customWordMode: !s.customWordMode })}
        className={`mt-4 flex w-full items-center justify-between border p-3 text-left transition ${
          s.customWordMode ? "border-gold/50 bg-gold/5" : "border-line bg-panel-2"
        } ${!isHost && "cursor-default"}`}
      >
        <div>
          <div className="font-semibold">Custom word mode</div>
          <div className="text-xs text-ink-dim">Host defines secret word + category</div>
        </div>
        <Toggle on={!!s.customWordMode} />
      </button>

      {s.customWordMode && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input
            className="input"
            placeholder="Custom category"
            disabled={!isHost}
            value={s.customCategory || ""}
            onChange={(e) => set({ customCategory: e.target.value })}
          />
          <input
            className="input"
            placeholder="Secret word"
            disabled={!isHost}
            value={s.customWord || ""}
            onChange={(e) => set({ customWord: e.target.value })}
          />
        </div>
      )}
    </Panel>
  );
}

function Stepper({ value, min, max, onChange, disabled, step = 1 }) {
  const clamp = (v) => Math.min(max, Math.max(min, v));
  return (
    <div className="flex items-center gap-2">
      <button
        disabled={disabled || value <= min}
        onClick={() => onChange(clamp(value - step))}
        className="grid h-9 w-9 place-items-center border border-line text-lg font-bold text-ink-dim disabled:opacity-30 hover:border-ink-faint"
      >
        −
      </button>
      <span className="w-8 text-center font-display text-3xl">{value}</span>
      <button
        disabled={disabled || value >= max}
        onClick={() => onChange(clamp(value + step))}
        className="grid h-9 w-9 place-items-center border border-line text-lg font-bold text-ink-dim disabled:opacity-30 hover:border-ink-faint"
      >
        +
      </button>
    </div>
  );
}

function Toggle({ on }) {
  return (
    <div
      className={`relative h-7 w-12 border transition ${
        on ? "border-safe bg-safe/30" : "border-line bg-panel"
      }`}
    >
      <motion.div
        className="absolute top-0.5 h-5 w-5"
        style={{ background: on ? "#38d996" : "#63636d" }}
        animate={{ left: on ? 24 : 3 }}
        transition={{ type: "spring", stiffness: 500, damping: 32 }}
      />
    </div>
  );
}
