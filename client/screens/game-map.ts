// Map game: a country's name is shown, the player finds it on a blank world map.
import type { RoomView } from '../../shared/protocol.ts';
import { S } from '../state.ts';
import { t } from '../i18n.ts';
import { esc, $, $maybe, mount } from '../dom.ts';
import { render } from '../render.ts';
import { submitAnswer } from '../actions.ts';
import { WorldMap } from '../map/world-map.ts';
import { gameHeader, roundMessages, bindHeader, updateRoundChrome, hideFeedbackSoon } from './game-shared.ts';

const REVEAL_MS = 1600; // how long the last answer's colours stay when the round changes

// Sends the selected country (Enter or button). Exported for the keyboard shortcuts.
export function confirmPick(): void {
  if (!S.pick || !S.map) return;
  const pick = S.pick;
  // Hide the choice right away: the other player may be looking at this screen.
  S.pick = null;
  S.map.clearSelection();
  submitAnswer({ pick });
}

export function renderMapGame(room: RoomView): void {
  const g = room.game;
  if (!g) return;
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const built = mount(`map:${room.code}:${g.total}:${S.bundle.code}`, `
    ${gameHeader(room)}
    <p class="target"><span class="muted">${esc(t('whereIs'))}</span><strong id="targetName"></strong></p>
    <div class="map-stage">
      <div class="map-host" id="mapHost"></div>
      <div class="round-msg round-msg--over">${roundMessages()}</div>
      <p class="map-help">${esc(t(touch ? 'mapHelpTouch' : 'mapHelpMouse'))}</p>
    </div>
    <p class="waiting" id="waiting" role="status"></p>
    <div class="game-actions game-actions--dock">
      <button type="button" class="btn btn--secondary" id="pass" title="${esc(t('passShortcut'))}">${esc(t('pass'))}</button>
      <button type="button" class="btn btn--primary" id="submit"></button>
    </div>`, 'map');
  if (built) createMap(room);

  const map = S.map;
  if (!map) return;
  const host = $('#mapHost');
  if (host.dataset.round !== String(g.index)) {
    startRound(map, host, String(g.index));
    if (!built) hideFeedbackSoon();
  }
  $('#targetName').textContent = (g.target && S.bundle.countryNames[g.target]) || '?';
  updateControls(room, map);
}

function createMap(room: RoomView): void {
  S.answeredRound = -1;
  S.pick = null;
  bindHeader();
  const { continent } = room.settings;
  const map = new WorldMap($('#mapHost'), {
    names: S.bundle.countryNames,
    hints: room.settings.mapHints,
    // A game limited to a region starts zoomed on it.
    ...(continent === 'all' ? {} : { region: Object.keys(S.bundle.continentOf).filter((code) => S.bundle.continentOf[code] === continent) }),
    labels: { zoomIn: t('zoomIn'), zoomOut: t('zoomOut'), reset: t('resetView') },
    onSelect: (code) => {
      if (S.map === map) {
        S.pick = code;
        render();
      }
    },
  });
  S.map = map;
  // The screen may have changed while world.json was loading: only touch our own map.
  map.ready.then(() => { if (S.map === map) render(); }).catch(() => {
    const host = $maybe('#mapHost');
    if (host && S.map === map) host.innerHTML = `<p class="muted center">${esc(t('mapError'))}</p>`;
  });
  $('#submit').addEventListener('click', confirmPick);
  $('#pass').addEventListener('click', () => submitAnswer({ passed: true }));
}

// A new round: clear the map once it is loaded, after the last answer's colours had their moment.
function startRound(map: WorldMap, host: HTMLElement, round: string): void {
  host.dataset.round = round;
  S.pick = null;
  const wait = map.revealedAt ? Math.max(0, REVEAL_MS - (Date.now() - map.revealedAt)) : 0;
  S.mapResetPending = true; // no clicks until the new round is on screen
  map.ready.then(() => window.setTimeout(() => {
    if (S.map !== map || host.dataset.round !== round) return;
    map.reset();
    S.pick = null;
    S.mapResetPending = false;
    render();
  }, wait)).catch(() => { /* the error message is already shown */ });
}

function submitLabel(room: RoomView, mine: boolean): string {
  if (mine) return t('answerSent');
  if (!S.pick) return t('pickFirst');
  return room.settings.mapHints ? t('confirmPickNamed', { name: S.bundle.countryNames[S.pick] ?? '' }) : t('confirmPick');
}

function updateControls(room: RoomView, map: WorldMap): void {
  const { mine, timeUp } = updateRoundChrome(room);
  map.setLocked(mine || timeUp || S.mapResetPending);
  const submit = $<HTMLButtonElement>('#submit');
  submit.disabled = mine || timeUp || !S.pick;
  submit.textContent = submitLabel(room, mine);
  $<HTMLButtonElement>('#pass').disabled = mine || timeUp;
}
