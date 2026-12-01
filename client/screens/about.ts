// "How it's built": the architecture and the decisions behind the game, for curious players
// and for anyone reading the code. Its texts are the "about.*" keys of data/languages/*.json.
import { S } from '../state.ts';
import { t, type UiKey } from '../i18n.ts';
import { esc, mount } from '../dom.ts';
import { icon } from '../icons.ts';
import { goBack } from '../nav.ts';
import { PROVIDERS } from '../ai/providers.ts';

interface GradeRow { typed: UiKey; kind: UiKey; right: boolean; why: UiKey }

// The typed examples are graded for real in test/i18n.test.ts, in every language.
const GRADES: GradeRow[] = [
  { typed: 'about.gradeExactTyped', kind: 'about.kindExact', right: true, why: 'about.gradeExactWhy' },
  { typed: 'about.gradeTypoTyped', kind: 'kindTypo', right: true, why: 'about.gradeTypoWhy' },
  { typed: 'about.gradeSpellingTyped', kind: 'kindSpelling', right: false, why: 'about.gradeSpellingWhy' },
  { typed: 'about.gradeOtherTyped', kind: 'kindOther', right: false, why: 'about.gradeOtherWhy' },
  { typed: 'about.gradeNeighbourTyped', kind: 'kindOther', right: false, why: 'about.gradeNeighbourWhy' },
];

// Odds of knowing a flag by difficulty, as set in src/game/bot.ts.
const LEVELS: { name: string; level: UiKey; odds: [easy: string, medium: string, hard: string] }[] = [
  { name: 'Pip', level: 'levelNovice', odds: ['75%', '35%', '8%'] },
  { name: 'Marco', level: 'levelCasual', odds: ['93%', '62%', '25%'] },
  { name: 'Magellan', level: 'levelExpert', odds: ['99%', '88%', '62%'] },
  { name: 'Atlas', level: 'levelAtlas', odds: ['100%', '98%', '92%'] },
];

const code = (text: string): string => `<code>${esc(text)}</code>`;

// A translated sentence with markup slots: the text is escaped, then each {slot} receives the
// given HTML (code samples, which stay the same in every language).
function rich(key: UiKey, slots: Record<string, string>): string {
  let html = esc(t(key));
  for (const [slot, value] of Object.entries(slots)) html = html.split(`{${slot}}`).join(value);
  return html;
}

const box = (title: UiKey, text: string, accent = false): string =>
  `<div class="arch__box${accent ? ' arch__box--accent' : ''}"><b>${esc(t(title))}</b><span>${text}</span></div>`;

const section = (num: string, title: UiKey): string => `<h2><span class="about-num">${num}</span>${esc(t(title))}</h2>`;

const header = (keys: UiKey[]): string => `<thead><tr>${keys.map((k) => `<th>${esc(t(k))}</th>`).join('')}</tr></thead>`;

function gradesTable(): string {
  const rows = GRADES.map((g) => `<tr><td><code>${esc(t(g.typed))}</code></td><td><span class="tag">${esc(t(g.kind))}</span></td>
    <td class="${g.right ? 'is-ok' : 'is-ko'}"><span aria-hidden="true">${g.right ? '✓' : '✗'}</span><span class="sr-only">${esc(t(g.right ? 'right' : 'wrong'))}</span></td>
    <td>${esc(t(g.why))}</td></tr>`).join('');
  return `<table class="grades">${header(['about.gradesTyped', 'about.gradesKind', 'about.gradesCounts', 'about.gradesWhy'])}<tbody>${rows}</tbody></table>`;
}

function levelsTable(): string {
  const rows = LEVELS.map((l) => `<tr><td><b>${esc(l.name)}</b></td><td>${esc(t(l.level))}</td>${l.odds.map((o) => `<td>${o}</td>`).join('')}</tr>`).join('');
  const columns: UiKey[] = ['about.levelsBot', 'about.levelsLevel', 'about.levelsEasy', 'about.levelsMedium', 'about.levelsHard'];
  return `<table class="grades">${header(columns)}<tbody>${rows}</tbody></table>`;
}

export function renderAbout(): void {
  const countries = S.bundle.counts.all ?? 197;
  const metric = (value: number, label: UiKey): string => `<li><strong>${value}</strong><span>${esc(t(label))}</span></li>`;
  const checks: string[] = [
    esc(t('about.qualityTypes')),
    rich('about.qualityServerTests', { lib: code('node:test') }),
    esc(t('about.qualityBrowserTests')),
    esc(t('about.qualityLimits')),
    rich('about.qualityCi', { branch: code('main') }),
    esc(t('about.qualityRuntime')),
  ];
  mount(`about:${S.bundle.code}`, `
    <article class="about">
      <header class="about-hero">
        <p class="eyebrow">${esc(t('aboutLink'))}</p>
        <h1 class="display">${esc(t('about.titleStart'))}<br><em>${esc(t('about.titleEnd'))}</em></h1>
        <p class="lede">${esc(t('about.lede'))}</p>
        <ul class="about-metrics">
          ${metric(countries, 'about.metricCountries')}
          ${metric(S.languages.length, 'about.metricLanguages')}
          ${metric(LEVELS.length, 'about.metricLevels')}
          ${metric(1, 'about.metricDependencies')}
        </ul>
      </header>

      <section class="about-section">
        ${section('01', 'about.archTitle')}
        <p>${rich('about.archIntro', { file: code('shared/protocol.ts') })}</p>
        <div class="arch">
          <div class="arch__col">
            <span class="arch__label">${esc(t('about.archBrowser'))}</span>
            ${box('about.archScreens', esc(t('about.archScreensText')))}
            ${box('about.archConnection', esc(t('about.archConnectionText')))}
            ${box('about.archAiDriver', esc(t('about.archAiDriverText')), true)}
          </div>
          <div class="arch__link" aria-hidden="true"><span>WebSocket</span></div>
          <div class="arch__col">
            <span class="arch__label">${esc(t('about.archServer'))}</span>
            ${box('about.archRooms', esc(t('about.archRoomsText')), true)}
            ${box('about.archGrading', esc(t('about.archGradingText')))}
            ${box('about.archBot', esc(t('about.archBotText')))}
            ${box('about.archView', esc(t('about.archViewText')))}
          </div>
          <div class="arch__link" aria-hidden="true"><span>${esc(t('about.archFiles'))}</span></div>
          <div class="arch__col">
            <span class="arch__label">${esc(t('about.archData'))}</span>
            ${box('about.archLibrary', esc(t('about.archLibraryText', { n: countries })))}
            ${box('about.archMap', esc(t('about.archMapText')))}
          </div>
        </div>
      </section>

      <section class="about-section about-split">
        <div>
          ${section('02', 'about.fairTitle')}
          <p>${esc(t('about.fairReferee', { mode: t('feedbackLive') }))}</p>
          <p>${rich('about.fairFlags', { url: code('/g/3f9a1c/12'), file: code('sk.svg') })}</p>
        </div>
        <div>
          ${section('03', 'about.phonesTitle')}
          <p>${esc(t('about.phonesText'))}</p>
        </div>
      </section>

      <section class="about-section">
        ${section('04', 'about.gradingTitle')}
        <p>${rich('about.gradingIntro', { sz: '<i>ß</i>', ss: '<i>ss</i>', ue: '<i>ue</i>' })}</p>
        <div class="table-wrap">${gradesTable()}</div>
      </section>

      <section class="about-section about-split">
        <div>
          ${section('05', 'about.botTitle')}
          <p>${esc(t('about.botText'))}</p>
          <div class="table-wrap">${levelsTable()}</div>
        </div>
        <div>
          ${section('06', 'about.aiTitle')}
          <p>${esc(t('about.aiText'))}</p>
          <p class="about-tags">${Object.values(PROVIDERS).map((p) => `<span class="tag">${esc(p.name)}</span>`).join('')}</p>
          <div class="privacy-flow">
            <span>${icon('lock')}${esc(t('about.aiKeyFlow'))}</span>
            <span>${icon('globe')}${esc(t('about.aiServerFlow'))}</span>
          </div>
        </div>
      </section>

      <section class="about-section">
        ${section('07', 'about.qualityTitle')}
        <ul class="checks">${checks.map((c) => `<li>${c}</li>`).join('')}</ul>
      </section>

      <footer class="about-footer">
        <a class="btn btn--primary" href="/">${icon('flag')}${esc(t('about.play'))}</a>
        <a class="btn btn--secondary" href="https://github.com/arthurepitech/flag-atlas">${icon('code')}${esc(t('about.readCode'))}</a>
        <p class="muted">${esc(t('about.credit', { name: 'Arthur Dos Santos' }))}</p>
      </footer>
    </article>`, 'wide', { back: goBack });
}
