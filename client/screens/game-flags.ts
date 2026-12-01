// Flags game: a flag is shown, the player types the country's name.
import type { RoomView } from '../../shared/protocol.ts';
import { S } from '../state.ts';
import { t } from '../i18n.ts';
import { esc, $, mount } from '../dom.ts';
import { submitAnswer } from '../actions.ts';
import { gameHeader, bindHeader, updateRoundChrome, hideFeedbackSoon } from './game-shared.ts';

export function renderFlagsGame(room: RoomView): void {
  const g = room.game;
  if (!g) return;
  const built = mount(`game:${room.code}:${g.total}:${S.bundle.code}`, `
    ${gameHeader(room)}
    <div class="flag-stage"><div class="flag-card"><img id="flag" alt="${esc(t('flagAlt'))}" draggable="false"></div></div>
    <div class="pause" id="pause" role="status" hidden></div>
    <div class="feedback" id="feedback" role="status" aria-live="assertive" hidden></div>
    <form class="answer-form" id="form" autocomplete="off">
      <label class="sr-only" for="answer">${esc(t('typeAnswer'))}</label>
      <input id="answer" type="text" enterkeyhint="send" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" maxlength="60" placeholder="${esc(t('typeAnswer'))}">
      <div class="row">
        <button type="button" class="btn btn--secondary" id="pass" title="${esc(t('pass'))} (Esc)">${esc(t('pass'))}</button>
        <button type="submit" class="btn btn--primary grow" id="submit">${esc(t('submit'))}</button>
      </div>
      <p class="waiting" id="waiting" role="status"></p>
    </form>
    <div class="status" id="status"></div>`);

  if (built) {
    S.answeredRound = -1;
    bindHeader();
    $('#form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $<HTMLInputElement>('#answer');
      const text = input.value.trim();
      if (!text) {
        input.focus();
        return;
      }
      // Hide what was typed right away: the other player may be looking at this screen.
      input.value = '';
      input.placeholder = t('answerSent');
      submitAnswer({ text });
    });
    $('#pass').addEventListener('click', () => submitAnswer({ passed: true }));
  }

  const input = $<HTMLInputElement>('#answer');
  const img = $<HTMLImageElement>('#flag');
  if (img.dataset.round !== String(g.index) && g.flag) {
    // New flag: reset the form but keep the input focused so the phone keyboard stays open.
    const hadFocus = document.activeElement === input;
    img.dataset.round = String(g.index);
    img.src = g.flag;
    img.classList.remove('enter');
    void img.offsetWidth; // restart the entrance animation
    img.classList.add('enter');
    input.value = '';
    if (built || hadFocus || window.matchMedia('(pointer: fine)').matches) input.focus();
    if (g.next) new Image().src = g.next;
    if (!built) hideFeedbackSoon();
  }

  const { mine, timeUp } = updateRoundChrome(room);
  input.readOnly = mine || timeUp;
  if (mine) input.value = '';
  input.placeholder = mine ? t('answerSent') : t('typeAnswer');
  $<HTMLButtonElement>('#submit').disabled = mine || timeUp;
  $<HTMLButtonElement>('#pass').disabled = mine || timeUp;
}
