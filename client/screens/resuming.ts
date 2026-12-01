// Shown while reconnecting to a known game (instead of the home screen, where a click on
// "Create" would abandon the game).
import { mySession } from '../state.ts';
import { S } from '../state.ts';
import { t } from '../i18n.ts';
import { esc, $, mount } from '../dom.ts';
import { icon } from '../icons.ts';
import { forgetGame } from '../session.ts';
import { render } from '../render.ts';

export function renderResuming(): void {
  const code = mySession().code;
  const built = mount(`resuming:${code}:${S.bundle.code}`, `
    <header class="results-hero resuming">
      <span class="results-hero__icon is-spinning">${icon('globe')}</span>
      <h1 class="display display--small">${esc(t('appTitle'))}</h1>
      <p class="muted" role="status">${esc(t('resuming', { code }))}</p>
      <button class="btn btn--ghost" id="home" hidden>${esc(t('backHome'))}</button>
    </header>`);
  if (!built) return;
  // Escape hatch if the server can't be reached for a while.
  const btn = $<HTMLButtonElement>('#home');
  window.setTimeout(() => { if (btn.isConnected) btn.hidden = false; }, 6000);
  btn.addEventListener('click', () => {
    forgetGame();
    render();
  });
}
