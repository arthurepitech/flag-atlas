// Keyboard shortcuts during a game (desktop):
//   Enter  confirm (flags: the form already submits; map: the selected country)
//   Esc    pass this flag
//   + / -  zoom the map, 0 shows the whole world again
import { S } from '../state.ts';
import { $maybe } from '../dom.ts';
import { confirmPick } from '../screens/game-map.ts';

const typingIn = (el: EventTarget | null): boolean =>
  el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;

export function enableShortcuts(): void {
  document.addEventListener('keydown', (e) => {
    if (S.room?.phase !== 'playing' || e.ctrlKey || e.metaKey || e.altKey) return;
    const map = S.room.settings.mode === 'map' ? S.map : null;

    if (e.key === 'Escape') {
      const pass = $maybe<HTMLButtonElement>('#pass');
      if (pass && !pass.disabled) {
        e.preventDefault();
        pass.click();
      }
      return;
    }
    if (typingIn(e.target) || !map) return; // the answer field handles its own keys

    if (e.key === 'Enter') { e.preventDefault(); confirmPick(); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); map.zoomIn(); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); map.zoomOut(); }
    else if (e.key === '0') { e.preventDefault(); map.resetView(); }
  });
}
