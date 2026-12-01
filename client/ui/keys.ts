// Keyboard logic shared by the components (WAI-ARIA patterns). Pure, so it is unit tested
// without a browser (test/ui-keys.test.ts).

export type Move = 'next' | 'prev' | 'first' | 'last' | 'pageNext' | 'pagePrev';

// Radio groups and tabs move with both arrow axes; listboxes only with Up and Down, since Left
// and Right move the caret in an editable combobox.
export function moveFor(key: string, axis: 'both' | 'vertical'): Move | null {
  switch (key) {
    case 'ArrowDown': return 'next';
    case 'ArrowUp': return 'prev';
    case 'ArrowRight': return axis === 'both' ? 'next' : null;
    case 'ArrowLeft': return axis === 'both' ? 'prev' : null;
    case 'Home': return 'first';
    case 'End': return 'last';
    case 'PageDown': return axis === 'vertical' ? 'pageNext' : null;
    case 'PageUp': return axis === 'vertical' ? 'pagePrev' : null;
    default: return null;
  }
}

const PAGE = 10;

// The index after a move among `count` items. Radio groups wrap around, listboxes stop at the
// ends. With nothing active yet (-1), "next" starts at the first item and "prev" at the last.
export function moveIndex(current: number, move: Move, count: number, wrap: boolean): number {
  if (count <= 0) return -1;
  if (move === 'first') return 0;
  if (move === 'last') return count - 1;
  if (current < 0) return move === 'next' || move === 'pageNext' ? 0 : count - 1;
  const step = { next: 1, prev: -1, pageNext: PAGE, pagePrev: -PAGE }[move];
  const target = current + step;
  if (wrap && Math.abs(step) === 1) return (target + count) % count;
  return Math.min(count - 1, Math.max(0, target));
}

// Case and accents never matter when matching typed text: "e" finds "Europe" and "Été".
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Type-ahead in a listbox: the next label starting with what was typed. Typing the same letter
// again cycles through the labels with that initial, as native lists do; a longer word keeps
// the current label while it still matches.
export function typeAhead(labels: readonly string[], typed: string, current: number): number {
  const query = fold(typed);
  if (!query || !labels.length) return -1;
  const repeated = [...query].every((c) => c === query[0]);
  const search = repeated ? query.slice(0, 1) : query;
  const start = repeated ? current + 1 : Math.max(0, current);
  for (let k = 0; k < labels.length; k++) {
    const i = (((start + k) % labels.length) + labels.length) % labels.length;
    if (fold(labels[i] ?? '').startsWith(search)) return i;
  }
  return -1;
}

// Characters typed in quick succession form one search; a pause starts a new one.
export class TypeBuffer {
  private text = '';
  private last = -Infinity;
  private readonly pauseMs: number;

  constructor(pauseMs = 600) {
    this.pauseMs = pauseMs;
  }

  push(char: string, now: number): string {
    this.text = now - this.last > this.pauseMs ? char : this.text + char;
    this.last = now;
    return this.text;
  }
}

// A single printable character, without a shortcut modifier: what type-ahead listens to.
export const isPrintable = (e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean =>
  e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey;

// Suggestions of an editable combobox for the typed text: those starting with it first, then
// those containing it. Empty text shows them all.
export function filterSuggestions(list: readonly string[], typed: string, limit = 60): string[] {
  const query = fold(typed.trim());
  if (!query) return list.slice(0, limit);
  const starts: string[] = [];
  const contains: string[] = [];
  for (const item of list) {
    const folded = fold(item);
    if (folded.startsWith(query)) starts.push(item);
    else if (folded.includes(query)) contains.push(item);
  }
  return [...starts, ...contains].slice(0, limit);
}
