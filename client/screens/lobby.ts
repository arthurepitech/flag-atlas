// Lobby: who is in the game, the opponent (a friend, the computer or an AI model), the settings.
import type { BotLevel, Continent, FeedbackMode, Mode, PlayerView, RoomView } from '../../shared/protocol.ts';
import { S, mySession } from '../state.ts';
import { t, langFlag } from '../i18n.ts';
import { esc, $, $maybe, mount, toast } from '../dom.ts';
import { icon } from '../icons.ts';
import { send } from '../net.ts';
import { leave } from '../actions.ts';
import { PROVIDERS, ProviderError, isProvider, listModels, type ProviderId } from '../ai/providers.ts';
import { forgetKey, getKey, isRemembered, setKey } from '../ai/keys.ts';
import { currentModel, useModel } from '../ai/driver.ts';

const SETTINGS = ['#mode', '#mapHints', '#continent', '#count', '#timer', '#feedback'];
const LEVEL_KEY: Record<BotLevel, string> = { novice: 'levelNovice', casual: 'levelCasual', expert: 'levelExpert', atlas: 'levelAtlas' };
const LEVEL_TEXT: Record<BotLevel, string> = { novice: 'botNovice', casual: 'botCasual', expert: 'botExpert', atlas: 'botAtlas' };
const BOT_NAMES: Record<BotLevel, string> = { novice: 'Pip', casual: 'Marco', expert: 'Magellan', atlas: 'Atlas' };

type Tab = 'friend' | 'bot' | 'ai';
let tab: Tab = 'friend';

export function renderLobby(room: RoomView): void {
  const me = mySession().playerId;
  const isHost = room.hostId === me;
  const seatFree = room.players.length < room.maxPlayers;
  const disabled = isHost ? '' : 'disabled';
  const built = mount(`lobby:${room.code}:${isHost}:${seatFree}:${S.bundle.code}`, `
    <header class="screen-head">
      <div>
        <p class="eyebrow">${esc(t('gameCode', { code: room.code }))}</p>
        <h1 class="h1">${esc(t('lobbyTitle'))}</h1>
      </div>
      <button class="btn btn--ghost" id="leave">${esc(t('leave'))}</button>
    </header>
    <div class="lobby-grid">
      <section class="panel">
        <h2 class="panel__title">${esc(t('players'))}</h2>
        <ul class="players" id="players"></ul>
        ${seatFree && isHost ? opponentPicker(room) : ''}
        ${seatFree && !isHost ? inviteBlock(room) : ''}
      </section>
      <section class="panel">
        <h2 class="panel__title">${esc(t('settingsTitle'))}</h2>
        <div class="field">
          <label for="mode">${esc(t('mode'))}</label>
          <select id="mode" ${disabled}></select>
        </div>
        <div class="settings">
          <div class="field" id="mapHintsField">
            <label for="mapHints">${esc(t('mapHints'))}</label>
            <select id="mapHints" ${disabled}><option value="yes">${esc(t('yes'))}</option><option value="no">${esc(t('no'))}</option></select>
          </div>
          <div class="field"><label for="continent">${esc(t('region'))}</label><select id="continent" ${disabled}></select></div>
          <div class="field"><label for="count">${esc(t('count'))}</label><select id="count" ${disabled}></select></div>
          <div class="field"><label for="timer">${esc(t('timer'))}</label><select id="timer" ${disabled}></select></div>
          <div class="field"><label for="feedback">${esc(t('feedback'))}</label><select id="feedback" ${disabled}></select></div>
        </div>
        ${isHost
          ? `<button class="btn btn--primary btn--block" id="start">${esc(t('startGame'))}${icon('arrow')}</button>`
          : '<p class="muted center" id="waitHost" role="status"></p>'}
      </section>
    </div>`, 'wide');
  if (built) bind(room, isHost, seatFree);

  renderPlayers(room, me, isHost);
  renderSettings(room);
  if (isHost) {
    $<HTMLButtonElement>('#start').disabled = room.players.length < room.minPlayers;
  } else {
    const host = room.players.find((p) => p.id === room.hostId);
    $('#waitHost').textContent = t('waitingHost', { name: host?.name ?? '' });
  }
}

// ---- opponent picker (host, while the second seat is free) ----------------------------------

function inviteBlock(room: RoomView): string {
  return `<div class="invite">
    <p class="muted">${esc(t('shareHint'))}</p>
    <div class="room-code" aria-label="${esc(t('roomCode'))}">${esc(room.code)}</div>
    <button class="btn btn--secondary btn--block" id="share">${icon('share')}${esc(t('shareLink'))}</button>
  </div>`;
}

function opponentPicker(room: RoomView): string {
  const tabs: [Tab, string, Parameters<typeof icon>[0]][] = [['friend', 'opponentFriend', 'user'], ['bot', 'opponentBot', 'bot'], ['ai', 'opponentAi', 'sparkle']];
  const levels = room.options.bot.map((level) => `<button type="button" class="level" data-level="${esc(level)}">
      <span class="avatar avatar--bot avatar--${esc(level)}">${esc(BOT_NAMES[level].charAt(0))}</span>
      <span class="level__text"><b>${esc(BOT_NAMES[level])}</b> <span class="tag">${esc(t(LEVEL_KEY[level]))}</span><small>${esc(t(LEVEL_TEXT[level]))}</small></span>
      ${icon('arrow')}
    </button>`).join('');
  const model = currentModel();
  const provider: ProviderId = model?.provider ?? 'anthropic';
  const providers = Object.values(PROVIDERS).map((p) => `<option value="${p.id}" ${p.id === provider ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  return `<div class="picker">
    <h3 class="picker__title">${esc(t('opponent'))}</h3>
    <div class="segmented" role="tablist">
      ${tabs.map(([id, key, ic]) => `<button type="button" role="tab" class="segmented__item" data-tab="${id}" aria-selected="${tab === id}">${icon(ic)}${esc(t(key))}</button>`).join('')}
    </div>
    <div class="picker__panel" data-panel="friend" ${tab === 'friend' ? '' : 'hidden'}>${inviteBlock(room)}</div>
    <div class="picker__panel levels" data-panel="bot" ${tab === 'bot' ? '' : 'hidden'}>${levels}</div>
    <form class="picker__panel ai-form" data-panel="ai" ${tab === 'ai' ? '' : 'hidden'} autocomplete="off">
      <div class="row">
        <div class="field grow"><label for="aiProvider">${esc(t('aiProvider'))}</label><select id="aiProvider">${providers}</select></div>
        <a class="btn btn--ghost btn--small key-link" id="aiKeyLink" target="_blank" rel="noopener noreferrer" href="${esc(PROVIDERS[provider].keyUrl)}">${icon('key')}${esc(t('aiGetKey'))}</a>
      </div>
      <div class="field">
        <label for="aiKey">${esc(t('aiKey'))}</label>
        <input id="aiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${esc(PROVIDERS[provider].keyHint)}" value="${esc(getKey(provider))}">
        <p class="hint privacy">${icon('lock')}<span id="aiKeyHelp">${esc(t('aiKeyHelp', { provider: PROVIDERS[provider].name }))}</span></p>
      </div>
      <label class="check"><input type="checkbox" id="aiRemember" ${isRemembered(provider) ? 'checked' : ''}> ${esc(t('aiRemember'))}</label>
      <div class="field">
        <label for="aiModel">${esc(t('aiModel'))}</label>
        <div class="row">
          <input id="aiModel" class="grow" list="aiModels" spellcheck="false" value="${esc(model?.model ?? PROVIDERS[provider].suggested[0] ?? '')}">
          <button type="button" class="btn btn--secondary" id="aiLoad">${esc(t('aiLoadModels'))}</button>
        </div>
        <datalist id="aiModels">${PROVIDERS[provider].suggested.map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
      </div>
      <button type="submit" class="btn btn--primary btn--block" id="aiAdd">${icon('sparkle')}<span id="aiAddLabel">${esc(t('playAgainst', { name: model?.model ?? PROVIDERS[provider].suggested[0] ?? '' }))}</span></button>
    </form>
  </div>`;
}

function bindPicker(): void {
  const picker = $maybe('.picker');
  if (!picker) return;
  picker.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
    tab = (b.dataset.tab as Tab | undefined) ?? 'friend';
    picker.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    picker.querySelectorAll<HTMLElement>('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== tab; });
  }));
  picker.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((b) => b.addEventListener('click', () => {
    send({ t: 'addBot', level: b.dataset.level as BotLevel });
  }));

  const providerSelect = $<HTMLSelectElement>('#aiProvider');
  const keyInput = $<HTMLInputElement>('#aiKey');
  const modelInput = $<HTMLInputElement>('#aiModel');
  const remember = $<HTMLInputElement>('#aiRemember');
  const provider = (): ProviderId => (isProvider(providerSelect.value) ? providerSelect.value : 'anthropic');
  const label = (): void => { $('#aiAddLabel').textContent = t('playAgainst', { name: modelInput.value.trim() || t('aiModel') }); };
  modelInput.addEventListener('input', label);
  remember.addEventListener('change', () => { if (!remember.checked) forgetKey(provider()); });
  providerSelect.addEventListener('change', () => {
    const p = PROVIDERS[provider()];
    keyInput.value = getKey(p.id);
    keyInput.placeholder = p.keyHint;
    remember.checked = isRemembered(p.id);
    modelInput.value = p.suggested[0] ?? '';
    $<HTMLAnchorElement>('#aiKeyLink').href = p.keyUrl;
    $('#aiKeyHelp').textContent = t('aiKeyHelp', { provider: p.name });
    $('#aiModels').innerHTML = p.suggested.map((m) => `<option value="${esc(m)}">`).join('');
    label();
  });
  $('#aiLoad').addEventListener('click', async () => {
    const key = keyInput.value.trim();
    if (!key) {
      toast(t('aiNeedKey'));
      keyInput.focus();
      return;
    }
    try {
      const models = await listModels(provider(), key);
      if (!models.length) {
        toast(t('aiNoModels'));
        return;
      }
      $('#aiModels').innerHTML = models.map((m) => `<option value="${esc(m)}">`).join('');
      if (!models.includes(modelInput.value)) modelInput.value = models[0] ?? '';
      label();
      modelInput.focus();
    } catch (error) {
      const refused = error instanceof ProviderError && (error.status === 401 || error.status === 403);
      toast(refused ? `${PROVIDERS[provider()].name}: ${t('aiBadKey')}` : t('aiModelsUnavailable'));
    }
  });
  $('.ai-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const key = keyInput.value.trim();
    const model = modelInput.value.trim();
    if (!key) {
      toast(t('aiNeedKey'));
      keyInput.focus();
      return;
    }
    if (!model) {
      modelInput.focus();
      return;
    }
    setKey(provider(), key, remember.checked);
    useModel({ provider: provider(), model });
    // Only the model's name goes to the server; the key stays here.
    send({ t: 'addAi', label: model });
  });
}

// ---- players and settings --------------------------------------------------------------------

function badge(p: PlayerView): string {
  if (p.kind === 'bot' && p.level) return `<span class="tag tag--bot">${esc(t('botBadge', { level: t(LEVEL_KEY[p.level]) }))}</span>`;
  if (p.kind === 'ai') return `<span class="tag tag--ai">${esc(t('aiBadge'))}</span>`;
  return '';
}

function avatar(p: PlayerView): string {
  if (p.kind === 'bot') return `<span class="avatar avatar--bot avatar--${esc(p.level ?? '')}">${esc(p.name.charAt(0))}</span>`;
  if (p.kind === 'ai') return `<span class="avatar avatar--ai">${icon('sparkle')}</span>`;
  return `<span class="avatar">${esc(p.name.charAt(0).toUpperCase())}</span>`;
}

function renderPlayers(room: RoomView, me: string, isHost: boolean): void {
  const rows = room.players.map((p) => `<li class="player ${p.connected ? '' : 'player--off'}">
      ${avatar(p)}
      <span class="player__name">${esc(p.name)} <span class="player__lang" aria-hidden="true">${esc(langFlag(p.lang))}</span></span>
      <span class="player__tags">
        ${badge(p)}
        ${p.id === me ? `<span class="tag">${esc(t('you'))}</span>` : ''}
        ${p.id === room.hostId ? `<span class="tag">${esc(t('host'))}</span>` : ''}
        ${p.connected ? '' : `<span class="tag tag--warn">${esc(t('offline'))}</span>`}
      </span>
      ${isHost && p.kind !== 'human' ? `<button type="button" class="icon-btn" data-remove="${esc(p.id)}" aria-label="${esc(t('remove'))}" title="${esc(t('remove'))}">${icon('close')}</button>` : ''}
    </li>`);
  for (let i = room.players.length; i < room.maxPlayers; i++) {
    rows.push(`<li class="player player--empty"><span class="avatar avatar--empty"></span><span class="muted">${esc(t('waitingForPlayer'))}</span></li>`);
  }
  const list = $('#players');
  list.innerHTML = rows.join('');
  list.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((b) => b.addEventListener('click', () => {
    send({ t: 'removePlayer', id: b.dataset.remove ?? '' });
  }));
}

const options = <T extends string | number>(list: readonly T[], label: (v: T) => string): string =>
  list.map((v) => `<option value="${esc(v)}">${esc(label(v))}</option>`).join('');

function renderSettings(room: RoomView): void {
  const { counts, continents } = S.bundle;
  const s = room.settings;
  const regionKeys = ['all', ...Object.keys(counts).filter((k) => k !== 'all')
    .sort((a, b) => (continents[a] ?? a).localeCompare(continents[b] ?? b))];
  const continent = $<HTMLSelectElement>('#continent');
  continent.innerHTML = options(regionKeys, (k) => `${continents[k] ?? k} (${counts[k] ?? 0})`);
  continent.value = s.continent;

  const available = counts[s.continent] ?? 0;
  const countOptions = room.options.count.filter((n) => n === 'all' || n < available);
  const count = $<HTMLSelectElement>('#count');
  count.innerHTML = options(countOptions, (n) => (n === 'all' ? t('allFlags', { n: available }) : String(n)));
  count.value = String(countOptions.includes(s.count) ? s.count : 'all');

  const timer = $<HTMLSelectElement>('#timer');
  timer.innerHTML = options(room.options.timer, (n) => (n ? t('seconds', { n }) : t('timerOff')));
  timer.value = String(s.timer);

  const feedback = $<HTMLSelectElement>('#feedback');
  feedback.innerHTML = options(room.options.feedback, (k) => t(k === 'live' ? 'feedbackLive' : 'feedbackEnd'));
  feedback.value = s.feedback;

  const mode = $<HTMLSelectElement>('#mode');
  mode.innerHTML = options(room.options.mode, (k) => t(k === 'map' ? 'modeMap' : 'modeFlags'));
  mode.value = s.mode;
  $('#mapHintsField').hidden = s.mode !== 'map';
  $<HTMLSelectElement>('#mapHints').value = s.mapHints ? 'yes' : 'no';
}

function bind(room: RoomView, isHost: boolean, seatFree: boolean): void {
  $('#leave').addEventListener('click', leave);
  $maybe('#share')?.addEventListener('click', async () => {
    const url = `${location.origin}/?room=${room.code}`;
    if (navigator.share) {
      try { await navigator.share({ title: t('appTitle'), text: `${t('appTitle')} · ${room.code}`, url }); } catch { /* cancelled */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast(t('copied'));
    } catch {
      prompt('', url);
    }
  });
  if (!isHost) return;
  if (seatFree) bindPicker();
  const value = (id: string): string => $<HTMLSelectElement>(id).value;
  const pushSettings = (): void => {
    const c = value('#count');
    send({
      t: 'settings',
      continent: value('#continent') as Continent | 'all',
      count: c === 'all' ? 'all' : Number(c),
      timer: Number(value('#timer')),
      feedback: value('#feedback') as FeedbackMode,
      mode: value('#mode') as Mode,
      mapHints: value('#mapHints') === 'yes',
    });
  };
  for (const id of SETTINGS) $(id).addEventListener('change', pushSettings);
  $('#start').addEventListener('click', () => send({ t: 'start' }));
}
