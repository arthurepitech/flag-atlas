// "How it's built": the architecture and the decisions behind the game, for curious players
// and for anyone reading the code. In English: it is the project's technical page.
import { S } from '../state.ts';
import { t } from '../i18n.ts';
import { $, mount } from '../dom.ts';
import { icon } from '../icons.ts';
import { render } from '../render.ts';

const GRADES: [string, string, string, string][] = [
  ['slovakia, SLOVAKIA', 'exact', 'right', 'Case, accents, hyphens and articles never count.'],
  ['slovkia', 'typo', 'right', 'One letter off on a name of 5 letters or more, two from 10.'],
  ['slovakya', 'spelling', 'wrong', 'Close, but too many letters off to be a slip.'],
  ['Slovenia', 'other', 'wrong', 'The name of another country: the results say which one.'],
  ['Niger for Nigeria', 'other', 'wrong', 'Close countries are never mixed up, whatever the distance.'],
];

const LEVELS: [string, string, string, string, string][] = [
  ['Pip', 'Novice', '75%', '35%', '8%'],
  ['Marco', 'Casual', '93%', '62%', '25%'],
  ['Magellan', 'Expert', '99%', '88%', '62%'],
  ['Atlas', 'Atlas', '100%', '98%', '92%'],
];

export function renderAbout(): void {
  const countries = S.bundle.counts.all ?? 197;
  const built = mount(`about:${S.bundle.code}`, `
    <article class="about">
      <header class="about-hero">
        <button class="btn btn--ghost btn--small" id="back">${icon('back')}${t('back')}</button>
        <p class="eyebrow">How it's built</p>
        <h1 class="display">A real time game,<br><em>refereed by the server</em></h1>
        <p class="lede">Flag Atlas is a two player quiz: the same flag on both screens, each player in their own
          language, answers graded the way a teacher would. Here is how it works, from the WebSocket to the map.</p>
        <ul class="about-metrics">
          <li><strong>${countries}</strong><span>countries, flags and map shapes</span></li>
          <li><strong>3</strong><span>languages, each player their own</span></li>
          <li><strong>4</strong><span>computer levels, from Pip to Atlas</span></li>
          <li><strong>1</strong><span>runtime dependency (ws), no framework</span></li>
        </ul>
      </header>

      <section class="about-section">
        <h2><span class="about-num">01</span>Architecture</h2>
        <p>Both sides are strict TypeScript and share one file: <code>shared/protocol.ts</code> describes every
          message in both directions, so a change is checked on the server and in the browser at once.</p>
        <div class="arch">
          <div class="arch__col">
            <span class="arch__label">Browser</span>
            <div class="arch__box"><b>Screens and router</b><span>Each screen builds once, then patches itself: the phone keyboard stays open between flags.</span></div>
            <div class="arch__box"><b>Connection</b><span>Heartbeat, reconnection with backoff, queued actions, resume after a reload.</span></div>
            <div class="arch__box arch__box--accent"><b>AI driver</b><span>Asks the player's own model, with their key, straight from the browser.</span></div>
          </div>
          <div class="arch__link" aria-hidden="true"><span>WebSocket</span></div>
          <div class="arch__col">
            <span class="arch__label">Server (Node)</span>
            <div class="arch__box arch__box--accent"><b>Room manager</b><span>Lobby, synchronized rounds, the clock, pause and resume. Every incoming field is checked.</span></div>
            <div class="arch__box"><b>Grading and matching</b><span>Normalization, edit distance, other countries' names.</span></div>
            <div class="arch__box"><b>Bot</b><span>Pure decisions, scheduled per round.</span></div>
            <div class="arch__box"><b>View and persistence</b><span>What each player may see; rooms saved to disk.</span></div>
          </div>
          <div class="arch__link" aria-hidden="true"><span>files</span></div>
          <div class="arch__col">
            <span class="arch__label">Data</span>
            <div class="arch__box"><b>Library</b><span>${countries} countries, SVG flags, one JSON file per language with accepted aliases.</span></div>
            <div class="arch__box"><b>World map</b><span>Natural Earth shapes projected once at build time, served as SVG paths.</span></div>
          </div>
        </div>
      </section>

      <section class="about-section about-split">
        <div>
          <h2><span class="about-num">02</span>Fair by design</h2>
          <p>The server is the referee. Answers stay on it until the results; in "after each answer" mode,
            each player only learns their own result.</p>
          <p>Flags are served through opaque addresses like <code>/g/3f9a1c/12</code>: the file name
            <code>sk.svg</code> would give the answer away. Only the current and the next flag can be loaded.</p>
        </div>
        <div>
          <h2><span class="about-num">03</span>Built for phones</h2>
          <p>A player who drops for more than two seconds pauses the game, with the time left kept. The seat
            can be taken back from another device with the code and the same name. Games are saved to disk
            and survive a restart or a deployment. The game installs on the home screen.</p>
        </div>
      </section>

      <section class="about-section">
        <h2><span class="about-num">04</span>Graded like a teacher would</h2>
        <p>Each answer is normalized (case, accents, articles, <i>ß</i> and <i>ss</i>, umlauts typed as <i>ue</i>),
          then compared with every accepted name using an edit distance whose tolerance grows with the length of the name.</p>
        <div class="table-wrap">
          <table class="grades">
            <thead><tr><th>Typed (answer: Slovakia)</th><th>Kind</th><th>Counts</th><th>Why</th></tr></thead>
            <tbody>${GRADES.map(([typed, kind, ok, why]) => `<tr><td><code>${typed}</code></td><td><span class="tag">${kind}</span></td>
              <td class="${ok === 'right' ? 'is-ok' : 'is-ko'}">${ok === 'right' ? '✓' : '✗'}</td><td>${why}</td></tr>`).join('')}</tbody>
          </table>
        </div>
      </section>

      <section class="about-section about-split">
        <div>
          <h2><span class="about-num">05</span>A computer opponent with a personality</h2>
          <p>Four levels, each with its own odds of knowing a flag, by difficulty. It hesitates longer on
            hard flags, confuses the ones that really look alike (Chad and Romania, Indonesia and Monaco),
            makes the odd typo, and on the map clicks next door.</p>
          <div class="table-wrap">
            <table class="grades">
              <thead><tr><th>Bot</th><th>Level</th><th>Famous flags</th><th>Others</th><th>Tiny states</th></tr></thead>
              <tbody>${LEVELS.map(([name, level, easy, medium, hard]) => `<tr><td><b>${name}</b></td><td>${level}</td><td>${easy}</td><td>${medium}</td><td>${hard}</td></tr>`).join('')}</tbody>
            </table>
          </div>
        </div>
        <div>
          <h2><span class="about-num">06</span>Your own AI model, your own key</h2>
          <p>Pick OpenAI, Anthropic, Gemini or OpenRouter, paste a key, choose a model. The browser sends
            the flag as an image to the provider and the answer goes back to the game like a player's.</p>
          <div class="privacy-flow">
            <span>${icon('lock')}Key: this browser → provider</span>
            <span>${icon('globe')}Our server: the model's name and its answers, never the key</span>
          </div>
        </div>
      </section>

      <section class="about-section">
        <h2><span class="about-num">07</span>Quality</h2>
        <ul class="checks">
          <li>Strict TypeScript on both sides, one shared protocol file.</li>
          <li>Server tests with <code>node:test</code>: rounds, timers and pauses with simulated clocks, grading, bot odds, AI seats and replies, persistence, security headers.</li>
          <li>Browser tests with Playwright: a full game against the bot, on desktop and mobile.</li>
          <li>Flood guards (5 games per minute per connection, 500 at most), strict Content Security Policy.</li>
          <li>Every push: secret scanning, CodeQL, a vulnerability scan of the image and its bill of materials. On <code>main</code>, a signed image that the server deploys only after checking its signature.</li>
          <li>Runs as a non root, read only container with every capability dropped, behind a Cloudflare tunnel.</li>
        </ul>
      </section>

      <footer class="about-footer">
        <a class="btn btn--primary" href="/">${icon('flag')}Play</a>
        <a class="btn btn--secondary" href="https://github.com/arthurepitech/flag-atlas">${icon('code')}Read the code</a>
        <p class="muted">Designed and built by Arthur Dos Santos.</p>
      </footer>
    </article>`, 'wide');
  if (!built) return;
  $('#back').addEventListener('click', () => {
    S.showAbout = false;
    history.pushState(null, '', '/');
    render();
  });
}
