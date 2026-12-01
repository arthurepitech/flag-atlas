// API keys for the AI opponents, one per provider. They live in this browser only: in memory
// by default, in localStorage when the player ticks "remember on this device". Our server never
// receives them: the lobby only sends a provider and a model's name, and answers are plain text
// or a country.
import { store, KEYS } from '../storage.ts';
import type { ProviderId } from './providers.ts';

export type KeyStatus = 'none' | 'set' | 'refused';

const memory = new Map<ProviderId, string>();
const refused = new Set<ProviderId>(); // the provider answered 401 or 403 with the current key
const listeners = new Set<() => void>();

const remembered = (): Partial<Record<ProviderId, string>> =>
  store.get<Partial<Record<ProviderId, string>>>('localStorage', KEYS.aiKeys) ?? {};

const changed = (): void => { for (const fn of listeners) fn(); };

// Called when a key or a status changes (the lobby's key list follows).
export function onKeysChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getKey(provider: ProviderId): string {
  return memory.get(provider) ?? remembered()[provider] ?? '';
}

export function keyStatus(provider: ProviderId): KeyStatus {
  if (!getKey(provider)) return 'none';
  return refused.has(provider) ? 'refused' : 'set';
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
  if (clean !== getKey(provider)) refused.delete(provider);
  if (clean) memory.set(provider, clean);
  else memory.delete(provider);
  if (remember && clean) persist({ ...remembered(), [provider]: clean });
  else forgetKey(provider);
  changed();
}

// Unticking "remember" erases the saved copy at once; the key stays in memory for this visit.
export function forgetKey(provider: ProviderId): void {
  const saved = remembered();
  if (!saved[provider]) return;
  delete saved[provider];
  persist(saved);
}

export function markRefused(provider: ProviderId): void {
  if (refused.has(provider)) return;
  refused.add(provider);
  changed();
}
