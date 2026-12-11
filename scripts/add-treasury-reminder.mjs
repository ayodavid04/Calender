// 11 Dec 2026: Treasury month-end (TradingFramework demo strategy #14) opens Mon 28 Dec 23:00 UK and
// closes Thu 31 Dec 17:50 UK. The watcher skips the month if it starts more than 2h late, so the laptop,
// the Claude app and MT5 must be up before 23:00 on the 28th. One-off fixed event on that day (an event
// buzzes through the day before: feedback-appointments-buzz-day-before). Skips if already in.
//   node scripts/add-treasury-reminder.mjs            dry run
//   node scripts/add-treasury-reminder.mjs --apply    saves
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const root = "C:/dev/planner";
const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const svc = async (path, body) => {
  const r = await fetch(`${env.PLANNER_API_URL}/svc/${path}`, { method: "POST", headers: { "content-type": "application/json", "x-svc-secret": env.PLANNER_SVC_SECRET }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
const apply = process.argv.includes("--apply");
const TITLE = "TRADING: laptop + MT5 on for Treasury month-end (opens 23:00)";

const parts = await svc("parts", { with_tasks: true });
const lists = parts.lists ?? [];
console.log("lists:", lists.map((l) => `${l.name ?? l.title} (${l.id})`).join(", ") || "(none returned)");
const trading = lists.find((l) => /trading/i.test(l.name ?? l.title ?? ""));
if (parts.tasks.some((t) => t.title === TITLE && t.status === "todo")) {
  console.log("already in, nothing to do");
  process.exit(0);
}
const now = new Date().toISOString();
const id = randomUUID();
const data = {
  id, title: TITLE, listId: trading?.id ?? null, tags: ["trading"], priority: 3,
  day: "2026-12-28", time: "22:30", duration: 30, countdown: true,
  deadline: null, kind: "fixed", status: "todo", createdAt: now, closedAt: null, updatedAt: now,
  notes:
    "The demo bot buys 1 lot of the 5-year T-note CFD (UST05Y_H7) at 23:00 UK tonight and sells it Thu 31 Dec 17:50 UK.\n" +
    "If the watcher isn't running by 01:00 the whole month is skipped, so be set up before 23:00 and leave it all on until Thu evening.\n" +
    "Demo account only. Nothing for you to trade.\n" +
    "Why: docs/TREASURY_MONTH_END_IC_CFD_20261012.md and docs/DESK_PLAYBOOK.md #14 in C:\\dev\\TradingFramework.",
  checklist: [
    "Laptop plugged in, lid open or set not to sleep",
    "Claude app open",
    "MT5 open, logged into ICMarketsSC-Demo, Algo Trading button on (green)",
    "Watcher running: no var\\watch.paused file in C:\\dev\\TradingFramework (run scripts\\desk\\start_watch.cmd if there is)",
    "Optional dry run: python scripts/analysis/trading_desk/tsy_contracts.py check (sends nothing)",
    "After 23:00: the bot's journal shows the tsy-2026-12 order",
    "Leave everything on until Thu 31 Dec 17:50 UK",
  ].map((text, i) => ({ id: String(i), text, done: false })),
};
console.log(`${data.day} ${data.time} ${data.duration}m  ${TITLE}  (list: ${trading ? trading.name ?? trading.title : "none"})`);
if (apply) {
  await svc("sync", { user_id: parts.user_id, since: Number.MAX_SAFE_INTEGER, changes: [{ kind: "task", id, stamp: now, data }] });
  console.log("saved");
}
