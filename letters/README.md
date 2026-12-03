# Orangery Letters

A small, self-hosted newsletter for orangery.pro. It replaces beehiiv for sending.

- **Studio** (private): `https://orangery-letters.cwwq46sn7m.workers.dev/studio` — write, preview, test, send, manage subscribers.
- **Archive** (public): `orangery.pro/letters.html`, with each letter at `orangery.pro/letter.html?slug=…`
- **Sign-up forms**: on the home page, the teams page, the archive, every letter, and the Relational Dynamics tool.

Everything runs on free tiers at your size: Cloudflare Workers + D1 (database) and Resend (delivery).

## How it works

| Piece | What it does |
| --- | --- |
| `letters/src/index.js` | The Worker: sign-ups with double opt-in, confirm, unsubscribe (including Gmail/Apple one-click), archive feed, open/click tracking, sending, studio API |
| `letters/src/render.js` | Turns what you write into the branded email and the web version |
| `letters/src/studio.html` | The studio page |
| `letters/migrations/` | Database tables |
| `letters.js` | Shared site script: sign-up forms and the latest-writing list |
| `letters.html`, `letter.html` | Public archive and single-letter pages |

**Daily limit.** Resend's free plan sends 100 emails a day. The Worker keeps to 95. If a letter goes to more people than that, it sends what it can and finishes automatically on the hourly run. At ~80 subscribers you'll never notice.

**Your older beehiiv posts** still show in the latest-writing lists and archive, linking to beehiiv, so nothing disappears.

---

## Going live (about 30 minutes, once)

Do these in order. The site changes should go live **last**, after the Worker is running, or the new forms will have nothing to talk to.

### 1. Resend: verify orangery.pro so emails don't land in spam

1. Sign in at [resend.com](https://resend.com) (or create a free account).
2. **Domains → Add domain →** `orangery.pro`.
3. Resend shows a few DNS records (usually an MX and a TXT on `send`, and a TXT on `resend._domainkey`).
4. In **Squarespace → Domains → orangery.pro → DNS → Custom records**, add each one exactly as Resend shows it.
   Leave your existing GitHub Pages records (the A records for `@` and the `www` CNAME) alone.
5. Also add this TXT record (Gmail and Yahoo expect it from newsletter senders):
   - Host: `_dmarc` · Type: `TXT` · Data: `v=DMARC1; p=none;`
6. Back in Resend, click **Verify**. It can take from minutes to a few hours.
7. **API Keys → Create API key** with *Sending access*. Copy it (starts with `re_`).

### 2. Cloudflare: create the database and deploy the Worker

In a terminal, from the `letters` folder of this repo:

```bash
npm install
npx wrangler login                      # opens your browser
npx wrangler d1 create orangery-letters # prints a database_id
```

Open `letters/wrangler.toml` and:

- paste the `database_id` in place of `REPLACE_WITH_DATABASE_ID`
- set `MAILING_ADDRESS` to a postal address for the footer (a PO box or business address is fine; anti-spam law requires one, and sending stays locked until it's set)

Then:

```bash
npm run db:migrate                      # creates the tables
npx wrangler secret put RESEND_API_KEY  # paste the re_ key
npx wrangler secret put ADMIN_TOKEN     # choose a long studio password
npm run deploy
```

Wrangler prints the Worker's address. It should be
`https://orangery-letters.cwwq46sn7m.workers.dev` (same account as your existing Worker).
If it's different, replace that address in the `orangery-letters-url` meta tag of
`orangery-pro.html`, `orangery-team.html`, `letters.html`, `letter.html` and `relationship-dynamic-orangery.html`.

### 3. Bring your beehiiv subscribers across

1. In beehiiv: **Audience → Subscribers → Export** (CSV).
2. Open the studio (`…/studio`), sign in with your ADMIN_TOKEN, go to **Subscribers → Import CSV**.
3. Only active subscribers are imported, and they're added without another confirmation email, since they already opted in.

### 4. Put the site changes live

Merge the `letters` branch into `main`. GitHub Pages publishes it in a minute or two.

### 5. Send yourself a test

In the studio, open a letter and click **Send test**. Check it on your phone and in Gmail. Then send for real.

### Optional: bounces and spam complaints

So bad addresses are switched off automatically:

1. Resend → **Webhooks → Add endpoint**: `https://orangery-letters.cwwq46sn7m.workers.dev/webhooks/resend`, events `email.bounced` and `email.complained`.
2. Copy its signing secret, then `npx wrangler secret put RESEND_WEBHOOK_SECRET`.

---

## Writing a letter

**New letter** opens with the monthly shape already laid out: essay, a pull quote, a "Try this month" box, and the two offers (chemistry call, team coaching). Replace the prompts with your words. The preview on the right is exactly what subscribers get.

| You type | You get |
| --- | --- |
| `## Heading` | Section heading |
| `**bold**`, `*italic*` | Emphasis |
| `[words](https://…)` | Link |
| `> A line worth remembering` | Pull quote |
| `- item`, `1. item` | Lists |
| `[[Book a call →](https://…)]` on its own line | Orange button |
| `:::` … `:::` | Shaded box (start a line inside with `###` for its title) |
| `---` | Divider |
| two spaces at the end of a line | Line break (for sign-offs) |

The toolbar buttons insert all of these, plus ready-made chemistry call and team coaching blocks.

## Local testing

```bash
cp .dev.vars.example .dev.vars   # set ADMIN_TOKEN, and DRY_RUN=true to log instead of send
npm run db:migrate:local
npm run dev                      # studio at http://localhost:8787/studio
```

## Backups

**Subscribers → Export CSV** in the studio gives you your whole list at any time. Cloudflare also keeps 7 days of database history (D1 Time Travel).

## 5 Voices synopsis in the welcome email

Put `{{voice}}` on its own line in the welcome email. Readers who came from the
5 Voices assessment see a short synopsis there: their voice order, what their
foundational voice brings, their second voice, something worth watching
(including the voice that sits last), a "Talk through your results" call button
and a link to the Relational Dynamics tool. Everyone else sees nothing there.

- The words live in `src/voices.js`. Edit them there and redeploy.
- The Apps Script sends each person's voice order with their email. To record
  voice orders for people already on the list, run `backfillVoiceOrders` once.
- In the studio, "Preview voice" on the welcome email shows each version.
