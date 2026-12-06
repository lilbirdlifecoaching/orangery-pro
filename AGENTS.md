# Working in this repo (Claude, Cursor and any other AI agent)

This repo is orangery.pro: the site, the Orangery Letters newsletter worker and the Leader Greenhouse member dashboard. Luke runs it. Read this before changing anything.

## Two rules

1. **Log every change** in `docs/ORANGERY-UPDATE-LOG.md`, in the same session as the change. Add a dated entry at the top (`## YYYY-MM-DD (Claude)` or `(Cursor)`), one bullet per change with a status label: `built in repo`, `deployed`, `deployment unverified` or `to do`. Update the status when something you logged earlier goes live. Anything touching pricing, booking, a worker, the database, Greenhouse or public copy must be logged.
2. **GitHub `main` is the source of truth. Push before you deploy.** Commit and push to `main` first, then deploy the worker from that pushed code. Never run `wrangler deploy` from uncommitted or unpushed files. In Dec 2026 Greenhouse was deployed from files that were never pushed, and a later deploy from GitHub would have wiped it.

## Where things go live

- Site pages (`*.html`, `greenhouse/index.html`, `letters.js`): GitHub Pages from `main`, live on push.
- `letters/`: Cloudflare Worker `orangery-letters` (Letters + Greenhouse) with D1 database `orangery-letters` and R2 bucket `orangery-greenhouse`. Deploy from `letters/`: `git pull`, `npx wrangler d1 migrations apply orangery-letters --remote`, `npx wrangler deploy`.
- `greenhouse/index.html` is also served by the worker as `letters/src/greenhouse.html`. Keep them identical (`letters/deploy.command` copies it before deploying; copy it yourself if you deploy by hand).
- `worker/`: Cloudflare Worker `orangery-relational-dynamics`.

## Safety

- Secrets live only in Cloudflare Worker secrets and Apps Script Script Properties. Never commit keys, tokens or passwords.
- Work from a clone outside iCloud Drive (iCloud corrupts `.git`). Pull before editing.
- More background: `README.md`, `letters/README.md`, `worker/README.md`, and the "Orangery: site and newsletter" notes in Luke's Claude project.
