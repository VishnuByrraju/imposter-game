const WORD_BANK: Record<string, string[]> = {
  'Food & Drink': ['Pizza', 'Sushi', 'Burger', 'Pasta', 'Coffee', 'Tea', 'Taco', 'Donut', 'Ice Cream', 'Noodles', 'Lemonade', 'Sandwich', 'Biryani'],
  'Movies & TV': ['Avengers', 'Inception', 'Titanic', 'Interstellar', 'Batman', 'Spiderman', 'Friends', 'Breaking Bad', 'The Office', 'Stranger Things', 'Gladiator', 'Shrek'],
  Places: ['Beach', 'Mountain', 'Airport', 'Temple', 'Museum', 'Restaurant', 'Library', 'School', 'Mall', 'Desert', 'Forest', 'Waterfall'],
  Animals: ['Elephant', 'Tiger', 'Penguin', 'Dolphin', 'Wolf', 'Rabbit', 'Eagle', 'Lion', 'Giraffe', 'Monkey', 'Panda', 'Otter'],
  'Tech & Gaming': ['Keyboard', 'Mouse', 'Controller', 'Minecraft', 'Fortnite', 'PlayStation', 'Steam', 'Cloud', 'Algorithm', 'Headset', 'VR', 'Processor'],
  Sports: ['Cricket', 'Football', 'Tennis', 'Basketball', 'Hockey', 'Volleyball', 'Boxing', 'Kabaddi', 'Badminton', 'Golf', 'Racing', 'Wrestling'],
  'Everyday Objects': ['Bottle', 'Umbrella', 'Backpack', 'Pillow', 'Toothbrush', 'Wallet', 'Chair', 'Mirror', 'Watch', 'Lamp', 'Phone Charger', 'Notebook'],
  'Anime/Pop Culture': ['Naruto', 'Goku', 'Luffy', 'One Piece', 'Demon Slayer', 'Jujutsu Kaisen', 'Pikachu', 'Attack on Titan', 'Saitama', 'Totoro', 'Sailor Moon', 'Gojo'],
};

const DECOY_PAIRS: Array<[string, string]> = [
  ['Pizza', 'Burger'],
  ['Coffee', 'Tea'],
  ['Beach', 'Island'],
  ['Tiger', 'Lion'],
  ['Keyboard', 'Mouse'],
  ['Football', 'Rugby'],
  ['Umbrella', 'Raincoat'],
  ['Naruto', 'Sasuke'],
  ['Minecraft', 'Roblox'],
  ['Airport', 'Railway Station'],
  ['Ice Cream', 'Frozen Yogurt'],
  ['Penguin', 'Seal'],
  ['Inception', 'Interstellar'],
];

export const CATEGORY_LABELS = [...Object.keys(WORD_BANK)];
export const CATEGORY_ALL_RANDOM = 'ALL_RANDOM';

export function isValidCategory(category: string): boolean {
  return category === CATEGORY_ALL_RANDOM || CATEGORY_LABELS.includes(category);
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

export function resolveWordSelection(input: {
  category: string;
  customWordMode: boolean;
  customWord: string;
  customCategory: string;
}): { categoryLabel: string; secretWord: string; decoyWord: string | null } {
  if (input.customWordMode && input.customWord.trim()) {
    const word = input.customWord.trim().slice(0, 40);
    const allWords = Object.values(WORD_BANK).flat();
    const nearby = allWords.filter((w) => normalizeText(w) !== normalizeText(word));
    return {
      categoryLabel: input.customCategory.trim() || 'Custom',
      secretWord: word,
      decoyWord: nearby.length ? pickRandom(nearby) : null,
    };
  }

  const categoryLabel = input.category === CATEGORY_ALL_RANDOM || !isValidCategory(input.category) ? pickRandom(CATEGORY_LABELS) : input.category;

  const words = WORD_BANK[categoryLabel] ?? [];
  const secretWord = pickRandom(words);
  const alternatives = words.filter((w) => normalizeText(w) !== normalizeText(secretWord));

  return {
    categoryLabel,
    secretWord,
    decoyWord: alternatives.length ? pickRandom(alternatives) : null,
  };
}

export function pickRelatedDecoy(secretWord: string, fallback: string | null): string | null {
  const key = normalizeText(secretWord);
  for (const [a, b] of DECOY_PAIRS) {
    if (normalizeText(a) === key) return b;
    if (normalizeText(b) === key) return a;
  }
  return fallback;
}

export function normalizeWord(text: string): string {
  return normalizeText(text);
}
