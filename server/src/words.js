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

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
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
export function drawWords(category, count) {
  const cat = resolveCategory(category);
  const words = WORD_BANK[cat] || [];
  const selected = [];
  const bag = [...words];
  while (selected.length < count && bag.length > 0) {
    const idx = Math.floor(Math.random() * bag.length);
    selected.push(bag.splice(idx, 1)[0]);
  }
  while (selected.length < count) selected.push(words[0] || "Mystery");
  return { category: cat, words: selected };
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
