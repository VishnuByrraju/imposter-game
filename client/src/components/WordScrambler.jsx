import { useEffect, useMemo, useState } from "react";
import { useGame } from "../App.jsx";
import { Logo, Panel, Chip } from "./ui.jsx";
import { CATEGORIES } from "../constants.js";

const ROUND_TIME_SEC = 25;
const TOTAL_ROUNDS = 10;

const WORD_POOL = [
  "planet", "rocket", "puzzle", "bridge", "camera", "forest", "pirate", "dragon", "silver", "thunder",
  "window", "orange", "desert", "rabbit", "tunnel", "island", "pirate", "castle", "galaxy", "button",
  "guitar", "doctor", "pencil", "mirror", "ticket", "forest", "jungle", "pepper", "spider", "school",
  "market", "coffee", "anchor", "pirate", "soccer", "travel", "banana", "winter", "summer", "autumn",
  "spring", "friend", "secret", "danger", "wizard", "engine", "memory", "future", "circle", "square",
  "throne", "tablet", "hunter", "signal", "beacon", "object", "canvas", "rocket", "pixel", "stream",
  "harbor", "artist", "ranger", "spirit", "falcon", "bubble", "charge", "planet", "comet", "nebula",
  "meteor", "candle", "violet", "golden", "cactus", "breeze", "monkey", "zebra", "otter", "pigeon",
];

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function scrambleWord(word) {
  const base = String(word || "").toUpperCase();
  const chars = base.split("");
  if (chars.length <= 1) return base;

  for (let i = 0; i < 12; i++) {
    const shuffled = shuffle(chars).join("");
    if (shuffled !== base) return shuffled;
  }
  return chars.reverse().join("");
}

function makeQueue() {
  return shuffle(WORD_POOL).slice(0, TOTAL_ROUNDS);
}

async function fetchQueue({ count, categorySelections, customCategories, customCategoryPools }) {
  const res = await fetch("/api/scrambler/queue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      count,
      categorySelections,
      customCategories,
      customCategoryPools,
    }),
  });
  if (!res.ok) throw new Error("queue_request_failed");
  const data = await res.json();
  if (!Array.isArray(data?.words) || !data.words.length) throw new Error("queue_empty");
  return {
    words: data.words.map((w) => String(w || "").trim()).filter(Boolean),
    warnings: Array.isArray(data?.warnings)
      ? data.warnings.map((w) => String(w || "").trim()).filter(Boolean)
      : [],
  };
}

function fmt(sec) {
  const s = Math.max(0, Number(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function buildHint(word) {
  const raw = String(word || "").trim();
  if (!raw) return "";
  const compact = raw.replace(/\s+/g, "");
  const first = compact.charAt(0).toUpperCase();
  const vowels = (compact.match(/[aeiou]/gi) || []).length;
  return `Starts with ${first} · ${compact.length} letters · ${vowels} vowels`;
}

export default function WordScrambler() {
  const { actions, pushToast } = useGame();

  const [status, setStatus] = useState("idle"); // idle | playing | finished
  const [queue, setQueue] = useState([]);
  const [round, setRound] = useState(1);
  const [secondsLeft, setSecondsLeft] = useState(ROUND_TIME_SEC);
  const [guess, setGuess] = useState("");
  const [score, setScore] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [missed, setMissed] = useState(0);
  const [scrambled, setScrambled] = useState("");
  const [selectedCategories, setSelectedCategories] = useState(["random"]);
  const [customCategories, setCustomCategories] = useState([]); // [{id,label}]
  const [customCategoryPools, setCustomCategoryPools] = useState({}); // { [id]: words[] }
  const [customCategoryLabel, setCustomCategoryLabel] = useState("");
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [addingCustom, setAddingCustom] = useState(false);
  const [hintUsed, setHintUsed] = useState(false);
  const [revealed, setRevealed] = useState(false);

  const answer = queue[round - 1] || "";

  const timerTone = useMemo(() => {
    if (secondsLeft <= 7) return "text-danger";
    if (secondsLeft <= 14) return "text-gold";
    return "text-safe";
  }, [secondsLeft]);

  const start = async () => {
    setLoadingQueue(true);
    let q = [];
    let warnings = [];
    try {
      const result = await fetchQueue({
        count: TOTAL_ROUNDS,
        categorySelections: selectedCategories,
        customCategories,
        customCategoryPools,
      });
      q = result.words;
      warnings = result.warnings;
    } catch {
      q = makeQueue();
      pushToast("Queue fallback used (offline/server unavailable).", "info");
    } finally {
      setLoadingQueue(false);
    }

    for (const msg of warnings) {
      pushToast(msg, "info");
    }

    setQueue(q);
    setRound(1);
    setSecondsLeft(ROUND_TIME_SEC);
    setGuess("");
    setScore(0);
    setCorrect(0);
    setMissed(0);
    setScrambled(scrambleWord(q[0] || ""));
    setHintUsed(false);
    setRevealed(false);
    setStatus("playing");
  };

  const toggleCategory = (id) => {
    const current = new Set(selectedCategories);
    if (id === "random") {
      setSelectedCategories(["random"]);
      return;
    }
    current.delete("random");
    if (current.has(id)) current.delete(id);
    else current.add(id);
    const next = [...current];
    setSelectedCategories(next.length ? next : ["random"]);
  };

  const addCustomCategory = async () => {
    const label = customCategoryLabel.trim();
    if (!label || addingCustom) return;
    setAddingCustom(true);
    try {
      const res = await fetch("/api/scrambler/custom-category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, size: 24 }),
      });
      const data = await res.json();
      if (!res.ok || !data?.category?.id) {
        throw new Error(data?.error || "custom_category_failed");
      }

      const cat = { id: data.category.id, label: data.category.label };
      const pool = Array.isArray(data.category.pool) ? data.category.pool : [];

      setCustomCategories((prev) => {
        const exists = prev.some((x) => x.id === cat.id);
        return exists ? prev : [...prev, cat];
      });
      setCustomCategoryPools((prev) => ({ ...prev, [cat.id]: pool }));
      setSelectedCategories((prev) => {
        const withoutRandom = prev.filter((x) => x !== "random");
        return withoutRandom.includes(cat.id) ? withoutRandom : [...withoutRandom, cat.id];
      });
      setCustomCategoryLabel("");
      if (data?.warning) {
        pushToast(String(data.warning), "info");
      }
      pushToast(`Custom category ready: ${cat.label}`, "success");
    } catch (e) {
      pushToast(String(e?.message || "Failed to create custom category."), "error");
    } finally {
      setAddingCustom(false);
    }
  };

  const moveNext = (wasCorrect) => {
    const isFinal = round >= queue.length;

    if (wasCorrect) {
      setCorrect((n) => n + 1);
      setScore((n) => n + 10 + Math.max(0, secondsLeft));
    } else {
      setMissed((n) => n + 1);
    }

    if (isFinal) {
      setStatus("finished");
      return;
    }

    const nextRound = round + 1;
    setRound(nextRound);
    setGuess("");
    setSecondsLeft(ROUND_TIME_SEC);
    setScrambled(scrambleWord(queue[nextRound - 1] || ""));
    setHintUsed(false);
    setRevealed(false);
  };

  const submit = () => {
    if (!answer) return;
    if (revealed) {
      pushToast("Answer already revealed. Move to next word.", "info");
      return;
    }
    const ok = normalize(guess) === normalize(answer);
    if (ok) {
      pushToast("Correct!", "success");
      moveNext(true);
    } else {
      pushToast("Not quite. Try again or skip.", "error");
    }
  };

  const skip = () => {
    if (!answer) return;
    pushToast(`Skipped. Word was ${answer.toUpperCase()}.`, "info");
    moveNext(false);
  };

  const useHint = () => {
    if (!answer || hintUsed) return;
    setHintUsed(true);
    setScore((n) => Math.max(0, n - 5));
    pushToast("Hint used (-5 points)", "info");
  };

  const revealAnswer = () => {
    if (!answer || revealed) return;
    setRevealed(true);
    pushToast(`Answer: ${answer.toUpperCase()}`, "info");
  };

  useEffect(() => {
    if (status !== "playing") return;
    if (secondsLeft <= 0) {
      if (answer) pushToast(`Time up. Word was ${answer.toUpperCase()}.`, "error");
      moveNext(false);
      return;
    }
    const t = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [status, secondsLeft, answer]);

  return (
    <div className="flex flex-1 flex-col gap-4 pt-12">
      <div className="flex items-center justify-between">
        <Logo small />
        <Chip tone="gold">Word Scrambler</Chip>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Panel tab="Round" className="sm:col-span-1">
          <div className="font-display text-4xl text-gold">
            {status === "idle" ? "--" : `${round}/${TOTAL_ROUNDS}`}
          </div>
        </Panel>
        <Panel tab="Timer" tabTone="danger" className="sm:col-span-1">
          <div className={`font-display text-4xl ${timerTone}`}>
            {status === "playing" ? fmt(secondsLeft) : "--:--"}
          </div>
        </Panel>
        <Panel tab="Score" tabTone="safe" className="sm:col-span-1">
          <div className="font-display text-4xl text-safe">{score}</div>
        </Panel>
      </div>

      <Panel tab="Category Deck" tabTone="gold">
        <div className="mb-2 label">Select one or more categories</div>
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
          {customCategories.map((c) => {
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

        <div className="label mb-2">LLM custom category (MiniMax)</div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className="input"
            placeholder="e.g. Cars, Marvel, World Capitals"
            maxLength={24}
            value={customCategoryLabel}
            onChange={(e) => setCustomCategoryLabel(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addCustomCategory()}
          />
          <button
            className="btn-ghost sm:w-44"
            disabled={!customCategoryLabel.trim() || addingCustom}
            onClick={addCustomCategory}
          >
            {addingCustom ? "Generating…" : "Add custom"}
          </button>
        </div>
      </Panel>

      {status === "idle" && (
        <Panel raised tab="Word Scrambler" tabTone="gold">
          <p className="mb-4 text-sm text-ink-dim">
            Unscramble each word before time runs out. 10 rounds, one word per round.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button className="btn-primary sm:flex-1" onClick={start}>
              {loadingQueue ? "Preparing…" : "Start game"}
            </button>
            <button className="btn-ghost sm:w-44" onClick={actions.closeMiniGame}>
              Back to Imposter
            </button>
          </div>
        </Panel>
      )}

      {status === "playing" && (
        <Panel raised tab="Unscramble" tabTone="danger">
          <div className="mb-2 label">Scrambled word</div>
          <div className="mb-4 font-display text-5xl uppercase text-danger sm:text-6xl">
            {scrambled || "----"}
          </div>

          {hintUsed && (
            <div className="mb-3 border border-gold/40 bg-gold/5 px-3 py-2 text-sm text-gold">
              Hint · {buildHint(answer)}
            </div>
          )}

          {revealed && (
            <div className="mb-3 border border-safe/40 bg-safe/10 px-3 py-2 text-sm text-safe">
              Revealed answer · <span className="mono">{String(answer || "").toUpperCase()}</span>
            </div>
          )}

          <div className="mb-2 label">Your answer</div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              autoFocus
              className="input flex-1"
              placeholder="Type the word"
              value={guess}
              onChange={(e) => setGuess(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              maxLength={24}
              disabled={revealed}
            />
            <button className="btn-primary sm:w-36" onClick={submit} disabled={revealed}>
              Submit
            </button>
            <button className="btn-ghost sm:w-28" onClick={skip}>
              Skip
            </button>
          </div>

          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <button
              className="btn-ghost sm:w-36"
              onClick={useHint}
              disabled={hintUsed || revealed}
            >
              {hintUsed ? "Hint used" : "Use hint"}
            </button>
            <button
              className="btn-ghost sm:w-44"
              onClick={revealAnswer}
              disabled={revealed}
            >
              {revealed ? "Answer revealed" : "Reveal answer"}
            </button>
            {revealed && (
              <button className="btn-primary sm:w-40" onClick={() => moveNext(false)}>
                Next word
              </button>
            )}
          </div>
        </Panel>
      )}

      {status === "finished" && (
        <Panel raised tab="Results" tabTone="safe">
          <div className="mb-2 font-display text-4xl uppercase text-safe">Game complete</div>
          <div className="mb-4 flex flex-wrap gap-2">
            <Chip tone="safe">score · {score}</Chip>
            <Chip>correct · {correct}</Chip>
            <Chip tone="danger">missed · {missed}</Chip>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
             <button className="btn-primary sm:flex-1" onClick={start}>
              Play again
            </button>
            <button className="btn-ghost sm:w-44" onClick={actions.closeMiniGame}>
              Back to Imposter
            </button>
          </div>
        </Panel>
      )}
    </div>
  );
}
