// Parts shared by both game screens: header, progress, timer, pause banner, opponent status,
// and the "live" correction banner.
import type { FeedbackMessage, PlayerView, RoomView } from '../../shared/protocol.ts';
import { S } from '../state.ts';
import { t } from '../i18n.ts';
import { esc, $, $maybe } from '../dom.ts';
import { icon } from '../icons.ts';
import { vibrate, play, soundOn, toggleSound } from '../effects.ts';
import { stopGame } from '../actions.ts';

export const gameHeader = (room: RoomView): string => `
  <header class="game-head">
    <div>
      <p class="eyebrow">${room.game?.replay ? `${esc(t('replayBadge'))} · ` : ''}${esc(t('gameCode', { code: room.code }))} · <span id="remaining"></span></p>
      <h1 class="game-head__count" id="progressText"></h1>
    </div>
    <div class="row">
      <button class="icon-btn" id="sound" type="button"></button>
      <button class="btn btn--ghost btn--danger btn--small" id="stop">${icon('stop')}${esc(t('stop'))}</button>
    </div>
  </header>
  <div class="progress" aria-hidden="true"><div id="bar"></div></div>
  <div class="timer" id="timer" role="timer" hidden>
    <div class="timer__track"><div id="timerFill"></div></div>
    <span id="timerText"></span>
  </div>`;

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
  $('#timerText').textContent = `${seconds} s`;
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

function opponentChip(p: PlayerView, done: boolean): string {
  const label = !p.connected ? t('offline') : done ? t('answered') : t('thinking');
  const kind = p.kind === 'bot' ? icon('bot') : p.kind === 'ai' ? icon('sparkle') : icon('user');
  return `<span class="chip ${done ? 'chip--done' : ''} ${p.connected ? '' : 'chip--off'}">${kind}${esc(p.name)} <small>${esc(label)}</small></span>`;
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
  const others = room.players.filter((p) => p.id !== me);
  const pending = others.filter((p) => !g.submitted[p.id]);
  $('#waiting').textContent = mine && pending.length ? t('waitingFor', { name: pending.map((p) => p.name).join(', ') }) : '';
  $('#status').innerHTML = others.map((p) => opponentChip(p, !!g.submitted[p.id])).join('');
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
