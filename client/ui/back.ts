// The back row of the secondary pages (the architecture page, the stats): right under the app
// bar, at the left edge of the content column, in the same place on every such page and every
// screen. mount() puts it first in the page. Escape goes back too.
import { t } from '../i18n.ts';
import { icon } from '../icons.ts';

let onBack: (() => void) | null = null;

export function backRow(handler: () => void): HTMLElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'back';
  button.className = 'btn btn--secondary back-btn';
  button.title = t('backShortcut');
  button.innerHTML = icon('back');
  const label = document.createElement('span');
  label.className = 'back-btn__label';
  label.textContent = t('back');
  button.append(label);
  button.addEventListener('click', handler);
  const row = document.createElement('div');
  row.className = 'back-row';
  row.append(button);
  return row;
}

// The screen on show goes back with Escape (or not at all: null).
export function setBack(handler: (() => void) | null): void {
  onBack = handler;
}

export function enableBack(): void {
  document.addEventListener('keydown', (e) => {
    // An open list or a field may already have used this Escape.
    if (e.key !== 'Escape' || !onBack || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    onBack();
  });
}
