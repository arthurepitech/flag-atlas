// API keys for the "your own AI" opponent. They live in this browser only: in memory by
// default, in localStorage when the player ticks "remember on this device". Our server never
// receives them: the lobby only sends the model's name, and answers are plain text or a country.
import { store, KEYS } from '../storage.ts';
import type { ProviderId } from './providers.ts';

const memory = new Map<ProviderId, string>();

const remembered = (): Partial<Record<ProviderId, string>> =>
  store.get<Partial<Record<ProviderId, string>>>('localStorage', KEYS.aiKeys) ?? {};

export function getKey(provider: ProviderId): string {
  return memory.get(provider) ?? remembered()[provider] ?? '';
}

export function isRemembered(provider: ProviderId): boolean {
  return !!remembered()[provider];
}

function persist(saved: Partial<Record<ProviderId, string>>): void {
  if (Object.keys(saved).length) store.set('localStorage', KEYS.aiKeys, saved);
  else store.del('localStorage', KEYS.aiKeys);
}

export function setKey(provider: ProviderId, key: string, remember: boolean): void {
  const clean = key.trim();
  memory.set(provider, clean);
  if (remember && clean) persist({ ...remembered(), [provider]: clean });
  else forgetKey(provider);
}

// Unticking "remember" erases the saved copy at once; the key stays in memory for this visit.
export function forgetKey(provider: ProviderId): void {
  const saved = remembered();
  delete saved[provider];
  persist(saved);
}
