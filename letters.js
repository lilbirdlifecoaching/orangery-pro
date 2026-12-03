/* Orangery Letters: shared front-end for the newsletter.
 *
 * - Any <form data-letters-subscribe> becomes a sign-up form.
 *   Optional: data-source="where-it-came-from", an element [data-letters-status]
 *   inside the form for messages, and a hidden honeypot input named "website".
 * - <div data-letters-latest="4"> gets the latest writing: new letters merged with
 *   the older beehiiv posts, newest first.
 *
 * The Worker URL comes from <meta name="orangery-letters-url" content="https://...">.
 */
(function () {
  "use strict";

  function metaContent(name) {
    var el = document.querySelector('meta[name="' + name + '"]');
    var raw = (el ? el.content : "").trim();
    if (!raw) return "";
    if (!/^https?:\/\//i.test(raw)) raw = "https://" + raw;
    return raw.replace(/\/$/, "");
  }

  var BASE = (window.ORANGERY_LETTERS_URL || metaContent("orangery-letters-url") || "").replace(/\/$/, "");

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function formatDate(iso, style) {
    var d = new Date(iso);
    if (!iso || isNaN(d.getTime())) return "";
    if (style === "month") return d.toLocaleDateString("en-AU", { month: "long", year: "numeric" });
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function getJson(url) {
    return fetch(url, { headers: { Accept: "application/json" } }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || "Request failed");
        return data;
      });
    });
  }

  var api = {
    base: BASE,
    escapeHtml: escapeHtml,
    formatDate: formatDate,
    subscribe: function (email, source, honeypot) {
      if (!BASE) return Promise.reject(new Error("The newsletter isn't connected yet."));
      return fetch(BASE + "/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email, source: source || "orangery.pro", website: honeypot || "" })
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) throw new Error(data.error || "That didn't work. Please try again.");
          return data;
        });
      });
    },
    letters: function (limit) {
      if (!BASE) return Promise.resolve([]);
      return getJson(BASE + "/letters?limit=" + (limit || 50)).then(function (d) { return d.letters || []; });
    },
    letter: function (slug) {
      return getJson(BASE + "/letters/" + encodeURIComponent(slug)).then(function (d) { return d.letter; });
    },
    // Older essays from before Orangery Letters still live on beehiiv. That list
    // is closed, so their exact titles and dates are kept here.
    legacy: function () {
      var B = "https://orangery-leadership.beehiiv.com/p/";
      return Promise.resolve([
        ["Inspiration isn't enough to grow your leadership", "inspiration-isn-t-enough-to-grow-your-leadership", "2026-09-21"],
        ["What kind of confidence does your leadership carry?", "what-kind-of-confidence-does-your-leadership-carry", "2026-09-10"],
        ["The Room Reads You Before You Speak", "the-room-reads-you-before-you-speak", "2026-09-02"],
        ["When You're Not a Pioneer", "when-you-re-not-a-pioneer", "2026-08-12"],
        ["The Nurturer's Dilemma", "the-nurturer-s-dilemma", "2026-08-04"],
        ["The Voice You Keep Dismissing Might Be the One You Need Most", "the-voice-you-keep-dismissing-might-be-the-one-you-need-most", "2026-07-23"],
        ["When Your Caution Reads as Criticism", "when-your-caution-reads-as-criticism", "2026-07-13"],
        ["The Voice You're Not Hearing", "the-voice-you-re-not-hearing", "2026-07-02"],
        ["The Room You Didn't Know You Lost", "the-room-you-didn-t-know-you-lost-253e", "2026-06-17"]
      ].map(function (p) {
        return { title: p[0], url: B + p[1], sentAt: p[2] + "T12:00:00Z", excerpt: "", external: true };
      }));
    },
    all: function (limit) {
      return Promise.all([api.letters(limit).catch(function () { return []; }), api.legacy(limit)]).then(function (r) {
        return r[0].concat(r[1]).sort(function (a, b) { return String(b.sentAt).localeCompare(String(a.sentAt)); });
      });
    }
  };
  window.OrangeryLetters = api;

  // ── Sign-up forms ───────────────────────────────────────────────────────────
  function bindForm(form) {
    var input = form.querySelector('input[type="email"]');
    var button = form.querySelector('button[type="submit"], button:not([type])');
    var status = form.querySelector("[data-letters-status]");
    var honeypot = form.querySelector('input[name="website"]');
    var buttonText = button ? button.textContent : "";

    function say(text, kind) {
      if (!status) return;
      status.textContent = text;
      status.className = status.className.replace(/\bis-(ok|error)\b/g, "").trim() + (kind ? " is-" + kind : "");
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var email = (input && input.value || "").trim();
      if (!email || email.indexOf("@") === -1) { say("Please enter a valid email address.", "error"); return; }
      if (button) { button.disabled = true; button.textContent = "Subscribing…"; }
      say("", "");
      api.subscribe(email, form.getAttribute("data-source"), honeypot ? honeypot.value : "")
        .then(function (data) {
          form.classList.add("is-done");
          if (input) input.value = "";
          say(data.status === "active"
            ? "You're already subscribed. Thank you for reading."
            : "Nearly there. Check your inbox and click the link to confirm.", "ok");
          form.dispatchEvent(new CustomEvent("letters:subscribed", { detail: data, bubbles: true }));
        })
        .catch(function (err) { say(err.message, "error"); })
        .then(function () { if (button) { button.disabled = false; button.textContent = buttonText; } });
    });
  }

  // ── Latest writing list ─────────────────────────────────────────────────────
  function fillLatest(list) {
    var limit = Number(list.getAttribute("data-letters-latest")) || 4;
    api.all(limit).then(function (items) {
      if (!items.length) return; // keep whatever static fallback is in the page
      list.innerHTML = items.slice(0, limit).map(function (item) {
        var meta = formatDate(item.sentAt);
        var target = item.external ? ' target="_blank" rel="noreferrer"' : "";
        return '<a class="writing-item" href="' + escapeHtml(item.url) + '"' + target + ">" +
          (meta ? '<span class="writing-item-meta">' + escapeHtml(meta) + "</span>" : "") +
          "<strong>" + escapeHtml(item.title) + "</strong>" +
          "</a>";
      }).join("");
    });
  }

  function init() {
    document.querySelectorAll("form[data-letters-subscribe]").forEach(bindForm);
    document.querySelectorAll("[data-letters-latest]").forEach(fillLatest);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
