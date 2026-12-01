# Flag Atlas

A real time flag and map quiz for two. Both players see the same flag at the same moment, each in
their own language, and the server grades the answers the way a teacher would. Play against a
friend, against the computer at four levels, or against your own AI model with your own API key:
**[flags.adsdevelopment.site](https://flags.adsdevelopment.site)**.

## What it does

- **Two modes.** *Flags*: a flag appears, type the country. *Map*: a country's name appears, find
  it on a blank world map (zoom, pan, a magnifier on hover or long press, markers for tiny states).
- **Three kinds of opponent.**
  - A friend, with a four letter game code or an invitation link.
  - The computer: Pip, Marco, Magellan and Atlas, from novice to unbeatable. Each level has its
    own odds by flag difficulty, hesitates longer on hard flags, mixes up flags that really look
    alike, makes the odd typo, and on the map clicks next door.
  - Your own model from OpenAI, Anthropic, Google Gemini or OpenRouter. It sees the flag as an
    image and answers like a player.
- **Settings chosen by the host.** Region, number of flags, a timer per flag (none, 10 to 60 s),
  results after each answer or only at the end, country names on hover in map mode.
- **Built for phones.** A player who drops for more than two seconds pauses the game with the time
  left kept. The seat can be taken back from any device with the code and the same name. Games are
  saved to disk and survive a restart or a deployment. The game installs on the home screen.
- **After the game.** Round by round results, a replay of the missed flags only, the history of
  recent games and statistics per country, kept in the browser.
- **Three languages** (English, French, German), each player their own.

## Your API key stays in your browser

The AI opponent is driven by the host's browser. The key is sent from the browser straight to the
provider and never to this server: the lobby only tells the server the model's name, and the
model's answers come back like a player's, as text or a country. The key is kept in memory for the
visit, or in `localStorage` only when "remember on this device" is ticked; unticking it erases the
saved copy at once. Provider requests carry no cookie and no referrer, and the Content Security
Policy only allows connections to this site and to the four providers.

Browser tests check that the key never appears in a WebSocket frame, and that unticking
"remember" removes it from the device.

## Run it

Requirements: Node.js 22.18 or later (it runs the TypeScript sources directly).

```bash
npm ci
npm run build     # browser bundle: client/ → public/app.js and app.css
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
**0** shows the whole world again.

## Architecture

Both sides are strict TypeScript and share one file, `shared/protocol.ts`, which describes every
message in both directions. One runtime dependency (`ws`), no framework.

```
server.ts              entry point: wires the modules below
shared/protocol.ts     every message between browser and server, and the views they carry
src/
  game/                room-manager    lobby, synchronized rounds, the clock, pause and resume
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
  main.ts, router.ts   start up, pick the screen for the current state
  net.ts, messages.ts  connection with reconnection and backoff, server messages to state
  screens/             one file per screen; each builds once, then patches itself
  map/world-map.ts     the interactive map: zoom, pan, magnifier, hit testing
  ai/                  providers, key storage, prompts and reply parsing, the driver
  styles/              design tokens, then one style sheet per screen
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
npm run verify     # typecheck, unit and integration tests, data check, unused code, import cycles
npm run test:e2e   # Playwright, desktop and mobile (Pixel 7)
```

- **Server** (`test/`, `node:test`): rooms, rounds, timers and pauses with simulated clocks,
  grading and matching, the bot's odds and moves, AI seats, reply parsing, persistence, security
  headers, and a full two player game against a real server over WebSocket.
- **Browser** (`e2e/`): a full flag game and a full map game against the computer, the AI form and
  what reaches the server, key forgetting, the language switch on a small screen, the
  architecture page.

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
npm run check                               # every flag, name and text present, no ambiguous alias
```

A country can be disabled without being removed with `"enabled": false` in `countries.json`.

## Deployment

Pushing to `main` is the whole deployment. Once every check passes, the release job publishes
the image to the GitHub Container Registry, signs it and tags it `main`. The production server
polls the registry and installs a new image only if its signature was made by this repository's
workflow on `main`; it then waits for the health check and returns to the previous version if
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

Personal project. Rewritten in 2026: TypeScript on both sides, the computer and AI opponents, the
map mode, a new design, browser tests and the container deployment.

Flag images come from [flagcdn](https://flagcdn.com), country shapes from
[Natural Earth](https://www.naturalearthdata.com) (public domain). The Fraunces typeface is under
the SIL Open Font License (`public/fonts/OFL-Fraunces.txt`).
