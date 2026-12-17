// Leader Greenhouse preview API. One fictional cohort, one workshop.
// Journal text is returned only to the member who wrote it.

const FACILITATOR = {
  id: "luke",
  email: "luke@orangery.pro",
  name: "Luke Haythorpe",
  role: "facilitator"
};

const PASSWORD_ITERS = 100000;

const DEFAULT_WORKSHOP = {
  title: "Where are you now?",
  monthLabel: "January 2027",
  objective: "Meet the cohort, name where you are, and leave with one commitment you will actually try.",
  startsAt: "2027-01-14T17:00:00.000Z",
  durationMinutes: 120,
  callUrl: "",
  published: false,
  emailSubject: "Your January commitment is still waiting",
  emailIntro: "Halfway through the month. This is the line you wrote in the workshop. You don't need a new plan. Try this one.",
  sections: [
    {
      id: "hopes",
      title: "Goals and hopes",
      prompt: "Why are you in this cohort, and what do you hope is different by the end?"
    },
    {
      id: "peace",
      title: "Peace Index",
      prompt: "Where do you have real peace in your leadership right now, and where is it thin?"
    },
    {
      id: "gains",
      title: "70:30 · gains and drains",
      prompt: "What gives you energy in the role, and what drains it? What would a small shift toward the gains look like?"
    },
    {
      id: "commitment",
      title: "This month's commitment",
      prompt: "One thing you will try before we meet again. Write it as a sentence you could text someone."
    }
  ]
};

export async function handleGreenhouse(path, method, request, env) {
  if (!env.DB) {
    return json({ error: "Greenhouse storage is not available on this worker." }, 500);
  }
  await ensureGreenhouse(env);

  if (path === "/greenhouse/login" && method === "POST") return login(request, env);
  if (path === "/greenhouse/me" && method === "GET") return me(request, env);
  if (path === "/greenhouse/checkout" && method === "POST") return startCoachingCheckout(request, env);
  if (path === "/greenhouse/checkout/complete" && method === "POST") return completeCoachingCheckout(request, env);
  if (path === "/greenhouse/stripe/webhook" && method === "POST") return coachingStripeWebhook(request, env);

  const user = await userFrom(request, env);
  if (!user) return json({ error: "Sign in required." }, 401);

  if (path === "/greenhouse/workshop" && method === "GET") return json({ ok: true, workshop: await workshopFor(user, env) });
  if (path === "/greenhouse/workshop" && method === "PUT") return saveWorkshop(request, env, user);
  if (path === "/greenhouse/journal" && method === "GET") return getJournal(env, user);
  if (path === "/greenhouse/journal" && method === "PUT") return saveJournal(request, env, user);
  if (path === "/greenhouse/checkin" && method === "POST") return checkIn(env, user);
  if (path === "/greenhouse/roster" && method === "GET") return roster(env, user);
  if (path === "/greenhouse/members" && method === "POST") return addMember(request, env, user);
  if (path === "/greenhouse/members/remove" && method === "POST") return removeMember(request, env, user);
  if (path === "/greenhouse/password" && method === "POST") return changePassword(request, env, user);
  if (path === "/greenhouse/midpoint" && method === "POST") return midpoint(request, env, user);
  if (path === "/greenhouse/cal" && method === "GET") return calStatus(env, user);
  if (path === "/greenhouse/cal" && method === "POST") return useCalEvent(request, env, user);
  if (path === "/greenhouse/room" && method === "POST") return roomPass(env, user);
  if (path === "/greenhouse/peace" && method === "POST") return savePeace(request, env, user);
  if (path === "/greenhouse/tools.pdf" && method === "GET") return toolsPdf(env, user);
  if (path === "/greenhouse/tool-notes" && method === "GET") return getToolNotes(env, user);
  if (path === "/greenhouse/tool-notes" && method === "PUT") return saveToolNote(request, env, user);
  if (path === "/greenhouse/coaching" && method === "GET") return coachingStatus(env, user);
  if (path === "/greenhouse/coaching/event" && method === "POST") return chooseCoachingEvent(request, env, user);
  if (path === "/greenhouse/coaching/member" && method === "PUT") return saveCoachingPlan(request, env, user);
  if (path === "/greenhouse/coaching/cancel" && method === "POST") return cancelCoachingSession(request, env, user);
  if (path === "/greenhouse/session/checkout" && method === "POST") return startSessionCheckout(request, env, user);

  return json({ error: "Not found" }, 404);
}

async function ensureGreenhouse(env) {
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS gh_users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL, password TEXT NOT NULL, token TEXT, created_at TEXT NOT NULL)"
  ).run();
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS gh_workshop (id INTEGER PRIMARY KEY CHECK (id = 1), data_json TEXT NOT NULL, updated_at TEXT NOT NULL)"
  ).run();
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS gh_journal (user_id TEXT PRIMARY KEY, data_json TEXT NOT NULL, updated_at TEXT NOT NULL)"
  ).run();
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS gh_checkins (user_id TEXT PRIMARY KEY, checked_in_at TEXT NOT NULL)"
  ).run();
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS gh_coaching (user_id TEXT PRIMARY KEY, plan TEXT NOT NULL DEFAULT 'monthly', starts_on TEXT NOT NULL, sessions_included INTEGER NOT NULL DEFAULT 4, cancelled_on TEXT, updated_at TEXT NOT NULL)"
  ).run();
  for (const column of ["stripe_customer_id TEXT", "stripe_subscription_id TEXT"]) {
    try {
      await env.DB.prepare("ALTER TABLE gh_coaching ADD COLUMN " + column).run();
    } catch (error) {
      // The column is already there.
    }
  }
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS gh_session_purchase (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL)"
  ).run();

  const facilitator = await env.DB.prepare("SELECT id FROM gh_users WHERE role = 'facilitator' LIMIT 1").first();
  if (!facilitator) {
    const password = String(env.GREENHOUSE_FACILITATOR_PASSWORD || "").trim();
    if (password) {
      const now = new Date().toISOString();
      await env.DB.prepare(
        "INSERT INTO gh_users (id, email, name, role, password, token, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)"
      ).bind(FACILITATOR.id, FACILITATOR.email, FACILITATOR.name, FACILITATOR.role, await hashPassword(password), now).run();
    }
  }
  const workshop = await env.DB.prepare("SELECT id FROM gh_workshop WHERE id = 1").first();
  if (!workshop) {
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO gh_workshop (id, data_json, updated_at) VALUES (1, ?, ?)"
    ).bind(JSON.stringify(DEFAULT_WORKSHOP), now).run();
  }
}

function bytesToB64(bytes) {
  let text = "";
  for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
  return btoa(text);
}

function b64ToBytes(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function sameBytes(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

function isHashedPassword(stored) {
  return typeof stored === "string" && stored.startsWith("pbkdf2-sha256$");
}

async function pbkdf2Bits(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2Bits(password, salt, PASSWORD_ITERS);
  return "pbkdf2-sha256$" + PASSWORD_ITERS + "$" + bytesToB64(salt) + "$" + bytesToB64(hash);
}

async function passwordMatches(stored, password) {
  if (!isHashedPassword(stored)) return stored === password;
  const parts = String(stored).split("$");
  if (parts.length !== 4) return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < PASSWORD_ITERS) return false;
  let salt;
  let expected;
  try {
    salt = b64ToBytes(parts[2]);
    expected = b64ToBytes(parts[3]);
  } catch (error) {
    return false;
  }
  const actual = await pbkdf2Bits(password, salt, iterations);
  return sameBytes(actual, expected);
}

async function login(request, env) {
  const body = await request.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const user = await env.DB.prepare("SELECT * FROM gh_users WHERE email = ?").bind(email).first();
  if (!user || !(await passwordMatches(user.password, password))) return json({ error: "Those details don't match." }, 401);
  const token = crypto.randomUUID().replace(/-/g, "");
  if (isHashedPassword(user.password)) {
    await env.DB.prepare("UPDATE gh_users SET token = ? WHERE id = ?").bind(token, user.id).run();
  } else {
    await env.DB.prepare("UPDATE gh_users SET token = ?, password = ? WHERE id = ?").bind(token, await hashPassword(password), user.id).run();
  }
  return json({
    ok: true,
    token,
    user: publicUser(user)
  });
}

async function me(request, env) {
  const user = await userFrom(request, env);
  if (!user) return json({ error: "Sign in required." }, 401);
  return json({ ok: true, user: publicUser(user) });
}

async function userFrom(request, env) {
  const header = request.headers.get("Authorization") || "";
  let token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    const path = new URL(request.url).pathname.replace(/\/+$/, "");
    if (path === "/greenhouse/tools.pdf") {
      token = (new URL(request.url).searchParams.get("token") || "").trim();
    }
  }
  if (!token) return null;
  return env.DB.prepare("SELECT * FROM gh_users WHERE token = ?").bind(token).first();
}

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

async function loadWorkshop(env) {
  const row = await env.DB.prepare("SELECT data_json FROM gh_workshop WHERE id = 1").first();
  if (!row) return { ...DEFAULT_WORKSHOP };
  try {
    return JSON.parse(row.data_json);
  } catch (_) {
    return { ...DEFAULT_WORKSHOP };
  }
}

async function workshopFor(user, env) {
  let workshop = await loadWorkshop(env);
  if (workshop.calEventTypeId && env.CAL_API_KEY) {
    try {
      const resolved = await resolveEventLink(env, workshop.calEventTypeId);
      if (resolved.url && resolved.url !== workshop.callUrl) {
        workshop = {
          ...workshop,
          callUrl: resolved.url,
          callSource: resolved.source,
          calEventTitle: resolved.title || workshop.calEventTitle || ""
        };
        await env.DB.prepare("UPDATE gh_workshop SET data_json = ?, updated_at = ? WHERE id = 1")
          .bind(JSON.stringify(workshop), new Date().toISOString()).run();
      }
    } catch (_) {}
  }
  if (user.role === "facilitator" || workshop.published) return workshop;
  return { published: false, title: workshop.title || "This month's workshop" };
}

async function saveWorkshop(request, env, user) {
  if (user.role !== "facilitator") return json({ error: "Only the facilitator can edit the workshop." }, 403);
  const body = await request.json().catch(() => ({}));
  const current = await loadWorkshop(env);
  const next = {
    ...current,
    title: clip(body.title, 140) || current.title,
    monthLabel: clip(body.monthLabel, 40) || current.monthLabel,
    objective: clip(body.objective, 400) || current.objective,
    startsAt: clip(body.startsAt, 40) || current.startsAt,
    durationMinutes: Math.max(30, Math.min(240, Number(body.durationMinutes) || current.durationMinutes || 120)),
    callUrl: clip(body.callUrl, 400),
    calEventTypeId: clip(body.callUrl, 400) === (current.callUrl || "") ? (current.calEventTypeId || null) : null,
    callSource: clip(body.callUrl, 400) === (current.callUrl || "") ? (current.callSource || "") : "manual",
    emailSubject: clip(body.emailSubject, 140) || current.emailSubject,
    emailIntro: clip(body.emailIntro, 600) || current.emailIntro,
    published: Boolean(body.published)
  };
  await env.DB.prepare("UPDATE gh_workshop SET data_json = ?, updated_at = ? WHERE id = 1")
    .bind(JSON.stringify(next), new Date().toISOString()).run();
  return json({ ok: true, workshop: next });
}

async function getJournal(env, user) {
  if (user.role !== "member") return json({ error: "Journal entries stay with the member." }, 403);
  const journal = await readJournal(env, user.id);
  const checkin = await env.DB.prepare("SELECT checked_in_at FROM gh_checkins WHERE user_id = ?").bind(user.id).first();
  return json({ ok: true, journal, checkedInAt: checkin ? checkin.checked_in_at : null });
}

async function saveJournal(request, env, user) {
  if (user.role !== "member") return json({ error: "Only a member can save a journal." }, 403);
  const body = await request.json().catch(() => ({}));
  const incoming = body.entries && typeof body.entries === "object" ? body.entries : {};
  const entries = {};
  Object.keys(incoming).forEach((key) => {
    entries[String(key).slice(0, 40)] = clip(incoming[key], 4000);
  });
  const current = await readJournal(env, user.id);
  const journal = { entries, peaceHistory: current.peaceHistory || [], toolNotes: current.toolNotes || {}, updatedAt: new Date().toISOString() };
  await env.DB.prepare(
    "INSERT INTO gh_journal (user_id, data_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at"
  ).bind(user.id, JSON.stringify(journal), journal.updatedAt).run();
  return json({ ok: true, journal });
}

async function readJournal(env, userId) {
  const row = await env.DB.prepare("SELECT data_json FROM gh_journal WHERE user_id = ?").bind(userId).first();
  if (!row) return { entries: {}, peaceHistory: [], toolNotes: {}, updatedAt: null };
  try {
    const parsed = JSON.parse(row.data_json);
    return {
      entries: parsed.entries || {},
      peaceHistory: Array.isArray(parsed.peaceHistory) ? parsed.peaceHistory : [],
      toolNotes: parsed.toolNotes && typeof parsed.toolNotes === "object" ? parsed.toolNotes : {},
      updatedAt: parsed.updatedAt || null
    };
  } catch (_) {
    return { entries: {}, peaceHistory: [], toolNotes: {}, updatedAt: null };
  }
}

const TOOL_NAMES = ["Peace Index","70-30 Principle","5 Voices","5 Voices Dynamics","5 Voices Decision-Making Filters","The Pioneer","The Connector","The Guardian","The Nurturer","Support Challenge Matrix","Go to the Source","5 Gears","5 Circles of Influence","100X Indicator","Active Listening Audit","Boomerang Effect","Build the Bridge","Calling Up, Not Out","Challenges of Leading in the Digital Age","Change Equation","Clarity Tool","Communicating Vision","Communication Code","Controlling the Controllables","Core Process","Creating Healthy Culture","Developing Others","Discretion & Discipline","Effective Delegation","Effective Learning","Engagement Bell Curve","Expectations Scale","Hope Meter","Intentional Multiplication","Investing Time","Know Others to Lead Others","Know Yourself to Lead Yourself","Leader Mindset","Leader Mirror","Leaders Define Culture","Leading Change","Maximizing Team Performance","Multiplying Magic","Organizational Clarity","Overcoming Resistance","Pass the Baton","Performance Diagnostic","Pit of Despair","Power of the Medium","Provisional Plan Promise","Push:Pull Behaviors","Relational Impact","Role Clarity","Rules of Team Engagement","Scalable People Development","Self Preservation","Simplicity Triangle","Tempo Balance Focus","The 100X Leader Assessment","The Core","The Creative : Connector","The Creative Pioneer ALT","The Creative Pioneer","The Influence Model","The Pioneer ALT","The Responsive Person","What Drives Behaviors","Who Says You Can't","X-Factor"];

async function getToolNotes(env, user) {
  if (user.role !== "member") return json({ error: "The tool notes stay with the member." }, 403);
  const journal = await readJournal(env, user.id);
  return json({ ok: true, tools: TOOL_NAMES, notes: journal.toolNotes || {} });
}

async function saveToolNote(request, env, user) {
  if (user.role !== "member") return json({ error: "Only a member can save tool notes." }, 403);
  const body = await request.json().catch(() => ({}));
  const name = String(body.name || "").trim();
  if (!TOOL_NAMES.includes(name)) return json({ error: "That tool is not in the book." }, 400);
  const note = String(body.note == null ? "" : body.note).slice(0, 4000);
  const current = await readJournal(env, user.id);
  const toolNotes = Object.assign({}, current.toolNotes || {});
  if (note.trim()) toolNotes[name] = note;
  else delete toolNotes[name];
  const journal = {
    entries: current.entries || {},
    peaceHistory: current.peaceHistory || [],
    toolNotes,
    updatedAt: new Date().toISOString()
  };
  await env.DB.prepare(
    "INSERT INTO gh_journal (user_id, data_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at"
  ).bind(user.id, JSON.stringify(journal), journal.updatedAt).run();
  return json({ ok: true, notes: toolNotes });
}

async function toolsPdf(env, user) {
  if (!env.TOOLS) return json({ error: "The tool book is not on this worker yet." }, 503);
  const obj = await env.TOOLS.get("leader-greenhouse-tools.pdf");
  if (!obj) return json({ error: "The tool book is not on this worker yet." }, 404);
  return new Response(obj.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": "attachment; filename=\"leader-greenhouse-tools.pdf\"",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer"
    }
  });
}

async function savePeace(request, env, user) {
  if (user.role !== "member") return json({ error: "The Peace Index stays with the member." }, 403);
  const body = await request.json().catch(() => ({}));
  const value = Number(body.value);
  if (!Number.isInteger(value) || value < 1 || value > 10) return json({ error: "Choose a number from 1 to 10." }, 400);
  const current = await readJournal(env, user.id);
  const history = (current.peaceHistory || []).concat([{ at: new Date().toISOString(), value }]).slice(-48);
  const journal = { entries: current.entries || {}, peaceHistory: history, toolNotes: current.toolNotes || {}, updatedAt: new Date().toISOString() };
  await env.DB.prepare(
    "INSERT INTO gh_journal (user_id, data_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at"
  ).bind(user.id, JSON.stringify(journal), journal.updatedAt).run();
  return json({ ok: true, journal });
}

async function checkIn(env, user) {
  if (user.role !== "member") return json({ error: "Check-in is for members." }, 403);
  const checkedInAt = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO gh_checkins (user_id, checked_in_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET checked_in_at = excluded.checked_in_at"
  ).bind(user.id, checkedInAt).run();
  return json({ ok: true, checkedInAt });
}

function generatedPassword() {
  const words = ["amber", "brook", "cedar", "daisy", "fern", "grove", "harbor", "iris", "juniper", "lemon", "maple", "north", "orchid", "pebble", "quartz", "river", "spruce", "willow"];
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const word = (index) => words[bytes[index] % words.length];
  return word(0) + "-" + word(1) + "-" + word(2) + "-" + String(10 + (bytes[3] % 90));
}

async function emailSignIn(env, person, password) {
  if (!env.RESEND_API_KEY) return { ok: false, error: "Email is not set up on this worker yet." };
  const first = String(person.name || "").split(" ")[0] || "there";
  const text = [
    "Hi " + first + ",",
    "",
    "You're in the Leader Greenhouse. Sign in here:",
    "https://orangery.pro/greenhouse/",
    "",
    "Email: " + person.email,
    "Password: " + password,
    "",
    "After you sign in, change this password. It was only for this first email.",
    "",
    "Luke"
  ].join("\n");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: env.FROM_EMAIL || "Luke at Orangery <letters@orangery.pro>",
      to: [person.email],
      reply_to: env.REPLY_TO || undefined,
      subject: "Your Leader Greenhouse sign-in",
      text
    })
  });
  if (res.ok) return { ok: true };
  const data = await res.json().catch(() => ({}));
  const detail = data && data.message ? String(data.message).slice(0, 180) : "The email did not send.";
  return { ok: false, error: detail };
}

async function addMember(request, env, user) {
  if (user.role !== "facilitator") return json({ error: "Only the facilitator can add people." }, 403);
  const body = await request.json().catch(() => ({}));
  const name = clip(body.name, 80);
  const email = String(body.email || "").trim().toLowerCase();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: "Add a name and an email." }, 400);
  }
  const existing = await env.DB.prepare("SELECT id FROM gh_users WHERE email = ?").bind(email).first();
  if (existing) return json({ error: "Someone with that email is already in the Greenhouse." }, 409);
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  const password = generatedPassword();
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO gh_users (id, email, name, role, password, token, created_at) VALUES (?, ?, ?, 'member', ?, NULL, ?)"
  ).bind(id, email, name, await hashPassword(password), now).run();
  const sent = await emailSignIn(env, { name, email }, password);
  if (!sent.ok) {
    await env.DB.prepare("DELETE FROM gh_users WHERE id = ?").bind(id).run();
    return json({ error: (sent.error || "The email did not send.") + " They were not added." }, 502);
  }
  return json({ ok: true, member: { id, name, email }, emailed: true });
}

async function changePassword(request, env, user) {
  const body = await request.json().catch(() => ({}));
  const current = String(body.current || "");
  const next = String(body.next || "");
  if (!(await passwordMatches(user.password, current))) return json({ error: "The current password doesn't match." }, 401);
  if (next.length < 8) return json({ error: "Use at least 8 characters." }, 400);
  if (next === current) return json({ error: "Choose a different password." }, 400);
  await env.DB.prepare("UPDATE gh_users SET password = ? WHERE id = ?").bind(await hashPassword(next), user.id).run();
  return json({ ok: true });
}

async function removeMember(request, env, user) {
  if (user.role !== "facilitator") return json({ error: "Only the facilitator can remove people." }, 403);
  const body = await request.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  if (!id) return json({ error: "Choose a person to remove." }, 400);
  const member = await env.DB.prepare("SELECT id, role, name FROM gh_users WHERE id = ?").bind(id).first();
  if (!member) return json({ error: "That person is not in the Greenhouse." }, 404);
  if (member.id === user.id || member.role === "facilitator") return json({ error: "You can't remove yourself." }, 400);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM gh_journal WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM gh_checkins WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM gh_coaching WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM gh_session_purchase WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM gh_users WHERE id = ? AND role != 'facilitator'").bind(id)
  ]);
  return json({ ok: true });
}

async function roster(env, user) {
  if (user.role !== "facilitator") return json({ error: "Only the facilitator can see the roster." }, 403);
  const members = await env.DB.prepare("SELECT id, name, email FROM gh_users WHERE role = 'member' ORDER BY name").all();
  const checkins = await env.DB.prepare("SELECT user_id, checked_in_at FROM gh_checkins").all();
  const byId = {};
  (checkins.results || []).forEach((row) => { byId[row.user_id] = row.checked_in_at; });
  return json({
    ok: true,
    members: (members.results || []).map((member) => ({
      id: member.id,
      name: member.name,
      email: member.email,
      checkedInAt: byId[member.id] || null
    }))
  });
}

function midpointText(workshop, member, commitment, checkinUrl) {
  return [
    "Hi " + String(member.name || "").split(" ")[0] + ",",
    "",
    workshop.emailIntro || "",
    "",
    "“" + commitment + "”",
    "",
    "Open your Greenhouse to check in:",
    checkinUrl
  ].join("\n");
}

async function midpoint(request, env, user) {
  if (user.role !== "facilitator") return json({ error: "Only the facilitator can send the midpoint note." }, 403);
  const workshop = await loadWorkshop(env);
  if (!workshop.published) return json({ error: "Publish the workshop before the midpoint note." }, 400);
  const members = await env.DB.prepare("SELECT * FROM gh_users WHERE role = 'member' ORDER BY name").all();
  const list = members.results || [];
  if (!list.length) return json({ error: "No members in this cohort yet." }, 400);

  const origin = new URL(request.url).origin;
  const checkinUrl = origin + "/greenhouse?checkin=1";
  const ready = [];
  let skipped = 0;
  for (const member of list) {
    const journal = await readJournal(env, member.id);
    const commitment = String((journal.entries && journal.entries.commitment) || "").trim();
    if (!commitment) {
      skipped += 1;
      continue;
    }
    ready.push({
      member,
      commitment,
      text: midpointText(workshop, member, commitment, checkinUrl)
    });
  }

  const body = await request.json().catch(() => ({}));
  const sending = !!body.send;
  if (sending && ready.length && !env.RESEND_API_KEY) {
    return json({ error: "Email is not set up on this worker yet." }, 503);
  }

  let sent = 0;
  let failed = 0;
  if (sending) {
    const from = env.FROM_EMAIL || "Luke at Orangery <letters@orangery.pro>";
    for (const item of ready) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + env.RESEND_API_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from,
          to: [item.member.email],
          reply_to: env.REPLY_TO || undefined,
          subject: workshop.emailSubject || "Your commitment",
          text: item.text
        })
      });
      if (res.ok) sent += 1;
      else failed += 1;
    }
  }

  const example = ready[0] || null;
  return json({
    ok: true,
    delivered: !sending ? "preview" : (sent > 0 ? "email" : "failed"),
    sent,
    ready: ready.length,
    skipped,
    failed,
    to: example ? example.member.name : "",
    subject: workshop.emailSubject,
    text: example ? example.text : "",
    checkinUrl,
    commitment: example ? example.commitment : ""
  });
}

async function roomPass(env, user) {
  if (!env.DAILY_API_KEY) {
    return json({ error: "The room lock is not on yet. Add the Daily API key to this worker." }, 503);
  }
  const workshop = await loadWorkshop(env);
  const url = dailyRoomUrl(workshop);
  const roomName = url.split("/").filter(Boolean).pop();
  const locked = await dailyRequest(env, "/v1/rooms/" + encodeURIComponent(roomName), "POST", { privacy: "private" });
  if (!locked.ok) return json({ error: locked.error || "Could not lock the room." }, 502);
  const exp = Math.floor(Date.now() / 1000) + 4 * 60 * 60;
  const issued = await dailyRequest(env, "/v1/meeting-tokens", "POST", {
    properties: {
      room_name: roomName,
      user_name: user.name,
      user_id: user.id,
      is_owner: user.role === "facilitator",
      exp,
      eject_at_token_exp: true
    }
  });
  if (!issued.ok || !issued.token) return json({ error: issued.error || "Could not open the room." }, 502);
  return json({ ok: true, url, token: issued.token });
}

function dailyRoomUrl(workshop) {
  const url = workshop && workshop.callUrl || "";
  if (url.indexOf("https://") === 0 && url.indexOf("daily.co/") !== -1) return url;
  return "https://orangery.daily.co/Leader-Greenhouse";
}

async function dailyRequest(env, path, method, body) {
  const res = await fetch("https://api.daily.co" + path, {
    method,
    headers: {
      Authorization: "Bearer " + env.DAILY_API_KEY,
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: data.info || data.error || "Daily could not be reached." };
  return { ok: true, token: data.token || "", privacy: data.privacy || "" };
}

function clip(value, max) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max);
}

async function calStatus(env, user) {
  if (user.role !== "facilitator") return json({ error: "Only the facilitator can see Cal.com." }, 403);
  if (!env.CAL_API_KEY) return json({ ok: true, connected: false });
  const listed = await calFetch(env, "/v2/event-types?username=lukehaythorpe", "2026-06-12");
  if (!listed.ok) return json({ ok: true, connected: false, error: listed.error });
  const upcoming = await calFetch(env, "/v2/bookings?status=upcoming", "2026-05-01");
  const recurring = await calFetch(env, "/v2/bookings?status=recurring", "2026-05-01");
  const workshop = await loadWorkshop(env);
  const bookings = []
    .concat(upcoming.ok ? upcoming.data : [])
    .concat(recurring.ok ? recurring.data : [])
    .map(summarizeBooking)
    .filter((row) => row.location);
  return json({
    ok: true,
    connected: true,
    selectedEventTypeId: workshop.calEventTypeId || null,
    callUrl: workshop.callUrl || "",
    events: (listed.data || []).map(summarizeEvent),
    bookings,
    bookingError: upcoming.ok ? "" : upcoming.error
  });
}

async function useCalEvent(request, env, user) {
  if (user.role !== "facilitator") return json({ error: "Only the facilitator can choose the call." }, 403);
  const body = await request.json().catch(() => ({}));
  const eventTypeId = Number(body.eventTypeId);
  if (!eventTypeId) return json({ error: "Choose an event." }, 400);
  const resolved = await resolveEventLink(env, eventTypeId);
  if (!resolved.url) return json({ error: resolved.reason }, 400);
  const current = await loadWorkshop(env);
  const next = {
    ...current,
    calEventTypeId: eventTypeId,
    calEventTitle: resolved.title || "",
    callUrl: resolved.url,
    callSource: resolved.source
  };
  await env.DB.prepare("UPDATE gh_workshop SET data_json = ?, updated_at = ? WHERE id = 1")
    .bind(JSON.stringify(next), new Date().toISOString()).run();
  return json({ ok: true, workshop: next, source: resolved.source });
}

async function resolveEventLink(env, eventTypeId) {
  const listed = await calFetch(env, "/v2/event-types?username=lukehaythorpe", "2026-06-12");
  const event = (listed.data || []).find((item) => Number(item.id) === Number(eventTypeId));
  const title = event ? (event.title || event.slug || "") : "";
  const standing = event ? (event.locations || []).map(locationUrl).find(Boolean) : "";
  if (standing) return { url: standing, source: "standing", title, reason: "" };
  const upcoming = await calFetch(env, "/v2/bookings?status=upcoming&eventTypeId=" + encodeURIComponent(eventTypeId), "2026-05-01");
  const recurring = await calFetch(env, "/v2/bookings?status=recurring&eventTypeId=" + encodeURIComponent(eventTypeId), "2026-05-01");
  const room = []
    .concat(upcoming.ok ? upcoming.data : [])
    .concat(recurring.ok ? recurring.data : [])
    .map(summarizeBooking)
    .find((row) => row.location);
  if (room) return { url: room.location, source: "booking", title, reason: "" };
  const where = event ? (event.locations || []).map(locationLabel).filter(Boolean).join(", ") : "";
  return {
    url: "",
    source: "",
    title,
    reason: where
      ? title + " uses " + where + ". Book the workshop on that event and Join will open the room."
      : "That event has no room link yet."
  };
}

async function calFetch(env, path, version) {
  const res = await fetch("https://api.cal.com" + path, {
    headers: {
      Authorization: "Bearer " + env.CAL_API_KEY,
      "cal-api-version": version,
      Accept: "application/json"
    }
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.status === "error") {
    const message = body && body.error && (body.error.message || body.error.code);
    return { ok: false, error: message || "Cal.com could not be reached.", data: [] };
  }
  const payload = body.data;
  if (Array.isArray(payload)) return { ok: true, data: payload };
  if (payload && Array.isArray(payload.bookings)) return { ok: true, data: payload.bookings };
  if (payload && Array.isArray(payload.eventTypes)) return { ok: true, data: payload.eventTypes };
  return { ok: true, data: [] };
}

function summarizeEvent(event) {
  const locations = Array.isArray(event.locations) ? event.locations : [];
  return {
    id: event.id,
    title: event.title || event.slug || "Event",
    slug: event.slug || "",
    minutes: event.lengthInMinutes || event.length || null,
    where: locations.map(locationLabel).filter(Boolean).join(", "),
    standingUrl: locations.map(locationUrl).find(Boolean) || ""
  };
}

function summarizeBooking(booking) {
  const eventType = booking.eventType || {};
  return {
    uid: booking.uid || "",
    title: booking.title || eventType.title || "",
    start: booking.start || booking.startTime || "",
    eventTypeId: eventType.id || booking.eventTypeId || null,
    location: locationUrl(booking.location) || locationUrl(booking.meetingUrl)
  };
}

function httpsUrl(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.indexOf("https://") === 0) return trimmed;
  const found = trimmed.match(/https:\/\/[^\s<>"']+/);
  return found ? found[0] : "";
}

function meetingLink(booking) {
  const refs = []
    .concat(booking.meetingUrl, booking.meetingLink, booking.videoCallUrl)
    .concat(booking.location)
    .concat(booking.metadata && booking.metadata.videoCallUrl)
    .concat(booking.metadata && booking.metadata.meetingUrl);
  const references = Array.isArray(booking.references) ? booking.references : [];
  for (const ref of references) refs.push(ref && (ref.meetingUrl || ref.url || ref.link));
  for (const item of refs) {
    const url = httpsUrl(item) || locationUrl(item);
    if (url) return url;
    if (item && typeof item === "object") {
      const nested = httpsUrl(item.url) || httpsUrl(item.meetingUrl) || httpsUrl(item.videoCallUrl) || httpsUrl(item.link);
      if (nested) return nested;
    }
  }
  return "";
}

const BOOKING_RETURN = "https://orangery.pro/greenhouse/?booked=1";
let bookingReturnReady = false;
async function ensureBookingReturn(env, eventTypeId) {
  if (bookingReturnReady || !env.CAL_API_KEY || !eventTypeId) return;
  const headers = {
    Authorization: "Bearer " + env.CAL_API_KEY,
    "cal-api-version": "2026-06-12",
    Accept: "application/json"
  };
  const url = "https://api.cal.com/v2/event-types/" + encodeURIComponent(eventTypeId);
  const current = await fetch(url, { headers }).catch(() => null);
  if (!current) return;
  const body = await current.json().catch(() => ({}));
  if (!current.ok) {
    if (current.status >= 400 && current.status < 500) bookingReturnReady = true;
    return;
  }
  const event = body.data || {};
  if (event.successRedirectUrl === BOOKING_RETURN && event.forwardParamsSuccessRedirect !== false) {
    bookingReturnReady = true;
    return;
  }
  const updated = await fetch(url, {
    method: "PATCH",
    headers: Object.assign({ "Content-Type": "application/json" }, headers),
    body: JSON.stringify({ successRedirectUrl: BOOKING_RETURN, forwardParamsSuccessRedirect: true })
  }).catch(() => null);
  if (updated && (updated.ok || (updated.status >= 400 && updated.status < 500))) bookingReturnReady = true;
}

function locationUrl(location) {
  if (!location) return "";
  if (typeof location === "string" && location.indexOf("https://") === 0) return location;
  if (location.link && String(location.link).indexOf("https://") === 0 && location.type === "link") return location.link;
  return "";
}

function locationLabel(location) {
  if (!location || typeof location === "string") return "";
  if (location.type === "link") return "Standing link";
  if (location.integration === "cal-video") return "Cal Video, a new room each booking";
  if (location.integration === "google-meet") return "Google Meet, a new room each booking";
  if (location.integration === "zoom") return "Zoom, a new room each booking";
  return location.integration || location.type || "";
}

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

// ---------------------------------------------------------------------------
// 1-1 coaching sessions
//
// Each member's package includes a number of 1-1 sessions (4 by default),
// booked on one Cal.com event type that the facilitator chooses. The count of
// sessions used comes straight from Cal.com, matched on the member's email, so
// cancellations and reschedules are reflected automatically.
//
// Protection for the monthly plan: sessions unlock over the year (with 4,
// one every 3 months: at the start, month 3, month 6 and month 9). Paid in
// full unlocks them all at once. The coaching plan is the public $500 month:
// two sessions to book in each calendar month, counted in Pacific time.
// The community plan is $99 a month: Greenhouse and the live call, with no
// included 1-1. Each 1-1 is a separate $249 payment, stored as one credit.
// Once a member is marked as cancelled, nothing new unlocks and they can't
// book more.
// ---------------------------------------------------------------------------

var CAL_USERNAME = "lukehaythorpe";
var COACHING_PLANS = ["monthly", "paid_in_full", "coaching", "community"];
var COACHING_PRICE_CENTS = 50000;
var COMMUNITY_PRICE_CENTS = 9900;
var SESSION_PRICE_CENTS = 24900;

function isoDay(value) {
  const day = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "";
}

function addMonths(day, months) {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(d, last));
  return date.toISOString().slice(0, 10);
}

function monthsBetween(fromDay, toDay) {
  const [fy, fm, fd] = fromDay.split("-").map(Number);
  const [ty, tm, td] = toDay.split("-").map(Number);
  let months = (ty - fy) * 12 + (tm - fm);
  if (td < fd) months -= 1;
  return Math.max(0, months);
}

async function coachingRow(env, member) {
  const row = await env.DB.prepare("SELECT * FROM gh_coaching WHERE user_id = ?").bind(member.id).first();
  return {
    plan: row && COACHING_PLANS.includes(row.plan) ? row.plan : "monthly",
    startsOn: (row && isoDay(row.starts_on)) || isoDay(member.created_at) || new Date().toISOString().slice(0, 10),
    sessionsIncluded: row ? Number(row.sessions_included) : 4,
    cancelledOn: row ? isoDay(row.cancelled_on) || null : null,
    saved: !!row
  };
}

function unlockState(plan, today) {
  const included = Math.max(0, plan.sessionsIncluded);
  if (!included) return { unlocked: 0, nextUnlockOn: null };
  if (plan.plan === "paid_in_full") return { unlocked: included, nextUnlockOn: null };
  if (plan.startsOn > today) return { unlocked: 0, nextUnlockOn: plan.startsOn };
  const every = Math.max(1, Math.floor(12 / included));
  const asOf = plan.cancelledOn && plan.cancelledOn < today ? plan.cancelledOn : today;
  const unlocked = Math.min(included, 1 + Math.floor(monthsBetween(plan.startsOn, asOf) / every));
  const nextUnlockOn = !plan.cancelledOn && unlocked < included ? addMonths(plan.startsOn, unlocked * every) : null;
  return { unlocked, nextUnlockOn };
}

async function coachingEvent(env) {
  const workshop = await loadWorkshop(env);
  if (!workshop.coachingEventTypeId) return null;
  return {
    id: workshop.coachingEventTypeId,
    title: workshop.coachingEventTitle || "1-1 coaching",
    bookingUrl: workshop.coachingBookingUrl || ""
  };
}

// Every booking on the coaching event, keyed by lower-case attendee email.
async function coachingBookings(env, eventTypeId) {
  const byEmail = {};
  if (!env.CAL_API_KEY || !eventTypeId) return { ok: false, byEmail };
  let ok = true;
  for (const status of ["upcoming", "unconfirmed", "past"]) {
    const res = await calFetch(env, "/v2/bookings?status=" + status + "&take=250&eventTypeId=" + encodeURIComponent(eventTypeId), "2026-05-01");
    if (!res.ok) { ok = false; continue; }
    for (const booking of res.data) {
      const state = String(booking.status || "").toLowerCase();
      if (state === "cancelled" || state === "rejected") continue;
      const eventId = (booking.eventType && booking.eventType.id) || booking.eventTypeId;
      if (eventId && Number(eventId) !== Number(eventTypeId)) continue;
      const start = booking.start || booking.startTime || "";
      const attendees = Array.isArray(booking.attendees) ? booking.attendees : [];
      const seen = {};
      for (const person of attendees) {
        const email = String(person.email || "").trim().toLowerCase();
        if (!email || seen[email]) continue;
        seen[email] = true;
        (byEmail[email] = byEmail[email] || []).push({
          uid: booking.uid || "",
          start,
          upcoming: status !== "past",
          meetingUrl: meetingLink(booking)
        });
      }
    }
  }
  for (const email of Object.keys(byEmail)) {
    const unique = {};
    byEmail[email] = byEmail[email]
      .filter((row) => (unique[row.uid || row.start] ? false : (unique[row.uid || row.start] = true)))
      .sort((a, b) => String(a.start).localeCompare(String(b.start)));
  }
  return { ok, byEmail };
}

function pacificParts(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const read = (type) => parts.find((part) => part.type === type).value;
  const month = read("year") + "-" + read("month");
  return { day: month + "-" + read("day"), month };
}

function nextMonthStart(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

function monthlyCoachingSummary(plan, bookings) {
  const now = pacificParts(new Date());
  const included = Math.max(0, plan.sessionsIncluded || 2);
  const started = !plan.startsOn || plan.startsOn <= now.day;
  const inMonth = (bookings || []).filter((row) => {
    const when = pacificParts(row.start);
    return when ? when.month === now.month : true;
  });
  const used = plan.cancelledOn || !started ? 0 : inMonth.length;
  const unlocked = plan.cancelledOn || !started || !included ? 0 : included;
  const available = Math.max(0, unlocked - used);
  const counts = {};
  for (const row of bookings || []) {
    const when = pacificParts(row.start);
    const key = when ? when.month : now.month;
    counts[key] = (counts[key] || 0) + 1;
  }
  const visible = (bookings || []).filter((row) => {
    const when = pacificParts(row.start);
    return row.upcoming || !when || when.month === now.month;
  });
  return {
    plan: "coaching",
    cadence: "month",
    startsOn: plan.startsOn,
    sessionsIncluded: included,
    cancelledOn: plan.cancelledOn,
    unlocked,
    used: plan.cancelledOn ? inMonth.length : used,
    available,
    remaining: available,
    nextUnlockOn: !plan.cancelledOn && started && available === 0 ? nextMonthStart(now.month) : null,
    overBooked: Object.keys(counts).some((key) => counts[key] > included),
    sessions: visible.map(sessionView)
  };
}

function sessionView(row) {
  const uid = /^[A-Za-z0-9_-]{4,100}$/.test(row.uid || "") ? row.uid : "";
  const upcoming = !!row.upcoming;
  return {
    start: row.start,
    upcoming,
    meetingUrl: row.meetingUrl || "",
    uid: upcoming ? uid : "",
    rescheduleUrl: upcoming && uid ? "https://cal.com/reschedule/" + encodeURIComponent(uid) : ""
  };
}

function communitySummary(plan, bookings, purchases) {
  const bought = Math.max(0, Number(purchases) || 0);
  const relevant = (bookings || []).filter((row) => {
    const when = pacificParts(row.start);
    return !plan.startsOn || !when || when.day >= plan.startsOn;
  });
  const available = Math.max(0, bought - relevant.length);
  return {
    plan: "community",
    cadence: "session",
    startsOn: plan.startsOn,
    sessionsIncluded: 0,
    purchased: bought,
    sessionPrice: 249,
    cancelledOn: plan.cancelledOn,
    unlocked: bought,
    used: relevant.length,
    available,
    remaining: available,
    nextUnlockOn: null,
    overBooked: relevant.length > bought,
    sessions: relevant.filter((row) => {
      const when = pacificParts(row.start);
      return row.upcoming || !when;
    }).map(sessionView)
  };
}

function coachingSummary(member, plan, bookings, today, purchases) {
  if (plan.plan === "community") return communitySummary(plan, bookings, purchases);
  if (plan.plan === "coaching") return monthlyCoachingSummary(plan, bookings);
  const { unlocked, nextUnlockOn } = unlockState(plan, today);
  const used = bookings.length;
  const available = plan.cancelledOn ? 0 : Math.max(0, unlocked - used);
  return {
    plan: plan.plan,
    startsOn: plan.startsOn,
    sessionsIncluded: plan.sessionsIncluded,
    cancelledOn: plan.cancelledOn,
    unlocked,
    used,
    available,
    remaining: Math.max(0, plan.sessionsIncluded - used),
    nextUnlockOn,
    overBooked: used > unlocked,
    sessions: bookings.map(sessionView)
  };
}

function bookingLink(event, member) {
  if (!event || !event.bookingUrl) return "";
  const join = event.bookingUrl.indexOf("?") === -1 ? "?" : "&";
  return event.bookingUrl + join + "name=" + encodeURIComponent(member.name) + "&email=" + encodeURIComponent(member.email);
}

async function cancelCoachingSession(request, env, user) {
  if (user.role !== "member") return json({ error: "Only a member can change their own session." }, 403);
  if (!env.CAL_API_KEY) return json({ error: "Booking is not connected yet." }, 503);
  const body = await request.json().catch(() => ({}));
  const uid = String(body.uid || "").trim();
  if (!/^[A-Za-z0-9_-]{4,100}$/.test(uid)) return json({ error: "That session could not be found." }, 400);
  const event = await coachingEvent(env);
  if (!event) return json({ error: "Booking is not open." }, 400);
  const listed = await coachingBookings(env, event.id);
  if (!listed.ok) return json({ error: "Cal.com could not be reached. Try again in a minute." }, 502);
  const mine = (listed.byEmail[user.email.toLowerCase()] || []).some((row) => row.uid === uid && row.upcoming);
  if (!mine) return json({ error: "That session is not on your list." }, 404);
  const res = await fetch("https://api.cal.com/v2/bookings/" + encodeURIComponent(uid) + "/cancel", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.CAL_API_KEY,
      "cal-api-version": "2026-02-25",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ cancellationReason: "Cancelled from the Greenhouse" })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.status === "error") {
    const message = payload && payload.error && (payload.error.message || payload.error.code);
    return json({ error: message || "Cal.com could not cancel that session." }, 502);
  }
  return json({ ok: true });
}

async function coachingStatus(env, user) {
  const today = new Date().toISOString().slice(0, 10);
  const event = await coachingEvent(env);
  const calConnected = !!env.CAL_API_KEY;
  if (event) await ensureBookingReturn(env, event.id);
  const { ok, byEmail } = event ? await coachingBookings(env, event.id) : { ok: true, byEmail: {} };

  if (user.role === "member") {
    const plan = await coachingRow(env, user);
    const purchases = await sessionPurchaseCount(env, user.id);
    const summary = coachingSummary(user, plan, byEmail[user.email.toLowerCase()] || [], today, purchases);
    return json({
      ok: true,
      ready: !!event && calConnected,
      countsUpToDate: ok,
      eventTitle: event ? event.title : "",
      bookUrl: summary.available > 0 ? bookingLink(event, user) : "",
      coaching: summary
    });
  }

  if (user.role !== "facilitator") return json({ error: "Not allowed." }, 403);
  let events = [];
  if (calConnected) {
    const listed = await calFetch(env, "/v2/event-types?username=" + CAL_USERNAME, "2026-06-12");
    if (listed.ok) events = (listed.data || []).map((item) => ({ id: item.id, title: item.title || item.slug || "Event", minutes: item.lengthInMinutes || item.length || null }));
  }
  const members = await env.DB.prepare("SELECT id, name, email, created_at FROM gh_users WHERE role = 'member' ORDER BY name").all();
  const bought = await env.DB.prepare("SELECT user_id, COUNT(*) AS n FROM gh_session_purchase GROUP BY user_id").all();
  const credits = {};
  for (const row of bought.results || []) credits[row.user_id] = Number(row.n) || 0;
  const rows = [];
  for (const member of members.results || []) {
    const plan = await coachingRow(env, member);
    rows.push({ id: member.id, name: member.name, email: member.email, ...coachingSummary(member, plan, byEmail[member.email.toLowerCase()] || [], today, credits[member.id] || 0) });
  }
  return json({
    ok: true,
    calConnected,
    countsUpToDate: ok,
    event: event ? { id: event.id, title: event.title, bookingUrl: event.bookingUrl } : null,
    events,
    members: rows
  });
}

async function chooseCoachingEvent(request, env, user) {
  if (user.role !== "facilitator") return json({ error: "Only the facilitator can choose the coaching event." }, 403);
  if (!env.CAL_API_KEY) return json({ error: "Cal.com isn't connected to this worker." }, 400);
  const body = await request.json().catch(() => ({}));
  const eventTypeId = Number(body.eventTypeId);
  if (!eventTypeId) return json({ error: "Choose an event." }, 400);
  const listed = await calFetch(env, "/v2/event-types?username=" + CAL_USERNAME, "2026-06-12");
  const event = (listed.data || []).find((item) => Number(item.id) === eventTypeId);
  if (!event) return json({ error: "That event isn't on your Cal.com account." }, 400);
  const bookingUrl = String(event.bookingUrl || "").indexOf("https://") === 0
    ? event.bookingUrl
    : "https://cal.com/" + CAL_USERNAME + "/" + encodeURIComponent(event.slug || "");
  const current = await loadWorkshop(env);
  const next = {
    ...current,
    coachingEventTypeId: eventTypeId,
    coachingEventTitle: event.title || event.slug || "1-1 coaching",
    coachingBookingUrl: bookingUrl
  };
  await env.DB.prepare(
    "INSERT INTO gh_workshop (id, data_json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at"
  ).bind(JSON.stringify(next), new Date().toISOString()).run();
  return json({ ok: true, event: { id: eventTypeId, title: next.coachingEventTitle, bookingUrl } });
}

async function saveCoachingPlan(request, env, user) {
  if (user.role !== "facilitator") return json({ error: "Only the facilitator can change a coaching plan." }, 403);
  const body = await request.json().catch(() => ({}));
  const member = await env.DB.prepare("SELECT id, name, email, created_at FROM gh_users WHERE id = ? AND role = 'member'").bind(String(body.userId || "")).first();
  if (!member) return json({ error: "That member isn't in the Greenhouse." }, 404);
  const current = await coachingRow(env, member);
  const plan = COACHING_PLANS.includes(body.plan) ? body.plan : current.plan;
  const startsOn = isoDay(body.startsOn) || current.startsOn;
  const included = Number.isFinite(Number(body.sessionsIncluded)) ? Math.max(0, Math.min(24, Math.round(Number(body.sessionsIncluded)))) : current.sessionsIncluded;
  let cancelledOn = current.cancelledOn;
  if (body.cancelled === true && !cancelledOn) cancelledOn = new Date().toISOString().slice(0, 10);
  if (body.cancelled === false) cancelledOn = null;
  await env.DB.prepare(
    "INSERT INTO gh_coaching (user_id, plan, starts_on, sessions_included, cancelled_on, updated_at) VALUES (?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(user_id) DO UPDATE SET plan = excluded.plan, starts_on = excluded.starts_on, sessions_included = excluded.sessions_included, cancelled_on = excluded.cancelled_on, updated_at = excluded.updated_at"
  ).bind(member.id, plan, startsOn, included, cancelledOn, new Date().toISOString()).run();
  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// $500 / month coaching. Checkout creates the Greenhouse member after Stripe
// confirms payment, then the browser signs them straight into the page where
// they book two sessions a month.
// ---------------------------------------------------------------------------

function stripeKey(env) {
  const key = String(env.STRIPE_SECRET_KEY || "").trim();
  return /^sk_(test|live)_/.test(key) ? key : "";
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function stripeForm(env, path, params) {
  const key = stripeKey(env);
  if (!key) return { ok: false, status: 503, error: "Payment is not connected yet." };
  const res = await fetch("https://api.stripe.com" + path, {
    method: params ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + key,
      ...(params ? { "Content-Type": "application/x-www-form-urlencoded" } : {})
    },
    body: params ? params.toString() : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = data && data.error && data.error.message ? String(data.error.message).slice(0, 180) : "Stripe did not accept that.";
    return { ok: false, status: res.status, error: message };
  }
  return { ok: true, data };
}

function membershipTier(value) {
  return value === "community" ? "community" : "coaching";
}

function purposeForTier(tier) {
  return tier === "community" ? "orangery-community" : "orangery-coaching";
}

function tierFromPurpose(purpose) {
  if (purpose === "orangery-community") return "community";
  if (purpose === "orangery-coaching") return "coaching";
  return "";
}

function applyStripePrice(params, env, kind) {
  const stored = {
    coaching: env.STRIPE_COACHING_PRICE_ID,
    community: env.STRIPE_COMMUNITY_PRICE_ID,
    session: env.STRIPE_SESSION_PRICE_ID
  };
  const catalog = {
    coaching: { amount: COACHING_PRICE_CENTS, name: "Orangery coaching", description: "Two coaching conversations a month, the group, and the Greenhouse.", recurring: true },
    community: { amount: COMMUNITY_PRICE_CENTS, name: "Orangery Greenhouse", description: "The Greenhouse and the live group call. A 1-1 session is $249.", recurring: true },
    session: { amount: SESSION_PRICE_CENTS, name: "Orangery 1-1 session", description: "One coaching session for a Greenhouse member.", recurring: false }
  };
  params.set("line_items[0][quantity]", "1");
  const priceId = String(stored[kind] || "").trim();
  if (/^price_[A-Za-z0-9]+$/.test(priceId)) {
    params.set("line_items[0][price]", priceId);
    return;
  }
  const item = catalog[kind];
  params.set("line_items[0][price_data][currency]", "usd");
  params.set("line_items[0][price_data][unit_amount]", String(item.amount));
  params.set("line_items[0][price_data][product_data][name]", item.name);
  params.set("line_items[0][price_data][product_data][description]", item.description);
  if (item.recurring) params.set("line_items[0][price_data][recurring][interval]", "month");
}

async function startCoachingCheckout(request, env) {
  const body = await request.json().catch(() => ({}));
  const name = clip(body.name, 80);
  const email = String(body.email || "").trim().toLowerCase();
  const tier = membershipTier(body.tier);
  if (!name || !validEmail(email)) return json({ error: "Add your name and email." }, 400);
  const existing = await env.DB.prepare("SELECT id, role FROM gh_users WHERE email = ?").bind(email).first();
  if (existing && existing.role === "facilitator") return json({ error: "Use a different email for coaching." }, 400);
  if (existing && existing.role === "member") {
    const row = await env.DB.prepare("SELECT plan, cancelled_on FROM gh_coaching WHERE user_id = ?").bind(existing.id).first();
    if (row && row.plan && !isoDay(row.cancelled_on)) {
      return json({ error: "That email already has an active membership. Sign in to the Greenhouse." }, 409);
    }
  }

  const site = String(env.SITE_URL || "https://orangery.pro").replace(/\/$/, "");
  const purpose = purposeForTier(tier);
  const params = new URLSearchParams();
  params.set("mode", "subscription");
  params.set("success_url", site + "/greenhouse/?checkout={CHECKOUT_SESSION_ID}");
  params.set("cancel_url", site + "/orangery-pro.html#booking");
  params.set("customer_email", email);
  params.set("client_reference_id", tier + "-" + email.slice(0, 80));
  params.set("metadata[purpose]", purpose);
  params.set("metadata[tier]", tier);
  params.set("metadata[name]", name);
  params.set("metadata[email]", email);
  params.set("subscription_data[metadata][purpose]", purpose);
  params.set("subscription_data[metadata][tier]", tier);
  params.set("subscription_data[metadata][name]", name);
  params.set("subscription_data[metadata][email]", email);
  applyStripePrice(params, env, tier);

  const created = await stripeForm(env, "/v1/checkout/sessions", params);
  if (!created.ok) return json({ error: created.error }, created.status === 503 ? 503 : 502);
  return json({ ok: true, url: created.data.url });
}

async function completeCoachingCheckout(request, env) {
  const body = await request.json().catch(() => ({}));
  const sessionId = String(body.sessionId || "");
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return json({ error: "That payment could not be opened." }, 400);
  const found = await stripeForm(env, "/v1/checkout/sessions/" + encodeURIComponent(sessionId));
  if (!found.ok) return json({ error: "That payment could not be confirmed." }, found.status === 503 ? 503 : 400);
  const session = found.data;
  const purpose = session.metadata && session.metadata.purpose;
  if (purpose !== "orangery-coaching" && purpose !== "orangery-community" && purpose !== "orangery-session") {
    return json({ error: "That payment is not for Orangery." }, 400);
  }
  if (session.status !== "complete" || (session.payment_status !== "paid" && session.payment_status !== "no_payment_required")) {
    return json({ error: "Payment is not complete yet." }, 402);
  }
  if (purpose === "orangery-session") {
    const recorded = await recordSessionPurchase(env, session);
    if (!recorded.ok) return json({ error: recorded.error }, recorded.status || 400);
    return json({ ok: true, purchased: true });
  }
  const opened = await openCoachingMembership(env, {
    tier: tierFromPurpose(purpose),
    name: session.metadata.name || "",
    email: session.metadata.email || session.customer_details && session.customer_details.email || session.customer_email || "",
    customerId: typeof session.customer === "string" ? session.customer : "",
    subscriptionId: typeof session.subscription === "string" ? session.subscription : ""
  });
  if (!opened.ok) return json({ error: opened.error }, opened.status || 400);
  const payload = { ok: true, token: opened.token, user: publicUser(opened.user), emailed: opened.emailed, created: opened.created, plan: opened.plan };
  if (opened.created && !opened.emailed) payload.password = opened.password;
  return json(payload);
}

async function openCoachingMembership(env, details) {
  const tier = membershipTier(details.tier);
  const email = String(details.email || "").trim().toLowerCase();
  const name = clip(details.name, 80) || email.split("@")[0];
  if (!validEmail(email)) return { ok: false, status: 400, error: "The payment did not include an email." };
  let user = await env.DB.prepare("SELECT * FROM gh_users WHERE email = ?").bind(email).first();
  if (user && user.role === "facilitator") return { ok: false, status: 400, error: "That email can't be used for a member sign-in." };

  let created = false;
  let password = "";
  let emailed = false;
  if (!user) {
    password = generatedPassword();
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    const now = new Date().toISOString();
    try {
      await env.DB.prepare(
        "INSERT INTO gh_users (id, email, name, role, password, token, created_at) VALUES (?, ?, ?, 'member', ?, NULL, ?)"
      ).bind(id, email, name, await hashPassword(password), now).run();
      created = true;
    } catch (error) {
      user = await env.DB.prepare("SELECT * FROM gh_users WHERE email = ?").bind(email).first();
      if (!user) return { ok: false, status: 500, error: "The Greenhouse account could not be created." };
    }
    if (created) {
      try {
        const sent = await emailCoachingWelcome(env, { name, email, tier }, password);
        emailed = !!sent.ok;
      } catch (error) {
        emailed = false;
      }
      user = await env.DB.prepare("SELECT * FROM gh_users WHERE id = ?").bind(id).first();
    }
  }

  const token = crypto.randomUUID().replace(/-/g, "");
  await env.DB.prepare("UPDATE gh_users SET token = ? WHERE id = ?").bind(token, user.id).run();
  user.token = token;

  const today = pacificParts(new Date()).day;
  const current = await env.DB.prepare("SELECT starts_on FROM gh_coaching WHERE user_id = ?").bind(user.id).first();
  const startsOn = (current && isoDay(current.starts_on)) || today;
  const now = new Date().toISOString();
  const included = tier === "community" ? 0 : 2;
  await env.DB.prepare(
    "INSERT INTO gh_coaching (user_id, plan, starts_on, sessions_included, cancelled_on, updated_at, stripe_customer_id, stripe_subscription_id) VALUES (?, ?, ?, ?, NULL, ?, ?, ?) " +
    "ON CONFLICT(user_id) DO UPDATE SET plan = excluded.plan, sessions_included = excluded.sessions_included, cancelled_on = NULL, updated_at = excluded.updated_at, " +
    "stripe_customer_id = COALESCE(excluded.stripe_customer_id, gh_coaching.stripe_customer_id), " +
    "stripe_subscription_id = COALESCE(excluded.stripe_subscription_id, gh_coaching.stripe_subscription_id)"
  ).bind(user.id, tier, startsOn, included, now, details.customerId || null, details.subscriptionId || null).run();

  if (created) {
    try { await emailLukeSignup(env, { name, email, tier }, emailed); } catch (error) { /* Luke's notice is optional. */ }
  }
  return { ok: true, user, token, created, emailed, password, plan: tier };
}

async function emailCoachingWelcome(env, person, password) {
  if (!env.RESEND_API_KEY) return { ok: false, error: "Email is not set up on this worker yet." };
  const first = String(person.name || "").split(" ")[0] || "there";
  const community = person.tier === "community";
  const text = [
    "Hi " + first + ",",
    "",
    community
      ? "You're signed up for the Orangery Greenhouse: $99 a month. That includes the Greenhouse and the live group call. A 1-1 session is $249, and you pay for it from the Greenhouse before you book."
      : "You're signed up for Orangery coaching: $500 a month, two conversations, the group, and the Greenhouse.",
    "",
    "Your Greenhouse is here:",
    "https://orangery.pro/greenhouse/",
    "",
    "Email: " + person.email,
    "Password: " + password,
    "",
    community
      ? "Change this password after you sign in."
      : "From that page you can book your two sessions this month. Change this password after you sign in.",
    "",
    "Luke"
  ].join("\n");
  const subject = community ? "Your Orangery Greenhouse" : "Your Orangery coaching and Greenhouse";
  return sendPlainEmail(env, person.email, subject, text);
}

async function emailLukeSignup(env, person, welcomeSent) {
  const to = env.REPLY_TO || "";
  if (!to) return;
  const community = person.tier === "community";
  const text = [
    person.name + " (" + person.email + ") paid for " + (community ? "the Greenhouse at $99 a month." : "Orangery coaching at $500 a month."),
    community
      ? "They have a Greenhouse sign-in. A 1-1 session is $249 when they buy one."
      : "They have a Greenhouse sign-in and two sessions to book each month.",
    welcomeSent ? "The welcome email went out." : "The welcome email did not send. They may need a new password if they did not stay signed in."
  ].join("\n");
  await sendPlainEmail(env, to, community ? "New Greenhouse signup" : "New coaching signup", text);
}

async function sessionPurchaseCount(env, userId) {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM gh_session_purchase WHERE user_id = ?").bind(userId).first();
  return Number(row && row.n) || 0;
}

async function recordSessionPurchase(env, session) {
  const metadata = session.metadata || {};
  const userId = String(metadata.userId || "").trim();
  const sessionId = String(session.id || "");
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return { ok: false, status: 400, error: "That payment could not be opened." };
  if (!userId) return { ok: false, status: 400, error: "That payment is missing the member." };
  const member = await env.DB.prepare("SELECT id FROM gh_users WHERE id = ? AND role = 'member'").bind(userId).first();
  if (!member) return { ok: false, status: 404, error: "That member is not in the Greenhouse." };
  const inserted = await env.DB.prepare(
    "INSERT OR IGNORE INTO gh_session_purchase (id, user_id, created_at) VALUES (?, ?, ?)"
  ).bind(sessionId, userId, new Date().toISOString()).run();
  if (inserted.meta && inserted.meta.changes) {
    try {
      await emailLukeSession(env, metadata);
    } catch (error) { /* Luke's notice is optional. */ }
  }
  return { ok: true };
}

async function emailLukeSession(env, metadata) {
  const to = env.REPLY_TO || "";
  if (!to) return;
  const name = metadata.name || "A member";
  const email = metadata.email || "";
  await sendPlainEmail(env, to, "1-1 session paid", name + (email ? " (" + email + ")" : "") + " paid $249 for a 1-1 session. They can book it from the Greenhouse.");
}

async function startSessionCheckout(request, env, user) {
  if (user.role !== "member") return json({ error: "Only a member can buy a session." }, 403);
  const plan = await coachingRow(env, user);
  if (plan.plan !== "community") return json({ error: "A 1-1 at $249 is for the Greenhouse tier. Coaching already includes two sessions a month." }, 400);
  if (plan.cancelledOn) return json({ error: "This membership is not active." }, 400);
  const site = String(env.SITE_URL || "https://orangery.pro").replace(/\/$/, "");
  const params = new URLSearchParams();
  params.set("mode", "payment");
  params.set("success_url", site + "/greenhouse/?session={CHECKOUT_SESSION_ID}");
  params.set("cancel_url", site + "/greenhouse/");
  params.set("customer_email", user.email);
  params.set("client_reference_id", "session-" + user.id);
  params.set("metadata[purpose]", "orangery-session");
  params.set("metadata[userId]", user.id);
  params.set("metadata[name]", user.name);
  params.set("metadata[email]", user.email);
  applyStripePrice(params, env, "session");
  const created = await stripeForm(env, "/v1/checkout/sessions", params);
  if (!created.ok) return json({ error: created.error }, created.status === 503 ? 503 : 502);
  return json({ ok: true, url: created.data.url });
}

async function sendPlainEmail(env, to, subject, text) {
  if (!env.RESEND_API_KEY || !to) return { ok: false, error: "Email is not set up on this worker yet." };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: env.FROM_EMAIL || "Luke at Orangery <letters@orangery.pro>",
      to: [to],
      reply_to: env.REPLY_TO || undefined,
      subject,
      text
    })
  });
  if (res.ok) return { ok: true };
  const data = await res.json().catch(() => ({}));
  const detail = data && data.message ? String(data.message).slice(0, 180) : "The email did not send.";
  return { ok: false, error: detail };
}

async function coachingStripeWebhook(request, env) {
  const key = stripeKey(env);
  const secret = String(env.STRIPE_WEBHOOK_SECRET || "").trim();
  if (!key || !secret) return json({ error: "Webhook is not configured." }, 503);
  const raw = await request.text();
  const valid = await verifyStripeSignature(raw, request.headers.get("stripe-signature") || "", secret);
  if (!valid) return json({ error: "Invalid signature." }, 400);
  let event;
  try { event = JSON.parse(raw); } catch (error) { return json({ error: "Invalid payload." }, 400); }
  const object = event.data && event.data.object;
  if (!object) return json({ received: true });

  if (event.type === "checkout.session.completed" && object.metadata) {
    const purpose = object.metadata.purpose;
    const paid = object.status === "complete" && (object.payment_status === "paid" || object.payment_status === "no_payment_required");
    if (paid && (purpose === "orangery-coaching" || purpose === "orangery-community")) {
      await openCoachingMembership(env, {
        tier: tierFromPurpose(purpose),
        name: object.metadata.name || "",
        email: object.metadata.email || object.customer_email || "",
        customerId: typeof object.customer === "string" ? object.customer : "",
        subscriptionId: typeof object.subscription === "string" ? object.subscription : ""
      });
    }
    if (paid && purpose === "orangery-session") await recordSessionPurchase(env, object);
  }

  const ended = event.type === "customer.subscription.deleted" ||
    (event.type === "customer.subscription.updated" && (object.status === "canceled" || object.status === "unpaid"));
  const subscriptionPurpose = object.metadata && object.metadata.purpose;
  if (ended && (subscriptionPurpose === "orangery-coaching" || subscriptionPurpose === "orangery-community") && object.id) {
    const today = pacificParts(new Date()).day;
    await env.DB.prepare(
      "UPDATE gh_coaching SET cancelled_on = ?, updated_at = ? WHERE stripe_subscription_id = ? AND (cancelled_on IS NULL OR cancelled_on = '')"
    ).bind(today, new Date().toISOString(), object.id).run();
  }
  return json({ received: true });
}

async function verifyStripeSignature(rawBody, header, secret) {
  if (!header || !secret) return false;
  const parts = {};
  String(header).split(",").forEach((item) => {
    const pair = item.split("=");
    if (pair.length < 2) return;
    const key = pair[0].trim();
    const value = pair.slice(1).join("=").trim();
    if (!parts[key]) parts[key] = [];
    parts[key].push(value);
  });
  const timestamp = parts.t && parts.t[0];
  const signatures = parts.v1 || [];
  if (!timestamp || !signatures.length) return false;
  const age = Math.floor(Date.now() / 1000) - Number(timestamp);
  if (!Number.isFinite(age) || age > 300 || age < -30) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + "." + rawBody));
  const expected = Array.from(new Uint8Array(sigBuf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return signatures.some((signature) => {
    if (signature.length !== expected.length) return false;
    let out = 0;
    for (let i = 0; i < expected.length; i++) out |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
    return out === 0;
  });
}
