// The planner's data API on Cloudflare (Worker + D1). Replaced Supabase in Nov 2026 after the
// whole-document sync used up Supabase's free bandwidth on two projects.
//
// The rule this file keeps: nothing sends the whole planner unless a device has never synced.
// A device sends only the items it changed and gets back only rows newer than the last number it saw.
//
// Two kinds of caller:
//   the app:       Authorization: Bearer <session token>   (token made by /svc/session after the Vercel login check)
//   Vercel server: x-svc-secret: <SVC_SECRET>               (reminders, widget, sign-in, DM webhook, scripts)

import { runSupaWatch, type WatchEnv } from "./supawatch";

interface Env extends WatchEnv {
  DB: D1Database;
  SVC_SECRET: string;
  APP_ORIGIN: string; // https://davids-planner.vercel.app
  CRON_SECRET: string;
}

type Row = Record<string, unknown>;

const KINDS = new Set(["task", "client", "project", "deleted", "meta"]);
const MAX_PULL = 1000;
const MAX_CHANGES = 300;
const NOTE_COLS =
  "id, space_id, section_id, project_id, part_id, task_id, author, kind, title, body, tidy, feeling, day, images, made_for, block_id, block_title, created_at, updated_at, deleted_at";
const THREAD_COLS = "id, channel, account_id, external_user_id, name, username, status, client_id, last_message_at, last_direction, last_text, updated_at";
const MESSAGE_COLS = "id, thread_id, mid, direction, text, attachments, sent_at, created_at";

const now = () => new Date().toISOString();

function cors(env: Env, origin: string | null): Record<string, string> {
  const ok = origin && (origin === env.APP_ORIGIN || /^http:\/\/localhost:\d+$/.test(origin));
  return ok
    ? {
        "Access-Control-Allow-Origin": origin!,
        "Access-Control-Allow-Headers": "authorization, content-type",
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, OPTIONS",
        "Access-Control-Max-Age": "86400",
        Vary: "Origin",
      }
    : {};
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function userFromToken(env: Env, token: string | null): Promise<string | null> {
  if (!token || token.length < 32) return null;
  const row = await env.DB.prepare("select user_id from sessions where token_hash = ?").bind(await sha256(token)).first<{ user_id: string }>();
  return row?.user_id ?? null;
}

/* ---------------- planner items ---------------- */

interface Change {
  kind: string;
  id: string;
  stamp: string;
  data: unknown;
}

/** Saves the changes a device sent (newest copy wins), then hands back every row after `since`. */
async function sync(env: Env, userId: string, since: number, changes: Change[]) {
  const db = env.DB;
  const sent = new Set<string>();
  if (changes.length) {
    const stmts: D1PreparedStatement[] = [db.prepare("insert into counters (user_id, seq) values (?, 0) on conflict do nothing").bind(userId)];
    for (const c of changes.slice(0, MAX_CHANGES)) {
      if (!KINDS.has(c.kind) || typeof c.id !== "string" || typeof c.stamp !== "string") continue;
      sent.add(`${c.kind}:${c.id}:${c.stamp}`);
      stmts.push(db.prepare("update counters set seq = seq + 1 where user_id = ?").bind(userId));
      stmts.push(
        db
          .prepare(
            `insert into items (user_id, kind, id, data, stamp, seq) values (?1, ?2, ?3, ?4, ?5, (select seq from counters where user_id = ?1))
             on conflict (user_id, kind, id) do update set data = excluded.data, stamp = excluded.stamp, seq = excluded.seq
             where excluded.stamp > items.stamp`,
          )
          .bind(userId, c.kind, c.id, JSON.stringify(c.data), c.stamp),
      );
      // A delete removes the item's row too, so a new device never downloads things that are gone.
      if (c.kind === "deleted")
        stmts.push(db.prepare("delete from items where user_id = ? and id = ? and kind in ('task','client','project') and stamp <= ?").bind(userId, c.id, c.stamp));
    }
    await db.batch(stmts);
  }

  const [rows, counter] = await db.batch([
    db.prepare("select kind, id, stamp, seq, data from items where user_id = ? and seq > ? order by seq limit ?").bind(userId, since, MAX_PULL),
    db.prepare("select seq from counters where user_id = ?").bind(userId),
  ]);
  const list = rows.results as { kind: string; id: string; stamp: string; seq: number; data: string }[];
  const more = list.length === MAX_PULL;
  const top = more ? list[list.length - 1].seq : Math.max(since, (counter.results[0] as { seq?: number } | undefined)?.seq ?? 0);
  // Built as text so the stored JSON passes straight through (no parsing here).
  const out = list
    .filter((r) => !sent.has(`${r.kind}:${r.id}:${r.stamp}`))
    .map((r) => `{"kind":${JSON.stringify(r.kind)},"id":${JSON.stringify(r.id)},"stamp":${JSON.stringify(r.stamp)},"data":${r.data}}`);
  return `{"seq":${top},"more":${more},"rows":[${out.join(",")}]}`;
}

function todayIn(tz: string, offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** Settings, lists and the tasks near today: what reminders and the widget need, never the whole planner. */
async function slim(env: Env, opts: { widgetKey?: string | null; daysBack?: number; daysAhead?: number; countdownAhead?: number | null }) {
  const metas = opts.widgetKey
    ? await env.DB.prepare("select user_id, data from items where kind = 'meta' and json_extract(data, '$.settings.widgetKey') = ?").bind(opts.widgetKey).all()
    : await env.DB.prepare("select user_id, data from items where kind = 'meta'").all();
  const out: string[] = [];
  for (const m of metas.results as { user_id: string; data: string }[]) {
    const tz = (await env.DB.prepare("select json_extract(?, '$.settings.timeZone') as tz").bind(m.data).first<{ tz: string | null }>())?.tz || "Europe/London";
    const from = todayIn(tz, -(opts.daysBack ?? 1));
    const to = todayIn(tz, opts.daysAhead ?? 1);
    const cd = opts.countdownAhead == null ? null : todayIn(tz, opts.countdownAhead);
    // Two indexed reads (see items_task_day): the tasks near today, then open countdowns from today on.
    const near = await env.DB.prepare(
      "select id, data from items where user_id = ?1 and kind = 'task' and json_extract(data, '$.day') between ?2 and ?3",
    )
      .bind(m.user_id, from, to)
      .all<{ id: string; data: string }>();
    const ahead = await env.DB.prepare(
      `select id, data from items where user_id = ?1 and kind = 'task' and json_extract(data, '$.day') > ?2
         and (?3 is null or json_extract(data, '$.day') <= ?3)
         and json_extract(data, '$.countdown') = 1 and json_extract(data, '$.status') = 'todo'`,
    )
      .bind(m.user_id, to, cd)
      .all<{ id: string; data: string }>();
    const seenIds = new Set<string>();
    const tasks = { results: [...near.results, ...ahead.results].filter((t) => !seenIds.has(t.id) && seenIds.add(t.id)) };
    const meta = await env.DB.prepare("select json_extract(?1, '$.settings') as settings, json_extract(?1, '$.lists') as lists").bind(m.data).first<{ settings: string | null; lists: string | null }>();
    out.push(
      `{"user_id":${JSON.stringify(m.user_id)},"data":{"settings":${meta?.settings ?? "{}"},"lists":${meta?.lists ?? "[]"},"tasks":[${tasks.results.map((t) => t.data).join(",")}]}}`,
    );
  }
  return `[${out.join(",")}]`;
}

/* ---------------- notes ---------------- */

async function pullNotes(env: Env, userId: string, since: string | null) {
  const q = since
    ? env.DB.prepare(`select ${NOTE_COLS} from notes where user_id = ? and updated_at > ? order by updated_at limit 500`).bind(userId, since)
    : env.DB.prepare(`select ${NOTE_COLS} from notes where user_id = ? order by updated_at limit 500`).bind(userId);
  const { results } = await q.all<Row>();
  return results.map((r) => ({ ...r, images: JSON.parse((r.images as string) || "[]") }));
}

/** What a note was for: one of three words, or nothing (Claude's and the agents' notes, and notes from before 10 Dec 2026). */
const madeFor = (v: unknown) => (v === "random" || v === "while" || v === "after" ? v : null);

async function saveNote(env: Env, userId: string, n: Row) {
  if (typeof n.id !== "string") throw new Error("note needs an id");
  // Server time, a little after anything already stored, so pulls by updated_at never skip one.
  const last = await env.DB.prepare("select max(updated_at) as m from notes where user_id = ?").bind(userId).first<{ m: string | null }>();
  let at = now();
  if (last?.m && last.m >= at) at = new Date(Date.parse(last.m) + 1).toISOString();
  const s = (k: string) => (n[k] == null ? null : String(n[k]));
  await env.DB.prepare(
    `insert into notes (id, user_id, space_id, section_id, project_id, part_id, task_id, author, kind, title, body, tidy, feeling, day, images, created_at, updated_at, deleted_at, made_for, block_id, block_title)
     values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)
     on conflict (id) do update set space_id = ?3, section_id = ?4, project_id = ?5, part_id = ?6, task_id = ?7, author = ?8, kind = ?9,
       title = ?10, body = ?11, tidy = ?12, feeling = ?13, day = ?14, images = ?15, updated_at = ?17, deleted_at = ?18,
       made_for = ?19, block_id = ?20, block_title = ?21
     where notes.user_id = ?2`,
  )
    .bind(n.id, userId, s("space_id"), s("section_id"), s("project_id"), s("part_id"), s("task_id"), s("author") ?? "me", s("kind") ?? "note", s("title"),
      s("body") ?? "", s("tidy"), s("feeling"), s("day"), JSON.stringify(n.images ?? []), s("created_at") ?? at, at, s("deleted_at"),
      madeFor(n.made_for), s("block_id"), s("block_title"))
    .run();
  return { updated_at: at };
}

/* ---------------- DM inbox ---------------- */

async function inboxReceive(env: Env, p: Row) {
  const db = env.DB;
  const userId = String(p.user_id);
  const sentAt = String(p.sent_at);
  const preview = String(p.preview ?? "").slice(0, 200);
  await db
    .prepare(
      `insert into inbox_threads (id, user_id, channel, account_id, external_user_id, last_message_at, last_direction, last_text)
       values (?, ?, ?, ?, ?, ?, ?, ?) on conflict (user_id, channel, external_user_id) do update set account_id = excluded.account_id`,
    )
    .bind(crypto.randomUUID(), userId, p.channel, p.account_id, p.contact_id, sentAt, p.direction, preview)
    .run();
  const thread = (await db.prepare("select id from inbox_threads where user_id = ? and channel = ? and external_user_id = ?").bind(userId, p.channel, p.contact_id).first<{ id: string }>())!;
  const ins = await db
    .prepare("insert into inbox_messages (id, thread_id, user_id, mid, direction, text, attachments, sent_at) values (?, ?, ?, ?, ?, ?, ?, ?) on conflict (user_id, mid) do nothing")
    .bind(crypto.randomUUID(), thread.id, userId, p.mid, p.direction, p.text ?? null, JSON.stringify(p.attachments ?? []), sentAt)
    .run();
  const inserted = (ins.meta.changes ?? 0) > 0;
  if (inserted) {
    // Only the newest message decides the preview and whether it's waiting on a reply.
    await db
      .prepare(
        `update inbox_threads set
           status = case when ?2 < last_message_at then status
                         when ?3 = 'in' and status in ('replied','archived') then 'new'
                         when ?3 = 'out' and status = 'new' then 'replied' else status end,
           last_direction = case when ?2 >= last_message_at then ?3 else last_direction end,
           last_text = case when ?2 >= last_message_at then ?4 else last_text end,
           last_message_at = max(last_message_at, ?2),
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         where id = ?1`,
      )
      .bind(thread.id, sentAt, p.direction, preview)
      .run();
  }
  const t = await db.prepare("select id, name, username, client_id from inbox_threads where id = ?").bind(thread.id).first<Row>();
  return { thread_id: thread.id, inserted, name: t?.name ?? null, username: t?.username ?? null, client_id: t?.client_id ?? null };
}

/* ---------------- Travinyx sales ---------------- */

const STAGES = new Set(["new", "contacted", "talking", "proposal", "won", "lost"]);
const LEAD_COLS = "id, data, stage, tps, tps_at, updated_at";

/** The leads changed since `since` (all of them the first time), the board if it changed, and the log for those leads. */
async function salesPull(env: Env, userId: string, since: string | null) {
  const db = env.DB;
  const [leads, board, log] = await db.batch([
    since
      ? db.prepare(`select ${LEAD_COLS} from sales_leads where user_id = ? and updated_at > ? order by updated_at limit 1000`).bind(userId, since)
      : db.prepare(`select ${LEAD_COLS} from sales_leads where user_id = ? order by updated_at limit 1000`).bind(userId),
    db.prepare("select data, updated_at from sales_board where user_id = ? and (? is null or updated_at > ?)").bind(userId, since, since),
    since
      ? db.prepare("select id, lead_id, channel, outcome, note, next_date, created_at from sales_log where user_id = ? and created_at > ? order by created_at").bind(userId, since)
      : db.prepare("select id, lead_id, channel, outcome, note, next_date, created_at from sales_log where user_id = ? order by created_at desc limit 500").bind(userId),
  ]);
  const rows = leads.results as { id: string; data: string; stage: string; tps: string | null; tps_at: string | null; updated_at: string }[];
  const b = board.results[0] as { data: string; updated_at: string } | undefined;
  const top = [since ?? "", b?.updated_at ?? "", ...rows.map((r) => r.updated_at), ...(log.results as { created_at: string }[]).map((l) => l.created_at)].sort().pop() || null;
  // Built as text so stored JSON passes straight through.
  const leadJson = rows.map(
    (r) => `{"id":${JSON.stringify(r.id)},"stage":${JSON.stringify(r.stage)},"tps":${JSON.stringify(r.tps)},"tps_at":${JSON.stringify(r.tps_at)},"data":${r.data}}`,
  );
  return `{"at":${JSON.stringify(top)},"leads":[${leadJson.join(",")}],"board":${b ? b.data : "null"},"log":${JSON.stringify(log.results)}}`;
}

/** A time after every row already stored, so pulls by updated_at never skip one. */
async function salesStamp(env: Env, userId: string) {
  const last = await env.DB.prepare("select max(m) as m from (select max(updated_at) as m from sales_leads where user_id = ?1 union all select max(created_at) from sales_log where user_id = ?1)")
    .bind(userId)
    .first<{ m: string | null }>();
  let at = now();
  if (last?.m && last.m >= at) at = new Date(Date.parse(last.m) + 1).toISOString();
  return at;
}

/** What a logged call does to the lead's stage. A lead already further on stays where it is. */
const OUTCOME_STAGE: Record<string, string> = {
  talked: "talking",
  "not interested": "lost",
  "no answer": "contacted",
  voicemail: "contacted",
  gatekeeper: "contacted",
  "call back": "contacted",
  sent: "contacted",
};

async function salesLog(env: Env, userId: string, b: Row) {
  if (typeof b.id !== "string" || typeof b.lead_id !== "string" || typeof b.outcome !== "string") throw new Error("id, lead_id and outcome needed");
  const at = await salesStamp(env, userId);
  const stage = OUTCOME_STAGE[b.outcome];
  const stmts = [
    env.DB.prepare("insert into sales_log (id, user_id, lead_id, channel, outcome, note, next_date, created_at) values (?, ?, ?, ?, ?, ?, ?, ?) on conflict (id) do nothing").bind(
      b.id,
      userId,
      b.lead_id,
      b.channel === "email" ? "email" : "call",
      b.outcome,
      (b.note as string) || null,
      (b.next_date as string) || null,
      at,
    ),
  ];
  if (stage)
    stmts.push(
      env.DB.prepare(
        `update sales_leads set stage = ?1, updated_at = ?2 where user_id = ?3 and id = ?4
           and ((?1 = 'lost' and stage != 'won') or (stage in ('new','contacted') and ?1 != stage))`,
      ).bind(stage, at, userId, b.lead_id),
    );
  await env.DB.batch(stmts);
  return { at };
}

async function salesLead(env: Env, userId: string, id: string, b: Row) {
  const at = await salesStamp(env, userId);
  if (typeof b.stage === "string") {
    if (!STAGES.has(b.stage)) throw new Error("unknown stage");
    await env.DB.prepare("update sales_leads set stage = ?, updated_at = ? where user_id = ? and id = ?").bind(b.stage, at, userId, id).run();
  }
  if ("tps" in b) {
    const tps = b.tps === "clear" || b.tps === "listed" ? b.tps : null;
    await env.DB.prepare("update sales_leads set tps = ?, tps_at = ?, tps_exported = 0, updated_at = ? where user_id = ? and id = ?")
      .bind(tps, tps ? at.slice(0, 10) : null, at, userId, id)
      .run();
  }
  return { at };
}

/** From the laptop: leads (data only, stage only on a lead's first push) and the board. */
async function salesPush(env: Env, userId: string, b: Row) {
  const db = env.DB;
  const at = await salesStamp(env, userId);
  const leads = (b.leads as { id: string; data: unknown; stage?: string }[]) ?? [];
  const stmts: D1PreparedStatement[] = [];
  for (const l of leads) {
    if (typeof l.id !== "string") continue;
    stmts.push(
      db
        .prepare(
          `insert into sales_leads (user_id, id, data, stage, updated_at) values (?1, ?2, ?3, ?4, ?5)
           on conflict (user_id, id) do update set data = excluded.data, updated_at = excluded.updated_at where sales_leads.data != excluded.data`,
        )
        .bind(userId, l.id, JSON.stringify(l.data), STAGES.has(l.stage ?? "") ? l.stage : "new", at),
    );
  }
  if (b.board !== undefined)
    stmts.push(
      db
        .prepare("insert into sales_board (user_id, data, updated_at) values (?1, ?2, ?3) on conflict (user_id) do update set data = excluded.data, updated_at = excluded.updated_at where sales_board.data != excluded.data")
        .bind(userId, JSON.stringify(b.board), at),
    );
  let changed = 0;
  for (let i = 0; i < stmts.length; i += 50) for (const r of await db.batch(stmts.slice(i, i + 50))) changed += r.meta.changes ?? 0;
  return { changed };
}

/** For the laptop: calls not yet in contact-log.csv, and TPS checks not yet in leads-master.csv. */
async function salesOut(env: Env, userId: string) {
  const [log, tps] = await env.DB.batch([
    env.DB.prepare("select id, lead_id, channel, outcome, note, next_date, created_at from sales_log where user_id = ? and exported_at is null order by created_at").bind(userId),
    env.DB.prepare("select id, tps, tps_at from sales_leads where user_id = ? and tps_exported = 0").bind(userId),
  ]);
  return { log: log.results, tps: tps.results };
}

async function salesExported(env: Env, userId: string, b: Row) {
  const at = now();
  const stmts = [
    ...((b.log_ids as string[]) ?? []).map((id) => env.DB.prepare("update sales_log set exported_at = ? where user_id = ? and id = ?").bind(at, userId, id)),
    ...((b.tps_ids as string[]) ?? []).map((id) => env.DB.prepare("update sales_leads set tps_exported = 1 where user_id = ? and id = ?").bind(userId, id)),
  ];
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  return { ok: true };
}

/** The one account, for laptop scripts that don't pass user_id. */
async function ownerId(env: Env, b: Row): Promise<string> {
  if (typeof b.user_id === "string") return b.user_id;
  const { results } = await env.DB.prepare("select id from users limit 2").all<{ id: string }>();
  if (results.length !== 1) throw new Error("More than one account: pass user_id");
  return results[0].id;
}

/* ---------------- task history ---------------- */

const MAX_HISTORY = 300;

/** Saves History lines (who changed what on a task). Same id twice is ignored, so a resend does no harm. */
async function saveHistory(env: Env, userId: string, events: unknown) {
  if (!Array.isArray(events)) return { saved: 0 };
  const stmts: D1PreparedStatement[] = [];
  for (const e of events.slice(0, MAX_HISTORY) as Row[]) {
    if (typeof e.id !== "string" || typeof e.taskId !== "string" || typeof e.at !== "string" || typeof e.text !== "string") continue;
    stmts.push(
      env.DB.prepare("insert into history (id, user_id, task_id, at, who, text, tag) values (?, ?, ?, ?, ?, ?, ?) on conflict (id) do nothing").bind(
        e.id,
        userId,
        e.taskId,
        e.at,
        String(e.who ?? "You").slice(0, 40),
        e.text.slice(0, 500),
        typeof e.tag === "string" ? e.tag : null,
      ),
    );
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  return { saved: stmts.length };
}

/** One task's History, oldest first. Only ever one task: the app asks when a task is opened. */
async function taskHistory(env: Env, userId: string, taskId: string) {
  const { results } = await env.DB.prepare(
    `select id, task_id as taskId, at, who, text, tag from history where user_id = ? and task_id = ? order by at desc limit ${MAX_HISTORY}`,
  )
    .bind(userId, taskId)
    .all();
  return results.reverse();
}

/* ---------------- Claude + Codex ---------------- */

const SHARED_NAME = /^(daily\/\d{4}-\d{2}-\d{2}-(claude|codex)|[a-z0-9-]{1,60})\.md$/;

/** The small notes Claude and Codex share: every subject, and what each learned over the last days they wrote. */
async function sharedNotes(env: Env, userId: string) {
  const [subjects, daily] = await env.DB.batch([
    env.DB.prepare("select name, body, updated_at from shared_notes where user_id = ? and name not like 'daily/%' order by name").bind(userId),
    env.DB.prepare("select name, body, updated_at from shared_notes where user_id = ? and name like 'daily/%' order by name desc limit 20").bind(userId),
  ]);
  return [...subjects.results, ...daily.results];
}

/** From the laptop: every subject file plus recent days. A subject whose file is gone goes here too; days are kept. */
async function sharedPush(env: Env, userId: string, b: Row) {
  const files = ((b.files as { name: string; body: string }[]) ?? []).filter((f) => SHARED_NAME.test(f.name) && typeof f.body === "string" && f.body.length <= 6000);
  const subjects = files.filter((f) => !f.name.startsWith("daily/")).map((f) => f.name);
  if (!subjects.length) throw new Error("no subject files sent");
  const at = now();
  const stmts = files.map((f) =>
    env.DB.prepare(
      `insert into shared_notes (user_id, name, body, updated_at) values (?1, ?2, ?3, ?4)
       on conflict (user_id, name) do update set body = excluded.body, updated_at = excluded.updated_at where shared_notes.body != excluded.body`,
    ).bind(userId, f.name, f.body, at),
  );
  stmts.push(
    env.DB.prepare(`delete from shared_notes where user_id = ? and name not like 'daily/%' and name not in (${subjects.map(() => "?").join(", ")})`).bind(userId, ...subjects),
  );
  let changed = 0;
  for (const r of await env.DB.batch(stmts)) changed += r.meta.changes ?? 0;
  return { changed, files: files.length };
}

/* ---------------- jobs ---------------- */

const JOB_STATUS = new Set(["To apply", "Applied", "Interview", "Offer", "Rejected", "No reply", "Skipped", "", "registered", "swap"]);
const JOB_COLS = "kind, id, data, status, on_date, interview, gone, exported, changed_at, updated_at";

type JobRow = { kind: string; id: string; data: string; status: string; on_date: string | null; interview: string | null; gone: number; exported: number; changed_at: string | null; updated_at: string };

/** Built as text so the stored JSON passes straight through. */
const jobJson = (r: JobRow) =>
  `{"kind":${JSON.stringify(r.kind)},"id":${JSON.stringify(r.id)},"status":${JSON.stringify(r.status)},"on":${JSON.stringify(r.on_date)},"iv":${JSON.stringify(r.interview)},"gone":${!!r.gone},"saved":${!!r.exported},"at":${JSON.stringify(r.changed_at)},"data":${r.data}}`;

/** A time after every row already stored, so pulls by updated_at never skip one. */
async function jobsStamp(env: Env, userId: string) {
  const last = await env.DB.prepare("select max(updated_at) as m from jobs where user_id = ?").bind(userId).first<{ m: string | null }>();
  const at = now();
  return last?.m && last.m >= at ? new Date(Date.parse(last.m) + 1).toISOString() : at;
}

/** Everything changed since `since` (all of it the first time). */
async function jobsPull(env: Env, userId: string, since: string | null) {
  const { results } = await env.DB.prepare(`select ${JOB_COLS} from jobs where user_id = ? and updated_at > ? order by updated_at limit 3000`)
    .bind(userId, since ?? "")
    .all<JobRow>();
  return `{"at":${JSON.stringify(results.length ? results[results.length - 1].updated_at : since)},"rows":[${results.map(jobJson).join(",")}]}`;
}

/** Taps in the app: the new status, date and interview of each job or agency. A job that isn't here yet needs its data. */
async function jobsChange(env: Env, userId: string, b: Row) {
  const list = (Array.isArray(b.changes) ? (b.changes as Row[]) : [])
    .filter((c) => (c.kind === "job" || c.kind === "agency") && typeof c.id === "string" && c.id.length <= 1000 && JOB_STATUS.has(String(c.status ?? "")))
    .slice(0, 400)
    .map((c) => ({
      kind: c.kind,
      id: c.id,
      status: String(c.status ?? ""),
      on: typeof c.on === "string" ? c.on.slice(0, 10) : null,
      iv: typeof c.iv === "string" ? c.iv.slice(0, 10) : null,
      gone: c.gone ? 1 : 0,
      data: c.kind === "job" && c.data && typeof c.data === "object" ? c.data : null,
    }));
  if (!list.length) return { at: null, saved: 0 };
  const at = await jobsStamp(env, userId);
  const json = JSON.stringify(list);
  const res = await env.DB.batch([
    env.DB.prepare(
      `insert into jobs (user_id, kind, id, data, status, updated_at)
       select ?1, json_extract(value, '$.kind'), json_extract(value, '$.id'), json_extract(value, '$.data'), json_extract(value, '$.status'), ?3
       from json_each(?2) where json_extract(value, '$.data') is not null
       on conflict (user_id, kind, id) do nothing`,
    ).bind(userId, json, at),
    env.DB.prepare(
      `update jobs set status = json_extract(c.value, '$.status'), on_date = json_extract(c.value, '$.on'), interview = json_extract(c.value, '$.iv'),
         gone = json_extract(c.value, '$.gone'), exported = 0, changed_at = ?3, updated_at = ?3
       from json_each(?2) as c
       where jobs.user_id = ?1 and jobs.kind = json_extract(c.value, '$.kind') and jobs.id = json_extract(c.value, '$.id')`,
    ).bind(userId, json, at),
  ]);
  return { at, saved: res[1].meta.changes ?? 0 };
}

/**
 * From the laptop: every row of the tracker. A tap the laptop hasn't written down yet (exported = 0) keeps its own
 * status; everything else follows the tracker. Rows no longer in the tracker are marked gone, but a list that lost
 * a lot at once is refused, because that's a broken read, not him tidying up.
 */
async function jobsPush(env: Env, userId: string, b: Row) {
  const items = (Array.isArray(b.items) ? (b.items as Row[]) : []).filter((i) => typeof i.kind === "string" && typeof i.id === "string" && i.data);
  const jobIds = items.filter((i) => i.kind === "job").map((i) => i.id);
  const have = (await env.DB.prepare("select count(*) as n from jobs where user_id = ? and kind = 'job' and gone = 0 and exported = 1").bind(userId).first<{ n: number }>())?.n ?? 0;
  if (!jobIds.length || (have > 20 && jobIds.length < have * 0.8 && !b.force)) throw new Error(`only ${jobIds.length} jobs sent, ${have} here: not saved (send force to allow it)`);
  const at = await jobsStamp(env, userId);
  const json = JSON.stringify(items);
  const ids = JSON.stringify(items.map((i) => `${i.kind}|${i.id}`));
  const res = await env.DB.batch([
    env.DB.prepare(
      `insert into jobs (user_id, kind, id, data, status, on_date, interview, updated_at)
       select ?1, json_extract(value, '$.kind'), json_extract(value, '$.id'), json_extract(value, '$.data'), coalesce(json_extract(value, '$.status'), ''),
         json_extract(value, '$.on'), json_extract(value, '$.iv'), ?3
       from json_each(?2) where true
       on conflict (user_id, kind, id) do update set
         data = excluded.data,
         status = case when jobs.exported = 1 then excluded.status else jobs.status end,
         on_date = case when jobs.exported = 1 then excluded.on_date else jobs.on_date end,
         interview = case when jobs.exported = 1 then excluded.interview else jobs.interview end,
         gone = case when jobs.exported = 1 then 0 else jobs.gone end,
         updated_at = excluded.updated_at
       where jobs.data != excluded.data
          or (jobs.exported = 1 and (jobs.gone = 1 or jobs.status != excluded.status or jobs.on_date is not excluded.on_date or jobs.interview is not excluded.interview))`,
    ).bind(userId, json, at),
    env.DB.prepare(
      `update jobs set gone = 1, updated_at = ?3 where user_id = ?1 and kind in ('job', 'agency') and exported = 1 and gone = 0
         and kind || '|' || id not in (select value from json_each(?2))`,
    ).bind(userId, ids, at),
  ]);
  return { items: items.length, changed: res[0].meta.changes ?? 0, gone: res[1].meta.changes ?? 0 };
}

/** For the laptop: taps not yet in the tracker. */
async function jobsOut(env: Env, userId: string) {
  const { results } = await env.DB.prepare(`select ${JOB_COLS} from jobs where user_id = ? and exported = 0 order by changed_at`).bind(userId).all<JobRow>();
  return `[${results.map(jobJson).join(",")}]`;
}

/** The laptop has saved these in the tracker. One tapped again since then stays waiting. */
async function jobsExported(env: Env, userId: string, b: Row) {
  const at = await jobsStamp(env, userId);
  const r = await env.DB.prepare(
    `update jobs set exported = 1, updated_at = ?3 from json_each(?2) as c
     where jobs.user_id = ?1 and jobs.kind = json_extract(c.value, '$.kind') and jobs.id = json_extract(c.value, '$.id')
       and jobs.changed_at = json_extract(c.value, '$.at')`,
  )
    .bind(userId, JSON.stringify(b.done ?? []), at)
    .run();
  return { saved: r.meta.changes ?? 0 };
}

/* ---------------- routes ---------------- */

async function app(req: Request, env: Env, userId: string, path: string, url: URL): Promise<Response> {
  const db = env.DB;
  const body = async () => (await req.json().catch(() => ({}))) as Row;

  if (path === "/me") {
    const u = await db.prepare("select id, email from users where id = ?").bind(userId).first();
    return json({ user: u });
  }
  if (path === "/sync" && req.method === "POST") {
    const b = await body();
    return json(await sync(env, userId, Number(b.since) || 0, Array.isArray(b.changes) ? (b.changes as Change[]) : []));
  }
  if (path === "/history" && req.method === "GET") return json(await taskHistory(env, userId, url.searchParams.get("task") ?? ""));
  if (path === "/history" && req.method === "POST") return json(await saveHistory(env, userId, (await body()).events));
  if (path === "/shared" && req.method === "GET") return json(await sharedNotes(env, userId));
  if (path === "/notes" && req.method === "GET") return json(await pullNotes(env, userId, url.searchParams.get("since")));
  if (path === "/notes" && req.method === "POST") return json(await saveNote(env, userId, await body()));
  if (path.startsWith("/files/") && req.method === "PUT") {
    const p = decodeURIComponent(path.slice(7));
    if (!p.startsWith(`${userId}/`)) return json({ error: "Not yours" }, 403);
    const bytes = await req.arrayBuffer();
    if (bytes.byteLength > 1_900_000) return json({ error: "Picture too big" }, 413);
    await db
      .prepare("insert into files (path, user_id, content_type, body) values (?, ?, ?, ?) on conflict (path) do update set body = excluded.body, content_type = excluded.content_type")
      .bind(p, userId, req.headers.get("content-type") || "image/jpeg", bytes)
      .run();
    return json({ path: p });
  }
  if (path === "/sales" && req.method === "GET") return json(await salesPull(env, userId, url.searchParams.get("since")));
  if (path === "/sales/log" && req.method === "POST") return json(await salesLog(env, userId, await body()));
  if (path.startsWith("/sales/lead/") && req.method === "PATCH") return json(await salesLead(env, userId, decodeURIComponent(path.slice(12)), await body()));
  if (path === "/jobs" && req.method === "GET") return json(await jobsPull(env, userId, url.searchParams.get("since")));
  if (path === "/jobs" && req.method === "POST") return json(await jobsChange(env, userId, await body()));
  if (path === "/push/subscribe" && req.method === "POST") {
    const b = await body();
    await db
      .prepare("insert into push_subscriptions (endpoint, user_id, p256dh, auth) values (?, ?, ?, ?) on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth")
      .bind(b.endpoint, userId, b.p256dh, b.auth)
      .run();
    return json({ ok: true });
  }
  if (path === "/inbox/threads" && req.method === "GET") {
    const since = url.searchParams.get("since");
    const q = since
      ? db.prepare(`select ${THREAD_COLS} from inbox_threads where user_id = ? and updated_at > ? order by updated_at limit 300`).bind(userId, since)
      : db.prepare(`select ${THREAD_COLS} from inbox_threads where user_id = ? order by last_message_at desc limit 300`).bind(userId);
    return json((await q.all()).results);
  }
  if (path === "/inbox/messages" && req.method === "GET") {
    const thread = url.searchParams.get("thread") ?? "";
    const since = url.searchParams.get("since");
    const q = since
      ? db.prepare(`select ${MESSAGE_COLS} from inbox_messages where user_id = ? and thread_id = ? and created_at > ? order by sent_at limit 300`).bind(userId, thread, since)
      : db.prepare(`select ${MESSAGE_COLS} from inbox_messages where user_id = ? and thread_id = ? order by sent_at desc limit 300`).bind(userId, thread);
    const rows = (await q.all<Row>()).results.map((m) => ({ ...m, attachments: JSON.parse((m.attachments as string) || "[]") }));
    return json(rows);
  }
  if (path.startsWith("/inbox/threads/") && req.method === "PATCH") {
    const id = decodeURIComponent(path.slice(15));
    const b = await body();
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (typeof b.status === "string") (sets.push("status = ?"), vals.push(b.status));
    if ("client_id" in b) (sets.push("client_id = ?"), vals.push(b.client_id ?? null));
    if (!sets.length) return json({ ok: true });
    await db.prepare(`update inbox_threads set ${sets.join(", ")}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where id = ? and user_id = ?`).bind(...vals, id, userId).run();
    return json({ ok: true });
  }
  return json({ error: "Not found" }, 404);
}

async function service(req: Request, env: Env, path: string): Promise<Response> {
  const db = env.DB;
  const b = (await req.json().catch(() => ({}))) as Row;
  switch (path) {
    case "/svc/user-by-email":
      return json(await db.prepare("select id, email, pw_hash from users where email = ?").bind(String(b.email ?? "").toLowerCase()).first());
    case "/svc/user-count":
      return json(await db.prepare("select count(*) as n from users").first());
    case "/svc/create-user": {
      const id = crypto.randomUUID();
      await db.prepare("insert into users (id, email, pw_hash) values (?, ?, ?)").bind(id, String(b.email).toLowerCase(), b.pw_hash).run();
      return json({ id });
    }
    case "/svc/set-password":
      await db.prepare("update users set pw_hash = ? where email = ?").bind(b.pw_hash, String(b.email).toLowerCase()).run();
      return json({ ok: true });
    case "/svc/session": {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = [...bytes].map((x) => x.toString(16).padStart(2, "0")).join("");
      await db.prepare("insert into sessions (token_hash, user_id) values (?, ?)").bind(await sha256(token), b.user_id).run();
      return json({ token });
    }
    case "/svc/end-session":
      await db.prepare("delete from sessions where token_hash = ?").bind(await sha256(String(b.token ?? ""))).run();
      return json({ ok: true });
    case "/svc/verify":
      return json({ user_id: await userFromToken(env, String(b.token ?? "")) });
    case "/svc/owner": {
      const { results } = await db.prepare("select id from users limit 2").all<{ id: string }>();
      return json({ user_id: results.length === 1 ? results[0].id : null });
    }
    case "/svc/slim":
      return json(await slim(env, { widgetKey: (b.widget_key as string) ?? null, daysBack: b.days_back as number, daysAhead: b.days_ahead as number, countdownAhead: (b.countdown_ahead as number) ?? null }));
    case "/svc/sync":
      return json(await sync(env, String(b.user_id), Number(b.since) || 0, Array.isArray(b.changes) ? (b.changes as Change[]) : []));
    case "/svc/notes":
      return json(await pullNotes(env, String(b.user_id), (b.since as string) ?? null));
    case "/svc/save-note":
      return json(await saveNote(env, String(b.user_id), b.note as Row));
    case "/svc/supa-watch":
      return json(await runSupaWatch(env));
    case "/svc/push-subs":
      return json((await db.prepare("select endpoint, p256dh, auth from push_subscriptions where user_id = ?").bind(b.user_id).all()).results);
    case "/svc/push-sub-delete":
      await db.prepare("delete from push_subscriptions where endpoint = ?").bind(b.endpoint).run();
      return json({ ok: true });
    case "/svc/claim": {
      // Claim each reminder before sending: one already claimed (by an overlapping run) is skipped.
      const keys = (b.keys as string[]) ?? [];
      const res = await db.batch(keys.map((k) => db.prepare("insert into sent_notifications (key, user_id) values (?, ?) on conflict do nothing").bind(k, b.user_id)));
      await db.prepare("delete from sent_notifications where sent_at < ?").bind(new Date(Date.now() - 7 * 86400000).toISOString()).run();
      return json(keys.filter((_, i) => (res[i].meta.changes ?? 0) > 0));
    }
    case "/svc/inbox-receive":
      return json(await inboxReceive(env, b));
    case "/svc/thread-name":
      await db.prepare("update inbox_threads set name = ?, username = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where id = ?").bind(b.name ?? null, b.username ?? null, b.id).run();
      return json({ ok: true });
    // For scripts on the laptop (scripts/notes.mts): lists, projects and optionally tasks.
    case "/svc/parts": {
      const owner = (await db.prepare("select id from users limit 2").all<{ id: string }>()).results;
      const userId = (b.user_id as string) ?? (owner.length === 1 ? owner[0].id : null);
      if (!userId) return json({ error: "More than one account: pass user_id" }, 400);
      const meta = await db.prepare("select json_extract(data, '$.lists') as lists from items where user_id = ? and kind = 'meta'").bind(userId).first<{ lists: string | null }>();
      const projects = await db.prepare("select data from items where user_id = ? and kind = 'project'").bind(userId).all<{ data: string }>();
      const tasks = b.with_tasks ? (await db.prepare("select data from items where user_id = ? and kind = 'task'").bind(userId).all<{ data: string }>()).results : [];
      return json(
        `{"user_id":${JSON.stringify(userId)},"lists":${meta?.lists ?? "[]"},"projects":[${projects.results.map((p) => p.data).join(",")}],"tasks":[${tasks.map((t) => t.data).join(",")}]}`,
      );
    }
    case "/svc/file-get": {
      const f = await db.prepare("select content_type, body from files where path = ?").bind(b.path).first<{ content_type: string; body: ArrayBuffer }>();
      if (!f) return json(null);
      let bin = "";
      const bytes = new Uint8Array(f.body);
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return json({ content_type: f.content_type, base64: btoa(bin) });
    }
    case "/svc/file-put": {
      const bin = atob(String(b.base64 ?? ""));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const path = String(b.path);
      await db
        .prepare("insert into files (path, user_id, content_type, body) values (?, ?, ?, ?) on conflict (path) do update set body = excluded.body, content_type = excluded.content_type")
        .bind(path, path.split("/")[0], b.content_type ?? "image/jpeg", bytes.buffer)
        .run();
      return json({ ok: true });
    }
    case "/svc/tidy": {
      // Only the write-up changes; the words as written are never touched.
      const last = await db.prepare("select max(updated_at) as m from notes").first<{ m: string | null }>();
      let at = now();
      if (last?.m && last.m >= at) at = new Date(Date.parse(last.m) + 1).toISOString();
      await db.prepare("update notes set tidy = ?, updated_at = ? where id = ?").bind(b.tidy, at, b.id).run();
      return json({ ok: true });
    }
    // Travinyx sales, from scripts/sales.mts on the laptop.
    case "/svc/history":
      // Scripts (Claude's runs) add History lines: { user_id?, events: [{ id, taskId, at, who: "Claude", text }] }
      return json(await saveHistory(env, await ownerId(env, b), b.events));
    case "/svc/shared-push":
      // Claude and Codex's notes, from scripts/shared-notes.mjs on the laptop.
      return json(await sharedPush(env, await ownerId(env, b), b));
    case "/svc/sales-push":
      return json(await salesPush(env, await ownerId(env, b), b));
    case "/svc/sales-out":
      return json(await salesOut(env, await ownerId(env, b)));
    case "/svc/sales-exported":
      return json(await salesExported(env, await ownerId(env, b), b));
    // The Job tracker, from C:/dev/job-search/cv/planner_sync.py on the laptop.
    case "/svc/jobs-push":
      return json(await jobsPush(env, await ownerId(env, b), b));
    case "/svc/jobs-out":
      return json(await jobsOut(env, await ownerId(env, b)));
    case "/svc/jobs-exported":
      return json(await jobsExported(env, await ownerId(env, b), b));
    case "/svc/usage": {
      const r = await db.batch([
        db.prepare("select kind, count(*) as n, sum(length(data)) as bytes from items group by kind"),
        db.prepare("select count(*) as n from notes"),
        db.prepare("select count(*) as n, sum(length(body)) as bytes from files"),
      ]);
      return json({ items: r[0].results, notes: r[1].results[0], files: r[2].results[0] });
    }
  }
  return json({ error: "Not found" }, 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const origin = req.headers.get("origin");
    const c = cors(env, origin);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: c });

    try {
      if (path.startsWith("/svc/")) {
        if (!env.SVC_SECRET || req.headers.get("x-svc-secret") !== env.SVC_SECRET) return json({ error: "Not allowed" }, 401);
        return await service(req, env, path);
      }

      // Pictures load in <img>, which can't send a header, so the token rides in the link.
      if (path.startsWith("/files/") && req.method === "GET") {
        const userId = await userFromToken(env, url.searchParams.get("t"));
        const p = decodeURIComponent(path.slice(7));
        if (!userId || !p.startsWith(`${userId}/`)) return new Response("Not allowed", { status: 401 });
        const f = await env.DB.prepare("select content_type, body from files where path = ?").bind(p).first<{ content_type: string; body: ArrayBuffer }>();
        if (!f) return new Response("Not found", { status: 404 });
        return new Response(new Uint8Array(f.body), { headers: { "content-type": f.content_type, "cache-control": "private, max-age=31536000, immutable" } });
      }

      const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
      const userId = await userFromToken(env, token);
      if (!userId) return json({ error: "Not signed in" }, 401, c);
      const res = await app(req, env, userId, path, url);
      for (const [k, v] of Object.entries(c)) res.headers.set(k, v);
      return res;
    } catch (e) {
      return json({ error: (e as Error).message }, 500, c);
    }
  },

  // Every minute: ask the app to send whatever reminders are due (web push needs Node, so it runs on Vercel).
  // Once an hour (at :05) also check Supabase usage, so a quota warning arrives before a block.
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    if (new Date(event.scheduledTime).getUTCMinutes() === 5) ctx.waitUntil(runSupaWatch(env).then(() => undefined, (e) => console.error("supa-watch", e)));
    ctx.waitUntil(
      fetch(`${env.APP_ORIGIN}/api/cron/reminders`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-cron-secret": env.CRON_SECRET },
        body: "{}",
      }).then(() => undefined, () => undefined),
    );
  },
};
