// Interface texts: the language bundle comes from /api/lang/<code> (data/languages/*.json).
import type { LanguageBundle, LanguageInfo } from '../shared/protocol.ts';
import type en from '../data/languages/en.json';
import { S } from './state.ts';
import { prefs, savePrefs } from './storage.ts';

// English is the reference: `npm run check` makes every other language carry the same keys,
// so a key typed here that English lacks fails the type check.
export type UiKey = keyof typeof en.ui;

type Vars = Record<string, string | number | null | undefined>;

// t('waitingFor', { name }); with n = 1, the singular variant "<key>One" is used when it exists.
export function t(key: UiKey, vars?: Vars): string {
  const ui = S.bundle.ui;
  let text = (vars?.n === 1 && ui[`${key}One`]) || ui[key] || key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v ?? ''));
  return text;
}

// For keys that arrive as plain strings: server error keys, the page shell's attributes.
export const isUiKey = (key: string | undefined): key is UiKey => key !== undefined && Object.hasOwn(S.bundle.ui, key);

// The page shell (client/index.html) is written in English; the elements it marks with data-i18n
// (text), data-i18n-label (aria-label) or data-i18n-title (title) follow the current language.
function translateShell(): void {
  document.title = t('appTitle');
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = el.dataset.i18n;
    if (isUiKey(key)) el.textContent = t(key);
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-label]')) {
    const key = el.dataset.i18nLabel;
    if (isUiKey(key)) el.setAttribute('aria-label', t(key));
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    const key = el.dataset.i18nTitle;
    if (isUiKey(key)) el.title = t(key);
  }
}

export async function loadLanguages(): Promise<void> {
  S.languages = await (await fetch('/api/languages')).json() as LanguageInfo[];
}

export async function setLanguage(code: string): Promise<void> {
  const res = await fetch(`/api/lang/${encodeURIComponent(code)}`);
  if (!res.ok) return;
  S.bundle = await res.json() as LanguageBundle;
  document.documentElement.lang = code;
  translateShell();
  savePrefs({ lang: code });
}

// Saved choice, then the browser's languages, then English.
export function pickDefaultLanguage(): string {
  const codes = S.languages.map((l) => l.code);
  const saved = prefs().lang;
  if (saved && codes.includes(saved)) return saved;
  for (const l of navigator.languages ?? [navigator.language]) {
    const short = String(l).slice(0, 2).toLowerCase();
    if (codes.includes(short)) return short;
  }
  return codes.includes('en') ? 'en' : codes[0] ?? 'en';
}

export const langFlag = (code: string): string => S.languages.find((l) => l.code === code)?.flag ?? '🏳️';
