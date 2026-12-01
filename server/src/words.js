const WORD_BANK = {
  food_drink: [
    "Pizza",
    "Sushi",
    "Burger",
    "Pasta",
    "Coffee",
    "Tea",
    "Taco",
    "Donut",
    "Ice Cream",
    "Noodles",
    "Lemonade",
    "Sandwich",
    "Biryani",
  ],
  movies_tv: [
    "Avengers",
    "Inception",
    "Titanic",
    "Interstellar",
    "Batman",
    "Spiderman",
    "Friends",
    "Breaking Bad",
    "The Office",
    "Stranger Things",
    "Gladiator",
    "Shrek",
  ],
  places: [
    "Beach",
    "Mountain",
    "Airport",
    "Temple",
    "Museum",
    "Restaurant",
    "Library",
    "School",
    "Mall",
    "Desert",
    "Forest",
    "Waterfall",
  ],
  animals: [
    "Elephant",
    "Tiger",
    "Penguin",
    "Dolphin",
    "Wolf",
    "Rabbit",
    "Eagle",
    "Lion",
    "Giraffe",
    "Monkey",
    "Panda",
    "Otter",
  ],
  tech_gaming: [
    "Keyboard",
    "Mouse",
    "Controller",
    "Minecraft",
    "Fortnite",
    "PlayStation",
    "Steam",
    "Cloud",
    "Algorithm",
    "Headset",
    "VR",
    "Processor",
  ],
  sports: [
    "Cricket",
    "Football",
    "Tennis",
    "Basketball",
    "Hockey",
    "Volleyball",
    "Boxing",
    "Kabaddi",
    "Badminton",
    "Golf",
    "Racing",
    "Wrestling",
  ],
  everyday_objects: [
    "Bottle",
    "Umbrella",
    "Backpack",
    "Pillow",
    "Toothbrush",
    "Wallet",
    "Chair",
    "Mirror",
    "Watch",
    "Lamp",
    "Phone Charger",
    "Notebook",
  ],
  anime_pop: [
    "Naruto",
    "Goku",
    "Luffy",
    "One Piece",
    "Demon Slayer",
    "Jujutsu Kaisen",
    "Pikachu",
    "Attack on Titan",
    "Saitama",
    "Totoro",
    "Sailor Moon",
    "Gojo",
  ],
};

const CUSTOM_CATEGORY_PREFIX = "custom::";

const DECOY_PAIRS = [
  ["Pizza", "Burger"],
  ["Coffee", "Tea"],
  ["Beach", "Island"],
  ["Tiger", "Lion"],
  ["Keyboard", "Mouse"],
  ["Football", "Rugby"],
  ["Umbrella", "Raincoat"],
  ["Naruto", "Sasuke"],
  ["Minecraft", "Roblox"],
  ["Airport", "Railway Station"],
  ["Ice Cream", "Frozen Yogurt"],
  ["Penguin", "Seal"],
  ["Inception", "Interstellar"],
];

export const CATEGORIES = [
  { id: "random", label: "All Categories (Random)", emoji: "🎲" },
  { id: "food_drink", label: "Food & Drink", emoji: "🍕" },
  { id: "movies_tv", label: "Movies & TV", emoji: "🎬" },
  { id: "places", label: "Places", emoji: "🗺️" },
  { id: "animals", label: "Animals", emoji: "🐾" },
  { id: "tech_gaming", label: "Tech & Gaming", emoji: "🎮" },
  { id: "sports", label: "Sports", emoji: "⚽" },
  { id: "everyday_objects", label: "Everyday Objects", emoji: "🧩" },
  { id: "anime_pop", label: "Anime/Pop Culture", emoji: "✨" },
];

export const CATEGORY_IDS = CATEGORIES.filter((c) => c.id !== "random").map((c) => c.id);

const ALL_WORDS = Object.values(WORD_BANK).flat();
const DEBUG_RUNTIME = process.env.DEBUG_RUNTIME !== "false";

function dlog(...args) {
  if (!DEBUG_RUNTIME) return;
  console.log("[runtime][words]", ...args);
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeLabel(label) {
  return String(label || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 24);
}

export function sanitizeCustomCategoryLabel(label) {
  return sanitizeLabel(label);
}

export function makeCustomCategoryId(label) {
  const clean = sanitizeLabel(label).toLowerCase();
  const slug = clean
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 28);
  return `${CUSTOM_CATEGORY_PREFIX}${slug || "custom"}`;
}

export function isCustomCategoryId(id) {
  return String(id || "").startsWith(CUSTOM_CATEGORY_PREFIX);
}

function sampleDistinct(words, count) {
  const bag = [...words];
  const selected = [];
  while (selected.length < count && bag.length > 0) {
    const idx = Math.floor(Math.random() * bag.length);
    selected.push(bag.splice(idx, 1)[0]);
  }
  while (selected.length < count) selected.push(words[0] || "Mystery");
  return selected;
}

function parsePoolText(text) {
  return String(text || "")
    .split(/[\n,]/)
    .map((x) => pretty(x).trim())
    .filter(Boolean)
    .filter((x, i, arr) => arr.indexOf(x) === i)
    .slice(0, 64);
}

function extractTextFromResponse(data) {
  const c0 = data?.choices?.[0]?.message?.content;
  if (typeof c0 === "string") return c0;
  if (Array.isArray(c0)) {
    return c0
      .map((x) => {
        if (typeof x === "string") return x;
        if (x?.text) return String(x.text);
        if (x?.content) return String(x.content);
        return "";
      })
      .join("\n");
  }
  if (typeof data?.reply === "string") return data.reply;
  if (typeof data?.output_text === "string") return data.output_text;
  if (typeof data?.text === "string") return data.text;
  return "";
}

export async function generateCustomCategoryPool(label, size = 24) {
  const fallback = sampleDistinct(ALL_WORDS, Math.max(12, size));

  const key = process.env.MINIMAX_API_KEY || process.env.MINIMAX_GLOBAL_API_KEY;
  if (!key) {
    dlog(`No MiniMax key set; using fallback pool for "${label}"`);
    return fallback;
  }

  const url =
    process.env.MINIMAX_API_URL || "https://api.minimax.io/v1/chat/completions";
  const model = process.env.MINIMAX_MODEL || "MiniMax-M3.1-Flash";
  const groupId = process.env.MINIMAX_GROUP_ID || "";

  const prompt = `Generate ${size} short party-game words for category: "${label}". Return only comma-separated words, no numbering.`;

  try {
    dlog(`Requesting MiniMax pool for category "${label}" (model=${model})`);
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
        ...(groupId ? { "X-Group-Id": groupId } : {}),
      },
      body: JSON.stringify({
        model,
        temperature: 0.9,
        messages: [
          { role: "system", content: "You create clean, safe, single-topic game words." },
          { role: "user", content: prompt },
        ],
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      dlog(`MiniMax request failed (${res.status}) for "${label}":`, body.slice(0, 300));
      return fallback;
    }

    const data = await res.json();
    const content = extractTextFromResponse(data);
    const pool = parsePoolText(content);
    if (pool.length >= 8) {
      dlog(`MiniMax pool generated for "${label}" with ${pool.length} items.`);
      return pool;
    }
    dlog(`MiniMax returned too few items (${pool.length}) for "${label}"; using fallback.`);
    return fallback;
  } catch {
    dlog(`MiniMax request crashed for "${label}"; using fallback.`);
    return fallback;
  }
}

export function normalizeWord(text) {
  return normalizeText(text);
}

export function isValidCategory(id) {
  return id === "random" || CATEGORY_IDS.includes(id);
}

export function categoryMeta(id) {
  return CATEGORIES.find((c) => c.id === id) || null;
}

export function resolveCategory(id) {
  if (id && id !== "random" && CATEGORY_IDS.includes(id)) return id;
  return pick(CATEGORY_IDS);
}

/** Return `count` distinct random words from a category. */
export function drawWords(category, count, options = {}) {
  const selections = Array.isArray(category)
    ? category.filter(Boolean)
    : [category].filter(Boolean);

  const customCategories = Array.isArray(options.customCategories)
    ? options.customCategories
    : [];
  const customPools = options.customCategoryPools || {};

  const validBuiltins = selections.filter((id) => CATEGORY_IDS.includes(id));
  const validCustoms = selections.filter((id) =>
    customCategories.some((c) => c.id === id)
  );

  let chosen = "random";
  if (!selections.length || selections.includes("random")) {
    chosen = resolveCategory("random");
  } else {
    const candidates = [...validBuiltins, ...validCustoms];
    chosen = candidates.length ? pick(candidates) : resolveCategory("random");
  }

  if (CATEGORY_IDS.includes(chosen)) {
    const words = WORD_BANK[chosen] || [];
    return {
      category: chosen,
      categoryLabel: categoryMeta(chosen)?.label || chosen,
      words: sampleDistinct(words, count),
    };
  }

  const custom = customCategories.find((c) => c.id === chosen);
  const pool = Array.isArray(customPools[chosen])
    ? customPools[chosen].map((w) => pretty(String(w || "").trim())).filter(Boolean)
    : [];

  return {
    category: chosen,
    categoryLabel: custom?.label || "Custom",
    words: sampleDistinct(pool.length ? pool : ALL_WORDS, count),
  };
}

/** Capitalize a token for display (safe no-op for multi-word titles). */
export function pretty(word) {
  if (!word) return word;
  return String(word)
    .split(" ")
    .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

/** Build a subtle hint for the no-word imposter. */
export function makeHint(word) {
  const w = String(word || "");
  if (!w) return null;
  return `begins with “${w.charAt(0).toUpperCase()}” · ${w.replace(/\s+/g, "").length} letters`;
}

/** Closely related decoy for Undercover/Mr. White style rounds. */
export function relatedDecoy(word, fallback) {
  const key = normalizeText(word);
  for (const [a, b] of DECOY_PAIRS) {
    if (normalizeText(a) === key) return b;
    if (normalizeText(b) === key) return a;
  }
  return fallback || null;
}
