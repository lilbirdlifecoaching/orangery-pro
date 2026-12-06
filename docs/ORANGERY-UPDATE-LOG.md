# Orangery Update Log

The running record of what changed on orangery.pro, the Letters newsletter and the Leader Greenhouse: what is only in the repo, what is deployed, and what still needs checking. Newest first.

Status labels:
- `built in repo`: committed and pushed to `main`, not yet deployed to Cloudflare (site pages go live on push; worker changes don't)
- `deployed`: live
- `deployment unverified`: deployed but not yet checked
- `to do`: agreed but not done

Log every change that touches pricing, booking, the worker, the database, Greenhouse or public copy. One entry per working session, with who did it (Claude, Cursor, Luke).

**Where things go live from**
- Site pages (`*.html`, `greenhouse/index.html`, `letters.js`): GitHub Pages, from `main`, as soon as they're pushed.
- Letters + Greenhouse worker (`letters/`): Cloudflare Worker `orangery-letters`. Deploy from an up-to-date `main` on the Mac: in Terminal, `cd ~/Projects/orangery-pro/letters`, then `git pull`, then `npx wrangler d1 migrations apply orangery-letters --remote`, then `npx wrangler deploy`. (Or double-click `letters/deploy.command`, which does the same.)
- Relational Dynamics worker (`worker/`): Cloudflare Worker `orangery-relational-dynamics`.
- Never deploy a worker from code that isn't pushed to `main`.

---

## 2026-12-06 (Claude)

- `deployed` **Greenhouse backend recovered into GitHub.** The live `orangery-letters` worker had `letters/src/greenhouse.js`, the Greenhouse routes in `index.js` and CORS changes (PUT, Authorization header) that were never pushed. A deploy from GitHub would have removed Greenhouse. Recovered exactly from the deployed source map and committed. Also added the missing `TOOLS` R2 binding (bucket `orangery-greenhouse`, the tool book) to `letters/wrangler.toml`.
- `deployed` **Greenhouse 1-1 coaching sessions.** Members see "X of 4 sessions used", their session dates and a Book a 1-1 button (Cal.com, name and email prefilled). Counts come from Cal.com bookings on the event chosen in the facilitator view, matched on the member's email; cancelled bookings and other events don't count. New table `gh_coaching` (plan, start date, sessions included, cancelled date), created by the code.
  - Monthly plan unlocks sessions through the year: with 4, at the start, month 3, month 6, month 9. Paid in full opens all of them. Ticking "Stopped paying / cancelled" stops new bookings.
  - Facilitator view: choose the Cal.com event, set each member's plan, start date and session count, and see anyone who booked more than their plan has open.
  - Cal.com event: https://cal.com/lukehaythorpe/greenhouse-1-1 (set to Requires confirmation, so bookings beyond a plan need approval).
- `deployed` `letters/deploy.command` copies `greenhouse/index.html` into `letters/src/greenhouse.html` before deploying, so the page the worker serves matches the site.
- Mac clone (`~/Projects/orangery-pro`) brought up to date with `main`. Its older unpushed Greenhouse drafts (Dec 5) were moved to `_old-drafts-dec5/`; safe to delete.
- Added this log, `AGENTS.md` / `CLAUDE.md` and `.cursor/rules/orangery.mdc` so Claude and Cursor both log changes and push before deploying.
- **Group pricing decided:** year-long leader group, meets monthly, 6–12 people, $500/month or $5,000 paid in full, includes four 1-1 coaching sessions.

**Known issues**
- `letters/deploy.command` can freeze silently at "Checking your Cloudflare sign-in". Deploy with the Terminal commands above until it's fixed.

**To do**
- Change the Greenhouse facilitator password from the starter one before inviting real members (Luke, in Greenhouse).
- Greenhouse has no way to remove a member, so the "Alex Chen" test account can't be removed yet. Add remove-member to the facilitator view, and stop the code seeding Alex (and the facilitator) with known starter passwords.
- The midpoint email only goes to the first member alphabetically (a prototype leftover; its error text still names Alex). Make it send to every member with a saved commitment.
- Greenhouse passwords are stored as plain text. Hash them, upgrading existing ones on next sign-in.
- Fix `letters/deploy.command` freezing silently at the Cloudflare sign-in check.
- Retire beehiiv once Letters has run a while (delete the beehiiv API key in the old "5 Voices Lead Capture" script and remove its trigger).
- Update `orangery-pro-build-notes.md`, which predates Letters and Greenhouse.
