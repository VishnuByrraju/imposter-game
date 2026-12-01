export type Phase =
  | 'LOBBY'
  | 'ROLE_REVEAL'
  | 'CLUE_ROUND'
  | 'DISCUSSION'
  | 'VOTING'
  | 'LAST_GUESS'
  | 'ROUND_SUMMARY';

export type Presence = 'online' | 'offline' | 'inactive';

export type VoteTarget = string | 'SKIP';

export interface PlayerStats {
  roundsPlayed: number;
  crewWins: number;
  imposterWins: number;
  survivedRounds: number;
}

export interface PublicPlayerState {
  id: string;
  name: string;
  avatar: string;
  color: string;
  score: number;
  stats: PlayerStats;
  isReady: boolean;
  isRoleReady: boolean;
  isHost: boolean;
  presence: Presence;
  hasSubmittedClue: boolean;
  hasVoted: boolean;
}

export interface GameSettings {
  maxPlayers: number;
  imposterCount: number;
  category: string;
  customWordMode: boolean;
  customWord: string;
  customCategory: string;
  showCategoryToImposter: boolean;
  imposterKnowsOtherImposters: boolean;
  decoyWordMode: boolean;
  clueSubmissionEnabled: boolean;
  clueTurnTimerSec: number;
  discussionTimerSec: number;
  votingTimerSec: number;
  roundsPerMatch: number | null;
  enableLastGuess: boolean;
  gracePeriodSec: number;
  publicRoom: boolean;
  roomLocked: boolean;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  text: string;
  at: number;
}

export interface PublicRoomState {
  code: string;
  phase: Phase;
  started: boolean;
  hostId: string;
  matchOver: boolean;
  settings: GameSettings;
  roundIndex: number;
  phaseEndsAt: number | null;
  paused: boolean;
  categoryLabel: string | null;
  clueOrder: string[];
  currentTurnPlayerId: string | null;
  voteRound: number;
  voteCandidates: string[];
  players: PublicPlayerState[];
  clues: Array<{ playerId: string; text: string; at: number }>;
  suspicionTags: Array<{ fromPlayerId: string; toPlayerId: string; label: 'SUS' | 'SAFE'; at: number }>;
  elimination: {
    eliminatedId: string | null;
    tie: boolean;
    tiedIds: string[];
    voteCounts: Record<string, number>;
  } | null;
  outcome: {
    secretWord: string | null;
    categoryLabel: string | null;
    eliminatedId: string | null;
    tie: boolean;
    tiedIds: string[];
    voteCounts: Record<string, number>;
    voteDetails: Array<{ voterId: string; target: VoteTarget }>;
    caughtImposter: boolean;
    imposterLastGuess?: {
      imposterId: string;
      guess: string;
      success: boolean;
    };
    winner: 'CREWMATES' | 'IMPOSTERS';
    scoreDeltas: Record<string, number>;
  } | null;
  chat: ChatMessage[];
}

export interface PrivatePlayerState {
  playerId: string;
  role: 'CREWMATE' | 'IMPOSTER' | null;
  word: string | null;
  category: string | null;
  teammateNames: string[];
}
