// Mirrors the server's category list (server/src/words.js) for display.
export const CATEGORIES = [
  { id: "random", label: "All Categories", emoji: "🎲" },
  { id: "food_drink", label: "Food & Drink", emoji: "🍕" },
  { id: "movies_tv", label: "Movies & TV", emoji: "🎬" },
  { id: "places", label: "Places", emoji: "🗺️" },
  { id: "animals", label: "Animals", emoji: "🐾" },
  { id: "tech_gaming", label: "Tech & Gaming", emoji: "🎮" },
  { id: "sports", label: "Sports", emoji: "⚽" },
  { id: "everyday_objects", label: "Everyday Objects", emoji: "🧩" },
  { id: "anime_pop", label: "Anime/Pop", emoji: "✨" },
  { id: "custom", label: "Custom", emoji: "🛠️" },
];

export function categoryMeta(id) {
  return CATEGORIES.find((c) => c.id === id) || null;
}

export const MODES = {
  different: {
    id: "different",
    label: "Different Word",
    desc: "Imposter receives a decoy word",
    emoji: "🔀",
  },
  noword: {
    id: "noword",
    label: "No Word",
    desc: "Imposters get no word (category/hint only)",
    emoji: "🚫",
  },
};
