// Random codes and ids (crypto-grade: room codes and tokens must not be guessable).
import crypto from 'node:crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O: easy to read out loud

export function roomCode(taken: { has(code: string): boolean }): string {
  let code: string;
  do code = Array.from({ length: 4 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join('');
  while (taken.has(code));
  return code;
}

export const playerId = (): string => crypto.randomUUID().slice(0, 8);
export const token = (): string => crypto.randomUUID();
export const gameId = (): string => crypto.randomBytes(6).toString('hex'); // used in flag image URLs

export function shuffle<T>(list: readonly T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
