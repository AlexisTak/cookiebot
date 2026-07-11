# Security

## Supported versions

Only the latest commit on the `main` branch receives security fixes. Tagged releases may receive backports for critical issues at the maintainers' discretion.

## Reporting a vulnerability

**Do not open a public issue.** Email `security@cookiebot.local` (replace with the address listed in the repository's GitHub Security Advisories tab once the repo is public) or use [GitHub's private vulnerability reporting](https://github.com/your-org/cookiebot/security/advisories/new).

Please include:

- A description of the issue and its impact
- Reproduction steps or a proof-of-concept
- The commit/version you reproduced against
- Whether you discovered this during a security audit, a red-team engagement, or by accident

## What to expect

- **Acknowledgement** within 3 business days
- **Triage decision** (in scope / out of scope / duplicate) within 7 days
- **Fix timeline** depends on severity: critical (RCE, auth bypass) within 7 days, high within 30 days, medium/low bundled with the next release
- **Credit** to the reporter in the release notes, unless you ask to remain anonymous

## Scope

**In scope:**

- Remote code execution in the bot process or the dashboard Next.js server
- Authentication or authorization bypass (e.g. bypassing `requireGuildAccess` to read/write another guild's config)
- SQL/NoSQL injection in any data layer
- SSRF via the internal API (e.g. through `INTERNAL_API_HOST` or `BOT_INTERNAL_URL` configuration)
- Secret leakage (e.g. `INTERNAL_API_SECRET`, `SESSION_SECRET`, `Token` exposure through logs or error messages)
- Prototype pollution or unsafe deserialization

**Out of scope:**

- Denial of service against the bot itself (Discord rate-limits apply; coordinated load testing is not authorized)
- Compromise of a user's Discord account, bot token, or MongoDB credentials — protect these with secret managers and 2FA
- Vulnerabilities in dependencies that have a published fix and are not actively exploited; please file a regular issue
- Social engineering against maintainers

## Hardening checklist for self-hosters

- Change `LAVALINK_PASSWORD` from the sample value in both `.env` and `lavalink/application.yml`
- Generate `INTERNAL_API_SECRET` and `SESSION_SECRET` with `openssl rand -hex 32` / `openssl rand -base64 48`
- Keep the internal API on `127.0.0.1` (default) — do not expose port 4000 to the public internet
- Put the dashboard behind HTTPS (a reverse proxy like Caddy or nginx with Let's Encrypt)
- Run MongoDB with authentication enabled; the compose setup ships without auth for local dev convenience
- Keep Node.js 22+ up to date; we test on the latest 22.x and 24.x LTS lines
