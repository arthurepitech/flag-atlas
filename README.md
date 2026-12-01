# Flag Atlas

A real time flag and map quiz for 2 to 16 players. Everyone sees the same flag at the same
moment, each in their own language, and the server grades the answers the way a teacher would.
Play with friends, against the computer at four levels and against AI models with your own API
keys, all in one game: **[flags.adsdevelopment.site](https://flags.adsdevelopment.site)**.

## What it does

- **Two modes.** *Flags*: a flag appears, type the country. *Map*: a country's name appears, find
  it on a blank world map (zoom, pan, a magnifier on hover or long press, markers for tiny states).
  A region game starts with the region filling the map, the other countries in the background;
  a world game with the land filling the height of a phone's screen.
- **From 2 to 16 seats, of three kinds, mixed as you like.**
  - People, with a four letter game code or an invitation link, or from the list of public games.
  - The computer: Pip, Marco, Magellan and Atlas, from novice to unbeatable, as many as you like
    (three Pips, or the four levels at once). Each level has its own odds by flag difficulty,
    hesitates longer on hard flags, mixes up flags that really look alike, makes the odd typo,
    and on the map clicks next door.
  - AI models, one seat per model, from OpenAI, Anthropic, Google Gemini and OpenRouter. They see
    the flag as an image and answer like players, all at once.
- **Private or public games.** A private game is joined with its code or link; a public one is
  also listed, live, on everyone's home page until it starts or is full.
- **Settings chosen by the host.** Who can join, region, number of flags, a timer per flag (none,
  10 to 60 s), results after each answer or only at the end, country names on hover in map mode.
- **Built for phones.** A player who drops for more than two seconds pauses the game with the time
  left kept. The seat can be taken back from any device with the code and the same name. Games are
  saved to disk and survive a restart or a deployment. The game installs on the home screen.
- **After the game.** A ranking with a podium, round by round results for every player, a replay
  of the missed flags only, the history of recent games and statistics per country, kept in the
  browser.
- **Three languages** (English, French, German), each player their own.

## Your API keys stay in your browser

AI seats are driven by the host's browser, with one key per provider. A key is sent from the
browser straight to its provider and never to this server: the lobby only tells the server the
provider and the model's name, and each model's answers come back like a player's, as text or a
country. A key is kept in memory for the visit, or in `localStorage` only when "remember on this
device" is ticked; unticking it erases the saved copy at once. The lobby shows each provider's
status: no key, key set, or key refused by the provider. Provider requests carry no cookie and no referrer, and the Content Security
Policy only allows connections to this site and to the four providers.

Browser tests check that no key ever appears in a WebSocket frame (with several models from two
providers whose APIs are faked), and that unticking "remember" removes a key from the device.

## Run it

Requirements: Node.js 22.18 or later (it runs the TypeScript sources directly).

```bash
npm ci
npm run build     # browser bundle: client/ → public/assets/app-<hash>.js and .css, public/index.html
npm start         # http://localhost:3000
```

During development, `npm run dev` restarts the server when its code changes and
`npm run build -- --watch` rebuilds the browser bundle. With Docker:

```bash
docker build -t flag-atlas .
docker run --rm -p 3000:3000 -v flag-atlas-state:/state flag-atlas
```

| Variable | Default | Role |
| --- | --- | --- |
| `PORT` | `3000` | HTTP and WebSocket port |
| `STATE_DIRECTORY` | `.state` | where running games are saved (`rooms.json`) |
| `LOG_LEVEL` | `info` | `debug` adds every connection and answer |
| `LOG_TIMESTAMPS` | off outside a terminal | `1` prefixes each line with the time |
| `BOT_DELAY_SCALE` | `1` | speeds up the computer's thinking time (the browser tests use `0.05`) |

Keyboard shortcuts during a game: **Enter** confirms, **Esc** skips, **+** and **−** zoom the map,
**0** shows the whole world again. On the architecture page and the stats, **Esc** goes back.

## Architecture

Both sides are strict TypeScript and share one file, `shared/protocol.ts`, which describes every
message in both directions. One runtime dependency (`ws`), no framework.

```
server.ts              entry point: wires the modules below
shared/protocol.ts     every message between browser and server, and the views they carry
src/
  game/                room-manager    lobby, public games, synchronized rounds, the clock, pause and resume
                       seats           nicknames, unique names, AI seats
                       grading         grades a typed answer or a click on the map
                       bot             the computer's decisions, pure, random source injected
                       view            what each player may see (answers stay on the server)
                       results         end of game results
                       persistence     games to and from rooms.json
                       constants       options, delays and flood guards
  data/                library         countries, languages, names, distances
                       matching        normalization and edit distance
  http/                routes          API, opaque flag addresses, security headers
  realtime/            socket-server   WebSocket and heartbeat
  infra/               log, store      one line logs, atomic saves
client/
  index.html           the page shell; the build writes public/index.html with the hashed files
  main.ts, router.ts   start up, pick the screen for the current state
  net.ts, messages.ts  connection with reconnection and backoff, server messages to state
  nav.ts               pages with their own address (#about, #stats) and going back
  screens/             one file per screen; each builds once, then patches itself
  ui/                  form components on the WAI-ARIA patterns: radio groups, select,
                       combobox with suggestions, switch, tabs, the shared back button
  map/world-map.ts     the interactive map: zoom, pan, magnifier, hit testing
  map/view.ts          what the map shows first: a region filling its height, the land covering
                       a tall screen
  ai/                  providers, one key per provider, prompts and reply parsing, the driver
                       that plays every AI seat at once
  styles/              design tokens, base, the components (ui.css), one style sheet per screen
data/                  countries.json, flags/*.svg, languages/*.json, map/world.json
scripts/               build-client, check-data, add-country, add-language, build-map
```

A few decisions:

- **The server is the referee.** Answers stay on it until the results; in "after each answer" mode
  each player only learns their own result.
- **Flags are served through opaque addresses** such as `/g/3f9a1c/12`, because a file name like
  `sk.svg` would give the answer away. Only the current and the next flag can be loaded.
- **Screens patch instead of rebuilding**, so the phone keyboard stays open from one flag to the next.
- **Grading is forgiving where it should be.** Case, accents, hyphens and articles never count,
  `ß` matches `ss` and `ü` matches `ue`, and one or two typos are accepted depending on the
  length of the name. Close countries are never mixed up: *Niger* is not *Nigeria*.

The same explanations, with diagrams, are on the game's
[How it's built](https://flags.adsdevelopment.site/#about) page.

## Tests

```bash
npm run verify     # typecheck, build, unit and integration tests, data check, unused code, import cycles
npm run test:e2e   # Playwright, desktop and mobile (Pixel 7)
```

- **Server** (`test/`, `node:test`): rooms, rounds, timers and pauses with simulated clocks,
  grading and matching, the bot's odds and moves, AI seats, reply parsing, persistence, security
  headers, the language files (same keys and placeholders as English, no text left in English,
  the grading examples of the architecture page), the keyboard logic of the form components, the
  map's start view (country and region boxes, contain and cover, a region filling the height,
  margins, zoom and pan limits), rooms of 2, 5 and 16 seats (several bots of a level, several AI
  seats, someone dropping or leaving mid-round, persistence and resume, the ranking's ties), the
  public games (listing, live updates, leaving the list on start or when full, kicks, nicknames,
  the join rate limit), and a full game against a real server over WebSocket.
- **Browser** (`e2e/`): a full flag game and a full map game against the computer, one person
  against the four bot levels up to the ranking, four AI seats from two faked providers answering
  every flag (one rate limited, passing without holding the others), a public game seen live from
  a second browser, joined with a nickname and started, the AI form and
  what reaches the server, key forgetting, the language switch on a small screen, the
  architecture page, and the top bar, the lobby and the architecture page in French and German
  with no English left and no horizontal scrolling. The form components from the keyboard
  (select, combobox, radio groups, tabs, switches), the lobby settings reaching the game, a
  guest's locked settings, every screen on a 360 px phone in the three languages with no
  horizontal scrolling, the map's buttons within reach of the thumb, 44 px touch targets, the
  back button that never moves the heading, and the GitHub and LinkedIn links. The map's start
  view: the land filling a phone's map, a region game starting on its region with the other
  countries in the background (still wrong answers when picked), the view fitting again when the
  screen turns (until the map is moved), and every round starting from it.

## Security and CI

The security design (API keys, Content Security Policy, input validation, container hardening)
is described in [SECURITY.md](SECURITY.md). Every push, and every week, the CI runs:

| Job | What it checks |
| --- | --- |
| Tests | typecheck, unit, integration and browser tests, unused code, import cycles, `npm audit` |
| Secrets | Gitleaks over the whole history |
| CodeQL | static analysis of the TypeScript and of the workflows, security queries |
| Image | Hadolint, Trivy on the Dockerfile and on the built image, a CycloneDX SBOM, then the image started read only with every capability dropped until its health check passes |
| Release (`main` only) | the image pushed, scanned again, signed with Sigstore (keyless), a signed SBOM and a build provenance attestation attached, and only then tagged `main` |

Actions are pinned by commit and tools by image digest, the token is read only by default, and
Dependabot keeps dependencies, the base image and the actions up to date.

## Data library

| File | Role |
| --- | --- |
| `data/countries.json` | the countries: `{ "code": "FR", "flag": "fr.svg", "continent": "europe" }` |
| `data/flags/*.svg` | one flag per country |
| `data/languages/<lang>.json` | interface texts, continent names, country names |
| `data/map/world.json` | the blank map, projected once from Natural Earth by `npm run build-map` |

In a language file, the first name of a country is the one displayed; the others are accepted
answers:

```json
"US": ["United States", "USA", "America", "United States of America"]
```

```bash
npm run add-country -- GL americas          # downloads the flag, fills the name in every language
npm run add-language -- es "Español" 🇪🇸     # every country name filled in from Unicode CLDR
npm run build-map                           # rebuilds the map after adding a country
npm run check                               # every flag, name and text present (with the placeholders of English), no ambiguous alias
```

A country can be disabled without being removed with `"enabled": false` in `countries.json`.

## Deployment

Pushing to `main` is the whole deployment. Once every check passes, the release job publishes
the image to the GitHub Container Registry, signs it and tags it `main`. The production server
polls the registry and installs a new image only if its signature was made by this repository's
workflow on `main`; it then waits for the health check and keeps the image it was running if
the new one is not healthy. Nothing can connect to the server: it only makes outgoing requests.

In production the container runs as a non root user on a read only file system, with every
capability dropped and bounded memory and CPU, behind a reverse proxy and an outbound tunnel.

Anyone can check an image the same way:

```bash
cosign verify ghcr.io/arthurepitech/flag-atlas:main \
  --certificate-identity https://github.com/arthurepitech/flag-atlas/.github/workflows/ci.yml@refs/heads/main \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://ghcr.io/arthurepitech/flag-atlas:main --repo arthurepitech/flag-atlas
```

## About

Personal project, in TypeScript on both sides, with computer and AI opponents, a map mode,
browser tests and a signed container deployment.

Flag images come from [flagcdn](https://flagcdn.com), country shapes from
[Natural Earth](https://www.naturalearthdata.com) (public domain). The Fraunces typeface is under
the SIL Open Font License (`public/fonts/OFL-Fraunces.txt`).
