// Home: language, name, create or join a game, how to play, recent games.
import { S, app } from '../state.ts';
import { t, setLanguage } from '../i18n.ts';
import { esc, $, $maybe, mount } from '../dom.ts';
import { icon } from '../icons.ts';
import { prefs, savePrefs } from '../storage.ts';
import { send } from '../net.ts';
import { render } from '../render.ts';
import { loadHistory, clearHistory, outcome } from '../features/history.ts';

const WALL_SIZE = 15;
let wall: string[] = [];

// A few flags of the library, picked once per visit: the home page shows what the game is made of.
function flagWall(): string {
  const files = Object.values(S.bundle.flagOf);
  if (wall.length !== WALL_SIZE && files.length >= WALL_SIZE) {
    const pool = [...files];
    wall = Array.from({ length: WALL_SIZE }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0] ?? '');
  }
  return wall.map((file, i) => `<span class="wall-flag" style="--i:${i}"><img src="/flags/${esc(file)}" alt="" loading="lazy" draggable="false"></span>`).join('');
}

function rulesHtml(): string {
  const items = ['rules1', 'rules2', 'rules3', 'rules4', 'rules5'].map((k) => `<li>${esc(t(k))}</li>`).join('');
  return `<details class="panel rules"><summary>${esc(t('howToPlay'))}</summary><ol>${items}</ol></details>`;
}

function historyHtml(): string {
  const history = loadHistory();
  if (!history.length) return '';
  const fmt = new Intl.DateTimeFormat(S.bundle.code, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const rows = history.slice(0, 6).map((h) => {
    const result = outcome(h);
    const vs = h.others.map((o) => `${esc(o.name)} <b>${o.score}</b>`).join(', ');
    return `<li class="hist hist--${result}">
      <span class="hist__mode">${icon(h.mode === 'map' ? 'map' : 'flag')}</span>
      <span class="hist__main"><span><b>${h.me.score}</b> · ${vs}</span><small>${esc(fmt.format(h.at))} · ${esc(t('answersCount', { n: h.answered }))}</small></span>
      <span class="hist__badge">${esc(t(result === 'win' ? 'won' : result === 'loss' ? 'lost' : 'tieShort'))}</span>
    </li>`;
  }).join('');
  return `<section class="panel">
    <div class="panel__head">
      <h2 class="panel__title">${esc(t('history'))}</h2>
      <span class="row">
        <button type="button" class="btn btn--ghost btn--small" id="openStats">${icon('chart')}${esc(t('stats'))}</button>
        <button type="button" class="btn btn--ghost btn--small" id="clearHistory">${esc(t('clearHistory'))}</button>
      </span>
    </div>
    <ul class="history">${rows}</ul>
  </section>`;
}

export function renderHome(): void {
  const invited = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().slice(0, 4);
  const create = `<button class="btn btn--primary btn--block" id="create">${esc(t('createGame'))}${icon('arrow')}</button>`;
  const built = mount(`home:${S.bundle.code}:${invited}`, `
    <section class="home-hero">
      <div class="home-hero__text">
        <p class="eyebrow">${esc(t('homeEyebrow', { n: S.bundle.counts.all ?? 0, langs: S.languages.length }))}</p>
        <h1 class="display">${esc(t('appTitle'))}</h1>
        <p class="lede">${esc(t('tagline'))}</p>
        <div class="langs" role="group" aria-label="${esc(t('yourLanguage'))}">
          ${S.languages.map((l) => `<button type="button" class="pill" data-lang="${esc(l.code)}" aria-pressed="${l.code === S.bundle.code}">
            <span aria-hidden="true">${esc(l.flag)}</span>${esc(l.name)}</button>`).join('')}
        </div>
      </div>
      <div class="flag-wall" role="img" aria-label="${esc(t('flagsToday', { n: S.bundle.counts.all ?? 0 }))}">${flagWall()}</div>
    </section>

    <section class="home-grid">
      <article class="panel panel--raised play">
        <h2 class="panel__title panel__title--big">${esc(t('playTitle'))}</h2>
        <p class="muted">${esc(t('playHint'))}</p>
        <div class="field">
          <label for="name">${esc(t('yourName'))}</label>
          <input id="name" type="text" maxlength="20" autocomplete="nickname" placeholder="${esc(t('namePlaceholder'))}" value="${esc(prefs().name ?? '')}">
        </div>
        ${invited ? '' : `${create}<div class="divider"><span>${esc(t('or'))}</span></div>`}
        <div class="field">
          <label for="code">${esc(t('roomCode'))}</label>
          <div class="row">
            <input id="code" class="code-input" type="text" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD" value="${esc(invited)}" aria-describedby="resumeHint">
            <button class="btn ${invited ? 'btn--primary' : 'btn--secondary'}" id="join">${esc(t('joinGame'))}</button>
          </div>
          <p class="hint" id="resumeHint">${esc(t('resumeHint'))}</p>
        </div>
        ${invited ? `<div class="divider"><span>${esc(t('or'))}</span></div>${create.replace('btn--primary', 'btn--secondary')}` : ''}
        <ul class="opponent-strip" aria-label="${esc(t('opponent'))}">
          <li>${icon('user')}<span>${esc(t('opponentFriend'))}</span></li>
          <li>${icon('bot')}<span>${esc(t('opponentBot'))}</span></li>
          <li>${icon('sparkle')}<span>${esc(t('opponentAi'))}</span></li>
        </ul>
      </article>
      <div class="home-side">
        ${rulesHtml()}
        ${historyHtml()}
        <a class="panel about-teaser" href="#about" id="openAbout">
          <span>${icon('code')}${esc(t('aboutLink'))}</span>${icon('arrow')}
        </a>
      </div>
    </section>`, 'home');
  if (!built) return;

  $maybe('#clearHistory')?.addEventListener('click', () => {
    if (!confirm(t('confirmClearHistory'))) return;
    clearHistory();
    S.view = null; // rebuild the home screen without the list
    render();
  });
  $maybe('#openStats')?.addEventListener('click', () => { S.showStats = true; render(); });
  $('#openAbout').addEventListener('click', (e) => {
    e.preventDefault();
    S.showAbout = true;
    history.pushState(null, '', '#about');
    render();
  });

  const nameInput = $<HTMLInputElement>('#name');
  const codeInput = $<HTMLInputElement>('#code');
  const name = (): string => {
    savePrefs({ name: nameInput.value.trim() });
    return nameInput.value.trim();
  };

  app.querySelectorAll<HTMLButtonElement>('.pill[data-lang]').forEach((b) => b.addEventListener('click', async () => {
    savePrefs({ name: nameInput.value.trim() });
    await setLanguage(b.dataset.lang ?? 'en');
    render();
  }));
  $('#create').addEventListener('click', () => send({ t: 'create', name: name(), lang: S.bundle.code }));
  const join = (): void => {
    const code = codeInput.value.trim().toUpperCase();
    if (code.length !== 4) {
      codeInput.focus();
      return;
    }
    send({ t: 'join', code, name: name(), lang: S.bundle.code });
  };
  $('#join').addEventListener('click', join);
  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z]/g, ''); });
}
