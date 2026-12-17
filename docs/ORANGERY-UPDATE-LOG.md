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

## 2026-12-17 (Cursor)

- `built in repo` **The two ways in are side-by-side cards.** The interest form and the homepage badge list what each includes, with no fee. The one-pager and https://orangery.pro/circle/a-leader-worth-following.pdf show the same two cards with $500 a month and $99 a month.

## 2026-12-17 (Cursor)

- `deployed` **The interest form no longer shows prices or sign-up.** https://orangery.pro/circle/ and the homepage badge offer I’m interested and a chemistry call, and name the two ways in without a fee. Prices stay on https://orangery.pro/circle/about/ and on https://orangery.pro/circle/a-leader-worth-following.pdf.

## 2026-12-17 (Cursor)

- `deployed` **Two public tiers.** Worker version `f893f81e-bfa0-40ea-bfe4-3f2fccdaf1fd`. $500 a month is the group plus two coaching sessions, the Greenhouse, and the live call. $99 a month is the Greenhouse and the live call. On the $99 tier a 1-1 is $249, paid inside the Greenhouse, then booked. The circle pages point at those same two tiers. Worker checkout accepts `tier: community`. A paid session is one row in `gh_session_purchase`. Live prices on Orangery Solutions LLC: Greenhouse `price_1UnkmKDgGcnQf1KlqeSwwioC` (product `prod_VpPb0dE8tpKgwb`), 1-1 `price_1UnkmODgGcnQf1Kl4NXVdLNa` (product `prod_VpPbmGZ2H9vHi7`).

## 2026-12-17 (Cursor)

- `deployed` **Support circle copy now describes the group in Luke’s words.** The form, the homepage badge, and https://orangery.pro/circle/about/ say the group is for current leadership problems, with no agenda except your highest good, and that Luke works with you in your own sessions and in the group. The Google line names Project Oxygen, which is the study that ranked coaching first. No fee or meeting rhythm is stated. The LinkedIn card headline is now “A leader worth following.”

## 2026-12-17 (Cursor)

- `deployed` **The support circle form offers a chemistry call and a one-pager.** https://orangery.pro/circle/ has I’m interested and Book a chemistry call. https://orangery.pro/circle/about/ is the one-pager: what the circle is, who it is for, what it includes, and what it is not. No fee or meeting rhythm is stated. The homepage badge opens the same two choices.

## 2026-12-17 (Cursor)

- `deployed` **A direct link for the support circle.** https://orangery.pro/circle/ opens the interest form. The LinkedIn preview uses `circle/og.png` (2400×1254): “Somewhere to set it down.” Existing page copy is unchanged.

## 2026-12-17 (Cursor)

- `deployed` **A support-circle interest badge on orangery.pro.** Worker version `00c37146-4398-4b0c-b6a3-4128df86858e`. A badge opens a form for an emotional support group for leaders. Name, email, and an optional note go to `POST /interest`, are stored in D1 `interest`, and email Luke. Existing page copy and group names are unchanged. A setup check from form-check@example.com was sent and can be ignored.

## 2026-12-11 (Cursor)

- `deployed` **The next group call shows its title.** Worker version `44d1acc8-20f2-43e1-81aa-980cabd3f1af`. Members see the workshop title on the Next call card, above the date. The current title is “Orientation and welcome call.” The Title field in the facilitator workshop is what they see.

## 2026-12-11 (Cursor)

- `deployed` **Members can reschedule or cancel a booked session, and the digital tool book accepts typing on the lines.** Worker version `2f79b7ed-b458-4d90-9936-04103168ae1a`. Upcoming sessions show Reschedule (Cal.com, then back to the Greenhouse) and Cancel (confirmed on the page, then the time comes off the list). The notes field sits on the tool-page lines. It had been a normal box under the page because it was missing the overlay class.

## 2026-12-11 (Cursor)

- `deployed` **Coaching checkout is live on Orangery Solutions LLC.** Sign up and pay opens a live Stripe Checkout for $500 a month. Price `price_1UlZZGDgGcnQf1KlCCuRCkqL`, product `prod_Vn9sddeAk6dzMX`. A live checkout session was opened and then expired, so no card was charged. Webhook `we_1UlZZtDgGcnQf1KlzmN9mnFp` is on `orangery-letters` with the live secret key. A real card is now charged.

## 2026-12-11 (Cursor)

- `deployed` **A booked session shows its meeting link, and booking returns to the Greenhouse.** Worker version `60c18ead-49f9-4cfd-8b34-56af89bf5ec9`. Each upcoming session lists Join the meeting when Cal.com has an https link. Book a session stays on the same tab. The first signed-in Greenhouse load sets the Greenhouse 1-1 event to return to `https://orangery.pro/greenhouse/?booked=1`, and that page says you're booked. Live Orangery checkout is prepared and not switched on: product `prod_Vn9sddeAk6dzMX`, price `price_1UlZZGDgGcnQf1KlCCuRCkqL` ($500 a month), webhook `we_1UlZZtDgGcnQf1KlzmN9mnFp`. The worker still uses the sandbox key, so the public button still opens a test checkout until the live secret key is stored with the live price and the live webhook secret.

## 2026-12-11 (Cursor)

- `deployed` **Checkout uses the Orangery sandbox price.** Worker version `fe00d664-cabd-47a1-b07b-7f2bfb1460c8`. `STRIPE_SECRET_KEY` is on `orangery-letters`. A test checkout session opened in test mode. The worker uses `STRIPE_COACHING_PRICE_ID` when it is set (`price_1UlZFpDQun0qMpaOkAgg12Zh`, $500 a month). That price is sandbox-only. A live key needs its own live price.

## 2026-12-11 (Cursor)

- `deployed` **Orangery sandbox is the coaching Stripe account.** The CLI is on Orangery Solutions LLC sandbox `acct_1UlTWPDQun0qMpaO`, not lil bird. Accepted guide `iguide_61VuxAm0NsV6xKBt741DQun0qMpaO`: hosted Checkout subscription, flat $500 a month, no trial, Customer Portal for card and cancellation, Stripe's default failed-payment recovery, simple quotes for sales-led proposals, Stripe Tax threshold monitoring only (no collection until a registration exists), manual unique invoices with Orangery branding and a hosted invoice page. Sandbox product `prod_Vn9Yd8aYftiMVD`, price `price_1UlZFpDQun0qMpaOkAgg12Zh`. Sandbox webhook `we_1UlZFvDQun0qMpaOBABqFJf6` signing secret replaced the lil bird webhook secret on `orangery-letters`. Checkout still needs `STRIPE_SECRET_KEY` for this account. The public page still builds the price inline and does not use this Price id yet.

## 2026-12-11 (Cursor)

- `deployed` **Coaching webhook is on Stripe.** Live endpoint `https://orangery-letters.cwwq46sn7m.workers.dev/greenhouse/stripe/webhook` for `checkout.session.completed`, `customer.subscription.updated`, and `customer.subscription.deleted`. The signing secret is stored on `orangery-letters` as `STRIPE_WEBHOOK_SECRET`. Checkout still cannot start: `STRIPE_SECRET_KEY` is not on this worker, and the existing proposal key cannot be copied out of Stripe.

## 2026-12-11 (Cursor)

- `deployed` **Sign up and pay opens the Greenhouse.** Worker version `51bd1646-ec7c-4592-8b60-a7c27a453b51`. The checkout route is live and currently answers that payment is not connected, because `STRIPE_SECRET_KEY` is not on this worker yet. Someone who is ready enters their name and email and pays $500 a month through Stripe. After payment they land signed in on their Leader Greenhouse page, with two sessions to book that month on the existing Greenhouse 1-1 event. A cancelled subscription stops new bookings. The chemistry call stays for people who want to talk first. Needs `STRIPE_SECRET_KEY` on the `orangery-letters` worker before a real payment can start, and `STRIPE_WEBHOOK_SECRET` so a cancellation closes booking. Webhook URL: `https://orangery-letters.cwwq46sn7m.workers.dev/greenhouse/stripe/webhook` (events `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`).

## 2026-12-10 (Cursor)

- `deployed` **One offer: $500 a month, chemistry call only.** Ongoing coaching is the only paid offer: $500 a month, two coaching conversations, and the Greenhouse community (live group calls included). The chemistry call at https://cal.com/lukehaythorpe/30min is the only call, and it is free. The $249 session and the $199 strategy session are off the public page. There is no separate pay button; payment is arranged after the chemistry call. Homepage and the relationship tool.

## 2026-12-10 (Cursor)

- `deployed` **Signup and payment are on the coaching page.** The offer, the sign-up section, and the closing buttons now lead with a paid coaching session: 60 minutes, $249, payment collected on https://cal.com/lukehaythorpe/coaching. The chemistry call stays as the free conversation before someone pays. The $199 strategy session remains as a shorter paid option.

## 2026-12-10 (Cursor)

- `deployed` **One coaching offer, with the Greenhouse inside it.** The separate “leadership support groups” section was removed. The offer stays bi-weekly coaching. The Greenhouse is described as the community around that coaching, including the live group calls, not as a second programme. The sign-in door says the same.

## 2026-12-10 (Cursor)

- `deployed` **Leadership support groups outlined on the site.** orangery.pro now has a Groups section in the existing offer: monthly live group coaching, with 1-1 support booked on top. Same visual system as the rest of the page. The Greenhouse sign-in door uses that name. No price was added. The bi-weekly coaching offer is unchanged.

## 2026-12-06 (Cursor)

- `deployed` **5 Voices assessment link.** Public pages now link to the GiANT-hosted assessment at https://orangery.giantos.com/store/5-voices. It is on the guide page, the homepage 5 Voices tool card and free-resources card, and the footers of orangery.pro and orangery.team. The note says it takes about 15 minutes, Luke receives the result, and the person joins the Orangery letter. The free guide is unchanged.

## 2026-12-06 (Cursor)

- `deployed` **Remove a member.** The facilitator People list and the 1-1 coaching list each have a Remove button with a confirm step. `POST /greenhouse/members/remove` deletes that person's rows in `gh_users`, `gh_journal`, `gh_checkins` and `gh_coaching`. A facilitator cannot remove themselves. Worker version `dd258172-8179-4619-972b-8c43518f52ee`.
- `deployed` **No more seeded starter passwords.** Alex Chen is no longer inserted by the code. A facilitator is created only when none exists, using the Worker secret `GREENHOUSE_FACILITATOR_PASSWORD`, and an existing facilitator row is never overwritten. The secret was not set: a facilitator already exists, so the current sign-in is unchanged. Alex is still in the database until removed with the new button.
- `deployed` **Passwords are hashed.** New and changed passwords are stored as `pbkdf2-sha256` (100,000 iterations, random salt). A plain-text password still signs in, and is rehashed on that sign-in. Login, password change, emailed member passwords and the facilitator seed all use the hash.
- `deployed` **Midpoint email goes to every member with a saved commitment.** Members without one are skipped. The facilitator preview shows one example plus how many are ready and how many are skipped. Sending reports how many were sent, skipped and failed.
- `deployed` **`letters/deploy.command` no longer hides the Cloudflare sign-in check.** `wrangler whoami` output is shown, and login runs only if that check fails. It still copies `greenhouse/index.html` to `letters/src/greenhouse.html` before deploy.
- `deployed` **`orangery-pro-build-notes.md` is now a short pointer** to `README.md`, `AGENTS.md` and this log, including Letters and Greenhouse.

**To do**
- Change the Greenhouse facilitator password from the starter one before inviting real members (Luke, in Greenhouse). The next sign-in hashes whatever password is used; changing it stores a hash.
- Retire beehiiv once Letters has run a while (delete the beehiiv API key in the old "5 Voices Lead Capture" script and remove its trigger).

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

The open Greenhouse items from this entry (remove a member, stop seeding starter passwords, hash passwords, midpoint email to everyone, the deploy-script freeze, and the build notes) are done in the Cursor entry above. Still open: change the facilitator password before real invites, and retire beehiiv.
