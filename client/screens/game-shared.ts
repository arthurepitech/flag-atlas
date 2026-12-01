// Parts shared by both game screens: header, progress, timer, pause banner, opponent status,
// and the "live" correction banner.
import type { FeedbackMessage, PlayerView, RoomView } from '../../shared/protocol.ts';
import { S } from '../state.ts';
import { t } from '../i18n.ts';
import { esc, $, $maybe } from '../dom.ts';
import { icon } from '../icons.ts';
import { vibrate, play, soundOn, toggleSound } from '../effects.ts';
import { stopGame } from '../actions.ts';
import { seatNote } from '../ai/driver.ts';
import { avatar } from './avatar.ts';

export const gameHeader = (room: RoomView): string => `
  <header class="game-head">
    <div class="game-head__title">
      <p class="eyebrow">${room.game?.replay ? `${esc(t('replayBadge'))} · ` : ''}${esc(t('gameCode', { code: room.code }))}<span class="eyebrow__extra"> · <span id="remaining"></span></span></p>
      <h1 class="game-head__count" id="progressText"></h1>
    </div>
    <div class="game-head__tools">
      <button class="icon-btn" id="sound" type="button"></button>
      <button class="btn btn--secondary btn--danger game-stop" id="stop" type="button">${icon('stop')}${esc(t('stop'))}</button>
    </div>
  </header>
  <div class="progress" aria-hidden="true"><div id="bar"></div></div>
  <div class="game-status">
    <ul class="status" id="status" aria-label="${esc(t('players'))}"></ul>
    <div class="timer" id="timer" role="timer" hidden>
      ${icon('clock')}
      <div class="timer__track"><div id="timerFill"></div></div>
      <span id="timerText"></span>
    </div>
  </div>`;

// Where the pause and the "live" correction appear: a reserved line (flags) or over the map,
// so nothing moves when they come and go.
export const roundMessages = (): string => `
  <div class="pause" id="pause" role="status" hidden></div>
  <div class="feedback" id="feedback" role="status" aria-live="assertive" hidden></div>`;

function paintSoundButton(): void {
  const btn = $maybe('#sound');
  if (!btn) return;
  const on = soundOn();
  btn.innerHTML = icon(on ? 'soundOn' : 'soundOff');
  btn.setAttribute('aria-label', t(on ? 'soundOff' : 'soundOn'));
  btn.setAttribute('aria-pressed', String(on));
  btn.title = t(on ? 'soundOff' : 'soundOn');
}

// Called once when a game screen is built.
export function bindHeader(): void {
  $('#stop').addEventListener('click', stopGame);
  $('#sound').addEventListener('click', () => {
    toggleSound();
    paintSoundButton();
  });
  paintSoundButton();
}

// ---- timer: the server sends the time left; the browser counts down from it ---------------

let lastTickSecond: number | null = null;

function tickTimer(): void {
  const fill = $maybe('#timerFill');
  const timer = S.timer;
  const game = S.room?.game;
  if (!timer || !fill || !game || S.room?.phase !== 'playing' || !S.session) return;
  if ('frozen' in timer) {
    fill.style.width = `${(timer.frozen / timer.limit) * 100}%`;
    $('#timerText').textContent = '⏸';
    return;
  }
  const left = Math.max(0, timer.end - performance.now());
  const seconds = Math.ceil(left / 1000);
  fill.style.width = `${timer.limit ? (left / timer.limit) * 100 : 0}%`;
  $('#timer').classList.toggle('is-low', left <= 5000);
  $('#timerText').textContent = t('secondsShort', { n: seconds });
  const answered = game.submitted[S.session.playerId];
  if (!answered && seconds <= 3 && seconds > 0 && seconds !== lastTickSecond) play('tick');
  lastTickSecond = seconds;
  if (left === 0 && !answered) {
    const input = $maybe<HTMLInputElement>('#answer');
    if (input) input.readOnly = true;
    S.map?.setLocked(true);
    $<HTMLButtonElement>('#submit').disabled = true;
    $<HTMLButtonElement>('#pass').disabled = true;
    $('#waiting').textContent = t('timeUp');
  }
}
window.setInterval(tickTimer, 200);

// Every seat, answered or not (never the answer). The host also sees why its AI model passed.
function playerChip(p: PlayerView, done: boolean, me: string): string {
  const note = p.kind === 'ai' && p.ownerId === me ? seatNote(p.id) : undefined;
  const state = !p.connected ? t('offline') : note ?? (done ? t('answered') : t('thinking'));
  const name = p.id === me ? `${p.name} (${t('you')})` : p.name;
  const classes = ['chip', done && 'chip--done', !p.connected && 'chip--off', note && 'chip--note', p.id === me && 'chip--me'].filter(Boolean).join(' ');
  return `<li class="${classes}" title="${esc(`${name}: ${state}`)}">
    ${avatar(p, 'chip__avatar')}<span class="chip__name">${esc(p.name)}</span>
    ${note ? icon('alert', 'icon chip__state chip__state--note') : done ? icon('check', 'icon chip__state') : '<span class="chip__wait" aria-hidden="true"></span>'}
    <span class="sr-only">${esc(state)}</span>
  </li>`;
}

// Progress, timer, pause banner, "waiting for", opponent chips.
export function updateRoundChrome(room: RoomView): { mine: boolean; timeUp: boolean } {
  const g = room.game;
  const me = S.session?.playerId ?? '';
  if (!g) return { mine: true, timeUp: true };
  $('#progressText').textContent = t(room.settings.mode === 'map' ? 'progressMap' : 'progress', { i: g.index + 1, total: g.total });
  $('#remaining').textContent = t('remaining', { n: g.total - g.index });
  $('#bar').style.width = `${(g.index / g.total) * 100}%`;

  const limit = g.timeLimit * 1000;
  S.timer = g.paused
    ? (limit ? { frozen: g.pausedRemainingMs ?? limit, limit } : null)
    : g.remainingMs == null ? null : { end: performance.now() + g.remainingMs, limit };
  $('#timer').hidden = !S.timer;
  tickTimer();

  const away = room.players.filter((p) => !p.connected && p.id !== me);
  const pauseEl = $('#pause');
  pauseEl.hidden = !g.paused;
  pauseEl.textContent = g.paused ? t('paused', { names: away.map((p) => p.name).join(', ') || '...' }) : '';

  const mine = !!g.submitted[me];
  const pending = room.players.filter((p) => p.id !== me && !g.submitted[p.id]);
  const waiting = pending.length > 2 ? t('waitingForMany', { n: pending.length }) : t('waitingFor', { name: pending.map((p) => p.name).join(', ') });
  $('#waiting').textContent = mine && pending.length ? waiting : '';
  $('#status').innerHTML = room.players.map((p) => playerChip(p, !!g.submitted[p.id], me)).join('');
  const timer = S.timer;
  return { mine, timeUp: !!timer && 'end' in timer && timer.end <= performance.now() };
}

// ---- "live" correction: only my own result, right after my answer -----------------------------

let feedbackTimer: number | undefined;

export function showFeedback(msg: FeedbackMessage): void {
  const el = $maybe('#feedback');
  if (!el) return;
  const key = msg.correct ? (msg.kind === 'typo' ? 'fbTypo' : 'fbCorrect')
    : msg.timeout ? 'fbTimeout'
      : msg.passed ? 'fbPassed'
        : msg.pick ? 'fbMapOther'
          : msg.kind === 'spelling' ? 'fbSpelling'
            : msg.kind === 'other' ? 'fbOther'
              : 'fbWrong';
  el.textContent = t(key, { name: msg.name, other: msg.other, km: msg.km });
  // Map mode: show where it was and what was clicked until the next country.
  if (S.map && S.room?.game?.index === msg.round) S.map.reveal(msg.code, msg.pick);
  el.className = `feedback ${msg.correct ? 'feedback--ok' : 'feedback--ko'}`;
  el.hidden = false;
  vibrate(msg.correct ? 35 : [70, 50, 70]);
  play(msg.correct ? 'ok' : 'ko');
  window.clearTimeout(feedbackTimer);
}

// Leaves the previous answer's correction on screen a moment after the round changes.
export function hideFeedbackSoon(): void {
  const el = $maybe('#feedback');
  if (!el || el.hidden) return;
  window.clearTimeout(feedbackTimer);
  feedbackTimer = window.setTimeout(() => { el.hidden = true; }, 2500);
}
