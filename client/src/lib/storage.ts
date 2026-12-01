const KEY_PLAYER_ID = 'imposter:playerId';
const KEY_NAME = 'imposter:playerName';
const KEY_ROOM = 'imposter:roomCode';
const KEY_SOUND = 'imposter:soundEnabled';

function randomId(): string {
  return `p_${Math.random().toString(36).slice(2, 10)}`;
}

export function getPlayerId(): string {
  const existing = localStorage.getItem(KEY_PLAYER_ID);
  if (existing) return existing;
  const id = randomId();
  localStorage.setItem(KEY_PLAYER_ID, id);
  return id;
}

export function setPlayerId(id: string): void {
  localStorage.setItem(KEY_PLAYER_ID, id);
}

export function getPlayerName(): string {
  return localStorage.getItem(KEY_NAME) ?? '';
}

export function setPlayerName(name: string): void {
  localStorage.setItem(KEY_NAME, name);
}

export function getSavedRoomCode(): string {
  return localStorage.getItem(KEY_ROOM) ?? '';
}

export function setSavedRoomCode(code: string): void {
  localStorage.setItem(KEY_ROOM, code);
}

export function clearSavedRoomCode(): void {
  localStorage.removeItem(KEY_ROOM);
}

export function getSoundEnabled(): boolean {
  return localStorage.getItem(KEY_SOUND) !== 'false';
}

export function setSoundEnabled(enabled: boolean): void {
  localStorage.setItem(KEY_SOUND, String(enabled));
}
