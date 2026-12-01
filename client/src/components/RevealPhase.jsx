import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import confetti from "canvas-confetti";
import { useGame } from "../App.jsx";
import { Logo, Panel, Avatar, PhaseBadge } from "./ui.jsx";
import { categoryMeta } from "../constants.js";
import { CATEGORIES } from "../constants.js";

export default function RevealPhase() {
  const { room, isHost, playerId, actions } = useGame();
  const [customCategoryLabel, setCustomCategoryLabel] = useState("");
  const players = Array.isArray(room.players) ? room.players : [];
  const votes = Array.isArray(room.votes) ? room.votes : [];
  const result = room.result;

  const imposterIds = result?.imposterIds || [];
  const imposters = imposterIds
    .map((id) => players.find((p) => p.id === id))
    .filter(Boolean);
  const iAmImposter = imposterIds.includes(playerId);
  const cat = categoryMeta(result?.category) || (result?.category ? { emoji: "🏷️", label: result.category } : null);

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

  const votesByTarget = useMemo(() => {
    const map = {};
    for (const v of votes) {
      if (!v?.targetId || !v?.voterId) continue;
      (map[v.targetId] ||= []).push(v.voterId);
    }
    return map;
  }, [votes]);

  const scoreboard = useMemo(
    () => [...players].sort((a, b) => Number(b.score || 0) - Number(a.score || 0)),
    [players]
  );

  useEffect(() => {
    if (!result) return;
    const colors = result.caught
      ? ["#38d996", "#e8b64c", "#f3f0e8"]
      : ["#ff4d4d", "#e8b64c", "#f3f0e8"];
    const end = Date.now() + 800;
    (function frame() {
      confetti({ particleCount: 3, angle: 60, spread: 55, origin: { x: 0 }, colors, scalar: 0.9 });
      confetti({ particleCount: 3, angle: 120, spread: 55, origin: { x: 1 }, colors, scalar: 0.9 });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
  }, [result]);

  if (!result) {
    return (
      <div className="flex flex-1 flex-col gap-4 pt-12">
        <div className="flex items-center justify-between">
          <Logo small />
          <PhaseBadge phase="reveal" round={room.round} />
        </div>

        <Panel raised tab="Result" tabTone="gold" className="text-center">
          <div className="font-display text-3xl uppercase">Finalizing result…</div>
          <p className="mt-2 text-sm text-ink-dim">
            We're syncing votes and verdict. If this takes too long, the host can move to the next round.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button className="btn-ghost" onClick={actions.sync}>
              Retry sync
            </button>
            {isHost && (
              <button className="btn-primary" onClick={actions.next} disabled={room.matchOver}>
                Next round
              </button>
            )}
          </div>
        </Panel>
      </div>
    );
  }

  const crewWon = result.winner ? result.winner === "CREW" : result.caught;
  const youWon = crewWon ? !iAmImposter : iAmImposter;
  const verdict = crewWon ? "CAUGHT" : result.tie ? "STALEMATE" : "ESCAPED";
  const verdictTone = crewWon ? "#38d996" : "#ff4d4d";

  return (
    <div className="flex flex-1 flex-col gap-4 pt-12">
      <div className="flex items-center justify-between">
        <Logo small />
        <PhaseBadge phase="reveal" round={room.round} />
      </div>

      {/* Verdict */}
      <Panel raised tab="Verdict" tabTone={crewWon ? "safe" : "danger"} className="text-center">
        <motion.div
          initial={{ scale: 1.5, rotate: -12, opacity: 0 }}
          animate={{ scale: 1, rotate: -6, opacity: 1 }}
          transition={{ type: "spring", stiffness: 200, damping: 12 }}
          className="mx-auto inline-block border-4 px-6 py-1"
          style={{ borderColor: verdictTone, color: verdictTone }}
        >
          <span className="font-display text-4xl uppercase tracking-wide sm:text-5xl">
            {verdict}
          </span>
        </motion.div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-4">
          {imposters.map((imp) => (
            <div key={imp.id} className="flex items-center gap-3">
              <Avatar emoji={imp.avatar} size={56} tone="#ff4d4d" />
              <div className="text-left">
                <div className="font-display text-2xl uppercase text-danger">
                  {imp.name}
                </div>
                <div className="label !text-[0.6rem]">
                  {imp.id === playerId ? "that was you" : "was an imposter"}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
          {cat && (
            <span className="mono border border-line px-2.5 py-1 text-xs text-ink-dim">
              {cat.emoji} {cat.label}
            </span>
          )}
          <span className="mono border border-safe/40 px-2.5 py-1 text-xs text-safe">
            word · {result.commonWord}
          </span>
          {result.imposterWord ? (
            <span className="mono border border-danger/40 px-2.5 py-1 text-xs text-danger">
              decoy · {result.imposterWord}
            </span>
          ) : (
            <span className="mono border border-danger/40 px-2.5 py-1 text-xs text-danger">
              imposter had no word
            </span>
          )}
          {result.lastGuess && (
            <span className="mono border border-danger/40 px-2.5 py-1 text-xs text-danger">
              last guess · {result.lastGuess.guess || "(none)"} {result.lastGuess.success ? "✓" : "✕"}
            </span>
          )}
        </div>

        <div
          className="mt-5 inline-block font-display text-2xl uppercase"
          style={{ color: youWon ? "#38d996" : "#9a9aa4" }}
        >
          {youWon ? "You win this round" : "You lose this round"}
        </div>
      </Panel>

      {/* Votes */}
      <Panel tab="Tally">
        <div className="flex flex-col gap-1.5">
          {players
            .filter((p) => (votesByTarget[p.id] || []).length > 0)
            .sort(
              (a, b) =>
                (votesByTarget[b.id]?.length || 0) -
                (votesByTarget[a.id]?.length || 0)
            )
            .map((p) => {
              const voters = votesByTarget[p.id] || [];
              const isImp = imposterIds.includes(p.id);
              return (
                <div
                  key={p.id}
                  className={`flex items-center gap-3 border p-2.5 ${
                    isImp ? "border-danger/50 bg-danger/[0.06]" : "border-line bg-panel-2"
                  }`}
                >
                  <Avatar emoji={p.avatar} size={34} />
                  <span className="font-medium">
                    {p.name}
                    {isImp && (
                      <span className="label ml-2 !text-[0.6rem] !text-danger">imposter</span>
                    )}
                  </span>
                  <div className="ml-auto flex items-center gap-1">
                    {voters.map((vid) => (
                      <span
                        key={vid}
                        title={players.find((x) => x.id === vid)?.name}
                        className="text-base"
                      >
                        {players.find((x) => x.id === vid)?.avatar}
                      </span>
                    ))}
                    <span className="mono ml-2 border border-line px-2 py-0.5 text-sm">
                      {voters.length}
                    </span>
                  </div>
                </div>
              );
            })}
        </div>
      </Panel>

      {/* Scoreboard */}
      <Panel tab="Standings" tabTone="gold">
        <div className="flex flex-col gap-1">
          {scoreboard.map((p, i) => (
            <motion.div
              key={p.id}
              layout
              className={`flex items-center gap-3 border px-3 py-2 ${
                i === 0 ? "border-gold/50 bg-gold/[0.06]" : "border-transparent"
              }`}
            >
              <span className="mono w-6 text-center text-sm text-ink-faint">
                {i === 0 ? "01" : String(i + 1).padStart(2, "0")}
              </span>
              <Avatar emoji={p.avatar} size={32} corner={i === 0 ? "★" : null} />
              <span className="font-medium">
                {p.name}
                {p.id === playerId && (
                  <span className="label ml-1.5 !text-[0.6rem] !text-safe">you</span>
                )}
              </span>
              <span className="ml-auto font-display text-2xl text-gold">
                {p.score}
              </span>
            </motion.div>
          ))}
        </div>
      </Panel>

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

      <div className="mt-auto flex flex-col gap-3 pb-4 sm:flex-row">
        {isHost ? (
          <>
            <button className="btn-ghost sm:w-40" onClick={actions.toLobby}>
              Close case
            </button>
            <button className="btn-ghost sm:w-40" onClick={actions.resetScores}>
              Reset scores
            </button>
            <button
              className="btn-primary flex-1 text-lg"
              onClick={actions.next}
              disabled={room.matchOver}
            >
              Next round
            </button>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center gap-2 border border-line py-3 text-ink-dim">
            <span className="h-1.5 w-1.5 animate-blink rounded-full bg-gold" />
            <span className="label">waiting for next round</span>
          </div>
        )}
      </div>
    </div>
  );
}
