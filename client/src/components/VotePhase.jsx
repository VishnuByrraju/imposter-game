import { useState } from "react";
import { motion } from "framer-motion";
import { useGame } from "../App.jsx";
import { Logo, Panel, Avatar, PhaseBadge, Chip } from "./ui.jsx";
import { categoryMeta } from "../constants.js";
import { CATEGORIES } from "../constants.js";
import EmoteBar from "./EmoteBar.jsx";
import GameHud from "./GameHud.jsx";

export default function VotePhase() {
  const { room, role, playerId, isHost, actions } = useGame();
  const [votedTarget, setVotedTarget] = useState(null);
  const [guess, setGuess] = useState("");
  const [customCategoryLabel, setCustomCategoryLabel] = useState("");
  const players = Array.isArray(room.players) ? room.players : [];
  const clues = Array.isArray(room.clues) ? room.clues : [];
  const skipped = Array.isArray(room.skippedIds) ? room.skippedIds : [];

  const isVotePhase = room.phase === "vote";
  const isLastGuessPhase = room.phase === "last_guess";

  const clueMap = Object.fromEntries(clues.map((c) => [c.playerId, c.text]));
  const cluedIds = new Set(clues.map((c) => c.playerId));
  const skippedIds = new Set(skipped);

  const voteCandidateSet = new Set(room.voteCandidates?.length ? room.voteCandidates : players.map((p) => p.id));
  const others = players.filter(
    (p) => p.id !== playerId && p.connected && p.isActive !== false && voteCandidateSet.has(p.id)
  );

  const total = players.filter((p) => p.connected && p.isActive !== false).length;
  const votedCount = Math.min(room.votesCount, total);
  const cat = categoryMeta(room.category) || (room.category ? { emoji: "🏷️", label: room.category } : null);

  const iAmLastGuesser =
    isLastGuessPhase &&
    room.lastGuessImposterId === playerId &&
    role?.isImposter;
  const me = players.find((p) => p.id === playerId);
  const waitingNextRound = me?.isActive === false;

  const selectedCategories =
    Array.isArray(room.settings?.categorySelections) && room.settings.categorySelections.length
      ? room.settings.categorySelections
      : [room.settings?.category || "random"];

  const toggleCategory = (id) => {
    if (!isHost) return;
    const current = new Set(selectedCategories);
    if (id === "random") {
      actions.settings({ categorySelections: ["random"], category: "random" });
      return;
    }
    current.delete("random");
    if (current.has(id)) current.delete(id);
    else current.add(id);
    const next = [...current];
    if (!next.length) {
      actions.settings({ categorySelections: ["random"], category: "random" });
      return;
    }
    actions.settings({ categorySelections: next, category: next[0] });
  };

  const addCustomCategory = () => {
    if (!isHost) return;
    const label = customCategoryLabel.trim();
    if (!label) return;
    actions.settings({ addCustomCategoryLabel: label });
    setCustomCategoryLabel("");
  };

  const customCats = Array.isArray(room.settings?.customCategories)
    ? room.settings.customCategories
    : [];

  const cast = (id) => {
    setVotedTarget(id);
    actions.vote(id);
  };

  return (
    <div className="flex flex-1 flex-col gap-4 pt-12">
      <div className="flex items-center justify-between">
        <Logo small />
        <PhaseBadge phase={room.phase} round={room.round} />
      </div>

      <GameHud room={room} playerId={playerId} />

      {isVotePhase && (
        waitingNextRound ? (
          <Panel raised tab="Observer" tabTone="gold">
            <p className="text-sm text-ink-dim">
              You joined mid-round, so you cannot vote in this round. You will be added automatically from the next round.
            </p>
          </Panel>
        ) : (
        <>
          <Panel raised tab="Accusation" tabTone="danger">
            <h2 className="font-display text-3xl uppercase leading-none sm:text-4xl">
              Name the imposter
            </h2>
            <p className="mt-2 text-sm text-ink-dim">
              Weigh the statements. Point your finger. You can change your call until
              everyone has voted.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <Chip tone="danger">
                {room.settings?.imposterCount > 1
                  ? `${room.settings.imposterCount} imposters`
                  : "1 imposter"}
              </Chip>
              {cat && (
                <Chip>
                  {cat.emoji} {cat.label}
                </Chip>
              )}
              <Chip tone="gold">
                {votedCount}/{total} voted
              </Chip>
              {room.voteRound > 1 && <Chip tone="danger">revote</Chip>}
            </div>
            <div className="mt-3 h-1 w-full bg-panel-2">
              <motion.div
                className="h-full bg-danger"
                animate={{
                  width: `${Math.min(100, (votedCount / Math.max(1, total)) * 100)}%`,
                }}
                transition={{ type: "spring", stiffness: 120, damping: 20 }}
              />
            </div>
          </Panel>

          <div className="grid gap-2 sm:grid-cols-2">
            {others.map((p) => {
              const selected = votedTarget === p.id;
              return (
                <motion.button
                  key={p.id}
                  layout
                  whileTap={{ scale: 0.98 }}
                  onClick={() => cast(p.id)}
                  className={`flex items-center gap-3 border p-3 text-left transition ${
                    selected
                      ? "border-danger bg-danger/10"
                      : "border-line bg-panel hover:border-ink-faint"
                  }`}
                >
                  <Avatar emoji={p.avatar} size={46} tone={selected ? "#ff4d4d" : undefined} />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{p.name}</div>
                    <div className="mono mt-0.5 truncate text-sm text-ink-dim">
                      {cluedIds.has(p.id)
                        ? clueMap[p.id]
                          ? `“${clueMap[p.id]}”`
                          : "🎙️ described aloud"
                        : skippedIds.has(p.id)
                        ? "— turn skipped —"
                        : "— no statement —"}
                    </div>
                  </div>
                  <span
                    className={`grid h-7 w-7 place-items-center border text-sm ${
                      selected
                        ? "border-danger bg-danger text-bg"
                        : "border-line text-ink-faint"
                    }`}
                  >
                    {selected ? "✓" : "?"}
                  </span>
                </motion.button>
              );
            })}

            <button
              onClick={() => cast("SKIP")}
              className={`flex items-center justify-center border p-3 text-sm transition ${
                votedTarget === "SKIP"
                  ? "border-danger bg-danger/10"
                  : "border-line bg-panel hover:border-ink-faint"
              }`}
            >
              Skip vote
            </button>
          </div>

          <div className="mt-auto pb-3 text-center">
            {votedTarget ? (
              <p className="label !text-danger">
                {votedTarget === "SKIP"
                  ? "you chose to skip · tap another to change"
                  : `accusing ${players.find((p) => p.id === votedTarget)?.name} · tap another to change`}
              </p>
            ) : (
              <p className="label">select a suspect to cast your vote</p>
            )}
          </div>
        </>
        )
      )}

      {isLastGuessPhase && (
        <Panel raised tab="Last Stand" tabTone="danger">
          <h2 className="font-display text-3xl uppercase leading-none sm:text-4xl">
            Imposter's last guess
          </h2>
          {iAmLastGuesser ? (
            <>
              <p className="mt-2 text-sm text-ink-dim">
                Guess the secret word in time. Correct guess steals the win.
              </p>
              <div className="mt-3 flex gap-2">
                <input
                  className="input flex-1"
                  value={guess}
                  maxLength={40}
                  onChange={(e) => setGuess(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && actions.lastGuess(guess)}
                  placeholder="type your guess…"
                />
                <button className="btn-primary" onClick={() => actions.lastGuess(guess)}>
                  Submit
                </button>
              </div>
            </>
          ) : (
            <p className="mt-2 text-sm text-ink-dim">
              Waiting for the eliminated imposter to make their guess…
            </p>
          )}

        </Panel>
      )}

      {isHost && (
        <Panel tab="Next Round Categories" tabTone="gold">
          <div className="mb-2 label">Can be changed mid-game</div>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => {
              const active = selectedCategories.includes(c.id);
              return (
                <button
                  key={c.id}
                  onClick={() => toggleCategory(c.id)}
                  className={`flex items-center gap-1.5 border px-2.5 py-1.5 text-sm transition ${
                    active
                      ? "border-gold bg-gold/10 text-ink"
                      : "border-line text-ink-dim hover:border-ink-faint"
                  }`}
                >
                  <span>{c.emoji}</span>
                  {c.label}
                </button>
              );
            })}
            {customCats.map((c) => {
              const active = selectedCategories.includes(c.id);
              return (
                <button
                  key={c.id}
                  onClick={() => toggleCategory(c.id)}
                  className={`flex items-center gap-1.5 border px-2.5 py-1.5 text-sm transition ${
                    active
                      ? "border-gold bg-gold/10 text-ink"
                      : "border-line text-ink-dim hover:border-ink-faint"
                  }`}
                >
                  <span>🏷️</span>
                  {c.label}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            <input
              className="input"
              placeholder="Add custom category"
              value={customCategoryLabel}
              maxLength={24}
              onChange={(e) => setCustomCategoryLabel(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addCustomCategory()}
            />
            <button
              className="btn-ghost"
              disabled={!customCategoryLabel.trim()}
              onClick={addCustomCategory}
            >
              Add
            </button>
          </div>
        </Panel>
      )}

      <EmoteBar />
    </div>
  );
}
