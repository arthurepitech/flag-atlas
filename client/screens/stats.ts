// "My stats": accuracy, progress, by mode and continent, most missed countries.
import { S } from '../state.ts';
import { t } from '../i18n.ts';
import { esc, $, mount } from '../dom.ts';
import { icon } from '../icons.ts';
import { render } from '../render.ts';
import { loadHistory } from '../features/history.ts';
import { computeStats, mostMissed, pct } from '../features/stats.ts';

const bar = (label: string, right: number, total: number): string => `<div class="stat-bar">
    <span class="stat-bar__label">${label}</span>
    <span class="stat-bar__track" role="img" aria-label="${pct(right, total)}%"><span style="width:${pct(right, total)}%"></span></span>
    <span class="stat-bar__value">${pct(right, total)}%<small> ${right}/${total}</small></span>
  </div>`;

export function renderStats(): void {
  const history = loadHistory();
  const s = computeStats(history, S.bundle.continentOf);
  const continents = Object.entries(s.byContinent)
    .sort((a, b) => pct(b[1].right, b[1].total) - pct(a[1].right, a[1].total))
    .map(([k, v]) => bar(esc(S.bundle.continents[k] ?? k), v.right, v.total)).join('');
  const modes = Object.entries(s.byMode)
    .map(([k, v]) => bar(esc(t(k === 'map' ? 'modeShortMap' : 'modeShortFlags')), v.right, v.total)).join('');
  const missed = mostMissed(s.byCountry).map((x) => `<li>
      <img src="/flags/${esc(S.bundle.flagOf[x.code] ?? `${x.code.toLowerCase()}.svg`)}" alt="" loading="lazy">
      <span class="grow">${esc(S.bundle.countryNames[x.code] ?? x.code)}</span>
      <span class="muted">${esc(t('missedTimes', { n: x.missed, total: x.total }))}</span></li>`).join('');
  const trend = s.recent.map((v) => `<span style="height:${Math.max(4, Math.round(v * 100))}%" title="${Math.round(v * 100)}%"></span>`).join('');

  const built = mount(`stats:${S.bundle.code}:${history.length}`, `
    <header class="screen-head">
      <h1 class="h1">${esc(t('stats'))}</h1>
      <button class="btn btn--ghost" id="back">${icon('back')}${esc(t('back'))}</button>
    </header>
    ${history.length ? `
    <section class="panel panel--raised">
      <div class="scoreboard">
        <div class="score"><div class="score__who">${esc(t('statsGames'))}</div><div class="score__value">${s.games}</div></div>
        <div class="score score--lead"><div class="score__who">${esc(t('statsAccuracy'))}</div><div class="score__value">${pct(s.right, s.total)}%</div></div>
        <div class="score"><div class="score__who">${esc(t('won'))} / ${esc(t('lost'))} / ${esc(t('tieShort'))}</div><div class="score__value">${s.wins}·${s.losses}·${s.ties}</div></div>
      </div>
    </section>
    <section class="panel"><h2 class="panel__title">${esc(t('statsTrend'))}</h2><div class="trend" aria-hidden="true">${trend}</div></section>
    <section class="panel"><h2 class="panel__title">${esc(t('mode'))}</h2>${modes}</section>
    ${continents ? `<section class="panel"><h2 class="panel__title">${esc(t('statsByContinent'))}</h2>${continents}</section>` : ''}
    ${missed ? `<section class="panel"><h2 class="panel__title">${esc(t('statsMostMissed'))}</h2><ul class="missed">${missed}</ul></section>` : ''}
    ` : `<p class="muted center">${esc(t('statsEmpty'))}</p>`}`);
  if (built) $('#back').addEventListener('click', () => { S.showStats = false; render(); });
}
