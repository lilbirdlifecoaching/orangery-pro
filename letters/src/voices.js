// 5 Voices synopsis for the welcome email.
//
// Put {{voice}} on its own line in the welcome email. Anyone whose voice order
// came in from the 5 Voices assessment gets a short section built from three
// parts below: their foundational voice, their second voice, and the voice
// that sits last in their order. People without a voice order see nothing there.
//
// Edit the words here to change what people read. Keep each part short.

export const CHEMISTRY_URL = "https://cal.com/lukehaythorpe/30min";
export const RELATIONAL_URL = "https://orangery.pro/relationship-dynamic-orangery.html";

export const VOICE_NAMES = ["Nurturer", "Creative", "Guardian", "Connector", "Pioneer"];

// Shown in previews and test emails.
export const SAMPLE_ORDER = ["Nurturer", "Guardian", "Creative", "Connector", "Pioneer"];

export const VOICES = {
  Nurturer: {
    champion: "you champion people",
    strengths: "You notice how people are really doing, and you protect the values and relationships that keep a team healthy. You're often the one quietly holding things together, and people trust you because you're steady and you genuinely care.",
    watch: "Under pressure you may go quiet to keep the peace, or carry more than your share without saying so. Your voice tends to matter most in exactly the moments you're tempted to hold it back.",
    second: "brings care for people into how you lead, so others feel considered, not just directed.",
    last: "you may move past how people are feeling in the push to get things done. The Nurturers around you may feel unheard long before they say so."
  },
  Creative: {
    champion: "you champion ideas and integrity",
    strengths: "You see what could be, and you spot what's off in a plan before anyone else does. You think in concepts and systems, and you care about getting it right, not just getting it done.",
    watch: "Your questions can land as criticism, and your ideas can lose people who haven't caught the \"why\" yet. Translating your thinking is half the work, and it's worth doing.",
    second: "adds fresh thinking and a sense for when something isn't quite right.",
    last: "you may be impatient with ideas that aren't practical yet. The Creatives around you may feel shut down before their thinking is fully formed."
  },
  Guardian: {
    champion: "you champion what's sustainable",
    strengths: "You protect the team's time, resources and standards. You ask the questions others skip: what will this cost, who's doing it, have we thought it through? Teams with a strong Guardian make far fewer avoidable mistakes.",
    watch: "Your caution can read as negativity, especially to people excited about something new. Leading with what you support before you name the risks helps you get heard.",
    second: "keeps your plans grounded in what's realistic and well-resourced.",
    last: "you may skip past the details, the process or the cost. The Guardians around you may feel their concerns are being treated as obstacles."
  },
  Connector: {
    champion: "you champion people coming together",
    strengths: "You know who needs to meet whom, and you bring the kind of energy that gets people on board. You build trust quickly and you make a cause feel personal.",
    watch: "You can say yes to more than you can carry, and enthusiasm can run ahead of follow-through. Under pressure, people may wonder whether you're persuading or listening.",
    second: "helps you rally people and build bridges between them.",
    last: "you may underestimate how much relationships and buy-in matter to getting things done. The Connectors around you may feel their energy is treated as noise."
  },
  Pioneer: {
    champion: "you champion vision and progress",
    strengths: "You see where things need to go and you're willing to lead the charge. You make the call, take ground and help a team believe it can win.",
    watch: "Your pace and certainty can steamroll quieter voices. People may agree in the room and disagree in the hallway. Slowing down to ask is a leadership move, not a delay.",
    second: "adds drive, clarity and a bias for action.",
    last: "you may be slower to take a stand or set the direction. The Pioneers around you may read your hesitation as a lack of commitment."
  }
};

// Turns any text that names the voices in order ("Pioneer, Connector, ..." or
// "1. Pioneer 2. Connector ...") into a clean list. Returns [] if none found.
export function parseVoiceOrder(text) {
  const found = [];
  const re = /nurturer|creative|guardian|connector|pioneer/gi;
  let match;
  while ((match = re.exec(String(text || ""))) && found.length < 5) {
    const name = match[0].charAt(0).toUpperCase() + match[0].slice(1).toLowerCase();
    if (!found.includes(name)) found.push(name);
  }
  return found;
}

export function voiceMarkdown(order) {
  const voices = (Array.isArray(order) ? order : parseVoiceOrder(order)).filter((v) => VOICES[v]);
  if (!voices.length) return "";
  const first = VOICES[voices[0]];
  const lines = [];
  lines.push("## Your voice order");
  lines.push("");
  lines.push(voices.map((v, i) => (i === 0 ? "**" + v + "**" : v)).join(" · "));
  lines.push("");
  lines.push("**As a " + voices[0] + ", " + first.champion + ".** " + first.strengths);
  lines.push("");
  if (voices[1]) {
    lines.push("Your second voice, " + voices[1] + ", " + VOICES[voices[1]].second);
    lines.push("");
  }
  lines.push(":::");
  let watch = "**Worth watching:** " + first.watch;
  if (voices.length === 5) watch += " And with " + voices[4] + " last in your order, " + VOICES[voices[4]].last;
  lines.push(watch);
  lines.push(":::");
  lines.push("");
  lines.push("Results make the most sense when you talk them through. If you'd like to unpack what yours mean for how you lead, grab a free 30-minute call with me.");
  lines.push("");
  lines.push("[[Talk through your results](" + CHEMISTRY_URL + ")]");
  lines.push("");
  lines.push("Prefer to explore on your own? The free [Relational Dynamics tool](" + RELATIONAL_URL + ") shows how your wiring meets someone you work with.");
  return lines.join("\n");
}
