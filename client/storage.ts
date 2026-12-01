// Browser storage that never throws (private mode, blocked storage, quota...).
type Area = 'localStorage' | 'sessionStorage';

const PREFIX = 'flagatlas.';
const OLD_PREFIX = 'flagquiz.'; // the game's former name

export const KEYS = {
  session: `${PREFIX}session`,    // sessionStorage: this tab's seat (survives refresh)
  aiModel: `${PREFIX}aiModel`,    // sessionStorage: which model this tab drives (never the key)
  lastGame: `${PREFIX}lastGame`,  // localStorage: last seat in this browser (survives closing the tab)
  prefs: `${PREFIX}prefs`,        // localStorage: { lang, name, sound }
  history: `${PREFIX}history`,    // localStorage: finished games, see features/history.ts
  aiKeys: `${PREFIX}aiKeys`,      // localStorage, only if the player asks: API keys, never sent to our server
} as const;

// Returning players keep their history, settings and seat saved under the former name.
export function migrateStorage(): void {
  for (const area of ['localStorage', 'sessionStorage'] as const) {
    try {
      const saved = window[area];
      for (const old of Object.keys(saved).filter((k) => k.startsWith(OLD_PREFIX))) {
        const key = PREFIX + old.slice(OLD_PREFIX.length);
        const value = saved.getItem(old);
        if (value !== null && saved.getItem(key) === null) saved.setItem(key, value);
        saved.removeItem(old);
      }
    } catch { /* storage blocked: nothing to move */ }
  }
}

export const store = {
  get<T>(area: Area, key: string): T | null {
    try { return JSON.parse(window[area].getItem(key) ?? 'null') as T | null; } catch { return null; }
  },
  set(area: Area, key: string, value: unknown): void {
    try { window[area].setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
  },
  del(area: Area, key: string): void {
    try { window[area].removeItem(key); } catch { /* ignore */ }
  },
};

export interface Prefs {
  lang?: string;
  name?: string;
  sound?: boolean;
}

export const prefs = (): Prefs => store.get<Prefs>('localStorage', KEYS.prefs) ?? {};
export const savePrefs = (patch: Prefs): void => store.set('localStorage', KEYS.prefs, { ...prefs(), ...patch });
