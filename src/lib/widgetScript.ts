/**
 * The script pasted into the free Scriptable app on iPhone. As a home screen widget it shows what's on now
 * and next; tapped (or run from Siri, Shortcuts or the Action button) it asks for a task and adds it.
 */
export function widgetScript(origin: string, key: string): string {
  return `// Planner widget. Small or medium home screen widget; tap it to add a task.
const API = ${JSON.stringify(`${origin}/api/widget?key=${key}`)};
const APP = ${JSON.stringify(origin)};

const ink = Color.dynamic(new Color("#1a1a1a"), new Color("#eceae5"));
const muted = Color.dynamic(new Color("#8a847b"), new Color("#8e897f"));
const bg = Color.dynamic(new Color("#fbfaf7"), new Color("#161513"));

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

function line(w, item, label, today) {
  const s = w.addStack();
  s.layoutHorizontally();
  s.centerAlignContent();
  const bar = s.addStack();
  bar.size = new Size(3, 30);
  bar.cornerRadius = 2;
  bar.backgroundColor = new Color(item.color);
  s.addSpacer(7);
  const col = s.addStack();
  col.layoutVertically();
  const t = col.addText(item.title);
  t.font = Font.semiboldSystemFont(13);
  t.textColor = ink;
  t.lineLimit = 1;
  const when = item.day === today ? fmt(item.start) : "Tomorrow " + fmt(item.start);
  const sub = col.addText(label === "now" ? "Now, until " + fmt(item.end) : when);
  sub.font = Font.systemFont(11);
  sub.textColor = muted;
}

async function widget() {
  const w = new ListWidget();
  w.backgroundColor = bg;
  w.setPadding(14, 14, 14, 14);
  let d;
  try {
    d = await load();
  } catch (e) {
    const t = w.addText("Planner is offline");
    t.textColor = muted;
    t.font = Font.systemFont(12);
    return w;
  }
  if (d.error) {
    const t = w.addText(d.error);
    t.textColor = muted;
    t.font = Font.systemFont(11);
    return w;
  }
  const big = config.widgetFamily !== "small";
  const head = w.addText(d.left ? d.left + " left today" : "Nothing left today");
  head.font = Font.mediumSystemFont(10);
  head.textColor = muted;
  w.addSpacer(6);
  if (d.now) {
    line(w, d.now, "now", d.today);
    w.addSpacer(6);
  }
  for (const item of d.next.slice(0, big ? (d.now ? 2 : 3) : d.now ? 1 : 2)) {
    line(w, item, "next", d.today);
    w.addSpacer(6);
  }
  if (!d.now && !d.next.length) {
    const t = w.addText("All clear");
    t.font = Font.semiboldSystemFont(14);
    t.textColor = ink;
  }
  w.addSpacer();
  if (d.refreshAt) w.refreshAfterDate = new Date(d.refreshAt);
  return w;
}

async function addTask() {
  const a = new Alert();
  a.title = "Add to Planner";
  a.message = "e.g. Call Gaz tomorrow 3pm ~trav !high";
  a.addTextField("What needs doing?");
  a.addAction("Add");
  a.addCancelAction("Cancel");
  if ((await a.presentAlert()) !== 0) return;
  const text = a.textFieldValue(0).trim();
  if (!text) return;
  const r = new Request(API);
  r.method = "POST";
  r.headers = { "Content-Type": "application/json" };
  r.body = JSON.stringify({ text });
  const res = await r.loadJSON();
  const done = new Alert();
  done.title = res.ok ? "Added" : "Didn't add it";
  done.message = res.ok ? res.title + (res.time ? ", " + fmt(res.time) : "") : res.error || "Try again";
  done.addAction("OK");
  if (res.ok) done.addAction("Open Planner");
  if ((await done.presentAlert()) === 1) Safari.open(APP);
}

if (config.runsInWidget) {
  Script.setWidget(await widget());
} else if (args.queryParameters && args.queryParameters.open) {
  Safari.open(APP);
} else {
  await addTask();
}
Script.complete();
`;
}
