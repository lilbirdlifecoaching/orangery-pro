// Leader Greenhouse preview API. One fictional cohort, one workshop.
// Journal text is returned only to the member who wrote it.

const FACILITATOR = {
  id: "luke",
  email: "luke@orangery.pro",
  name: "Luke Haythorpe",
  role: "facilitator",
  password: "greenhouse-luke"
};

const MEMBER = {
  id: "alex",
  email: "alex@orangery.pro",
  name: "Alex Chen",
  role: "member",
  password: "greenhouse-alex"
};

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

  const user = await userFrom(request, env);
  if (!user) return json({ error: "Sign in required." }, 401);

  if (path === "/greenhouse/workshop" && method === "GET") return json({ ok: true, workshop: await workshopFor(user, env) });
  if (path === "/greenhouse/workshop" && method === "PUT") return saveWorkshop(request, env, user);
  if (path === "/greenhouse/journal" && method === "GET") return getJournal(env, user);
  if (path === "/greenhouse/journal" && method === "PUT") return saveJournal(request, env, user);
  if (path === "/greenhouse/checkin" && method === "POST") return checkIn(env, user);
  if (path === "/greenhouse/roster" && method === "GET") return roster(env, user);
  if (path === "/greenhouse/members" && method === "POST") return addMember(request, env, user);
  if (path === "/greenhouse/password" && method === "POST") return changePassword(request, env, user);
  if (path === "/greenhouse/midpoint" && method === "POST") return midpoint(request, env, user);
  if (path === "/greenhouse/cal" && method === "GET") return calStatus(env, user);
  if (path === "/greenhouse/cal" && method === "POST") return useCalEvent(request, env, user);
  if (path === "/greenhouse/room" && method === "POST") return roomPass(env, user);
  if (path === "/greenhouse/peace" && method === "POST") return savePeace(request, env, user);
  if (path === "/greenhouse/tools.pdf" && method === "GET") return toolsPdf(env, user);
  if (path === "/greenhouse/tool-notes" && method === "GET") return getToolNotes(env, user);
  if (path === "/greenhouse/tool-notes" && method === "PUT") return saveToolNote(request, env, user);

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

  const existing = await env.DB.prepare("SELECT id FROM gh_users WHERE id = ?").bind(FACILITATOR.id).first();
  if (!existing) {
    const now = new Date().toISOString();
    for (const person of [FACILITATOR, MEMBER]) {
      await env.DB.prepare(
        "INSERT INTO gh_users (id, email, name, role, password, token, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)"
      ).bind(person.id, person.email, person.name, person.role, person.password, now).run();
    }
    await env.DB.prepare(
      "INSERT INTO gh_workshop (id, data_json, updated_at) VALUES (1, ?, ?)"
    ).bind(JSON.stringify(DEFAULT_WORKSHOP), now).run();
  }
}

async function login(request, env) {
  const body = await request.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const user = await env.DB.prepare("SELECT * FROM gh_users WHERE email = ?").bind(email).first();
  if (!user || user.password !== password) return json({ error: "Those details don't match." }, 401);
  const token = crypto.randomUUID().replace(/-/g, "");
  await env.DB.prepare("UPDATE gh_users SET token = ? WHERE id = ?").bind(token, user.id).run();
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
  ).bind(id, email, name, password, now).run();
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
  if (user.password !== current) return json({ error: "The current password doesn't match." }, 401);
  if (next.length < 8) return json({ error: "Use at least 8 characters." }, 400);
  if (next === current) return json({ error: "Choose a different password." }, 400);
  await env.DB.prepare("UPDATE gh_users SET password = ? WHERE id = ?").bind(next, user.id).run();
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

async function midpoint(request, env, user) {
  if (user.role !== "facilitator") return json({ error: "Only the facilitator can send the midpoint note." }, 403);
  const workshop = await loadWorkshop(env);
  if (!workshop.published) return json({ error: "Publish the workshop before the midpoint note." }, 400);
  const member = await env.DB.prepare("SELECT * FROM gh_users WHERE role = 'member' ORDER BY name LIMIT 1").first();
  if (!member) return json({ error: "No member in this cohort yet." }, 400);
  const journal = await readJournal(env, member.id);
  const commitment = String((journal.entries && journal.entries.commitment) || "").trim();
  if (!commitment) return json({ error: "Alex hasn't saved a commitment yet." }, 400);

  const origin = new URL(request.url).origin;
  const checkinUrl = origin + "/greenhouse?checkin=1";
  const text = [
    "Hi " + member.name.split(" ")[0] + ",",
    "",
    workshop.emailIntro || "",
    "",
    "“" + commitment + "”",
    "",
    "Open your Greenhouse to check in:",
    checkinUrl
  ].join("\n");

  const body = await request.json().catch(() => ({}));
  let delivered = "preview";
  if (body.send && env.RESEND_API_KEY && member.email.indexOf("@orangery.pro") === -1) {
    const from = env.FROM_EMAIL || "Luke at Orangery <letters@orangery.pro>";
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from,
        to: [member.email],
        reply_to: env.REPLY_TO || undefined,
        subject: workshop.emailSubject || "Your commitment",
        text
      })
    });
    delivered = res.ok ? "email" : "preview";
  }

  return json({
    ok: true,
    delivered,
    to: member.name,
    subject: workshop.emailSubject,
    text,
    checkinUrl,
    commitment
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
