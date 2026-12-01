export type Role = 'CREWMATE' | 'IMPOSTER';

export type Phase =
  | 'LOBBY'
  | 'ROLE_REVEAL'
  | 'CLUE_ROUND'
  | 'DISCUSSION'
  | 'VOTING'
  | 'LAST_GUESS'
  | 'ROUND_SUMMARY';

export type PlayerPresence = 'online' | 'offline' | 'inactive';

export interface PlayerStats {
  roundsPlayed: number;
  crewWins: number;
  imposterWins: number;
  survivedRounds: number;
}

export interface PlayerRecord {
  id: string;
  name: string;
  nameKey: string;
  avatar: string;
  color: string;
  score: number;
  stats: PlayerStats;
  isReady: boolean;
  isRoleReady: boolean;
  connected: boolean;
  isActive: boolean;
  socketId: string | null;
  disconnectedAt: number | null;
  joinedAt: number;
  lastSeenAt: number;
  wasKicked?: boolean;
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

export interface ClueEntry {
  playerId: string;
  text: string;
  at: number;
}

export type VoteTarget = string | 'SKIP';

export interface RoundOutcome {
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
}

export interface RoundState {
  index: number;
  phase: Phase;
  secretWord: string | null;
  decoyWord: string | null;
  categoryLabel: string | null;
  imposters: string[];
  clueOrder: string[];
  currentTurnIndex: number;
  skippedTurns: string[];
  clues: ClueEntry[];
  suspicionTags: Array<{ fromPlayerId: string; toPlayerId: string; label: 'SUS' | 'SAFE'; at: number }>;
  votes: Record<string, VoteTarget>;
  voteRound: number;
  voteCandidates: string[];
  phaseEndsAt: number | null;
  paused: boolean;
  pauseStartedAt: number | null;
  elimination: {
    eliminatedId: string | null;
    tie: boolean;
    tiedIds: string[];
    voteCounts: Record<string, number>;
  } | null;
  lastGuess: {
    imposterId: string;
    guess: string;
    success: boolean;
  } | null;
  outcome: RoundOutcome | null;
  playerRoles: Record<string, Role>;
  playerWords: Record<string, string | null>;
}

export interface RoomRecord {
  code: string;
  createdAt: number;
  updatedAt: number;
  hostId: string;
  phase: Phase;
  started: boolean;
  matchOver: boolean;
  settings: GameSettings;
  players: Record<string, PlayerRecord>;
  chat: ChatMessage[];
  round: RoundState;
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
  presence: PlayerPresence;
  hasSubmittedClue: boolean;
  hasVoted: boolean;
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
  clues: ClueEntry[];
  suspicionTags: RoundState['suspicionTags'];
  elimination: RoundState['elimination'];
  outcome: RoundOutcome | null;
  chat: ChatMessage[];
}

export interface PrivatePlayerState {
  playerId: string;
  role: Role | null;
  word: string | null;
  category: string | null;
  teammateNames: string[];
}
