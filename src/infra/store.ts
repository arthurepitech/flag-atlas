// Persists game rooms to a JSON file so games survive a server restart / redeploy.
// Writes are debounced (a burst of changes costs one write) and atomic (tmp file + rename).
import fs from 'node:fs';
import path from 'node:path';
import { log } from './log.ts';

const SAVE_DELAY_MS = 300;

export interface Store<T> {
  file: string;
  load(): T[];
  save(snapshot: () => T[]): void;
  flush(): void;
}

export function createStore<T>(dir: string): Store<T> {
  const file = path.join(dir, 'rooms.json');
  let timer: NodeJS.Timeout | null = null;
  let getSnapshot: (() => T[]) | null = null;

  function writeNow(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!getSnapshot) return;
    const rooms = getSnapshot();
    getSnapshot = null;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, rooms }));
      fs.renameSync(tmp, file);
    } catch (e) {
      log.error('could not save rooms', { file, error: (e as Error).message });
    }
  }

  return {
    file,

    load() {
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        return parsed.version === 1 && Array.isArray(parsed.rooms) ? parsed.rooms : [];
      } catch (e) {
        const err = e as NodeJS.ErrnoException;
        if (err.code !== 'ENOENT') log.warn('could not read saved rooms, starting empty', { file, error: err.message });
        return [];
      }
    },

    save(snapshot) {
      getSnapshot = snapshot;
      if (!timer) {
        timer = setTimeout(writeNow, SAVE_DELAY_MS);
        timer.unref(); // shutdown handlers call flush()
      }
    },

    flush: writeNow,
  };
}
