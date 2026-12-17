// Orangery Letters — a small, self-hosted newsletter for orangery.pro.
//
// Public:   POST /subscribe · GET /confirm · GET|POST /unsubscribe
//           GET /letters · GET /letters/:slug · GET /o/:id · GET /c/:id/:n
// Studio:   GET /studio (page) and /admin/* (needs the ADMIN_TOKEN)
// Webhook:  POST /webhooks/resend (bounces and spam complaints)
// Ingest:   POST /ingest (needs INGEST_TOKEN): adds an already-opted-in subscriber,
//           e.g. from the 5 Voices assessment pipeline
// Cron:     every 10 minutes: sends letters whose scheduled time has come,
//           and carries on any send that hit the daily cap

import studioHtml from "./studio.html";
import greenhouseHtml from "./greenhouse.html";
import { handleGreenhouse } from "./greenhouse.js";
import { parseVoiceOrder, voiceMarkdown, SAMPLE_ORDER } from "./voices.js";
import {
  escapeHtml,
  renderConfirmEmail,
  renderEmail,
  renderEmailBody,
  renderPage,
  renderPlainText,
  renderWeb
} from "./render.js";

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;
const BATCH_SIZE = 100; // Resend's batch API maximum
const PIXEL = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (c) => c.charCodeAt(0));

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method;

    if (method === "OPTIONS") return withCors(new Response(null, { status: 204 }), request, env);

    try {
      if (path === "/ping") return json({ ok: true, service: "orangery-letters" }, 200, request, env);
      if (path === "/subscribe" && method === "POST") return await handleSubscribe(request, env);
      if (path === "/interest" && method === "POST") return await handleInterest(request, env);
      if (path === "/confirm" && method === "GET") return await handleConfirm(url, env, ctx);
      if (path === "/unsubscribe" && method === "GET") return await handleUnsubscribePage(url, env);
      if (path === "/unsubscribe" && method === "POST") return await handleUnsubscribe(request, url, env);
      if (path === "/letters" && method === "GET") return await handleListLetters(url, request, env);

      const letter = path.match(/^\/letters\/([a-z0-9-]{1,120})$/);
      if (letter && method === "GET") return await handleGetLetter(letter[1], request, env);

      const open = path.match(/^\/o\/([a-f0-9]{16,64})(?:\.gif)?$/);
      if (open && method === "GET") return await handleOpen(open[1], env, ctx);

      const click = path.match(/^\/c\/([a-f0-9]{16,64})\/(\d{1,3})$/);
      if (click && method === "GET") return await handleClick(click[1], Number(click[2]), env, ctx);

      if (path === "/webhooks/resend" && method === "POST") return await handleResendWebhook(request, env);
      if (path === "/ingest" && method === "POST") return await handleIngest(request, env, ctx);

      if (path === "/studio" && method === "GET") {
        return new Response(studioHtml, {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer"
          }
        });
      }

      if (path === "/greenhouse" && method === "GET") {
        return new Response(greenhouseHtml, {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer"
          }
        });
      }

      if (path.startsWith("/greenhouse/")) {
        return withCors(await handleGreenhouse(path, method, request, env), request, env);
      }

      if (path.startsWith("/admin/")) return await handleAdmin(path, request, env, ctx);

      if (path === "/") return Response.redirect(env.SITE_URL || "https://orangery.pro", 302);
      return json({ error: "Not found" }, 404, request, env);
    } catch (error) {
      console.error(error);
      return json({ error: "Something went wrong.", detail: error && error.message }, 500, request, env);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runScheduled(env));
  }
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function nowIso() {
  return new Date().toISOString();
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

function clean(value, max) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max || 500);
}

function siteUrl(env) {
  return String(env.SITE_URL || "https://orangery.pro").replace(/\/$/, "");
}

function publicationName(env) {
  return env.PUBLICATION_NAME || "Leadership & Team Dynamics";
}

function isTrue(value, fallback) {
  if (value == null || value === "") return fallback;
  return String(value).toLowerCase() === "true";
}

function slugify(title) {
  return String(title || "letter")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "letter";
}

function monthLabel(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
}

function letterUrl(env, slug) {
  return siteUrl(env) + "/letter.html?slug=" + encodeURIComponent(slug);
}

// ── CORS and responses ────────────────────────────────────────────────────────

function isAllowedOrigin(origin, env) {
  if (!origin || origin === "null") return origin === "null";
  const configured = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (configured.includes("*") || configured.includes(origin)) return true;
  let host = "";
  try { host = new URL(origin).hostname.toLowerCase(); } catch (_) { return false; }
  if (host === "localhost" || host === "127.0.0.1") return true;
  if (host === "orangery.pro" || host.endsWith(".orangery.pro")) return true;
  if (host === "orangery.team" || host.endsWith(".orangery.team")) return true;
  if (host === "orangery.solutions" || host.endsWith(".orangery.solutions")) return true;
  return false;
}

function withCors(response, request, env) {
  const origin = request.headers.get("Origin");
  if (origin && isAllowedOrigin(origin, env)) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    response.headers.append("Vary", "Origin");
  }
  return response;
}

function json(body, status, request, env) {
  const response = new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
  return request ? withCors(response, request, env) : response;
}

function adminJson(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

function htmlPage(html, status) {
  return new Response(html, {
    status: status || 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }
  });
}

async function readBody(request) {
  const type = request.headers.get("Content-Type") || "";
  if (type.includes("application/json")) {
    try { return { data: await request.json(), isForm: false }; } catch (_) { return { data: {}, isForm: false }; }
  }
  if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
    const form = await request.formData();
    const data = {};
    for (const [key, value] of form.entries()) data[key] = typeof value === "string" ? value : "";
    return { data, isForm: true };
  }
  const text = await request.text();
  try { return { data: JSON.parse(text), isForm: false }; } catch (_) { return { data: { raw: text }, isForm: false }; }
}

// ── Settings and daily budget ─────────────────────────────────────────────────

async function getSetting(env, key) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  return row ? row.value : null;
}

async function setSetting(env, key, value) {
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, value).run();
}

async function publicBase(env) {
  if (env.PUBLIC_URL) return String(env.PUBLIC_URL).replace(/\/$/, "");
  return (await getSetting(env, "public_url")) || "";
}

function dailyLimit(env) {
  const n = Number(env.DAILY_SEND_LIMIT || 95);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 95;
}

async function sentToday(env) {
  const row = await env.DB.prepare("SELECT count FROM send_log WHERE day = ?").bind(todayKey()).first();
  return row ? row.count : 0;
}

async function remainingToday(env) {
  return Math.max(0, dailyLimit(env) - (await sentToday(env)));
}

async function recordSends(env, n) {
  if (!n) return;
  await env.DB.prepare("INSERT INTO send_log (day, count) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET count = count + excluded.count")
    .bind(todayKey(), n).run();
}

// ── Resend ────────────────────────────────────────────────────────────────────

function dryRun(env) {
  return isTrue(env.DRY_RUN, false);
}

async function resendRequest(env, path, body, idempotencyKey) {
  if (dryRun(env)) {
    const count = Array.isArray(body) ? body.length : 1;
    console.log("[DRY_RUN] " + path + " x" + count + ": " + (Array.isArray(body) ? body.map((b) => b.to).join(", ") : body.to));
    const fake = () => ({ id: "dry_" + randomHex(8) });
    return { ok: true, status: 200, data: Array.isArray(body) ? { data: body.map(fake) } : fake() };
  }
  if (!env.RESEND_API_KEY) return { ok: false, status: 500, data: { message: "RESEND_API_KEY is not set on the Worker." } };
  const headers = { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const res = await fetch("https://api.resend.com" + path, { method: "POST", headers, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

function fromAddress(env) {
  return env.FROM_EMAIL || "Luke at Orangery <letters@orangery.pro>";
}

// ── Subscribe / confirm / unsubscribe ─────────────────────────────────────────

async function handleInterest(request, env) {
  const body = await request.json().catch(() => ({}));
  if (clean(body.website, 200)) return json({ ok: true }, 200, request, env);
  const name = clean(body.name, 80);
  const email = clean(body.email, 254).toLowerCase();
  const note = clean(body.note, 800);
  if (!name) return json({ error: "Add your name." }, 400, request, env);
  if (!EMAIL_RE.test(email)) return json({ error: "Add a real email." }, 400, request, env);

  const existing = await env.DB.prepare("SELECT emailed_at FROM interest WHERE email = ?").bind(email).first();
  const recentlyMailed = existing && existing.emailed_at && Date.now() - Date.parse(existing.emailed_at) < 6 * 60 * 60 * 1000;
  await env.DB.prepare(
    "INSERT INTO interest (email, name, note, source, created_at) VALUES (?, ?, ?, 'orangery.pro', ?) " +
    "ON CONFLICT(email) DO UPDATE SET name = excluded.name, note = excluded.note, created_at = excluded.created_at"
  ).bind(email, name, note || null, nowIso()).run();

  if (recentlyMailed) return json({ ok: true }, 200, request, env);
  const result = await resendRequest(env, "/emails", {
    from: fromAddress(env),
    to: env.REPLY_TO || "lukehaythorpe@orangery.solutions",
    reply_to: email,
    subject: "Support circle: " + name,
    text: name + " (" + email + ") is interested in the leaders' support circle.\n\n" + (note || "No note."),
    html: "<p><strong>" + escapeHtml(name) + "</strong> is interested in the leaders' support circle.</p><p>" +
      escapeHtml(email) + "</p><p>" + escapeHtml(note || "No note.") + "</p>"
  });
  if (result.ok) {
    await env.DB.prepare("UPDATE interest SET emailed_at = ? WHERE email = ?").bind(nowIso(), email).run();
  }
  return json({ ok: true }, 200, request, env);
}

async function handleSubscribe(request, env) {
  const { data, isForm } = await readBody(request);
  const respond = (body, status) => {
    if (!isForm) return json(body, status, request, env);
    const ok = status < 400;
    return htmlPage(renderPage({
      eyebrow: ok ? "Almost there" : "Hmm",
      title: ok ? "Check your inbox" : "That didn't work",
      message: ok
        ? "We've sent you an email with a link to confirm your subscription. Once you click it, you're in."
        : (body.error || "Please try again."),
      action: '<div class="actions"><a class="btn secondary" href="' + escapeHtml(siteUrl(env)) + '">Back to orangery.pro</a></div>'
    }), ok ? 200 : status);
  };

  // Honeypot: real people never fill this hidden field.
  if (clean(data.website || data.company_site, 200)) return respond({ ok: true, status: "pending" }, 200);

  const email = clean(data.email, 254).toLowerCase();
  if (!EMAIL_RE.test(email)) return respond({ error: "Please enter a valid email address." }, 400);
  const name = clean(data.name, 80);
  const source = clean(data.source, 60) || "orangery.pro";

  const existing = await env.DB.prepare("SELECT * FROM subscribers WHERE email = ?").bind(email).first();
  if (existing && existing.status === "active") return respond({ ok: true, status: "active" }, 200);

  if (existing && existing.status === "pending" && existing.confirm_sent_at &&
      Date.now() - Date.parse(existing.confirm_sent_at) < 10 * 60 * 1000) {
    return respond({ ok: true, status: "pending" }, 200);
  }

  let subscriber = existing;
  if (existing) {
    await env.DB.prepare("UPDATE subscribers SET status = 'pending', name = COALESCE(NULLIF(?, ''), name), source = ? WHERE id = ?")
      .bind(name, source, existing.id).run();
  } else {
    const token = randomHex(24);
    await env.DB.prepare("INSERT INTO subscribers (email, name, status, source, token, created_at) VALUES (?, ?, 'pending', ?, ?, ?)")
      .bind(email, name || null, source, token, nowIso()).run();
    subscriber = await env.DB.prepare("SELECT * FROM subscribers WHERE email = ?").bind(email).first();
  }

  const base = new URL(request.url).origin;
  await setSetting(env, "public_url", base);
  const sent = await sendConfirmation(env, subscriber, base);
  if (!sent.ok && sent.reason !== "budget") {
    return respond({ error: "We couldn't send the confirmation email just now. Please try again in a few minutes." }, 502);
  }
  // If today's send budget is used up, the hourly run sends the confirmation later.
  return respond({ ok: true, status: "pending" }, 200);
}

async function sendConfirmation(env, subscriber, base) {
  if ((await remainingToday(env)) <= 0) return { ok: false, reason: "budget" };
  const confirmUrl = base + "/confirm?t=" + subscriber.token;
  const html = renderConfirmEmail({
    confirmUrl,
    publicationName: publicationName(env),
    mailingAddress: env.MAILING_ADDRESS
  });
  const result = await resendRequest(env, "/emails", {
    from: fromAddress(env),
    to: subscriber.email,
    reply_to: env.REPLY_TO || undefined,
    subject: "Confirm your subscription to " + publicationName(env),
    html,
    text: "Thanks for signing up for " + publicationName(env) + ".\n\nConfirm your subscription here:\n" + confirmUrl +
      "\n\nIf you didn't sign up, ignore this email and you won't hear from us."
  });
  if (!result.ok) {
    console.error("Confirmation email failed", result.status, JSON.stringify(result.data));
    return { ok: false, reason: "error" };
  }
  await recordSends(env, 1);
  await env.DB.prepare("UPDATE subscribers SET confirm_sent_at = ? WHERE id = ?").bind(nowIso(), subscriber.id).run();
  return { ok: true };
}

async function findByToken(env, token) {
  if (!/^[a-f0-9]{16,64}$/.test(String(token || ""))) return null;
  return env.DB.prepare("SELECT * FROM subscribers WHERE token = ?").bind(token).first();
}

async function handleConfirm(url, env, ctx) {
  const sub = await findByToken(env, url.searchParams.get("t"));
  if (!sub) {
    return htmlPage(renderPage({
      eyebrow: "Hmm",
      title: "That link has expired",
      message: "We couldn't find that subscription. You can sign up again on orangery.pro.",
      action: '<div class="actions"><a class="btn" href="' + escapeHtml(siteUrl(env)) + '/letters.html">Go to the letters</a></div>'
    }), 404);
  }
  if (sub.status !== "active") {
    await env.DB.prepare("UPDATE subscribers SET status = 'active', confirmed_at = ?, unsubscribed_at = NULL WHERE id = ?")
      .bind(nowIso(), sub.id).run();
    ctx.waitUntil(sendWelcome(env, [sub.id]));
  }
  return htmlPage(renderPage({
    eyebrow: "Subscribed",
    title: "You're in.",
    message: "Thank you. The next letter will land in your inbox. Until then, the archive is a good place to start.",
    action: '<div class="actions">' +
      '<a class="btn" href="' + escapeHtml(siteUrl(env)) + '/letters.html">Read past letters</a>' +
      '<a class="btn secondary" href="https://cal.com/lukehaythorpe/30min">Book a chemistry call</a></div>'
  }));
}

async function handleUnsubscribePage(url, env) {
  const token = url.searchParams.get("t") || "";
  const deliveryId = /^[a-f0-9]{16,64}$/.test(url.searchParams.get("d") || "") ? url.searchParams.get("d") : "";
  const sub = await findByToken(env, token);
  if (!sub) {
    return htmlPage(renderPage({ eyebrow: "Hmm", title: "Link not recognised", message: "This unsubscribe link isn't valid. If you keep getting emails you don't want, just reply to one and we'll remove you." }), 404);
  }
  if (sub.status === "unsubscribed") {
    return htmlPage(renderPage({ eyebrow: "Unsubscribed", title: "You're already unsubscribed", message: "You won't receive any more letters at " + sub.email + "." }));
  }
  // A button rather than an instant unsubscribe, so email security scanners
  // that pre-open links can't unsubscribe people by accident.
  return htmlPage(renderPage({
    eyebrow: "Unsubscribe",
    title: "Leaving the letter?",
    message: "Click below and we'll stop sending " + publicationName(env) + " to " + sub.email + ". No hard feelings.",
    action: '<form method="post" action="/unsubscribe?t=' + escapeHtml(token) + (deliveryId ? "&d=" + deliveryId : "") + '" class="actions">' +
      '<button class="btn" type="submit">Unsubscribe me</button>' +
      '<a class="btn secondary" href="' + escapeHtml(siteUrl(env)) + '">Keep me subscribed</a></form>'
  }));
}

async function handleUnsubscribe(request, url, env) {
  const sub = await findByToken(env, url.searchParams.get("t"));
  const text = await request.text().catch(() => "");
  const oneClick = /List-Unsubscribe=One-Click/i.test(text);
  if (sub && sub.status !== "unsubscribed") {
    const now = nowIso();
    const deliveryId = /^[a-f0-9]{16,64}$/.test(url.searchParams.get("d") || "") ? url.searchParams.get("d") : "";
    const delivery = deliveryId
      ? await env.DB.prepare("SELECT id, issue_id FROM deliveries WHERE id = ? AND subscriber_id = ?").bind(deliveryId, sub.id).first()
      : null;
    await env.DB.prepare("UPDATE subscribers SET status = 'unsubscribed', unsubscribed_at = ?, unsubscribed_issue_id = ? WHERE id = ?")
      .bind(now, delivery ? delivery.issue_id : null, sub.id).run();
    if (delivery) await env.DB.prepare("UPDATE deliveries SET unsubscribed_at = ? WHERE id = ?").bind(now, delivery.id).run();
    // Don't send them anything still queued.
    await env.DB.prepare("UPDATE deliveries SET status = 'skipped' WHERE subscriber_id = ? AND status = 'queued'")
      .bind(sub.id).run();
  }
  if (oneClick) return new Response("Unsubscribed", { status: 200 });
  if (!sub) return htmlPage(renderPage({ eyebrow: "Hmm", title: "Link not recognised", message: "This unsubscribe link isn't valid." }), 404);
  return htmlPage(renderPage({
    eyebrow: "Unsubscribed",
    title: "You've been unsubscribed",
    message: "You won't receive any more letters at " + sub.email + ". Thanks for reading. If you ever want back in, you can sign up again on orangery.pro.",
    action: '<div class="actions"><a class="btn secondary" href="' + escapeHtml(siteUrl(env)) + '">Back to orangery.pro</a></div>'
  }));
}

// ── Public archive ────────────────────────────────────────────────────────────

function excerptOf(markdown, max) {
  const text = renderPlainText(markdown).split(/\n\s*\n/).find((p) => p.trim().length > 40) || "";
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max).replace(/\s+\S*$/, "") + "…" : flat;
}

async function handleListLetters(url, request, env) {
  const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 50));
  const { results } = await env.DB.prepare(
    "SELECT slug, title, subtitle, body_md, sent_at FROM issues WHERE status IN ('sending','sent') AND public = 1 ORDER BY sent_at DESC LIMIT ?"
  ).bind(limit).all();
  const letters = (results || []).map((row) => ({
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle,
    sentAt: row.sent_at,
    url: letterUrl(env, row.slug),
    excerpt: excerptOf(row.body_md, 220)
  }));
  const response = json({ ok: true, letters }, 200, request, env);
  response.headers.set("Cache-Control", "public, max-age=300");
  return response;
}

async function handleGetLetter(slug, request, env) {
  const row = await env.DB.prepare(
    "SELECT slug, title, subtitle, body_md, sent_at FROM issues WHERE slug = ? AND status IN ('sending','sent') AND public = 1"
  ).bind(slug).first();
  if (!row) return json({ error: "Letter not found." }, 404, request, env);
  const response = json({
    ok: true,
    letter: { slug: row.slug, title: row.title, subtitle: row.subtitle, sentAt: row.sent_at, html: renderWeb(row.body_md) }
  }, 200, request, env);
  response.headers.set("Cache-Control", "public, max-age=300");
  return response;
}

// ── Tracking ──────────────────────────────────────────────────────────────────

async function handleOpen(id, env, ctx) {
  ctx.waitUntil(env.DB.prepare(
    "UPDATE deliveries SET open_count = open_count + 1, opened_at = COALESCE(opened_at, ?) WHERE id = ?"
  ).bind(nowIso(), id).run());
  return new Response(PIXEL, {
    headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, no-cache, must-revalidate, private" }
  });
}

async function handleClick(id, index, env, ctx) {
  const row = await env.DB.prepare(
    "SELECT i.links_json, d.issue_id FROM deliveries d JOIN issues i ON i.id = d.issue_id WHERE d.id = ?"
  ).bind(id).first();
  let target = "";
  if (row) {
    try { target = JSON.parse(row.links_json || "[]")[index] || ""; } catch (_) { target = ""; }
  }
  if (!/^(https?:|mailto:)/i.test(target)) return Response.redirect(siteUrl(env), 302);
  const now = nowIso();
  ctx.waitUntil(env.DB.batch([
    env.DB.prepare(
      "UPDATE deliveries SET click_count = click_count + 1, clicked_at = COALESCE(clicked_at, ?), opened_at = COALESCE(opened_at, ?) WHERE id = ?"
    ).bind(now, now, id),
    env.DB.prepare("INSERT INTO clicks (delivery_id, issue_id, link_index, clicked_at) VALUES (?, ?, ?, ?)").bind(id, row.issue_id, index, now)
  ]));
  return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store" } });
}

// ── Resend webhook (bounces, complaints) ──────────────────────────────────────

async function verifySvix(request, rawBody, secret) {
  const id = request.headers.get("svix-id");
  const timestamp = request.headers.get("svix-timestamp");
  const signatures = request.headers.get("svix-signature");
  if (!id || !timestamp || !signatures) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 5 * 60) return false;
  const keyBytes = Uint8Array.from(atob(String(secret).replace(/^whsec_/, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(id + "." + timestamp + "." + rawBody));
  const expected = btoa(String.fromCharCode(...new Uint8Array(signed)));
  return signatures.split(" ").some((part) => {
    const sig = part.split(",")[1] || "";
    return sig.length === expected.length && timingSafeEqualStr(sig, expected);
  });
}

function timingSafeEqualStr(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function handleResendWebhook(request, env) {
  if (!env.RESEND_WEBHOOK_SECRET) return new Response("Not configured", { status: 404 });
  const raw = await request.text();
  if (!(await verifySvix(request, raw, env.RESEND_WEBHOOK_SECRET))) return new Response("Bad signature", { status: 401 });
  let event;
  try { event = JSON.parse(raw); } catch (_) { return new Response("Bad JSON", { status: 400 }); }

  const type = event && event.type;
  const status = type === "email.bounced" ? "bounced" : type === "email.complained" ? "complained" : "";
  if (!status) return new Response("Ignored", { status: 200 });

  const data = event.data || {};
  const emails = (Array.isArray(data.to) ? data.to : [data.to]).map((e) => clean(e, 254).toLowerCase()).filter(Boolean);
  for (const email of emails) {
    await env.DB.prepare(
      "UPDATE subscribers SET status = ?, unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE email = ? AND status != 'unsubscribed'"
    ).bind(status, nowIso(), email).run();
  }
  return new Response("OK", { status: 200 });
}

// ── Building and sending an issue ─────────────────────────────────────────────

// Renders the email once per issue with placeholders, so each recipient only
// needs a few string swaps (cheap enough for the Workers free plan).
// Swaps each web link for a %%LINK_n%% placeholder so clicks can be counted.
function trackLinks(html, links) {
  return html.replace(/href="([^"]+)"/g, (match, href) => {
    const decoded = href.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
    if (!/^(https?:|mailto:)/i.test(decoded) || /^mailto:/i.test(decoded)) return match;
    let index = links.indexOf(decoded);
    if (index === -1) { links.push(decoded); index = links.length - 1; }
    return 'href="%%LINK_' + index + '%%"';
  });
}

// The 5 Voices section for one reader ("" if we don't know their voice order).
function voiceHtml(order, env, links) {
  const md = voiceMarkdown(order);
  if (!md) return "";
  const html = renderEmailBody(md);
  return isTrue(env.TRACK_CLICKS, true) && links ? trackLinks(html, links) : html;
}

// Which voice order a preview or test email shows ("none" = a reader without one).
function previewVoiceOrder(value) {
  if (value === "none") return [];
  const order = parseVoiceOrder(value);
  return order.length ? order : SAMPLE_ORDER;
}

function voicePlain(order) {
  const md = voiceMarkdown(order);
  return md ? renderPlainText(md) : "";
}

function buildIssueTemplate(issue, env, links) {
  const trackClicks = isTrue(env.TRACK_CLICKS, true);
  let body = renderEmailBody(issue.body_md);
  if (trackClicks && links) {
    body = trackLinks(body, links);
    // Register the voice section's links too, so their clicks are counted.
    if (body.includes("%%VOICE%%")) voiceHtml(SAMPLE_ORDER, env, links);
  }
  return renderEmail({
    issue,
    bodyHtml: body,
    date: issue.status === "welcome" ? "" : monthLabel(issue.sent_at),
    publicationName: publicationName(env),
    webUrl: issue.public ? letterUrl(env, issue.slug) : "",
    unsubscribeUrl: "%%UNSUB%%",
    mailingAddress: env.MAILING_ADDRESS,
    trackingPixel: isTrue(env.TRACK_OPENS, true) ? "%%PIXEL%%" : ""
  });
}

function personalise(template, links, base, deliveryId, unsubscribeUrl, voice) {
  return template
    .replace(/%%VOICE%%/g, () => voice || "")
    .replace(/%%LINK_(\d+)%%/g, (_, n) => {
      if (deliveryId && base) return base + "/c/" + deliveryId + "/" + n;
      return escapeHtml(links[Number(n)] || "#");
    })
    .replace(/%%UNSUB%%/g, escapeHtml(unsubscribeUrl))
    .replace(/<img src="%%PIXEL%%"[^>]*>/g, deliveryId && base
      ? '<img src="' + base + "/o/" + deliveryId + '.gif" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px;">'
      : "");
}

function plainTextFor(issue, env, unsubscribeUrl, voiceOrder) {
  const body = renderPlainText(issue.body_md).replace(/^\{\{\s*voice\s*\}\}[ \t]*$/gim, () => voicePlain(voiceOrder)).replace(/\n{3,}/g, "\n\n");
  return issue.title + "\n" + (issue.subtitle ? issue.subtitle + "\n" : "") + "\n" +
    body + "\n\n—\n" +
    (issue.public ? "Read on the web: " + letterUrl(env, issue.slug) + "\n" : "") +
    "Unsubscribe: " + unsubscribeUrl + "\n" +
    (env.MAILING_ADDRESS ? env.MAILING_ADDRESS + "\n" : "");
}

// Why a letter can't go out yet, or "" when it can.
function sendProblem(issue, env) {
  if (!String(env.MAILING_ADDRESS || "").trim()) return "Add your mailing address first (MAILING_ADDRESS in wrangler.toml). The law requires it in every newsletter.";
  if (!env.RESEND_API_KEY && !dryRun(env)) return "RESEND_API_KEY isn't set on the Worker yet.";
  if (!clean(issue.body_md, 50)) return "This letter is empty.";
  if (!clean(issue.title, 10) || issue.title === "Untitled letter") return "Give the letter a title first. It's the email subject.";
  return "";
}

// Turns a draft or scheduled letter into queued emails for every active subscriber.
async function queueIssue(env, issue) {
  const links = [];
  const sentAt = nowIso();
  buildIssueTemplate({ ...issue, sent_at: sentAt }, env, links); // collects the links to track
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE issues SET status = 'sending', sent_at = ?, scheduled_at = NULL, links_json = ?, updated_at = ? WHERE id = ? AND status IN ('draft','scheduled')")
      .bind(sentAt, JSON.stringify(links), sentAt, issue.id),
    env.DB.prepare(
      "INSERT OR IGNORE INTO deliveries (id, issue_id, subscriber_id, status, queued_at) " +
      "SELECT lower(hex(randomblob(12))), ?, id, 'queued', ? FROM subscribers WHERE status = 'active' " +
      "AND changes() > 0" // only if this run won the claim above
    ).bind(issue.id, sentAt)
  ]);
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM deliveries WHERE issue_id = ?").bind(issue.id).first();
  await env.DB.prepare("UPDATE issues SET recipient_count = ? WHERE id = ?").bind(count.n, issue.id).run();
  return count.n;
}

async function runScheduled(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM issues WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at"
  ).bind(nowIso()).all();
  for (const issue of results || []) {
    const problem = sendProblem(issue, env);
    if (problem) {
      console.error("Scheduled letter " + issue.id + " not sent: " + problem);
      await env.DB.prepare("UPDATE issues SET status = 'draft', updated_at = ? WHERE id = ?").bind(nowIso(), issue.id).run();
      continue;
    }
    await queueIssue(env, issue);
  }
  return processQueue(env);
}

// ── Ingest (5 Voices pipeline) ────────────────────────────────────────────────

async function handleIngest(request, env, ctx) {
  const given = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!env.INGEST_TOKEN || !given || !(await sameSecret(given, env.INGEST_TOKEN))) {
    return adminJson({ error: "Not authorised." }, 401);
  }
  const { data } = await readBody(request);
  const people = Array.isArray(data.people) ? data.people.slice(0, 500) : [data];
  const source = clean(data.source, 60) || "5 Voices assessment";
  // updateOnly: just record voice orders for people already on the list
  // (used once to backfill). Never adds anyone or sends anything.
  const updateOnly = data.updateOnly === true;
  const outcome = { added: 0, already: 0, invalid: 0, voices: 0 };
  const newIds = [];
  for (const person of people) {
    const email = clean(person && person.email, 254).toLowerCase();
    if (!EMAIL_RE.test(email)) { outcome.invalid++; continue; }
    const voices = parseVoiceOrder(person.voiceOrder || person.voice_order);
    const voiceOrder = voices.length ? voices.join(",") : null;
    if (updateOnly) {
      if (voiceOrder) {
        const r = await env.DB.prepare("UPDATE subscribers SET voice_order = ? WHERE email = ?").bind(voiceOrder, email).run();
        if (r.meta && r.meta.changes) outcome.voices++;
      }
      continue;
    }
    // INSERT OR IGNORE: never re-subscribes someone who unsubscribed.
    const result = await env.DB.prepare(
      "INSERT OR IGNORE INTO subscribers (email, name, status, source, token, created_at, confirmed_at) VALUES (?, ?, 'active', ?, ?, ?, ?)"
    ).bind(email, clean(person.name, 80) || null, clean(person.source, 60) || source, randomHex(24), nowIso(), nowIso()).run();
    if (result.meta && result.meta.changes) { outcome.added++; newIds.push(result.meta.last_row_id); } else outcome.already++;
    if (voiceOrder) {
      await env.DB.prepare("UPDATE subscribers SET voice_order = ? WHERE email = ?").bind(voiceOrder, email).run();
      outcome.voices++;
    }
  }
  if (newIds.length) ctx.waitUntil(sendWelcome(env, newIds));
  return adminJson({ ok: true, ...outcome });
}

async function sameSecret(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(a))),
    crypto.subtle.digest("SHA-256", enc.encode(String(b)))
  ]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < u.length; i++) diff |= u[i] ^ v[i];
  return diff === 0;
}

// ── Welcome email ─────────────────────────────────────────────────────────────
// The welcome email is a letter with status 'welcome'. It never goes to the
// whole list or the archive; each new subscriber gets it once, when they join.

async function welcomeIssue(env) {
  return env.DB.prepare("SELECT * FROM issues WHERE status = 'welcome' ORDER BY id LIMIT 1").first();
}

// Queues the welcome for these subscribers (or, with "all", every active
// subscriber who hasn't had it) and sends what today's budget allows.
async function queueWelcome(env, subscriberIds) {
  const issue = await welcomeIssue(env);
  if (!issue) return 0;
  const links = [];
  buildIssueTemplate(issue, env, links);
  await env.DB.prepare("UPDATE issues SET links_json = ? WHERE id = ?").bind(JSON.stringify(links), issue.id).run();
  const now = nowIso();
  if (subscriberIds === "all") {
    const r = await env.DB.prepare(
      "INSERT OR IGNORE INTO deliveries (id, issue_id, subscriber_id, status, queued_at) " +
      "SELECT lower(hex(randomblob(12))), ?, id, 'queued', ? FROM subscribers WHERE status = 'active'"
    ).bind(issue.id, now).run();
    return r.meta ? r.meta.changes : 0;
  }
  const ids = (subscriberIds || []).filter((n) => Number.isInteger(n));
  if (!ids.length) return 0;
  const statements = ids.map((sid) => env.DB.prepare(
    "INSERT OR IGNORE INTO deliveries (id, issue_id, subscriber_id, status, queued_at) " +
    "SELECT lower(hex(randomblob(12))), ?, id, 'queued', ? FROM subscribers WHERE id = ? AND status = 'active'"
  ).bind(issue.id, now, sid));
  const results = await env.DB.batch(statements);
  return results.reduce((n, r) => n + ((r.meta && r.meta.changes) || 0), 0);
}

async function sendWelcome(env, subscriberIds) {
  try {
    const queued = await queueWelcome(env, subscriberIds);
    if (queued) await processQueue(env);
  } catch (error) {
    console.error("Welcome email failed", error);
  }
}

async function processQueue(env) {
  const base = await publicBase(env);
  const summary = { sent: 0, failed: 0, confirmations: 0, stoppedBy: "" };
  if (!base) { summary.stoppedBy = "no public URL yet"; return summary; }

  // Confirmation emails that couldn't go out earlier (budget) go first.
  const { results: pendingConfirms } = await env.DB.prepare(
    "SELECT * FROM subscribers WHERE status = 'pending' AND confirm_sent_at IS NULL ORDER BY created_at LIMIT 20"
  ).all();
  for (const sub of pendingConfirms || []) {
    const result = await sendConfirmation(env, sub, base);
    if (!result.ok) break;
    summary.confirmations++;
  }

  const templates = new Map();
  while (true) {
    const remaining = await remainingToday(env);
    if (remaining <= 0) { summary.stoppedBy = "daily limit"; break; }

    // Atomically claim the next batch so overlapping runs can't double-send.
    const { results: claimed } = await env.DB.prepare(
      "UPDATE deliveries SET status = 'sending' WHERE id IN (" +
      "SELECT id FROM deliveries WHERE status = 'queued' ORDER BY queued_at, id LIMIT ?" +
      ") RETURNING id, issue_id, subscriber_id"
    ).bind(Math.min(BATCH_SIZE, remaining)).all();
    if (!claimed || !claimed.length) break;

    const subIds = [...new Set(claimed.map((c) => c.subscriber_id))];
    const { results: subs } = await env.DB.prepare(
      "SELECT id, email, status, token, voice_order FROM subscribers WHERE id IN (" + subIds.map(() => "?").join(",") + ")"
    ).bind(...subIds).all();
    const subById = new Map((subs || []).map((s) => [s.id, s]));

    const payloads = [];
    const sendable = [];
    const skipped = [];
    for (const delivery of claimed) {
      const sub = subById.get(delivery.subscriber_id);
      if (!sub || sub.status !== "active") { skipped.push(delivery.id); continue; }

      if (!templates.has(delivery.issue_id)) {
        const issue = await env.DB.prepare("SELECT * FROM issues WHERE id = ?").bind(delivery.issue_id).first();
        const links = JSON.parse(issue.links_json || "[]");
        templates.set(delivery.issue_id, { issue, links, html: buildIssueTemplate(issue, env, links) });
      }
      const { issue, links, html } = templates.get(delivery.issue_id);
      const unsubscribeUrl = base + "/unsubscribe?t=" + sub.token + "&d=" + delivery.id;
      payloads.push({
        from: fromAddress(env),
        to: sub.email,
        reply_to: env.REPLY_TO || undefined,
        subject: issue.title,
        html: personalise(html, links, base, delivery.id, unsubscribeUrl, html.includes("%%VOICE%%") ? voiceHtml(sub.voice_order, env, links) : ""),
        text: plainTextFor(issue, env, unsubscribeUrl, sub.voice_order),
        headers: {
          "List-Unsubscribe": "<" + unsubscribeUrl + ">",
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
        }
      });
      sendable.push(delivery.id);
    }

    if (skipped.length) {
      await env.DB.prepare("UPDATE deliveries SET status = 'skipped' WHERE id IN (" + skipped.map(() => "?").join(",") + ")")
        .bind(...skipped).run();
    }
    if (!payloads.length) continue;

    let result;
    try {
      result = await resendRequest(env, "/emails/batch", payloads);
    } catch (error) {
      result = { ok: false, status: 0, data: { message: error.message } };
    }

    const now = nowIso();
    if (result.ok) {
      const ids = (result.data && Array.isArray(result.data.data)) ? result.data.data : [];
      await env.DB.batch(sendable.map((id, i) => env.DB.prepare(
        "UPDATE deliveries SET status = 'sent', sent_at = ?, resend_id = ?, error = NULL WHERE id = ?"
      ).bind(now, ids[i] ? ids[i].id : null, id)));
      await recordSends(env, sendable.length);
      summary.sent += sendable.length;
    } else {
      const message = clean((result.data && (result.data.message || result.data.name)) || ("HTTP " + result.status), 300);
      const retryable = result.status === 0 || result.status === 429 || result.status >= 500;
      await env.DB.prepare(
        "UPDATE deliveries SET status = ?, error = ? WHERE id IN (" + sendable.map(() => "?").join(",") + ")"
      ).bind(retryable ? "queued" : "failed", message, ...sendable).run();
      if (retryable) { summary.stoppedBy = "Resend said: " + message; break; }
      summary.failed += sendable.length;
    }
  }

  // Issues with nothing left to send are finished.
  await env.DB.prepare(
    "UPDATE issues SET status = 'sent' WHERE status = 'sending' AND NOT EXISTS (" +
    "SELECT 1 FROM deliveries d WHERE d.issue_id = issues.id AND d.status IN ('queued','sending'))"
  ).run();

  return summary;
}

// ── Studio API (admin) ────────────────────────────────────────────────────────

async function isAdmin(request, env) {
  const header = request.headers.get("Authorization") || "";
  const given = header.replace(/^Bearer\s+/i, "");
  if (!env.ADMIN_TOKEN || !given) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(env.ADMIN_TOKEN))
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function uniqueSlug(env, title, excludeId) {
  const baseSlug = slugify(title);
  let slug = baseSlug;
  for (let n = 2; n < 200; n++) {
    const row = await env.DB.prepare("SELECT id FROM issues WHERE slug = ? AND id != ?").bind(slug, excludeId || 0).first();
    if (!row) return slug;
    slug = baseSlug + "-" + n;
  }
  return baseSlug + "-" + randomHex(3);
}

async function issueWithStats(env, id) {
  const issue = await env.DB.prepare("SELECT * FROM issues WHERE id = ?").bind(id).first();
  if (!issue) return null;
  const stats = await env.DB.prepare(
    "SELECT " +
    "SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) AS sent, " +
    "SUM(CASE WHEN status IN ('queued','sending') THEN 1 ELSE 0 END) AS waiting, " +
    "SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed, " +
    "SUM(CASE WHEN opened_at IS NOT NULL THEN 1 ELSE 0 END) AS opened, " +
    "SUM(CASE WHEN clicked_at IS NOT NULL THEN 1 ELSE 0 END) AS clicked " +
    "FROM deliveries WHERE issue_id = ?"
  ).bind(id).first();
  return { ...issue, stats: {
    sent: stats.sent || 0, waiting: stats.waiting || 0, failed: stats.failed || 0,
    opened: stats.opened || 0, clicked: stats.clicked || 0
  } };
}

async function handleAdmin(path, request, env, ctx) {
  if (!(await isAdmin(request, env))) return adminJson({ error: "Not signed in. Check your studio password." }, 401);

  // Remember our public URL for the hourly run and for tracking links.
  const base = new URL(request.url).origin;
  ctx.waitUntil(setSetting(env, "public_url", base));
  const method = request.method;
  const body = method === "POST" || method === "PUT" || method === "PATCH" ? (await readBody(request)).data : {};

  if (path === "/admin/overview" && method === "GET") {
    const { results: counts } = await env.DB.prepare("SELECT status, COUNT(*) AS n FROM subscribers GROUP BY status").all();
    const byStatus = { active: 0, pending: 0, unsubscribed: 0, bounced: 0, complained: 0 };
    for (const row of counts || []) byStatus[row.status] = row.n;
    const used = await sentToday(env);
    const next = await env.DB.prepare("SELECT id, title, scheduled_at FROM issues WHERE status = 'scheduled' ORDER BY scheduled_at LIMIT 1").first();
    return adminJson({
      nextScheduled: next || null,
      subscribers: byStatus,
      budget: { used, limit: dailyLimit(env), remaining: Math.max(0, dailyLimit(env) - used) },
      settings: {
        from: fromAddress(env),
        replyTo: env.REPLY_TO || "",
        mailingAddressSet: Boolean(String(env.MAILING_ADDRESS || "").trim()),
        resendKeySet: Boolean(env.RESEND_API_KEY) || dryRun(env),
        dryRun: dryRun(env),
        siteUrl: siteUrl(env)
      }
    });
  }

  // Issues
  if (path === "/admin/issues" && method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, slug, title, subtitle, status, public, recipient_count, created_at, updated_at, sent_at, scheduled_at FROM issues ORDER BY COALESCE(sent_at, scheduled_at, updated_at) DESC"
    ).all();
    const withStats = [];
    for (const row of results || []) {
      if (row.status === "draft" || row.status === "scheduled") { withStats.push(row); continue; }
      withStats.push(await issueWithStats(env, row.id));
    }
    return adminJson({ issues: withStats.map(stripBody) });
  }

  if (path === "/admin/issues" && method === "POST") {
    const title = clean(body.title, 200) || "Untitled letter";
    const now = nowIso();
    const slug = await uniqueSlug(env, body.slug || title, 0);
    const result = await env.DB.prepare(
      "INSERT INTO issues (slug, title, subtitle, preheader, body_md, public, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(slug, title, clean(body.subtitle, 300), clean(body.preheader, 200), String(body.body_md || ""),
      body.public === false ? 0 : 1, now, now).run();
    return adminJson({ issue: await issueWithStats(env, result.meta.last_row_id) }, 201);
  }

  const issueMatch = path.match(/^\/admin\/issues\/(\d+)(?:\/(test|send|retry|schedule|unschedule|welcome-existing))?$/);
  if (issueMatch) {
    const id = Number(issueMatch[1]);
    const action = issueMatch[2] || "";
    const issue = await env.DB.prepare("SELECT * FROM issues WHERE id = ?").bind(id).first();
    if (!issue) return adminJson({ error: "Letter not found." }, 404);

    if (!action && method === "GET") {
      const full = await issueWithStats(env, id);
      if (issue.status === "welcome") {
        const row = await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM subscribers s WHERE s.status = 'active' AND NOT EXISTS " +
          "(SELECT 1 FROM deliveries d WHERE d.issue_id = ? AND d.subscriber_id = s.id)"
        ).bind(id).first();
        full.welcomeMissing = row ? row.n : 0;
      }
      return adminJson({ issue: full });
    }

    if (action === "welcome-existing" && method === "POST") {
      if (issue.status !== "welcome") return adminJson({ error: "That isn't the welcome email." }, 400);
      const problem = sendProblem(issue, env);
      if (problem) return adminJson({ error: problem }, 400);
      const queued = await queueWelcome(env, "all");
      const summary = await processQueue(env);
      return adminJson({ ok: true, queued, summary, issue: await issueWithStats(env, id) });
    }

    if (issue.status === "welcome" && (action === "send" || action === "schedule")) {
      return adminJson({ error: "This is your welcome email. It goes to each new subscriber automatically." }, 400);
    }

    if (!action && method === "PUT") {
      const isDraft = issue.status === "draft" || issue.status === "scheduled" || issue.status === "welcome";
      // After sending, only the archive settings and typo-level text fixes are allowed.
      const title = body.title != null ? clean(body.title, 200) || issue.title : issue.title;
      const slug = isDraft && body.slug != null ? await uniqueSlug(env, body.slug || title, id) : issue.slug;
      await env.DB.prepare(
        "UPDATE issues SET title = ?, subtitle = ?, preheader = ?, body_md = ?, slug = ?, public = ?, updated_at = ? WHERE id = ?"
      ).bind(
        title,
        body.subtitle != null ? clean(body.subtitle, 300) : issue.subtitle,
        body.preheader != null ? clean(body.preheader, 200) : issue.preheader,
        body.body_md != null ? String(body.body_md) : issue.body_md,
        slug,
        body.public == null ? issue.public : (body.public ? 1 : 0),
        nowIso(),
        id
      ).run();
      return adminJson({ issue: await issueWithStats(env, id) });
    }

    if (!action && method === "DELETE") {
      if (issue.status === "welcome") return adminJson({ error: "The welcome email can't be deleted, but you can edit it any time." }, 400);
      if (issue.status === "scheduled") return adminJson({ error: "Unschedule this letter before deleting it." }, 400);
      if (issue.status !== "draft") return adminJson({ error: "Sent letters can't be deleted. You can hide them from the archive instead." }, 400);
      await env.DB.prepare("DELETE FROM issues WHERE id = ?").bind(id).run();
      return adminJson({ ok: true });
    }

    if (action === "test" && method === "POST") {
      const to = clean(body.to, 254).toLowerCase() || clean(env.REPLY_TO, 254).toLowerCase();
      if (!EMAIL_RE.test(to)) return adminJson({ error: "Add a valid email address for the test." }, 400);
      if ((await remainingToday(env)) <= 0) return adminJson({ error: "Today's send limit is used up. Try again tomorrow." }, 429);
      const preview = { ...issue, sent_at: issue.sent_at || nowIso() };
      const links = [];
      const sampleVoice = previewVoiceOrder(body.voice_order);
      const html = personalise(buildIssueTemplate(preview, env, links), links, "", "", siteUrl(env) + "#unsubscribe-preview", voiceHtml(sampleVoice, env, links));
      const result = await resendRequest(env, "/emails", {
        from: fromAddress(env),
        to,
        reply_to: env.REPLY_TO || undefined,
        subject: "[Test] " + issue.title,
        html,
        text: plainTextFor(preview, env, "(unsubscribe link appears here)", sampleVoice)
      });
      if (!result.ok) return adminJson({ error: "Resend said: " + clean((result.data && result.data.message) || result.status, 300) }, 502);
      await recordSends(env, 1);
      return adminJson({ ok: true, to });
    }

    if (action === "send" && method === "POST") {
      if (!["draft", "scheduled"].includes(issue.status)) return adminJson({ error: "This letter has already been sent." }, 400);
      const problem = sendProblem(issue, env);
      if (problem) return adminJson({ error: problem }, 400);
      const queued = await queueIssue(env, issue);
      const summary = await processQueue(env);
      return adminJson({ ok: true, queued, summary, issue: await issueWithStats(env, id) });
    }

    if (action === "schedule" && method === "POST") {
      if (!["draft", "scheduled"].includes(issue.status)) return adminJson({ error: "This letter has already been sent." }, 400);
      const problem = sendProblem(issue, env);
      if (problem) return adminJson({ error: problem }, 400);
      const at = Date.parse(body.at);
      if (!Number.isFinite(at)) return adminJson({ error: "Pick a date and time." }, 400);
      if (at < Date.now() + 60 * 1000) return adminJson({ error: "Pick a time in the future." }, 400);
      if (at > Date.now() + 366 * 24 * 3600 * 1000) return adminJson({ error: "Pick a time within the next year." }, 400);
      await env.DB.prepare("UPDATE issues SET status = 'scheduled', scheduled_at = ?, updated_at = ? WHERE id = ?")
        .bind(new Date(at).toISOString(), nowIso(), id).run();
      return adminJson({ ok: true, issue: await issueWithStats(env, id) });
    }

    if (action === "unschedule" && method === "POST") {
      await env.DB.prepare("UPDATE issues SET status = 'draft', scheduled_at = NULL, updated_at = ? WHERE id = ? AND status = 'scheduled'")
        .bind(nowIso(), id).run();
      return adminJson({ ok: true, issue: await issueWithStats(env, id) });
    }

    if (action === "retry" && method === "POST") {
      await env.DB.prepare("UPDATE deliveries SET status = 'queued', error = NULL WHERE issue_id = ? AND status = 'failed'").bind(id).run();
      await env.DB.prepare("UPDATE issues SET status = 'sending' WHERE id = ? AND status = 'sent'").bind(id).run();
      const summary = await processQueue(env);
      return adminJson({ ok: true, summary, issue: await issueWithStats(env, id) });
    }
  }

  if (path === "/admin/preview" && method === "POST") {
    const issue = {
      title: clean(body.title, 200) || "Untitled letter",
      subtitle: clean(body.subtitle, 300),
      preheader: clean(body.preheader, 200),
      body_md: String(body.body_md || ""),
      slug: "preview",
      status: body.status === "welcome" ? "welcome" : "draft",
      public: body.status === "welcome" || body.public === false ? 0 : 1,
      sent_at: body.sent_at || nowIso()
    };
    const links = [];
    const sampleVoice = previewVoiceOrder(body.voice_order);
    const html = personalise(buildIssueTemplate(issue, env, links), links, "", "", "#", voiceHtml(sampleVoice, env, links));
    return adminJson({ html });
  }

  if (path === "/admin/analytics" && method === "GET") {
    return adminJson(await analytics(env, new URL(request.url)));
  }

  if (path === "/admin/process-queue" && method === "POST") {
    return adminJson({ ok: true, summary: await processQueue(env) });
  }

  // Subscribers
  if (path === "/admin/subscribers" && method === "GET") {
    const url = new URL(request.url);
    const status = clean(url.searchParams.get("status"), 20);
    const q = clean(url.searchParams.get("q"), 100).toLowerCase();
    const where = [];
    const binds = [];
    if (status) { where.push("status = ?"); binds.push(status); }
    if (q) { where.push("(email LIKE ? OR LOWER(COALESCE(name,'')) LIKE ?)"); binds.push("%" + q + "%", "%" + q + "%"); }
    const { results } = await env.DB.prepare(
      "SELECT id, email, name, status, source, voice_order, created_at, confirmed_at, unsubscribed_at FROM subscribers" +
      (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY created_at DESC LIMIT 1000"
    ).bind(...binds).all();
    return adminJson({ subscribers: results || [] });
  }

  if (path === "/admin/subscribers/export" && method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT email, name, status, source, voice_order, created_at, confirmed_at, unsubscribed_at FROM subscribers ORDER BY created_at"
    ).all();
    const cols = ["email", "name", "status", "source", "voice_order", "created_at", "confirmed_at", "unsubscribed_at"];
    const csvCell = (v) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const csv = [cols.join(",")].concat((results || []).map((r) => cols.map((c) => csvCell(r[c])).join(","))).join("\n");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="orangery-subscribers-' + todayKey() + '.csv"',
        "Cache-Control": "no-store"
      }
    });
  }

  if (path === "/admin/subscribers/import" && method === "POST") {
    // For moving an existing, already-opted-in list (e.g. a beehiiv export).
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 5000) : [];
    const source = clean(body.source, 60) || "import";
    let added = 0;
    let skipped = 0;
    let invalid = 0;
    const seen = new Set();
    const statements = [];
    for (const row of rows) {
      const email = clean(row && row.email, 254).toLowerCase();
      if (!EMAIL_RE.test(email)) { invalid++; continue; }
      if (seen.has(email)) { skipped++; continue; }
      seen.add(email);
      const created = row.created_at && !Number.isNaN(Date.parse(row.created_at)) ? new Date(row.created_at).toISOString() : nowIso();
      statements.push(env.DB.prepare(
        "INSERT OR IGNORE INTO subscribers (email, name, status, source, token, created_at, confirmed_at) VALUES (?, ?, 'active', ?, ?, ?, ?)"
      ).bind(email, clean(row.name, 80) || null, source, randomHex(24), created, nowIso()));
    }
    for (let i = 0; i < statements.length; i += 50) {
      const results = await env.DB.batch(statements.slice(i, i + 50));
      for (const r of results) {
        if (r.meta && r.meta.changes) added++; else skipped++;
      }
    }
    return adminJson({ ok: true, added, skipped, invalid });
  }

  const subMatch = path.match(/^\/admin\/subscribers\/(\d+)$/);
  if (subMatch) {
    const id = Number(subMatch[1]);
    if (method === "PATCH") {
      const status = clean(body.status, 20);
      if (!["active", "unsubscribed"].includes(status)) return adminJson({ error: "Status can be active or unsubscribed." }, 400);
      await env.DB.prepare(
        "UPDATE subscribers SET status = ?, unsubscribed_at = CASE WHEN ? = 'unsubscribed' THEN ? ELSE NULL END, confirmed_at = COALESCE(confirmed_at, CASE WHEN ? = 'active' THEN ? END) WHERE id = ?"
      ).bind(status, status, nowIso(), status, nowIso(), id).run();
      return adminJson({ ok: true });
    }
    if (method === "DELETE") {
      // Full erasure, for anyone who asks to be forgotten.
      await env.DB.batch([
        env.DB.prepare("DELETE FROM deliveries WHERE subscriber_id = ?").bind(id),
        env.DB.prepare("DELETE FROM subscribers WHERE id = ?").bind(id)
      ]);
      return adminJson({ ok: true });
    }
  }

  return adminJson({ error: "Not found" }, 404);
}

// ── Analytics ─────────────────────────────────────────────────────────────────
// Raw-ish data; the studio buckets it by day in the viewer's own time zone.

async function analytics(env, url) {
  const days = Math.max(0, Math.min(3650, Number(url.searchParams.get("days")) || 28));
  const now = Date.now();
  const start = days ? new Date(now - days * 86400000).toISOString() : "0000";
  const prevStart = days ? new Date(now - 2 * days * 86400000).toISOString() : "0000";

  const [active, activeAtStart, joins, unsubs, letters, sources, welcome] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM subscribers WHERE status = 'active'").first(),
    env.DB.prepare(
      "SELECT COUNT(*) AS n FROM subscribers WHERE status != 'pending' AND created_at <= ? " +
      "AND (unsubscribed_at IS NULL OR unsubscribed_at > ?)"
    ).bind(start, start).first(),
    env.DB.prepare("SELECT created_at AS at, source FROM subscribers WHERE status != 'pending' AND created_at >= ? ORDER BY created_at").bind(start).all(),
    env.DB.prepare("SELECT unsubscribed_at AS at FROM subscribers WHERE unsubscribed_at IS NOT NULL AND unsubscribed_at >= ? ORDER BY unsubscribed_at").bind(start).all(),
    env.DB.prepare(
      "SELECT i.id, i.title, i.slug, i.sent_at, i.links_json, " +
      "SUM(CASE WHEN d.status = 'sent' THEN 1 ELSE 0 END) AS sent, " +
      "SUM(CASE WHEN d.opened_at IS NOT NULL THEN 1 ELSE 0 END) AS opened, " +
      "SUM(CASE WHEN d.clicked_at IS NOT NULL THEN 1 ELSE 0 END) AS clicked, " +
      "SUM(CASE WHEN d.unsubscribed_at IS NOT NULL THEN 1 ELSE 0 END) AS unsubscribed " +
      "FROM issues i LEFT JOIN deliveries d ON d.issue_id = i.id " +
      "WHERE i.status IN ('sending','sent') GROUP BY i.id ORDER BY i.sent_at DESC LIMIT 60"
    ).all(),
    env.DB.prepare("SELECT COALESCE(source, 'unknown') AS source, COUNT(*) AS n FROM subscribers WHERE status = 'active' GROUP BY 1 ORDER BY n DESC").all(),
    env.DB.prepare(
      "SELECT COUNT(*) AS sent, SUM(CASE WHEN d.opened_at IS NOT NULL THEN 1 ELSE 0 END) AS opened, " +
      "SUM(CASE WHEN d.clicked_at IS NOT NULL THEN 1 ELSE 0 END) AS clicked " +
      "FROM deliveries d JOIN issues i ON i.id = d.issue_id WHERE i.status = 'welcome' AND d.status = 'sent'"
    ).first()
  ]);

  const letterRows = (letters.results || []).map((r) => ({
    id: r.id, title: r.title, slug: r.slug, sentAt: r.sent_at,
    sent: r.sent || 0, opened: r.opened || 0, clicked: r.clicked || 0, unsubscribed: r.unsubscribed || 0
  }));

  let topLinks = [];
  const last = (letters.results || [])[0];
  if (last) {
    const { results } = await env.DB.prepare(
      "SELECT link_index, COUNT(*) AS clicks, COUNT(DISTINCT delivery_id) AS people FROM clicks WHERE issue_id = ? GROUP BY link_index ORDER BY people DESC, clicks DESC"
    ).bind(last.id).all();
    let links = [];
    try { links = JSON.parse(last.links_json || "[]"); } catch (_) { links = []; }
    topLinks = (results || []).map((r) => ({ url: links[r.link_index] || "", clicks: r.clicks, people: r.people }));
  }

  return {
    days,
    start: days ? start : null,
    prevStart: days ? prevStart : null,
    subscribers: { active: active.n, activeAtStart: activeAtStart.n },
    joins: joins.results || [],
    unsubscribes: (unsubs.results || []).map((r) => r.at),
    letters: letterRows,
    topLinks,
    sources: sources.results || [],
    welcome: { sent: welcome.sent || 0, opened: welcome.opened || 0, clicked: welcome.clicked || 0 }
  };
}

function stripBody(issue) {
  if (!issue) return issue;
  const { body_md, links_json, ...rest } = issue;
  return rest;
}
