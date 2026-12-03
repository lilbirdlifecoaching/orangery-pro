// Rendering for Orangery Letters: a small Markdown dialect, the branded email
// template, and the few pages the Worker serves itself.
//
// Writing syntax (see the studio's cheat sheet):
//   # / ## / ###        headings
//   **bold**  *italic*  [link](https://...)
//   > quote
//   - list item / 1. numbered item
//   ---                 divider
//   [[Button text](https://...)]   a call-to-action button
//   :::                 opens a shaded box (the next line can be "### Title")
//   :::                 closes it
//   ![Alt text](https://…/image.jpg)             a full-width image
//   [![Alt text](https://…/image.jpg)](https://…) an image that links somewhere
//   @video https://youtu.be/… [thumbnail-url]     a video: clickable thumbnail in
//                         email (YouTube and Loom thumbnails are found automatically),
//                         an embedded player on the web

export const BRAND = {
  char: "#121417",
  muted: "#5c6570",
  rust: "#f07828",
  stone: "#f7f8fa",
  stoneDeep: "#e6e8eb",
  white: "#ffffff",
  serif: "'IBM Plex Serif', Georgia, 'Times New Roman', serif",
  sans: "'IBM Plex Sans', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif",
  logo: "https://orangery.pro/ORANGE.png"
};

export function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeUrl(url) {
  const value = String(url || "").trim();
  if (/^(https?:|mailto:)/i.test(value)) return value;
  return "";
}

function videoInfo(url) {
  const u = String(url || "");
  let m = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,20})/);
  if (m) return { kind: "youtube", thumb: "https://img.youtube.com/vi/" + m[1] + "/hqdefault.jpg", embed: "https://www.youtube-nocookie.com/embed/" + m[1] };
  m = u.match(/loom\.com\/(?:share|embed)\/([a-f0-9]{16,40})/i);
  if (m) return { kind: "loom", thumb: "https://cdn.loom.com/sessions/thumbnails/" + m[1] + "-with-play.gif", embed: "https://www.loom.com/embed/" + m[1] };
  m = u.match(/vimeo\.com\/(?:video\/)?(\d{6,12})/);
  if (m) return { kind: "vimeo", thumb: "", embed: "https://player.vimeo.com/video/" + m[1] };
  return { kind: "link", thumb: "", embed: "" };
}

function safeImage(url) {
  const value = String(url || "").trim();
  return /^https:\/\//i.test(value) ? value : "";
}

// ── Inline formatting ─────────────────────────────────────────────────────────

function renderInline(text, mode) {
  // Pull links out first so their URLs aren't touched by the emphasis rules.
  const links = [];
  let working = String(text).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, label, url) {
    links.push({ label, url });
    return "\u0000" + (links.length - 1) + "\u0000";
  });

  working = escapeHtml(working)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^\w])_([^_\s][^_]*?)_(?!\w)/g, "$1<em>$2</em>");

  working = working.replace(/\u0001/g, "<br>");

  return working.replace(/\u0000(\d+)\u0000/g, function (_, index) {
    const link = links[Number(index)];
    const href = safeUrl(link.url);
    const label = renderInline(link.label, mode);
    if (!href) return label;
    const style = mode === "email"
      ? ' style="color:' + BRAND.rust + ';text-decoration:underline;"'
      : "";
    return '<a href="' + escapeHtml(href) + '"' + style + ">" + label + "</a>";
  });
}

// ── Block parsing ─────────────────────────────────────────────────────────────

function parseBlocks(markdown) {
  const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
  return parseLines(lines);
}

function parseLines(lines) {
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) { i++; continue; }

    if (/^:::/.test(trimmed)) {
      const inner = [];
      i++;
      while (i < lines.length && !/^:::\s*$/.test(lines[i].trim())) {
        inner.push(lines[i]);
        i++;
      }
      i++; // closing :::
      blocks.push({ type: "box", children: parseLines(inner) });
      continue;
    }

    if (/^\{\{\s*voice\s*\}\}$/i.test(trimmed)) {
      blocks.push({ type: "voice" });
      i++;
      continue;
    }

    const video = trimmed.match(/^@video\s+(\S+)(?:\s+(\S+))?\s*$/i);
    if (video) {
      blocks.push({ type: "video", url: video[1], thumb: video[2] || "" });
      i++;
      continue;
    }

    const linkedImage = trimmed.match(/^\[!\[([^\]]*)\]\(([^)\s]+)\)\]\(([^)\s]+)\)$/);
    if (linkedImage) {
      blocks.push({ type: "image", alt: linkedImage[1], src: linkedImage[2], href: linkedImage[3] });
      i++;
      continue;
    }

    const image = trimmed.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
    if (image) {
      blocks.push({ type: "image", alt: image[1], src: image[2], href: "" });
      i++;
      continue;
    }

    const button = trimmed.match(/^\[\[([^\]]+)\]\(([^)\s]+)\)\]$/);
    if (button) {
      blocks.push({ type: "button", label: button[1], url: button[2] });
      i++;
      continue;
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    if (/^>/.test(trimmed)) {
      const quote = [];
      while (i < lines.length && /^>/.test(lines[i].trim())) {
        quote.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({ type: "quote", text: quote.join(" ") });
      continue;
    }

    if (/^[-*]\s+/.test(trimmed) || /^\d+[.)]\s+/.test(trimmed)) {
      const ordered = /^\d+[.)]\s+/.test(trimmed);
      const pattern = ordered ? /^\d+[.)]\s+/ : /^[-*]\s+/;
      const items = [];
      while (i < lines.length && pattern.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(pattern, ""));
        i++;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    // A line ending in two spaces keeps its line break (e.g. a sign-off).
    let para = "";
    while (i < lines.length) {
      const raw = lines[i];
      const next = raw.trim();
      if (!next || /^(#{1,3}\s|>|[-*]\s|\d+[.)]\s|:::|\[\[|-{3,}$|\*{3,}$|!\[|\[!\[|@video\s|\{\{)/i.test(next)) break;
      if (para) para += /\s{2,}$/.test(lines[i - 1]) ? "\u0001" : " ";
      para += next;
      i++;
    }
    blocks.push({ type: "paragraph", text: para });
  }

  return blocks;
}

// ── Web rendering (archive pages; styled by the site's CSS) ───────────────────

export function renderWeb(markdown) {
  return renderBlocksWeb(parseBlocks(markdown));
}

function renderBlocksWeb(blocks) {
  return blocks.map(function (block) {
    switch (block.type) {
      case "heading": {
        const level = Math.min(4, block.level + 1);
        return "<h" + level + ">" + renderInline(block.text, "web") + "</h" + level + ">";
      }
      case "paragraph":
        return "<p>" + renderInline(block.text, "web") + "</p>";
      case "quote":
        return "<blockquote><p>" + renderInline(block.text, "web") + "</p></blockquote>";
      case "list": {
        const tag = block.ordered ? "ol" : "ul";
        return "<" + tag + ">" + block.items.map(function (item) {
          return "<li>" + renderInline(item, "web") + "</li>";
        }).join("") + "</" + tag + ">";
      }
      case "hr":
        return "<hr>";
      case "button": {
        const href = safeUrl(block.url);
        if (!href) return "";
        return '<p class="letter-cta"><a class="btn-primary" href="' + escapeHtml(href) + '">' +
          renderInline(block.label, "web") + "</a></p>";
      }
      case "box":
        return '<div class="letter-box">' + renderBlocksWeb(block.children) + "</div>";
      case "image": {
        const src = safeImage(block.src);
        if (!src) return "";
        const img = '<img src="' + escapeHtml(src) + '" alt="' + escapeHtml(block.alt) + '" loading="lazy">';
        const href = safeUrl(block.href);
        return '<figure class="letter-figure">' + (href ? '<a href="' + escapeHtml(href) + '">' + img + "</a>" : img) +
          (block.alt ? "<figcaption>" + escapeHtml(block.alt) + "</figcaption>" : "") + "</figure>";
      }
      case "video": {
        const href = safeUrl(block.url);
        if (!href) return "";
        const info = videoInfo(href);
        if (info.embed) {
          return '<figure class="letter-video"><div class="letter-video-frame"><iframe src="' + escapeHtml(info.embed) +
            '" title="Video" loading="lazy" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe></div></figure>';
        }
        return '<p class="letter-cta"><a class="btn-primary" href="' + escapeHtml(href) + '">▶ Watch the video</a></p>';
      }
      default:
        return "";
    }
  }).join("\n");
}

// ── Email rendering (inline styles, table layout) ─────────────────────────────

export function renderEmailBody(markdown) {
  return renderBlocksEmail(parseBlocks(markdown), false);
}

function renderBlocksEmail(blocks, inBox) {
  const text = "font-family:" + BRAND.sans + ";font-size:16px;line-height:1.7;color:" + BRAND.char + ";";
  return blocks.map(function (block, index) {
    switch (block.type) {
      case "heading": {
        const sizes = { 1: 26, 2: 22, 3: 18 };
        const size = sizes[block.level] || 18;
        const family = block.level === 3 ? BRAND.sans : BRAND.serif;
        const weight = block.level === 3 ? 600 : 500;
        const top = index === 0 ? 0 : 30;
        return '<h' + (block.level + 1) + ' style="margin:' + top + 'px 0 10px;font-family:' + family +
          ";font-size:" + size + "px;line-height:1.25;font-weight:" + weight + ";letter-spacing:-0.01em;color:" +
          BRAND.char + ';">' + renderInline(block.text, "email") + "</h" + (block.level + 1) + ">";
      }
      case "paragraph":
        return '<p style="margin:0 0 18px;' + text + '">' + renderInline(block.text, "email") + "</p>";
      case "quote":
        return '<blockquote style="margin:24px 0;padding:4px 0 4px 18px;border-left:3px solid ' + BRAND.rust +
          ";font-family:" + BRAND.serif + ";font-style:italic;font-size:19px;line-height:1.55;color:" + BRAND.char +
          ';">' + renderInline(block.text, "email") + "</blockquote>";
      case "list": {
        const tag = block.ordered ? "ol" : "ul";
        return "<" + tag + ' style="margin:0 0 18px;padding-left:22px;' + text + '">' +
          block.items.map(function (item) {
            return '<li style="margin:0 0 8px;">' + renderInline(item, "email") + "</li>";
          }).join("") + "</" + tag + ">";
      }
      case "hr":
        return '<hr style="border:0;border-top:1px solid ' + BRAND.stoneDeep + ';margin:30px 0;">';
      case "button": {
        const href = safeUrl(block.url);
        if (!href) return "";
        return emailButton(block.label, href);
      }
      case "image": {
        const src = safeImage(block.src);
        if (!src) return "";
        const img = '<img src="' + escapeHtml(src) + '" alt="' + escapeHtml(block.alt) + '" width="512" ' +
          'style="display:block;width:100%;max-width:512px;height:auto;border:0;border-radius:6px;">';
        const href = safeUrl(block.href);
        return '<div style="margin:24px 0;">' + (href ? '<a href="' + escapeHtml(href) + '">' + img + "</a>" : img) +
          (block.alt ? '<p style="margin:8px 0 0;font-family:' + BRAND.sans + ";font-size:13px;line-height:1.5;color:" + BRAND.muted + ';">' + escapeHtml(block.alt) + "</p>" : "") + "</div>";
      }
      case "video": {
        const href = safeUrl(block.url);
        if (!href) return "";
        const thumb = safeImage(block.thumb) || videoInfo(href).thumb;
        if (!thumb) return emailButton("▶ Watch the video", href);
        return '<div style="margin:24px 0;"><a href="' + escapeHtml(href) + '">' +
          '<img src="' + escapeHtml(thumb) + '" alt="Play video" width="512" style="display:block;width:100%;max-width:512px;height:auto;border:0;border-radius:6px;"></a>' +
          '<p style="margin:10px 0 0;font-family:' + BRAND.sans + ';font-size:14px;font-weight:600;"><a href="' + escapeHtml(href) +
          '" style="color:' + BRAND.rust + ';text-decoration:none;">▶ Watch the video</a></p></div>';
      }
      case "voice":
        return "%%VOICE%%"; // filled in per recipient (see voices.js)
      case "box":
        if (inBox) return renderBlocksEmail(block.children, true);
        return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" ' +
          'style="margin:26px 0;border-collapse:collapse;"><tr><td style="background:' + BRAND.stone +
          ";border-left:3px solid " + BRAND.rust + ';border-radius:4px;padding:22px 24px 6px;">' +
          renderBlocksEmail(block.children, true) + "</td></tr></table>";
      default:
        return "";
    }
  }).join("\n");
}

function emailButton(label, href) {
  return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 22px;">' +
    '<tr><td style="border-radius:4px;background:' + BRAND.rust + ';">' +
    '<a href="' + escapeHtml(href) + '" style="display:inline-block;padding:13px 22px;font-family:' + BRAND.sans +
    ";font-size:15px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:4px;\">" +
    renderInline(label, "plain") + "</a></td></tr></table>";
}

// Plain-text version, for email clients that prefer it (and for spam scores).
export function renderPlainText(markdown) {
  return String(markdown || "")
    .replace(/\r\n?/g, "\n")
    .replace(/^:::.*$/gm, "")
    .replace(/^@video\s+(\S+).*$/gim, "Watch the video: $1")
    .replace(/^\[!\[([^\]]*)\]\(([^)\s]+)\)\]\(([^)\s]+)\)\s*$/gm, "$1 ($3)")
    .replace(/^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/gm, "$1")
    .replace(/^\[\[([^\]]+)\]\(([^)\s]+)\)\]\s*$/gm, "$1: $2")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1 ($2)")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1$2")
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ── The full newsletter email ─────────────────────────────────────────────────

export function renderEmail(opts) {
  const issue = opts.issue;
  const bodyHtml = opts.bodyHtml != null ? opts.bodyHtml : renderEmailBody(issue.body_md);
  const date = opts.date || "";
  const publication = opts.publicationName || "Leadership & Team Dynamics";
  const preheader = issue.preheader || issue.subtitle || "";
  const footerLinks = [];
  if (opts.webUrl) footerLinks.push('<a href="' + escapeHtml(opts.webUrl) + '" style="color:' + BRAND.muted + ';text-decoration:underline;">Read on the web</a>');
  if (opts.unsubscribeUrl) footerLinks.push('<a href="' + escapeHtml(opts.unsubscribeUrl) + '" style="color:' + BRAND.muted + ';text-decoration:underline;">Unsubscribe</a>');

  return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">' +
    "<title>" + escapeHtml(issue.title) + "</title>" +
    '<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600&family=IBM+Plex+Serif:ital,wght@0,500;1,500&display=swap" rel="stylesheet">' +
    "<style>@media (max-width:620px){.o-card{padding:30px 22px !important}.o-title{font-size:28px !important}}</style>" +
    '</head><body style="margin:0;padding:0;background:' + BRAND.stone + ';">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">' + escapeHtml(preheader) +
    "&#8203;&#160;".repeat(40) + "</div>" +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + BRAND.stone + ';">' +
    '<tr><td align="center" style="padding:28px 12px 40px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">' +

    // Masthead
    '<tr><td style="padding:0 4px 18px;">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td style="vertical-align:middle;padding-right:10px;"><img src="' + BRAND.logo + '" width="30" height="30" alt="" style="display:block;border:0;"></td>' +
    '<td style="vertical-align:middle;font-family:' + BRAND.sans + ';">' +
    '<div style="font-size:16px;font-weight:600;letter-spacing:-0.02em;color:' + BRAND.char + ';line-height:1.1;">orangery.pro</div>' +
    '<div style="font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:' + BRAND.muted + ';line-height:1.4;">' + escapeHtml(publication) + "</div>" +
    "</td></tr></table></td></tr>" +

    // Card
    '<tr><td class="o-card" style="background:' + BRAND.white + ";border:1px solid " + BRAND.stoneDeep + ';border-radius:8px;padding:40px 44px;">' +
    (date ? '<div style="font-family:' + BRAND.sans + ";font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:" + BRAND.rust + ';margin:0 0 14px;">' + escapeHtml(date) + "</div>" : "") +
    '<h1 class="o-title" style="margin:0 0 12px;font-family:' + BRAND.serif + ";font-size:34px;line-height:1.15;font-weight:500;letter-spacing:-0.02em;color:" + BRAND.char + ';">' + escapeHtml(issue.title) + "</h1>" +
    (issue.subtitle ? '<p style="margin:0 0 28px;font-family:' + BRAND.sans + ";font-size:17px;line-height:1.6;color:" + BRAND.muted + ';">' + escapeHtml(issue.subtitle) + "</p>" : '<div style="height:14px;"></div>') +
    '<div style="height:1px;background:' + BRAND.stoneDeep + ';margin:0 0 28px;"></div>' +
    bodyHtml +
    "</td></tr>" +

    // Footer
    '<tr><td style="padding:24px 8px 0;font-family:' + BRAND.sans + ";font-size:12px;line-height:1.7;color:" + BRAND.muted + ';text-align:center;">' +
    "You're receiving this because you subscribed to " + escapeHtml(publication) + ' at <a href="https://orangery.pro" style="color:' + BRAND.muted + ';text-decoration:underline;">orangery.pro</a>.<br>' +
    footerLinks.join(" &nbsp;·&nbsp; ") +
    (opts.mailingAddress ? "<br>" + escapeHtml(opts.mailingAddress) : "") +
    (opts.trackingPixel ? '<img src="' + escapeHtml(opts.trackingPixel) + '" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px;">' : "") +
    "</td></tr>" +

    "</table></td></tr></table></body></html>";
}

// ── Confirmation email ────────────────────────────────────────────────────────

export function renderConfirmEmail(opts) {
  const publication = opts.publicationName || "Leadership & Team Dynamics";
  const body =
    "Thanks for signing up for " + publication + ", Luke Haythorpe's monthly letter on the human side of leadership.\n\n" +
    "Please confirm it was you by clicking the button below. If you didn't sign up, you can ignore this email and you won't hear from us.\n\n" +
    "[[Confirm my subscription](" + opts.confirmUrl + ")]";
  return renderEmail({
    issue: { title: "One quick step", subtitle: "Confirm your email to start receiving the letter.", preheader: "Confirm your subscription to " + publication, body_md: body },
    publicationName: publication,
    mailingAddress: opts.mailingAddress
  });
}

// ── Pages the Worker serves itself ────────────────────────────────────────────

export function renderPage(opts) {
  const action = opts.action || "";
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<title>" + escapeHtml(opts.title) + " · orangery.pro</title>" +
    '<link rel="icon" href="' + BRAND.logo + '">' +
    '<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Serif:ital,wght@0,500;1,500&display=swap" rel="stylesheet">' +
    "<style>" +
    ":root{--char:#121417;--muted:#5c6570;--rust:#f07828;--rust-light:#f48c42;--stone:#f7f8fa;--stone-deep:#e6e8eb}" +
    "*{box-sizing:border-box;margin:0;padding:0}" +
    "body{font-family:'IBM Plex Sans',system-ui,sans-serif;background:var(--stone);color:var(--char);min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px 16px;line-height:1.6}" +
    ".brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:inherit;margin-bottom:22px}" +
    ".brand img{width:30px;height:30px}.brand strong{font-size:17px;letter-spacing:-0.02em}" +
    ".card{background:#fff;border:1px solid var(--stone-deep);border-radius:8px;padding:40px 36px;max-width:520px;width:100%}" +
    ".eyebrow{display:inline-flex;align-items:center;gap:10px;font-size:11px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--rust);margin-bottom:14px}" +
    ".eyebrow::before{content:'';width:22px;height:1px;background:var(--rust)}" +
    "h1{font-family:'IBM Plex Serif',Georgia,serif;font-weight:500;font-size:32px;line-height:1.15;letter-spacing:-0.03em;margin-bottom:12px}" +
    "p{color:var(--muted);font-size:16px;margin-bottom:22px}" +
    ".actions{display:flex;flex-wrap:wrap;gap:10px}" +
    ".btn{display:inline-flex;align-items:center;border-radius:4px;padding:12px 18px;text-decoration:none;font:600 14px 'IBM Plex Sans',sans-serif;cursor:pointer;border:1px solid var(--rust);background:var(--rust);color:#fff}" +
    ".btn:hover{background:var(--rust-light);border-color:var(--rust-light)}" +
    ".btn.secondary{background:transparent;color:var(--char);border-color:rgba(30,32,32,.18)}" +
    ".btn.secondary:hover{border-color:var(--char)}" +
    "</style></head><body>" +
    '<a class="brand" href="https://orangery.pro"><img src="' + BRAND.logo + '" alt=""><strong>orangery.pro</strong></a>' +
    '<main class="card">' +
    (opts.eyebrow ? '<span class="eyebrow">' + escapeHtml(opts.eyebrow) + "</span>" : "") +
    "<h1>" + escapeHtml(opts.title) + "</h1>" +
    "<p>" + escapeHtml(opts.message) + "</p>" +
    (action ? action : "") +
    "</main></body></html>";
}
