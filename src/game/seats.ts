// Who may sit in a room: valid and unique names, and AI seats named by provider and model.
// Names come from anyone who can see a public game: they are checked here, and escaped on
// every screen anyway.
import { AI_PROVIDER_IDS, type AiProviderId } from '../../shared/protocol.ts';

const NAME_MAX = 20;
const AI_NAME_MAX = 40;
// Letters of any alphabet, digits, spaces and . _ ' -: no markup, no link, no control character.
const NAME_PATTERN = /^[\p{L}\p{M}\p{N} ._'’-]+$/u;
const MODEL_PATTERN = /^[\w.:/@+-]{1,80}$/;

export type NameCheck = { ok: true; name: string } | { ok: false };

// A player's nickname, trimmed, spaces collapsed. Empty: the fallback ("Player").
export function checkName(raw: unknown, fallback: string): NameCheck {
  const name = typeof raw === 'string' ? raw.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  if (!name) return { ok: true, name: fallback };
  if ([...name].length > NAME_MAX || !NAME_PATTERN.test(name)) return { ok: false };
  return { ok: true, name };
}

// "Pip", then "Pip 2", "Pip 3"..., whatever the case of the names already taken.
export function uniqueName(base: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) {
    const name = `${base} ${i}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

export const isAiProvider = (value: unknown): value is AiProviderId =>
  typeof value === 'string' && (AI_PROVIDER_IDS as readonly string[]).includes(value);

// A model's id at its provider, as listed or typed by the host ("gpt-5", "openai/gpt-5").
export function checkModel(raw: unknown): string | null {
  const model = typeof raw === 'string' ? raw.trim() : '';
  return MODEL_PATTERN.test(model) ? model : null;
}

// What an AI seat is called in the game: its model, shortened when very long.
export const aiSeatName = (model: string): string => (model.length > AI_NAME_MAX ? `${model.slice(0, AI_NAME_MAX - 1)}…` : model);
