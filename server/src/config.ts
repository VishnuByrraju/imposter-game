export const PORT = Number(process.env.PORT ?? 8080);
export const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN ?? '*';
export const REDIS_URL = process.env.REDIS_URL ?? '';
export const ROOM_TTL_SECONDS = Number(process.env.ROOM_TTL_SECONDS ?? 60 * 60 * 8);
export const TICK_MS = 1000;

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_MIN = 4;
export const ROOM_CODE_MAX = 6;

export const PLAYER_LIMIT_MIN = 3;
export const PLAYER_LIMIT_MAX = 15;

export const IMPOSTER_MIN = 1;
export const IMPOSTER_MAX = 3;

export const CLUE_TIMER_MIN = 10;
export const CLUE_TIMER_MAX = 120;
export const DISCUSSION_TIMER_MIN = 60;
export const DISCUSSION_TIMER_MAX = 300;
export const VOTING_TIMER_MIN = 30;
export const VOTING_TIMER_MAX = 90;

export const DEFAULT_SETTINGS = {
  maxPlayers: 10,
  imposterCount: 1,
  category: 'ALL_RANDOM',
  customWordMode: false,
  customWord: '',
  customCategory: 'Custom',
  showCategoryToImposter: true,
  imposterKnowsOtherImposters: true,
  decoyWordMode: false,
  clueSubmissionEnabled: true,
  clueTurnTimerSec: 30,
  discussionTimerSec: 120,
  votingTimerSec: 45,
  roundsPerMatch: 5,
  enableLastGuess: true,
  gracePeriodSec: 75,
  publicRoom: false,
  roomLocked: false,
} as const;

export const AVATARS = [
  '🦊',
  '🐼',
  '🐸',
  '🦁',
  '🐵',
  '🐙',
  '🦉',
  '🐯',
  '🐨',
  '🦄',
  '🐷',
  '🐢',
  '🐧',
  '🐺',
  '🐝',
];

export const PLAYER_COLORS = [
  '#a78bfa',
  '#f97316',
  '#22c55e',
  '#06b6d4',
  '#eab308',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#3b82f6',
  '#84cc16',
  '#f43f5e',
];

export const MAX_CHAT_MESSAGES = 120;
export const REVEAL_READY_TIMEOUT_SEC = 90;
export const LAST_GUESS_TIMEOUT_SEC = 15;
