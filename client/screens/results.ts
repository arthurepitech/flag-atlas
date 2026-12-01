// Results: scores, winner, every revealed flag with both answers; replay mistakes, share.
import type { Answer, ResultPlayer, ResultRound, Results, RoomView } from '../../shared/protocol.ts';
import { S, mySession } from '../state.ts';
import { t, langFlag } from '../i18n.ts';
import { esc, $, $maybe, mount, toast } from '../dom.ts';
import { icon } from '../icons.ts';
import { send } from '../net.ts';
import { render } from '../render.ts';
import { leave } from '../actions.ts';
import { celebrate } from '../effects.ts';
import { recordGame, type Score } from '../features/history.ts';
import { drawMiniMaps } from '../features/mini-maps.ts';

function scoresOf(results: Results): Score[] {
  return results.players.map((p) => ({
    id: p.id, name: p.name, lang: p.lang, ...(p.kind ? { kind: p.kind } : {}),
    correct: results.rounds.filter((x) => x.answers[p.id]?.correct).length,
  }));
}

// Why an answer was wrong or accepted: typo (still counts), spelling, another country, distance.
function kindText(a: Answer | undefined, ok: boolean): string {
  if (a?.pick && !ok) return t('kmAway', { km: a.km ?? '?' });
  if (a?.kind === 'typo') return t('kindTypo');
  if (a?.kind === 'spelling') return t('kindSpelling');
  if (a?.kind === 'other' && a.other) {
    return a.other.toLowerCase() === a.text.toLowerCase() ? t('kindOther') : t('kindOtherNamed', { name: a.other });
  }
  return '';
}

function answerLine(results: Results, round: ResultRound, p: ResultPlayer, i: number, myLang: string): string {
  const a = round.answers[p.id];
  const ok = !!a?.correct;
  const text = !a ? t('noAnswer') : a.timeout ? t('timedOut') : a.passed ? t('passed') : a.text;
  const expected = round.names[p.lang];
  const fix = !ok && p.lang !== myLang && expected ? `<span class="fix">${esc(expected)}</span>` : '';
  const why = kindText(a, ok);
  const kind = why ? `<span class="kind kind--${ok ? 'ok' : 'ko'}">${esc(why)}</span>` : '';
  const swatch = results.mode === 'map' ? `<span class="sw p${i}" aria-hidden="true"></span>` : '';
  return `<div class="answer answer--${ok ? 'ok' : 'ko'}">
    <span class="mark" aria-label="${esc(t(ok ? 'right' : 'wrong'))}">${ok ? '✓' : '✗'}</span>
    <span class="who">${swatch}${esc(p.name)}</span>
    <span class="text"><span class="given ${!a || a.passed || a.timeout ? 'given--none' : ''}">${esc(text)}</span>${kind}${fix}</span>
  </div>`;
}

function roundCard(results: Results, round: ResultRound, myLang: string): string {
  const title = round.names[myLang] ?? Object.values(round.names)[0] ?? round.code;
  const lines = results.players.map((p, i) => answerLine(results, round, p, i, myLang)).join('');
  if (results.mode === 'map') {
    // Mini-map: the right country and where each player clicked (drawn once the map loads).
    const picks = results.players.map((p, i) => ({ code: round.answers[p.id]?.pick, i })).filter((p) => p.code);
    return `<article class="round round--map">
      <div class="mini" data-code="${esc(round.code)}" data-picks="${esc(JSON.stringify(picks))}" aria-hidden="true"></div>
      <div><h3><img class="mini-flag" src="${esc(round.flag)}" alt="" loading="lazy"> ${esc(title)}</h3>${lines}</div>
    </article>`;
  }
  return `<article class="round">
    <img src="${esc(round.flag)}" alt="${esc(t('flagOf', { name: title }))}" loading="lazy">
    <div><h3>${esc(title)}</h3>${lines}</div>
  </article>`;
}

// "Flag Atlas · Flags" + one green or red square per answer and player, like Wordle.
function shareText(results: Results, scores: Score[]): string {
  const mode = results.mode === 'map' ? t('modeShortMap') : t('modeShortFlags');
  const line = scores.map((s) => `${langFlag(s.lang)} ${s.name} ${s.correct}/${results.rounds.length}`).join(' · ');
  const grids = results.players.map((p) => {
    const cells = results.rounds.map((r) => (r.answers[p.id]?.correct ? '🟩' : '🟥')).join('');
    return `${p.name}: ${[...cells].length > 60 ? `${[...cells].slice(0, 30).join('')}...` : cells}`;
  }).join('\n');
  return `${t('appTitle')} · ${mode}\n${line}\n${grids}\n${location.origin}`;
}

async function share(text: string): Promise<void> {
  if (navigator.share) {
    try { await navigator.share({ title: t('appTitle'), text }); } catch { /* cancelled */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast(t('copiedScore'));
  } catch {
    prompt('', text);
  }
}

export function renderResults(room: RoomView): void {
  const r = room.results;
  if (!r) return;
  const myId = mySession().playerId;
  const myLang = room.players.find((p) => p.id === myId)?.lang ?? S.bundle.code;
  const answeredCount = r.rounds.length;
  const scores = scoresOf(r);
  const best = Math.max(0, ...scores.map((s) => s.correct));
  const leaders = scores.filter((s) => s.correct === best);
  const headline = answeredCount && r.players.length > 1
    ? (leaders.length > 1 ? t('tie') : t('winner', { name: leaders[0]?.name ?? '' }))
    : '';
  const missed = r.rounds.filter((x) => r.players.some((p) => !x.answers[p.id]?.correct));
  const visible = S.mistakesOnly ? missed : r.rounds;
  const iWon = r.players.length > 1 && leaders.length === 1 && leaders[0]?.id === myId && answeredCount > 0;
  recordGame(r, scores, myId);

  const legend = r.mode === 'map' && answeredCount
    ? `<p class="legend"><span class="sw right"></span>${esc(t('legendRight'))}
        ${r.players.map((p, i) => `<span class="sw p${i}"></span>${esc(p.name)}`).join(' ')}</p>`
    : '';
  const subtitle = r.finished ? t('finished') : t('stoppedBy', { name: r.stoppedBy ?? '' });

  const built = mount(`results:${r.id || room.code}:${answeredCount}:${S.mistakesOnly}:${S.bundle.code}`, `
    <header class="results-hero">
      <span class="results-hero__icon ${iWon ? 'is-win' : ''}">${icon(iWon ? 'trophy' : 'flag')}</span>
      ${r.replay ? `<span class="tag">${esc(t('replayBadge'))}</span>` : ''}
      <h1 class="display display--small">${esc(headline || t('results'))}</h1>
      <p class="muted">${esc(subtitle)} · ${esc(t('answersCount', { n: answeredCount }))}</p>
    </header>
    <section class="panel panel--raised">
      <div class="scoreboard">
        ${scores.map((s) => `<div class="score ${s.correct === best && answeredCount ? 'score--lead' : ''}">
          <div class="score__who">${s.kind === 'bot' ? icon('bot') : s.kind === 'ai' ? icon('sparkle') : icon('user')}${esc(s.name)}${s.id === myId ? ` <small>(${esc(t('you'))})</small>` : ''}</div>
          <div class="score__value">${s.correct}<small> / ${answeredCount}</small></div>
        </div>`).join('')}
      </div>
      <div class="actions">
        ${missed.length ? `<button class="btn btn--primary" id="replay">${icon('replay')}${esc(t('replayMistakes', { n: missed.length }))}</button>` : ''}
        <button class="btn ${missed.length ? 'btn--secondary' : 'btn--primary'}" id="again">${esc(t('playAgain'))}</button>
        ${answeredCount ? `<button class="btn btn--secondary" id="share">${icon('share')}${esc(t('shareScore'))}</button>` : ''}
        <button class="btn btn--ghost" id="leave">${esc(t('leave'))}</button>
      </div>
    </section>
    ${answeredCount ? `<div class="toolbar">
      <h2 class="panel__title">${esc(t('answersCount', { n: visible.length }))}</h2>
      <button class="btn btn--ghost btn--small" id="filter" aria-pressed="${S.mistakesOnly}">${esc(S.mistakesOnly ? t('showAll') : t('onlyMistakes'))}</button>
    </div>
    ${legend}
    <section class="rounds">${visible.map((x) => roundCard(r, x, myLang)).join('')}</section>`
    : `<p class="muted center">${esc(t('noAnswers'))}</p>`}`, 'wide');

  if (!built) return;
  if (r.mode === 'map') drawMiniMaps(document.getElementById('app') as HTMLElement);
  $('#again').addEventListener('click', () => send({ t: 'lobby' }));
  $('#leave').addEventListener('click', leave);
  $maybe('#replay')?.addEventListener('click', () => {
    S.mistakesOnly = false;
    send({ t: 'replay' });
  });
  $maybe('#share')?.addEventListener('click', () => void share(shareText(r, scores)));
  $maybe('#filter')?.addEventListener('click', () => {
    S.mistakesOnly = !S.mistakesOnly;
    render();
  });
  if (iWon && !S.mistakesOnly) celebrate();
}
