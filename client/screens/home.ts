// Home: language, name, create (private or public) or join a game, the public games listed
// live, how to play, recent games.
import type { PublicGame, Visibility } from '../../shared/protocol.ts';
import { S, app } from '../state.ts';
import { t, setLanguage } from '../i18n.ts';
import { esc, $, $maybe, mount } from '../dom.ts';
import { icon, type IconName } from '../icons.ts';
import { prefs, savePrefs } from '../storage.ts';
import { send } from '../net.ts';
import { render } from '../render.ts';
import { openPage } from '../nav.ts';
import { loadHistory, clearHistory, outcome, type SavedGame } from '../features/history.ts';
import { ChoiceGroup } from '../ui/choice.ts';

const WALL_SIZE = 15;
const HISTORY_ROWS = 5;
let wall: string[] = [];
// A language picked with the keyboard: the rebuilt screen gives the focus back to the choice.
let refocusLanguage = false;
let createVisibility: Visibility = 'private';
let joining: string | null = null; // the public game whose nickname form is open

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
  const items = (['rules1', 'rules2', 'rules3', 'rules4', 'rules5'] as const).map((k) => `<li>${esc(t(k))}</li>`).join('');
  return `<section class="panel rules" aria-labelledby="rulesTitle">
    <h2 class="panel__title" id="rulesTitle">${esc(t('howToPlay'))}</h2>
    <ol class="steps">${items}</ol>
  </section>`;
}

function historyRow(h: SavedGame, fmt: Intl.DateTimeFormat): string {
  const result = outcome(h);
  const others = h.others.map((o) => esc(o.name)).join(', ');
  const mode = h.mode === 'map' ? 'modeShortMap' : 'modeShortFlags';
  // Two players: the score; more: where I finished.
  const rank = 1 + h.others.filter((o) => o.score > h.me.score).length;
  const score = h.others.length === 1
    ? `<b>${h.me.score}</b> : ${h.others[0]?.score ?? 0}`
    : `${esc(t('rankOf', { rank, n: h.others.length + 1 }))}`;
  return `<li class="hist hist--${result}">
    <span class="hist__mode" title="${esc(t(mode))}">${icon(h.mode === 'map' ? 'map' : 'flag')}<span class="sr-only">${esc(t(mode))}</span></span>
    <span class="hist__main"><span class="hist__who">${others}</span><small>${esc(fmt.format(h.at))} · ${esc(t('answersCount', { n: h.answered }))}</small></span>
    <span class="hist__end">
      <span class="hist__score">${score}</span>
      <span class="hist__badge">${esc(t(result === 'win' ? 'won' : result === 'loss' ? 'lost' : 'tieShort'))}</span>
    </span>
  </li>`;
}

function historyHtml(): string {
  const history = loadHistory();
  if (!history.length) return '';
  const fmt = new Intl.DateTimeFormat(S.bundle.code, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `<section class="panel history-panel" aria-labelledby="historyTitle">
    <div class="panel__head">
      <h2 class="panel__title" id="historyTitle">${esc(t('history'))}</h2>
      <button type="button" class="btn btn--ghost btn--small" id="clearHistory">${esc(t('clearHistory'))}</button>
    </div>
    <ul class="history">${history.slice(0, HISTORY_ROWS).map((h) => historyRow(h, fmt)).join('')}</ul>
    <button type="button" class="btn btn--secondary btn--block" id="openStats">${icon('chart')}${esc(t('stats'))}${icon('arrow')}</button>
  </section>`;
}

const OPPONENTS: [IconName, 'opponentFriend' | 'opponentBot' | 'opponentAi'][] = [['user', 'opponentFriend'], ['bot', 'opponentBot'], ['sparkle', 'opponentAi']];

function playHtml(invited: string): string {
  const visibility = `<div class="setting play__visibility"><span class="field__label" id="createVisibilityLabel">${esc(t('visibilityLabel'))}</span><div id="createVisibility"></div></div>`;
  const create = (primary: boolean): string =>
    `<button class="btn ${primary ? 'btn--primary' : 'btn--secondary'} btn--block" id="create">${esc(t('createGame'))}${icon('arrow')}</button>`;
  const join = `<div class="field">
      <label for="code">${esc(t('roomCode'))}</label>
      <div class="join-row">
        <input id="code" class="code-input" type="text" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD" value="${esc(invited)}" aria-describedby="resumeHint">
        <button class="btn ${invited ? 'btn--primary' : 'btn--secondary'}" id="join">${esc(t('joinGame'))}</button>
      </div>
      <p class="hint" id="resumeHint">${esc(t('resumeHint'))}</p>
    </div>`;
  const or = `<div class="divider"><span>${esc(t('or'))}</span></div>`;
  return `<article class="panel panel--raised play" aria-labelledby="playTitle">
    <h2 class="panel__title panel__title--big" id="playTitle">${esc(t('playTitle'))}</h2>
    <p class="muted play__hint">${esc(t('playHint'))}</p>
    <ul class="opponents" aria-label="${esc(t('opponent'))}">
      ${OPPONENTS.map(([ic, key]) => `<li><span class="opponents__icon opponents__icon--${ic}">${icon(ic)}</span>${esc(t(key))}</li>`).join('')}
    </ul>
    <div class="field">
      <label for="name">${esc(t('yourName'))}</label>
      <input id="name" type="text" maxlength="20" autocomplete="nickname" placeholder="${esc(t('namePlaceholder'))}" value="${esc(prefs().name ?? '')}">
    </div>
    ${invited ? `${join}${or}<div class="play__create">${visibility}${create(false)}</div>` : `<div class="play__create">${visibility}${create(true)}</div>${or}${join}`}
  </article>`;
}

// ---- public games: listed live while this page is open -----------------------------------------

function gameMeta(game: PublicGame): string {
  const region = S.bundle.continents[game.continent] ?? game.continent;
  const count = game.count === 'all' ? S.bundle.counts[game.continent] ?? 0 : game.count;
  const items = [
    `${icon(game.mode === 'map' ? 'map' : 'flag')}${esc(t(game.mode === 'map' ? 'modeShortMap' : 'modeShortFlags'))}`,
    esc(region),
    esc(t('answersCount', { n: count })),
    `${icon('clock')}${esc(game.timer ? t('secondsShort', { n: game.timer }) : t('timerOff'))}`,
  ];
  return items.map((item) => `<span class="tag">${item}</span>`).join('');
}

function publicRow(game: PublicGame): string {
  const title = t('publicHost', { name: game.host });
  const joinForm = `<form class="public-game__join" data-code="${esc(game.code)}">
      <label class="sr-only" for="joinName-${esc(game.code)}">${esc(t('yourName'))}</label>
      <input id="joinName-${esc(game.code)}" type="text" maxlength="20" autocomplete="nickname" placeholder="${esc(t('yourName'))}" value="${esc(prefs().name ?? '')}">
      <button type="submit" class="btn btn--primary">${esc(t('joinGame'))}</button>
    </form>`;
  return `<li class="public-game" data-code="${esc(game.code)}">
    <div class="public-game__main">
      <b class="public-game__title">${esc(title)}</b>
      <span class="public-game__meta">${gameMeta(game)}</span>
    </div>
    <span class="public-game__seats">${icon('user')}${esc(t('publicPlayers', { n: game.players, max: game.seats }))}</span>
    ${joining === game.code ? joinForm : `<button type="button" class="btn btn--secondary public-game__open" data-join="${esc(game.code)}" aria-label="${esc(t('publicJoin', { name: title }))}">${esc(t('joinGame'))}</button>`}
  </li>`;
}

// Patches the list; an open nickname form keeps what was typed in it.
function renderPublicGames(): void {
  const list = $maybe('#publicList');
  if (!list) return;
  const games = S.publicGames;
  if (joining && !games?.some((g) => g.code === joining)) joining = null;
  const input = joining ? list.querySelector<HTMLInputElement>(`#joinName-${joining}`) : null;
  const typed = input ? { value: input.value, focused: document.activeElement === input } : null;
  list.innerHTML = (games ?? []).map(publicRow).join('');
  $('#publicEmpty').hidden = !games || games.length > 0;
  list.setAttribute('aria-busy', String(!games));
  const again = joining ? list.querySelector<HTMLInputElement>(`#joinName-${joining}`) : null;
  if (again && typed) {
    again.value = typed.value;
    if (typed.focused) again.focus();
  }
}

function bindPublicGames(join: (code: string, name: string) => void): void {
  const list = $('#publicList');
  list.addEventListener('click', (e) => {
    const open = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('[data-join]') : null;
    if (!open) return;
    joining = open.dataset.join ?? null;
    renderPublicGames();
    const input = joining ? list.querySelector<HTMLInputElement>(`#joinName-${joining}`) : null;
    input?.focus();
    input?.select();
  });
  list.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target instanceof HTMLFormElement ? e.target : null;
    const code = form?.dataset.code;
    if (!form || !code) return;
    join(code, form.querySelector<HTMLInputElement>('input')?.value.trim() ?? '');
  });
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !joining) return;
    const code = joining;
    joining = null;
    renderPublicGames();
    list.querySelector<HTMLButtonElement>(`[data-join="${code}"]`)?.focus();
  });
}

export function renderHome(): void {
  const invited = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase().slice(0, 4);
  const built = mount(`home:${S.bundle.code}:${invited}`, `
    <section class="home-hero">
      <div class="home-hero__text">
        <p class="eyebrow">${esc(t('homeEyebrow', { n: S.bundle.counts.all ?? 0, langs: S.languages.length }))}</p>
        <h1 class="display">${esc(t('appTitle'))}</h1>
        <p class="lede">${esc(t('tagline'))}</p>
        <div class="home-langs" id="langs"></div>
      </div>
      <div class="flag-wall" role="img" aria-label="${esc(t('flagsToday', { n: S.bundle.counts.all ?? 0 }))}">${flagWall()}</div>
    </section>
    <div class="home-grid">
      <div class="home-col">
        ${playHtml(invited)}
        ${historyHtml()}
      </div>
      <div class="home-col">
        <section class="panel public" aria-labelledby="publicTitle">
          <div class="panel__head">
            <h2 class="panel__title" id="publicTitle">${esc(t('publicGames'))}</h2>
            <span class="live" aria-hidden="true"></span>
          </div>
          <ul class="public__list" id="publicList" aria-labelledby="publicTitle" aria-live="polite"></ul>
          <p class="muted public__empty" id="publicEmpty" hidden>${esc(t('publicEmpty'))}</p>
        </section>
        ${rulesHtml()}
        <a class="panel about-teaser" href="#about" id="openAbout">
          <span class="about-teaser__icon">${icon('code')}</span>
          <span class="about-teaser__text"><b>${esc(t('aboutLink'))}</b><small>${esc(t('aboutTeaser'))}</small></span>
          ${icon('arrow')}
        </a>
      </div>
    </div>`, 'home');
  renderPublicGames();
  if (!built) return;

  const nameInput = $<HTMLInputElement>('#name');
  const codeInput = $<HTMLInputElement>('#code');
  const name = (): string => {
    savePrefs({ name: nameInput.value.trim() });
    return nameInput.value.trim();
  };

  const languages = new ChoiceGroup<string>($('#langs'), {
    variant: 'chips',
    label: t('yourLanguage'),
    onChange: async (code) => {
      savePrefs({ name: nameInput.value.trim() });
      refocusLanguage = app.contains(document.activeElement);
      await setLanguage(code);
      render();
    },
  });
  languages.update({ options: S.languages.map((l) => ({ value: l.code, label: l.name, lead: l.flag })), value: S.bundle.code });
  if (refocusLanguage) {
    refocusLanguage = false;
    $maybe('#langs [aria-checked="true"]')?.focus();
  }

  $maybe('#clearHistory')?.addEventListener('click', () => {
    if (!confirm(t('confirmClearHistory'))) return;
    clearHistory();
    S.view = null; // rebuild the home screen without the list
    render();
  });
  $maybe('#openStats')?.addEventListener('click', () => openPage('stats'));
  $('#openAbout').addEventListener('click', (e) => {
    e.preventDefault();
    openPage('about');
  });

  new ChoiceGroup<Visibility>($('#createVisibility'), {
    variant: 'segmented', labelledBy: 'createVisibilityLabel', onChange: (v) => { createVisibility = v; },
  }).update({
    options: [
      { value: 'private', label: t('visibilityPrivate'), hint: t('visibilityPrivateHint'), icon: 'lock' },
      { value: 'public', label: t('visibilityPublic'), hint: t('visibilityPublicHint'), icon: 'globe' },
    ],
    value: createVisibility,
  });
  $('#create').addEventListener('click', () => send({ t: 'create', name: name(), lang: S.bundle.code, visibility: createVisibility }));
  const join = (): void => {
    const code = codeInput.value.trim().toUpperCase();
    if (code.length !== 4) {
      codeInput.focus();
      return;
    }
    send({ t: 'join', code, name: name(), lang: S.bundle.code });
  };
  bindPublicGames((code, nickname) => {
    savePrefs({ name: nickname });
    nameInput.value = nickname;
    send({ t: 'join', code, name: nickname, lang: S.bundle.code });
  });
  $('#join').addEventListener('click', join);
  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z]/g, ''); });
}
