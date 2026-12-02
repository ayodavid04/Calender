// Supabase watcher: warns David's phone BEFORE a free Supabase org runs out of bandwidth
// (egress), database space or file storage, and tells him when a blocked project is back up.
//
// Why: on 21 Nov 2026 the free org (planner + travinyx-office, so Kash's live office) was blocked
// for egress until 2 Dec with no warning that reached him. This runs on the planner worker's own
// cron, so it costs no Claude usage and nothing on Supabase's quotas: it reads the Management API
// (api.supabase.com, not project egress) plus one tiny health request per project per hour.
//
// Config (wrangler secrets / vars):
//   SUPA_WATCH       JSON list of projects: [{"ref","name","key","token"}]
//                    key   = the project's publishable key (for the health check, not secret)
//                    token = a Supabase personal access token for the account that owns it
//                            (optional: without it only "blocked / back up" is watched)
//   SUPA_CYCLE_DAY   day of the month the free quota resets (default 2)
//   SUPA_BYTES_GUESS bytes per request to assume when the logs don't carry sizes (default 20000)

export interface WatchEnv {
  DB: D1Database;
  APP_ORIGIN: string;
  CRON_SECRET: string;
  SUPA_WATCH?: string;
  SUPA_CYCLE_DAY?: string;
  SUPA_BYTES_GUESS?: string;
}

interface Project {
  ref: string;
  name: string;
  key: string;
  token?: string;
}

// Free plan limits, per ORG (all projects in the org share them).
const EGRESS_LIMIT = 5 * 1024 ** 3; // 5 GB
const DB_LIMIT = 500 * 1024 ** 2; // 500 MB per project
const STORAGE_LIMIT = 1024 ** 3; // 1 GB

const MB = (n: number) => `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
const GB = (n: number) => `${(n / 1024 ** 3).toFixed(2)} GB`;
const pct = (n: number) => `${Math.round(n * 100)}%`;

export function cycleStart(now: Date, day: number): Date {
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  const thisMonth = new Date(Date.UTC(y, m, day));
  return now >= thisMonth ? thisMonth : new Date(Date.UTC(y, m - 1, day));
}

async function ensureTables(db: D1Database) {
  await db.batch([
    db.prepare("create table if not exists supa_hours (ref text not null, hour text not null, reqs integer not null, bytes integer not null, sized integer not null, primary key (ref, hour))"),
    db.prepare("create table if not exists supa_state (ref text primary key, blocked integer not null default 0, db_bytes integer, storage_bytes integer, checked_at text)"),
    db.prepare("create table if not exists supa_alerts (key text primary key, at text not null)"),
  ]);
}

async function push(env: WatchEnv, title: string, body: string, tag: string) {
  await fetch(`${env.APP_ORIGIN}/api/cron/notify`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-cron-secret": env.CRON_SECRET },
    body: JSON.stringify({ title, body, tag, url: "https://supabase.com/dashboard/org/_/usage" }),
  }).catch(() => undefined);
}

/** Sends an alert once per key (key includes the cycle, so a level warns once per cycle). */
async function alertOnce(env: WatchEnv, key: string, title: string, body: string) {
  const res = await env.DB.prepare("insert into supa_alerts (key, at) values (?, ?) on conflict do nothing").bind(key, new Date().toISOString()).run();
  if ((res.meta.changes ?? 0) > 0) await push(env, title, body, `supa-${key}`);
}

async function mgmt<T>(p: Project, path: string, init: RequestInit = {}): Promise<T | null> {
  if (!p.token) return null;
  const res = await fetch(`https://api.supabase.com${path}`, {
    ...init,
    headers: { authorization: `Bearer ${p.token}`, "content-type": "application/json", ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${path.split("?")[0]} ${res.status}`);
  return (await res.json()) as T;
}

async function logsSql<T>(p: Project, sql: string, start: Date, end: Date) {
  const q = `?sql=${encodeURIComponent(sql)}&iso_timestamp_start=${start.toISOString()}&iso_timestamp_end=${end.toISOString()}`;
  return (await mgmt<{ result: T[] }>(p, `/v1/projects/${p.ref}/analytics/endpoints/logs${q}`))?.result ?? [];
}

/** Is the project refusing requests because a quota ran out? (402 = restricted). */
async function isBlocked(p: Project): Promise<boolean | null> {
  try {
    const res = await fetch(`https://${p.ref}.supabase.co/auth/v1/health`, { headers: { apikey: p.key } });
    const text = await res.text();
    if (res.status === 402 || /exceed_.*quota|restricted/i.test(text)) return true;
    return false;
  } catch {
    return null; // network trouble: say nothing
  }
}

export async function runSupaWatch(env: WatchEnv, now = new Date()) {
  if (!env.SUPA_WATCH) return { skipped: "SUPA_WATCH not set" };
  // Tolerates the list arriving JSON-encoded twice or with escaped quotes (how some secret tools store it).
  let parsed: unknown = JSON.parse(env.SUPA_WATCH.trim().replace(/\\"/g, '"'));
  if (typeof parsed === "string") parsed = JSON.parse(parsed);
  const projects = parsed as Project[];
  const db = env.DB;
  await ensureTables(db);

  const cycleDay = Number(env.SUPA_CYCLE_DAY) || 2;
  const guess = Number(env.SUPA_BYTES_GUESS) || 20000;
  const start = cycleStart(now, cycleDay);
  const cycle = start.toISOString().slice(0, 10);
  const hourEnd = new Date(Math.floor(now.getTime() / 3600e3) * 3600e3);
  const hourStart = new Date(hourEnd.getTime() - 3600e3);
  const report: Record<string, unknown> = {};

  for (const p of projects) {
    const r: Record<string, unknown> = {};
    report[p.name] = r;

    // 1. Blocked or back up?
    const blocked = await isBlocked(p);
    r.blocked = blocked;
    if (blocked !== null) {
      const prev = await db.prepare("select blocked from supa_state where ref = ?").bind(p.ref).first<{ blocked: number }>();
      if (blocked && !prev?.blocked)
        await push(env, `Supabase BLOCKED: ${p.name}`, "Supabase is refusing requests (quota used up). Sites and offices on it are down until the cycle resets or the plan changes.", `supa-blocked-${p.ref}`);
      if (!blocked && prev?.blocked) await push(env, `Supabase back up: ${p.name}`, "Requests are working again.", `supa-up-${p.ref}`);
      await db
        .prepare("insert into supa_state (ref, blocked, checked_at) values (?, ?, ?) on conflict (ref) do update set blocked = excluded.blocked, checked_at = excluded.checked_at")
        .bind(p.ref, blocked ? 1 : 0, now.toISOString())
        .run();
    }
    if (!p.token) continue;

    try {
      // 2. Last full hour's traffic from the gateway logs (logs keep ~1 day, so record it hourly).
      const [h] = await logsSql<{ n: number; b: number; sized: number }>(
        p,
        "select count(*) as n, sum(toInt64OrZero(log_attributes['response.headers.content_length'])) as b, countIf(log_attributes['response.headers.content_length'] != '') as sized from logs where source = 'edge_logs'",
        hourStart,
        hourEnd,
      );
      const reqs = Number(h?.n ?? 0), sized = Number(h?.sized ?? 0);
      // Requests whose size the logs didn't carry are counted at the guess.
      const bytes = Number(h?.b ?? 0) + (reqs - sized) * guess;
      await db
        .prepare("insert into supa_hours (ref, hour, reqs, bytes, sized) values (?, ?, ?, ?, ?) on conflict (ref, hour) do update set reqs = excluded.reqs, bytes = excluded.bytes, sized = excluded.sized")
        .bind(p.ref, hourStart.toISOString(), reqs, bytes, sized)
        .run();
      r.lastHour = { reqs, bytes, sized };

      // 3. Database and file storage size (Management API query, not project egress).
      const sizes = await mgmt<{ db_bytes: number; storage_bytes: string }[]>(p, `/v1/projects/${p.ref}/database/query`, {
        method: "POST",
        body: JSON.stringify({
          query: "select pg_database_size(current_database()) as db_bytes, (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects) as storage_bytes",
        }),
      });
      const dbBytes = Number(sizes?.[0]?.db_bytes ?? 0), storageBytes = Number(sizes?.[0]?.storage_bytes ?? 0);
      await db.prepare("update supa_state set db_bytes = ?, storage_bytes = ? where ref = ?").bind(dbBytes, storageBytes, p.ref).run();
      r.dbBytes = dbBytes;
      r.storageBytes = storageBytes;
      for (const [lvl, frac] of [["80", 0.8], ["95", 0.95]] as const) {
        if (dbBytes >= DB_LIMIT * frac)
          await alertOnce(env, `db${lvl}-${p.ref}-${cycle}`, `Supabase database ${pct(dbBytes / DB_LIMIT)} full: ${p.name}`, `${MB(dbBytes)} of 500 MB. Past 500 MB the database goes read-only.`);
        if (storageBytes >= STORAGE_LIMIT * frac)
          await alertOnce(env, `st${lvl}-${p.ref}-${cycle}`, `Supabase storage ${pct(storageBytes / STORAGE_LIMIT)} full: ${p.name}`, `${MB(storageBytes)} of 1 GB of files.`);
      }

      // 4. A sudden flood: this hour far above normal. Names the busiest paths so the cause is obvious.
      const { results: recent } = await db
        .prepare("select reqs from supa_hours where ref = ? and hour < ? order by hour desc limit 72")
        .bind(p.ref, hourStart.toISOString())
        .all<{ reqs: number }>();
      const sorted = recent.map((x) => x.reqs).sort((a, b) => a - b);
      const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
      if (reqs >= 300 && reqs > Math.max(median, 20) * 5) {
        const top = await logsSql<{ path: string; n: number }>(
          p,
          "select log_attributes['request.path'] as path, count(*) as n from logs where source = 'edge_logs' group by path order by n desc limit 3",
          hourStart,
          hourEnd,
        );
        await alertOnce(
          env,
          `spike-${p.ref}-${hourStart.toISOString().slice(0, 10)}`, // at most one spike warning a day
          `Supabase traffic spike: ${p.name}`,
          `${reqs} requests last hour (normal ~${median}). Busiest: ${top.map((t) => `${t.path} x${t.n}`).join(", ")}`,
        );
      }
    } catch (e) {
      r.error = (e as Error).message;
    }
  }

  // 5. Bandwidth for the whole cycle, all watched projects together (the limit is per org).
  const tot = await db
    .prepare("select coalesce(sum(bytes), 0) as bytes, coalesce(sum(case when hour >= ? then bytes else 0 end), 0) as day from supa_hours where hour >= ?")
    .bind(new Date(now.getTime() - 24 * 3600e3).toISOString(), start.toISOString())
    .first<{ bytes: number; day: number }>();
  const used = Number(tot?.bytes ?? 0), lastDay = Number(tot?.day ?? 0);
  const end = cycleStart(new Date(start.getTime() + 40 * 86400e3), cycleDay);
  const daysLeft = Math.max(0, (end.getTime() - now.getTime()) / 86400e3);
  const projected = used + lastDay * daysLeft;
  report.egress = { cycle, used, lastDay, projected, daysLeft: Math.round(daysLeft) };

  for (const [lvl, frac] of [["50", 0.5], ["75", 0.75], ["90", 0.9]] as const)
    if (used >= EGRESS_LIMIT * frac)
      await alertOnce(env, `eg${lvl}-${cycle}`, `Supabase bandwidth ${pct(used / EGRESS_LIMIT)} used`, `About ${GB(used)} of 5 GB this cycle, ${Math.round(daysLeft)} days to go. At 100% Supabase blocks the projects (Kash's office included).`);
  if (projected > EGRESS_LIMIT && lastDay > 0)
    await alertOnce(env, `egpace-${cycle}`, "Supabase bandwidth on course to run out", `Last 24h used about ${MB(lastDay)}. At that pace the 5 GB runs out before the ${cycleDay}${cycleDay === 1 ? "st" : cycleDay === 2 ? "nd" : "th"}. Something is reading too much: check the busiest paths.`);

  // Keep ~45 days of hours, ~3 months of alert keys.
  await db.batch([
    db.prepare("delete from supa_hours where hour < ?").bind(new Date(now.getTime() - 45 * 86400e3).toISOString()),
    db.prepare("delete from supa_alerts where at < ?").bind(new Date(now.getTime() - 90 * 86400e3).toISOString()),
  ]);
  return report;
}
