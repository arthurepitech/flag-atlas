# Security

## Reporting a vulnerability

Please use GitHub's private reporting: **Security → Report a vulnerability** on this repository.
Reports are acknowledged within a few days. Please do not open a public issue for a vulnerability.

## How the game is protected

**API keys of the AI opponent**
- The key goes from the player's browser straight to the provider and never to this server.
  The lobby only sends the model's name.
- It is kept in memory for the visit, or in `localStorage` only when the player ticks
  "remember on this device". Unticking erases the saved copy at once.
- Provider requests carry no cookie and no referrer. Browser tests check that the key never
  appears in a WebSocket frame.

**Browser**
- Strict Content Security Policy: no inline script, no third party script, and connections
  allowed only to this site and to the four AI providers.
- `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy,
  `Cross-Origin-Opener-Policy`, and a `Permissions-Policy` that turns off what the game does not use.
- Everything a player types is escaped before it reaches the page.

**Server**
- Every incoming WebSocket message is validated field by field, and its size is bounded.
- Flood guards: games created per connection and per minute, and a cap on live games.
- Answers stay on the server until the results, and flags are served through opaque addresses,
  so the page never gives the answer away.
- One runtime dependency (`ws`).

**Container**
- Runs as an unprivileged user (UID 1000), on a read only file system, with every Linux
  capability dropped, `no-new-privileges`, and bounded memory and CPU.
- Base image pinned by digest. Nothing listens on the host: traffic arrives through a
  reverse proxy and an outbound tunnel.

**Supply chain, checked on every push and every week**
- Secret scanning of the whole history (Gitleaks), static analysis (CodeQL, security queries).
- Vulnerability scan of the built image and of the Dockerfile (Trivy), with a CycloneDX bill of
  materials kept as a build artifact. `npm audit` on runtime dependencies.
- Images are signed with Sigstore (keyless) and carry a signed SBOM and a build provenance
  attestation. The production server deploys an image only if its signature names this
  repository's workflow on `main`, and it is never reachable from outside: it pulls.
- Releases run in a `production` environment that only `main` can use.
- GitHub Actions pinned by commit, read only token by default, credentials not kept after checkout.
- Dependabot keeps npm packages, the base image and the actions up to date. Commits are signed.
