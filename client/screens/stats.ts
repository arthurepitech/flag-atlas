// "My stats": accuracy, progress, by mode and continent, most missed countries.
import { S } from '../state.ts';
import { t } from '../i18n.ts';
import { esc, mount } from '../dom.ts';
import { icon } from '../icons.ts';
import { goBack } from '../nav.ts';
import { loadHistory } from '../features/history.ts';
import { computeStats, mostMissed, pct, type Stats } from '../features/stats.ts';

const bar = (label: string, right: number, total: number): string => `<div class="stat-bar">
    <span class="stat-bar__label">${label}</span>
    <span class="stat-bar__track" aria-hidden="true"><span style="width:${pct(right, total)}%"></span></span>
    <span class="stat-bar__value">${pct(right, total)}%<small> ${right}/${total}</small></span>
  </div>`;

function kpis(s: Stats): string {
  const record = ([['won', s.wins, 'is-win'], ['lost', s.losses, 'is-loss'], ['tieShort', s.ties, '']] as const)
    .map(([key, n, cls]) => `<div class="${cls}"><dt>${esc(t(key))}</dt><dd>${n}</dd></div>`).join('');
  return `<section class="kpis">
    <div class="kpi kpi--lead"><span class="kpi__label">${esc(t('statsAccuracy'))}</span><span class="kpi__value">${pct(s.right, s.total)}%</span></div>
    <div class="kpi"><span class="kpi__label">${esc(t('statsGames'))}</span><span class="kpi__value">${s.games}</span></div>
    <div class="kpi kpi--record"><dl class="record">${record}</dl></div>
  </section>`;
}

function panels(s: Stats): string {
  const continents = Object.entries(s.byContinent)
    .sort((a, b) => pct(b[1].right, b[1].total) - pct(a[1].right, a[1].total))
    .map(([k, v]) => bar(esc(S.bundle.continents[k] ?? k), v.right, v.total)).join('');
  const modes = Object.entries(s.byMode)
    .map(([k, v]) => bar(esc(t(k === 'map' ? 'modeShortMap' : 'modeShortFlags')), v.right, v.total)).join('');
  const missed = mostMissed(s.byCountry).map((x) => `<li>
      <img src="/flags/${esc(S.bundle.flagOf[x.code] ?? `${x.code.toLowerCase()}.svg`)}" alt="" loading="lazy">
      <span class="grow">${esc(S.bundle.countryNames[x.code] ?? x.code)}</span>
      <span class="muted">${esc(t('missedTimes', { n: x.missed, total: x.total }))}</span></li>`).join('');
  const trend = s.recent.map((v) => {
    const value = Math.round(v * 100);
    return `<li><span class="trend__bar" style="height:${Math.max(4, value)}%"><span class="trend__value">${value}%</span></span></li>`;
  }).join('');
  return `<div class="stats-grid">
    <div class="stats-col">
      <section class="panel"><h2 class="panel__title" id="trendTitle">${esc(t('statsTrend'))}</h2><ol class="trend" aria-labelledby="trendTitle">${trend}</ol></section>
      <section class="panel"><h2 class="panel__title">${esc(t('mode'))}</h2>${modes}</section>
      ${continents ? `<section class="panel"><h2 class="panel__title">${esc(t('statsByContinent'))}</h2>${continents}</section>` : ''}
    </div>
    <div class="stats-col">
      ${missed ? `<section class="panel"><h2 class="panel__title">${esc(t('statsMostMissed'))}</h2><ul class="missed">${missed}</ul></section>` : ''}
    </div>
  </div>`;
}

export function renderStats(): void {
  const history = loadHistory();
  const s = computeStats(history, S.bundle.continentOf);
  mount(`stats:${S.bundle.code}:${history.length}`, `
    <header class="page-head">
      <p class="eyebrow">${esc(t('statsEyebrow', { n: history.length }))}</p>
      <h1 class="h1">${esc(t('stats'))}</h1>
    </header>
    ${history.length ? `${kpis(s)}${panels(s)}` : `<div class="empty-state">${icon('chart')}<p class="muted">${esc(t('statsEmpty'))}</p></div>`}`,
  'wide', { back: goBack });
}
