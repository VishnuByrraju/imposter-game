import { ROOM_CODE_ALPHABET, ROOM_CODE_MAX, ROOM_CODE_MIN } from '../config.js';

export function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function randomId(prefix = ''): string {
  const part = Math.random().toString(36).slice(2, 10);
  return `${prefix}${part}`;
}

export function randomCode(length = randomInt(ROOM_CODE_MIN, ROOM_CODE_MAX)): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return out;
}

export function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
