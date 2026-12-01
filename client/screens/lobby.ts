// Lobby: who is in the game (2 to 16 seats: people, bots, AI models), adding opponents, the
// settings (who can join included), and the start.
import type { BotLevel, ClientMessage, Continent, FeedbackMode, Mode, PlayerView, RoomView, Visibility } from '../../shared/protocol.ts';
import { S, mySession } from '../state.ts';
import { t, langFlag, type UiKey } from '../i18n.ts';
import { esc, $, $maybe, mount, toast } from '../dom.ts';
import { icon, type IconName } from '../icons.ts';
import { send } from '../net.ts';
import { leave } from '../actions.ts';
import { PROVIDERS, ProviderError, isProvider, listModels, type ProviderId } from '../ai/providers.ts';
import { forgetKey, getKey, isRemembered, keyStatus, markRefused, onKeysChange, setKey, type KeyStatus } from '../ai/keys.ts';
import { ChoiceGroup } from '../ui/choice.ts';
import { Select } from '../ui/select.ts';
import { Combobox } from '../ui/combobox.ts';
import { bindTabs } from '../ui/tabs.ts';
import { switchHtml } from '../ui/switch.ts';
import { avatar } from './avatar.ts';

const LEVEL_KEY: Record<BotLevel, UiKey> = { novice: 'levelNovice', casual: 'levelCasual', expert: 'levelExpert', atlas: 'levelAtlas' };
const LEVEL_TEXT: Record<BotLevel, UiKey> = { novice: 'botNovice', casual: 'botCasual', expert: 'botExpert', atlas: 'botAtlas' };
const BOT_NAMES: Record<BotLevel, string> = { novice: 'Pip', casual: 'Marco', expert: 'Magellan', atlas: 'Atlas' };
const KEY_STATUS: Record<KeyStatus, UiKey> = { none: 'keyNone', set: 'keySet', refused: 'keyRefused' };

type Tab = 'friend' | 'bot' | 'ai';
let tab: Tab = 'friend';

// The settings' components of the lobby on screen, built with it.
interface SettingControls {
  visibility: ChoiceGroup<Visibility>;
  mode: ChoiceGroup<Mode>;
  continent: Select<string>;
  count: ChoiceGroup<string>;
  timer: ChoiceGroup<string>;
  feedback: ChoiceGroup<FeedbackMode>;
}
let controls: SettingControls | null = null;
let stopKeys: (() => void) | null = null;
let aiProvider: ProviderId = 'anthropic'; // the provider chosen in the AI form

const setting = (id: string, label: UiKey, body: string): string =>
  `<div class="setting" id="${id}Setting"><span class="field__label" id="${id}Label">${esc(t(label))}</span>${body}</div>`;

export function renderLobby(room: RoomView): void {
  const me = mySession().playerId;
  const isHost = room.hostId === me;
  const full = room.players.length >= room.maxPlayers;
  const host = room.players.find((p) => p.id === room.hostId);
  const built = mount(`lobby:${room.code}:${isHost}:${full}:${S.bundle.code}`, `
    <header class="screen-head">
      <div>
        <p class="eyebrow">${esc(t('gameCode', { code: room.code }))}</p>
        <h1 class="h1">${esc(t('lobbyTitle'))}</h1>
      </div>
      <button class="btn btn--secondary" id="leave">${icon('close')}${esc(t('leave'))}</button>
    </header>
    <div class="lobby-grid">
      <section class="panel" aria-labelledby="playersTitle">
        <div class="panel__head">
          <h2 class="panel__title" id="playersTitle">${esc(t('players'))}</h2>
          <span class="tag" id="seatCount"></span>
        </div>
        <ul class="players" id="players"></ul>
        ${!full && isHost ? opponentPicker(room) : ''}
        ${!full && !isHost ? `<div class="picker">${inviteBlock(room)}</div>` : ''}
      </section>
      <section class="panel lobby-settings" aria-labelledby="settingsTitle">
        <div class="panel__head">
          <h2 class="panel__title" id="settingsTitle">${esc(t('settingsTitle'))}</h2>
          ${isHost ? '' : `<span class="tag">${icon('lock')}<span id="settingsBy"></span></span>`}
        </div>
        ${setting('visibility', 'visibilityLabel', '<div id="visibility"></div>')}
        ${setting('mode', 'mode', '<div id="mode"></div>')}
        <div class="setting" id="mapHintsSetting">${switchHtml({ id: 'mapHints', label: t('mapHints'), checked: room.settings.mapHints, disabled: !isHost })}</div>
        ${setting('continent', 'region', '<div id="continentBox"></div>')}
        ${setting('count', 'count', '<div id="count"></div>')}
        ${setting('timer', 'timer', '<div id="timer"></div>')}
        ${setting('feedback', 'feedback', '<div id="feedback"></div>')}
        <div class="lobby-start">
          ${isHost
            ? `<button class="btn btn--primary btn--block" id="start" aria-describedby="startHint">${esc(t('startGame'))}${icon('arrow')}</button>
               <p class="hint center" id="startHint">${esc(t('error.needPlayers'))}</p>`
            : '<p class="muted center" id="waitHost" role="status"></p>'}
        </div>
      </section>
    </div>`, 'wide');
  if (built) bind(room, isHost, full);

  renderPlayers(room, me, isHost);
  renderSettings(room, isHost);
  $('#seatCount').textContent = t('seatsCount', { n: room.players.length, max: room.maxPlayers });
  if (isHost) {
    const ready = room.players.length >= room.minPlayers;
    $<HTMLButtonElement>('#start').disabled = !ready;
    $('#startHint').hidden = ready;
    renderAiHint();
  } else {
    $('#waitHost').textContent = t('waitingHost', { name: host?.name ?? '' });
    $('#settingsBy').textContent = t('settingsByHost', { name: host?.name ?? '' });
  }
}

// ---- adding players (host, while seats are left) --------------------------------------------

function inviteBlock(room: RoomView): string {
  return `<div class="invite">
    <p class="muted">${esc(t(room.settings.visibility === 'public' ? 'shareHintPublic' : 'shareHint'))}</p>
    <div class="room-code" aria-label="${esc(t('roomCode'))}">${esc(room.code)}</div>
    <button class="btn btn--secondary btn--block" id="share">${icon('share')}${esc(t('shareLink'))}</button>
  </div>`;
}

function aiPanel(): string {
  const provider = aiProvider;
  const name = PROVIDERS[provider].suggested[0] ?? '';
  return `<div class="ai-panel">
    <div class="keys">
      <span class="field__label" id="keysLabel">${esc(t('aiKeys'))}</span>
      <ul class="keys__list" id="keyList" aria-labelledby="keysLabel"></ul>
    </div>
    <form class="ai-form" autocomplete="off">
      <div class="field">
        <div class="ai-form__head">
          <span class="field__label" id="aiProviderLabel">${esc(t('aiProvider'))}</span>
          <a class="key-link" id="aiKeyLink" target="_blank" rel="noopener noreferrer" href="${esc(PROVIDERS[provider].keyUrl)}">${icon('key')}${esc(t('aiGetKey'))}</a>
        </div>
        <div id="aiProviderBox"></div>
      </div>
      <div class="field">
        <label for="aiKey">${esc(t('aiKey'))}</label>
        <input id="aiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${esc(PROVIDERS[provider].keyHint)}" value="${esc(getKey(provider))}" aria-describedby="aiKeyHelp">
        <p class="hint privacy">${icon('lock')}<span id="aiKeyHelp">${esc(t('aiKeyHelp', { provider: PROVIDERS[provider].name }))}</span></p>
      </div>
      ${switchHtml({ id: 'aiRemember', label: t('aiRemember'), checked: isRemembered(provider) })}
      <div class="field">
        <label for="aiModel" id="aiModelLabel">${esc(t('aiModel'))}</label>
        <div class="ai-form__model">
          <div><input id="aiModel" spellcheck="false" value="${esc(name)}"></div>
          <button type="button" class="btn btn--secondary" id="aiLoad">${esc(t('aiLoadModels'))}</button>
        </div>
      </div>
      <p class="hint" id="aiAddHint" role="status"></p>
      <button type="submit" class="btn btn--primary btn--block" id="aiAdd">${icon('sparkle')}<span id="aiAddLabel">${esc(t('aiAdd', { name }))}</span></button>
    </form>
  </div>`;
}

function opponentPicker(room: RoomView): string {
  const tabs: [Tab, UiKey, IconName][] = [['friend', 'opponentFriend', 'user'], ['bot', 'opponentBot', 'bot'], ['ai', 'opponentAi', 'sparkle']];
  const levels = room.options.bot.map((level) => `<button type="button" class="level" data-level="${esc(level)}">
      <span class="avatar avatar--bot avatar--${esc(level)}">${esc(BOT_NAMES[level].charAt(0))}</span>
      <span class="level__text"><span class="level__name"><b>${esc(BOT_NAMES[level])}</b><span class="tag">${esc(t(LEVEL_KEY[level]))}</span></span><small>${esc(t(LEVEL_TEXT[level]))}</small></span>
      ${icon('plus')}
    </button>`).join('');
  const panel = (id: Tab, body: string): string =>
    `<div class="picker__panel" role="tabpanel" id="panel-${id}" aria-labelledby="tab-${id}" ${tab === id ? '' : 'hidden'}>${body}</div>`;
  return `<div class="picker">
    <h3 class="picker__title" id="opponentTitle">${esc(t('addPlayers'))}</h3>
    <div class="ui-tabs" role="tablist" aria-labelledby="opponentTitle">
      ${tabs.map(([id, key, ic]) => `<button type="button" role="tab" class="ui-tab" id="tab-${id}" data-tab="${id}" aria-controls="panel-${id}"
        aria-selected="${tab === id}" tabindex="${tab === id ? 0 : -1}">${icon(ic)}<span>${esc(t(key))}</span></button>`).join('')}
    </div>
    ${panel('friend', inviteBlock(room))}
    ${panel('bot', `<p class="hint picker__hint">${esc(t('botsHint'))}</p><div class="levels">${levels}</div>`)}
    ${panel('ai', aiPanel())}
  </div>`;
}

// Each provider's key, as this browser holds it: none, set, or refused by the provider.
function renderKeyList(): void {
  const list = $maybe('#keyList');
  if (!list) return;
  list.innerHTML = Object.values(PROVIDERS).map((p) => {
    const status = keyStatus(p.id);
    return `<li class="keys__item keys__item--${status}"><span>${esc(p.name)}</span><span class="tag tag--key-${status}">${esc(t(KEY_STATUS[status]))}</span></li>`;
  }).join('');
  renderAiHint();
}

// Why "Add" can't be used yet: no key for the provider, or this model already plays.
function renderAiHint(): void {
  const hint = $maybe('#aiAddHint');
  const add = $maybe<HTMLButtonElement>('#aiAdd');
  const model = $maybe<HTMLInputElement>('#aiModel')?.value.trim() ?? '';
  if (!hint || !add) return;
  const provider = aiProvider;
  const taken = !!S.room?.players.some((p) => p.kind === 'ai' && p.provider === provider && p.model === model);
  const key = ($maybe<HTMLInputElement>('#aiKey')?.value.trim() ?? '') || getKey(provider);
  hint.textContent = !key ? t('aiNeedKeyFor', { provider: PROVIDERS[provider].name }) : taken ? t('error.aiTaken') : '';
  add.disabled = !key || !model || taken;
}

function bindAiForm(): void {
  const keyInput = $<HTMLInputElement>('#aiKey');
  const modelInput = $<HTMLInputElement>('#aiModel');
  const remember = $<HTMLInputElement>('#aiRemember');
  const providerBox = $('#aiProviderBox');
  let provider = aiProvider;
  const label = (): void => {
    $('#aiAddLabel').textContent = t('aiAdd', { name: modelInput.value.trim() || t('aiModel') });
    renderAiHint();
  };
  const models = new Combobox(modelInput, { labelledBy: 'aiModelLabel', title: t('aiModel'), onPick: label });
  models.setSuggestions(PROVIDERS[provider].suggested);
  const providers = new Select<ProviderId>(providerBox, {
    id: 'aiProvider', labelledBy: 'aiProviderLabel', title: t('aiProvider'),
    onChange: (id) => {
      if (!isProvider(id)) return;
      provider = id;
      aiProvider = id;
      const p = PROVIDERS[id];
      keyInput.value = getKey(p.id);
      keyInput.placeholder = p.keyHint;
      remember.checked = isRemembered(p.id);
      modelInput.value = p.suggested[0] ?? '';
      models.setSuggestions(p.suggested);
      $<HTMLAnchorElement>('#aiKeyLink').href = p.keyUrl;
      $('#aiKeyHelp').textContent = t('aiKeyHelp', { provider: p.name });
      label();
    },
  });
  providers.update({ options: Object.values(PROVIDERS).map((p) => ({ value: p.id, label: p.name })), value: provider });

  // The key is kept as soon as it is typed in; "remember" decides where.
  const saveKey = (): void => setKey(provider, keyInput.value, remember.checked);
  keyInput.addEventListener('change', saveKey);
  keyInput.addEventListener('input', renderAiHint);
  modelInput.addEventListener('input', label);
  remember.addEventListener('change', () => {
    if (remember.checked) saveKey();
    else forgetKey(provider);
  });
  stopKeys?.();
  stopKeys = onKeysChange(renderKeyList);
  renderKeyList();

  $('#aiLoad').addEventListener('click', async () => {
    const key = keyInput.value.trim();
    if (!key) {
      toast(t('aiNeedKey'));
      keyInput.focus();
      return;
    }
    saveKey();
    try {
      const list = await listModels(provider, key);
      if (!list.length) {
        toast(t('aiNoModels'));
        return;
      }
      models.setSuggestions(list);
      if (!list.includes(modelInput.value)) modelInput.value = list[0] ?? '';
      label();
      modelInput.focus();
    } catch (error) {
      const refused = error instanceof ProviderError && (error.status === 401 || error.status === 403);
      if (refused) markRefused(provider);
      toast(refused ? `${PROVIDERS[provider].name}: ${t('aiBadKey')}` : t('aiModelsUnavailable'));
    }
  });
  $('.ai-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const model = modelInput.value.trim();
    if (!keyInput.value.trim()) {
      toast(t('aiNeedKey'));
      keyInput.focus();
      return;
    }
    if (!model) {
      modelInput.focus();
      return;
    }
    saveKey();
    // Only the provider and the model's name go to the server; the key stays here.
    send({ t: 'addAi', provider, model });
    modelInput.select();
  });
}

function bindPicker(): void {
  const picker = $maybe('.picker');
  const tabs = picker?.querySelector<HTMLElement>('[role="tablist"]');
  if (!picker || !tabs) return;
  bindTabs(tabs, (id) => { tab = (id as Tab) || 'friend'; });
  picker.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((b) => b.addEventListener('click', () => {
    send({ t: 'addBot', level: b.dataset.level as BotLevel });
  }));
  bindAiForm();
}

// ---- players and settings --------------------------------------------------------------------

function badge(p: PlayerView): string {
  if (p.kind === 'bot' && p.level) return `<span class="tag tag--bot">${esc(t('botBadge', { level: t(LEVEL_KEY[p.level]) }))}</span>`;
  if (p.kind === 'ai') return `<span class="tag tag--ai">${esc(isProvider(p.provider) ? PROVIDERS[p.provider].name : t('aiBadge'))}</span>`;
  return `<span class="tag">${esc(t('humanBadge'))}</span>`;
}

function renderPlayers(room: RoomView, me: string, isHost: boolean): void {
  const rows = room.players.map((p) => `<li class="player ${p.connected ? '' : 'player--off'}">
      ${avatar(p)}
      <span class="player__main">
        <span class="player__name">${esc(p.name)}${p.kind === 'human' ? ` <span class="player__lang" aria-hidden="true">${esc(langFlag(p.lang))}</span>` : ''}</span>
        <span class="player__tags">
          ${badge(p)}
          ${p.kind === 'ai' && p.model && p.model !== p.name ? `<span class="tag">${esc(p.model)}</span>` : ''}
          ${p.id === me ? `<span class="tag">${esc(t('you'))}</span>` : ''}
          ${p.id === room.hostId ? `<span class="tag">${esc(t('host'))}</span>` : ''}
          ${p.connected ? '' : `<span class="tag tag--warn">${esc(t('offline'))}</span>`}
        </span>
      </span>
      ${isHost && p.id !== me ? `<button type="button" class="icon-btn" data-remove="${esc(p.id)}" aria-label="${esc(t('removeNamed', { name: p.name }))}" title="${esc(t('remove'))}">${icon('close')}</button>` : ''}
    </li>`);
  if (room.players.length < room.minPlayers) {
    rows.push(`<li class="player player--empty"><span class="avatar avatar--empty"></span><span class="muted">${esc(t('waitingForPlayer'))}</span></li>`);
  }
  const list = $('#players');
  list.innerHTML = rows.join('');
  list.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((b) => b.addEventListener('click', () => {
    send({ t: 'removePlayer', id: b.dataset.remove ?? '' });
  }));
}

function renderSettings(room: RoomView, isHost: boolean): void {
  if (!controls) return;
  const { counts, continents } = S.bundle;
  const s = room.settings;
  const disabled = !isHost;
  controls.visibility.update({
    options: room.options.visibility.map((v) => (v === 'public'
      ? { value: v, label: t('visibilityPublic'), hint: t('visibilityPublicHint'), icon: 'globe' as const }
      : { value: v, label: t('visibilityPrivate'), hint: t('visibilityPrivateHint'), icon: 'lock' as const })),
    value: s.visibility,
    disabled,
  });
  const regionKeys = ['all', ...Object.keys(counts).filter((k) => k !== 'all')
    .sort((a, b) => (continents[a] ?? a).localeCompare(continents[b] ?? b))];
  controls.continent.update({ options: regionKeys.map((k) => ({ value: k, label: `${continents[k] ?? k} (${counts[k] ?? 0})` })), value: s.continent, disabled });

  const available = counts[s.continent] ?? 0;
  const countOptions = room.options.count.filter((n) => n === 'all' || n < available);
  controls.count.update({
    options: countOptions.map((n) => ({ value: String(n), label: n === 'all' ? t('allFlags', { n: available }) : String(n) })),
    value: String(countOptions.includes(s.count) ? s.count : 'all'),
    disabled,
  });
  controls.timer.update({
    options: room.options.timer.map((n) => ({ value: String(n), label: n ? t('secondsShort', { n }) : t('timerOff') })),
    value: String(s.timer),
    disabled,
  });
  controls.feedback.update({
    options: room.options.feedback.map((k) => ({ value: k, label: t(k === 'live' ? 'feedbackLive' : 'feedbackEnd') })),
    value: s.feedback,
    disabled,
  });
  controls.mode.update({
    options: room.options.mode.map((k) => (k === 'map'
      ? { value: k, label: t('modeShortMap'), hint: t('modeMapHint'), icon: 'map' as const }
      : { value: k, label: t('modeShortFlags'), hint: t('modeFlagsHint'), icon: 'flag' as const })),
    value: s.mode,
    disabled,
  });
  $('#mapHintsSetting').hidden = s.mode !== 'map';
  $<HTMLInputElement>('#mapHints').checked = s.mapHints;
}

function bindSettings(): void {
  // Each change sends only what changed; the server answers with the whole room.
  const change = (patch: Omit<Extract<ClientMessage, { t: 'settings' }>, 't'>): void => { send({ t: 'settings', ...patch }); };
  controls = {
    visibility: new ChoiceGroup<Visibility>($('#visibility'), { variant: 'segmented', labelledBy: 'visibilityLabel', onChange: (visibility) => change({ visibility }) }),
    mode: new ChoiceGroup<Mode>($('#mode'), { variant: 'segmented', labelledBy: 'modeLabel', onChange: (mode) => change({ mode }) }),
    continent: new Select<string>($('#continentBox'), {
      id: 'continent', labelledBy: 'continentLabel', title: t('region'),
      onChange: (continent) => change({ continent: continent as Continent | 'all' }),
    }),
    count: new ChoiceGroup<string>($('#count'), {
      variant: 'segmented', labelledBy: 'countLabel',
      onChange: (value) => {
        const count = S.room?.options.count.find((n) => String(n) === value);
        if (count !== undefined) change({ count });
      },
    }),
    timer: new ChoiceGroup<string>($('#timer'), { variant: 'chips', labelledBy: 'timerLabel', onChange: (n) => change({ timer: Number(n) }) }),
    feedback: new ChoiceGroup<FeedbackMode>($('#feedback'), { variant: 'segmented', labelledBy: 'feedbackLabel', onChange: (feedback) => change({ feedback }) }),
  };
  const hints = $<HTMLInputElement>('#mapHints');
  hints.addEventListener('change', () => change({ mapHints: hints.checked }));
}

function bind(room: RoomView, isHost: boolean, full: boolean): void {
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
  bindSettings();
  if (!isHost) return;
  if (!full) bindPicker();
  $('#start').addEventListener('click', () => send({ t: 'start' }));
}
