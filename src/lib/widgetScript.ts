/**
 * The script pasted into the free Scriptable app on iPhone.
 * Home screen (small, medium, large): what's on now with a live countdown, what's next, and today's progress.
 * Lock screen (rectangular, circular, inline): the same, cut down.
 * Tapping a widget opens the planner. Running the script itself (in Scriptable, Siri, Shortcuts or the
 * Action button) asks for a task and adds it.
 */
export function widgetScript(origin: string, key: string): string {
  return `// Planner widget v2. Home screen: small, medium or large. Lock screen: rectangular, circular or inline.
// Tap the widget to open the planner. Run the script to add a task.
const API = ${JSON.stringify(`${origin}/api/widget?key=${key}`)};
const APP = ${JSON.stringify(origin)};

const BG_TOP = new Color("#15171c");
const BG_BOTTOM = new Color("#0b0c0f");
const INK = new Color("#f4f2ee");
const MUTED = new Color("#9a958c");
const FAINT = new Color("#ffffff", 0.08);
const HOT = new Color("#ff6a3d");

function fmt(t) {
  const [h, m] = t.split(":").map(Number);
  const hh = h % 12 || 12;
  return hh + (m ? ":" + String(m).padStart(2, "0") : "") + (h < 12 ? "am" : "pm");
}

async function load() {
  const r = new Request(API);
  r.timeoutInterval = 15;
  return await r.loadJSON();
}

function text(stack, value, size, color, weight) {
  const t = stack.addText(String(value));
  t.font = weight === "bold" ? Font.boldSystemFont(size) : weight === "semi" ? Font.semiboldSystemFont(size) : weight === "heavy" ? Font.heavySystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  return t;
}

function label(stack, value, color) {
  const t = text(stack, value.toUpperCase(), 9, color || MUTED, "bold");
  t.lineLimit = 1;
  return t;
}

// A bar drawn as an image: filled share of done out of total.
function bar(done, total, width, color) {
  const h = 5;
  const c = new DrawContext();
  c.size = new Size(width, h);
  c.opaque = false;
  c.respectScreenScale = true;
  const track = new Path();
  track.addRoundedRect(new Rect(0, 0, width, h), h / 2, h / 2);
  c.addPath(track);
  c.setFillColor(FAINT);
  c.fillPath();
  const share = total ? Math.max(0, Math.min(1, done / total)) : 0;
  if (share > 0) {
    const fill = new Path();
    fill.addRoundedRect(new Rect(0, 0, Math.max(h, width * share), h), h / 2, h / 2);
    c.addPath(fill);
    c.setFillColor(color);
    c.fillPath();
  }
  return c.getImage();
}

// A ring for the circular lock screen widget.
function ring(done, total, size) {
  const c = new DrawContext();
  c.size = new Size(size, size);
  c.opaque = false;
  c.respectScreenScale = true;
  const lw = 5;
  const r = size / 2 - lw;
  const cx = size / 2;
  c.setStrokeColor(new Color("#ffffff", 0.25));
  c.setLineWidth(lw);
  c.strokeEllipse(new Rect(lw, lw, size - 2 * lw, size - 2 * lw));
  const share = total ? Math.max(0, Math.min(1, done / total)) : 0;
  c.setFillColor(Color.white());
  const steps = Math.round(share * 72);
  for (let i = 0; i < steps; i++) {
    const a = (i / 72) * 2 * Math.PI - Math.PI / 2;
    const x = cx + r * Math.cos(a);
    const y = cx + r * Math.sin(a);
    c.fillEllipse(new Rect(x - lw / 2, y - lw / 2, lw, lw));
  }
  return c.getImage();
}

function whenLabel(item, today) {
  return (item.day === today ? "" : "Tmrw ") + fmt(item.start);
}

function countdown(stack, item, size, color) {
  const d = stack.addDate(new Date(item.endAt));
  d.applyTimerStyle();
  d.font = Font.boldMonospacedSystemFont(size);
  d.textColor = color;
  d.lineLimit = 1;
  return d;
}

function nowBlock(w, d, compact) {
  const item = d.now;
  const accent = new Color(item.color);
  const top = w.addStack();
  top.centerAlignContent();
  label(top, "Now", accent);
  top.addSpacer();
  if (item.endAt) {
    const left = top.addStack();
    left.centerAlignContent();
    countdown(left, item, compact ? 11 : 12, INK);
    text(left, " left", compact ? 9 : 10, MUTED);
  }
  w.addSpacer(3);
  const title = text(w, item.title, compact ? 15 : 18, INK, "heavy");
  title.lineLimit = compact ? 2 : 1;
  title.minimumScaleFactor = 0.7;
  const sub = w.addStack();
  sub.centerAlignContent();
  text(sub, fmt(item.start) + " to " + fmt(item.end), 10, MUTED);
  if (item.steps) {
    sub.addSpacer(6);
    text(sub, item.steps.done + "/" + item.steps.total + " ticked", 10, accent, "semi");
  }
}

function nextRow(w, item, today) {
  const s = w.addStack();
  s.centerAlignContent();
  const dot = s.addStack();
  dot.size = new Size(6, 6);
  dot.cornerRadius = 3;
  dot.backgroundColor = new Color(item.color);
  s.addSpacer(7);
  const t = text(s, item.title, 12, INK, "semi");
  t.lineLimit = 1;
  s.addSpacer(6);
  s.addSpacer();
  text(s, whenLabel(item, today), 11, MUTED);
}

function footer(w, d, width) {
  const s = w.addStack();
  s.centerAlignContent();
  const c = d.challenge;
  if (c && c.day >= 1 && c.day <= c.of) {
    text(s, "DAY " + c.day, 10, HOT, "heavy");
    text(s, " / " + c.of, 10, MUTED, "semi");
  } else if (c && c.day < 1) {
    text(s, c.name + " starts in " + (1 - c.day) + "d", 10, HOT, "bold");
  }
  s.addSpacer();
  const done = c && c.total ? c.done : d.doneToday || 0;
  const total = c && c.total ? c.total : d.totalToday || 0;
  text(s, done + "/" + total + (c && c.total ? " today" : " done"), 10, MUTED, "semi");
  w.addSpacer(4);
  const img = w.addImage(bar(done, total, width, HOT));
  img.imageSize = new Size(width, 5);
}

function homeWidget(d, family) {
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [BG_TOP, BG_BOTTOM];
  g.locations = [0, 1];
  w.backgroundGradient = g;
  w.setPadding(14, 15, 13, 15);
  w.url = APP;
  const small = family === "small";
  const large = family === "large";
  const width = small ? 125 : 300;

  if (d.now) nowBlock(w, d, small);
  else {
    label(w, d.next.length ? "Free right now" : "All clear", MUTED);
    w.addSpacer(3);
    if (d.next[0]) {
      const t = text(w, "Next: " + d.next[0].title, small ? 14 : 17, INK, "heavy");
      t.lineLimit = 2;
      t.minimumScaleFactor = 0.7;
      text(w, "at " + whenLabel(d.next[0], d.today), 10, MUTED);
    }
  }

  const rows = d.now ? d.next : d.next.slice(1);
  const count = small ? 1 : large ? 5 : 2;
  if (rows.length && count) {
    w.addSpacer(small ? 6 : 9);
    if (!small) label(w, "Next");
    if (!small) w.addSpacer(4);
    for (const item of rows.slice(0, count)) {
      nextRow(w, item, d.today);
      w.addSpacer(4);
    }
  }
  w.addSpacer();
  footer(w, d, width);
  if (d.refreshAt) w.refreshAfterDate = new Date(d.refreshAt);
  return w;
}

function lockWidget(d, family) {
  const w = new ListWidget();
  w.url = APP;
  if (d.refreshAt) w.refreshAfterDate = new Date(d.refreshAt);
  const c = d.challenge;

  if (family === "accessoryInline") {
    const t = d.now ? d.now.title + " until " + fmt(d.now.end) : d.next[0] ? "Next: " + d.next[0].title + " " + fmt(d.next[0].start) : "All clear";
    w.addText(t);
    return w;
  }

  if (family === "accessoryCircular") {
    const done = c && c.total ? c.done : d.doneToday || 0;
    const total = c && c.total ? c.total : d.totalToday || 0;
    w.backgroundImage = ring(done, total, 76);
    w.addSpacer();
    const s = w.addStack();
    s.addSpacer();
    const col = s.addStack();
    col.layoutVertically();
    col.centerAlignContent();
    const big = col.addText(c && c.day >= 1 ? String(c.day) : done + "/" + total);
    big.font = Font.heavySystemFont(c && c.day >= 1 ? 20 : 13);
    big.centerAlignText();
    if (c && c.day >= 1) {
      const small = col.addText("of " + c.of);
      small.font = Font.systemFont(9);
      small.centerAlignText();
    }
    s.addSpacer();
    w.addSpacer();
    return w;
  }

  // Rectangular: now + countdown, then next.
  if (d.now) {
    const top = w.addStack();
    top.centerAlignContent();
    const t = top.addText(d.now.title);
    t.font = Font.boldSystemFont(14);
    t.lineLimit = 1;
    const row = w.addStack();
    row.centerAlignContent();
    const left = row.addDate(new Date(d.now.endAt));
    left.applyTimerStyle();
    left.font = Font.boldMonospacedSystemFont(12);
    const l = row.addText(" left" + (d.now.steps ? " · " + d.now.steps.done + "/" + d.now.steps.total : ""));
    l.font = Font.systemFont(12);
  } else {
    const t = w.addText(d.next[0] ? "Free until " + fmt(d.next[0].start) : "All clear");
    t.font = Font.boldSystemFont(14);
  }
  const n = d.now ? d.next[0] : d.next[1];
  if (n) {
    const t = w.addText("Next " + whenLabel(n, d.today) + " " + n.title);
    t.font = Font.systemFont(12);
    t.lineLimit = 1;
    t.textOpacity = 0.8;
  } else if (c && c.day >= 1) {
    const t = w.addText("Day " + c.day + " of " + c.of + " · " + c.done + "/" + c.total);
    t.font = Font.systemFont(12);
  }
  return w;
}

function errorWidget(message) {
  const w = new ListWidget();
  w.backgroundColor = BG_BOTTOM;
  w.url = APP;
  const t = w.addText(message);
  t.textColor = MUTED;
  t.font = Font.systemFont(11);
  return w;
}

async function widget() {
  const family = config.widgetFamily || "medium";
  let d;
  try {
    d = await load();
  } catch (e) {
    return errorWidget("Planner is offline");
  }
  if (d.error) return errorWidget(d.error);
  return family.startsWith("accessory") ? lockWidget(d, family) : homeWidget(d, family);
}

async function addTask() {
  const a = new Alert();
  a.title = "Add to Planner";
  a.message = "e.g. Call Gaz tomorrow 3pm ~trav !high";
  a.addTextField("What needs doing?");
  a.addAction("Add");
  a.addAction("Show the widget");
  a.addCancelAction("Cancel");
  const choice = await a.presentAlert();
  if (choice === 1) {
    const w = await widget();
    await w.presentMedium();
    return;
  }
  if (choice !== 0) return;
  const value = a.textFieldValue(0).trim();
  if (!value) return;
  const r = new Request(API);
  r.method = "POST";
  r.headers = { "Content-Type": "application/json" };
  r.body = JSON.stringify({ text: value });
  const res = await r.loadJSON();
  const done = new Alert();
  done.title = res.ok ? "Added" : "Didn't add it";
  done.message = res.ok ? res.title + (res.time ? ", " + fmt(res.time) : "") : res.error || "Try again";
  done.addAction("OK");
  if (res.ok) done.addAction("Open Planner");
  if ((await done.presentAlert()) === 1) Safari.open(APP);
}

if (config.runsInWidget || config.runsInAccessoryWidget) {
  Script.setWidget(await widget());
} else if (args.queryParameters && args.queryParameters.open) {
  Safari.open(APP);
} else {
  await addTask();
}
Script.complete();
`;
}
