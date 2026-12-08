// Moves the planner to another Supabase project (used Nov 2026 while the old org was egress-blocked).
// Reads NEW_* values from .env.newproject. Prints only counts and statuses, never keys.
//
//   node scripts/move-project.mjs setup     schema + extensions + a one-off _import drop box on the new project
//   node scripts/move-project.mjs pullsql   writes the SQL the OLD project runs to post its data into the drop box
//   node scripts/move-project.mjs import    loads the drop box into the new project, schedules reminders, drops the box
//   node scripts/move-project.mjs env       points .env.local at the new project (old values kept in .env.oldproject)
//   node scripts/move-project.mjs check     row counts on the new project
//
// Needs the `pg` package: run with NODE_PATH pointing at a folder where `npm i pg` was run.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pg = require("pg");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readEnv = (file) =>
  Object.fromEntries(
    readFileSync(join(root, file), "utf8")
      .split(/\r?\n/)
      .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
      .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
  );
const nu = readEnv(".env.newproject");
const step = process.argv[2];

for (const k of ["NEW_SUPABASE_URL", "NEW_SUPABASE_ANON_KEY", "NEW_SUPABASE_SERVICE_ROLE_KEY", "NEW_DATABASE_URL"]) {
  if (!nu[k]) {
    console.error(`${k} is empty in .env.newproject`);
    process.exit(1);
  }
}
const newUrl = nu.NEW_SUPABASE_URL.replace(/\/+$/, "");

async function db() {
  const client = new pg.Client({ connectionString: nu.NEW_DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  return client;
}

async function setup() {
  const c = await db();
  try {
    await c.query("create extension if not exists pg_net with schema extensions");
    await c.query("create extension if not exists pg_cron");
    await c.query(readFileSync(join(root, "supabase/schema.sql"), "utf8"));
    // A drop box the old project can post into with the public key. Insert only: nobody can read it over the API.
    await c.query(`
      create table if not exists public._import (payload jsonb not null, created_at timestamptz not null default now());
      alter table public._import enable row level security;
      drop policy if exists "drop only" on public._import;
      create policy "drop only" on public._import for insert to anon with check (true);
      grant insert on public._import to anon;
      notify pgrst, 'reload schema';
    `);
    console.log("setup done: schema, pg_net, pg_cron, _import drop box");
  } finally {
    await c.end();
  }
}

function pullSql() {
  const esc = (s) => s.replace(/'/g, "''");
  const sql = `select net.http_post(
  url := '${esc(newUrl)}/rest/v1/_import',
  headers := jsonb_build_object('apikey', '${esc(nu.NEW_SUPABASE_ANON_KEY)}', 'Authorization', 'Bearer ${esc(nu.NEW_SUPABASE_ANON_KEY)}', 'Content-Type', 'application/json', 'Prefer', 'return=minimal'),
  body := jsonb_build_object('payload', jsonb_build_object(
    'users', (select coalesce(jsonb_agg(to_jsonb(u)), '[]') from auth.users u),
    'identities', (select coalesce(jsonb_agg(to_jsonb(i)), '[]') from auth.identities i),
    'app_state', (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from public.app_state a),
    'push_subscriptions', (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public.push_subscriptions p),
    'sent_notifications', (select coalesce(jsonb_agg(to_jsonb(s)), '[]') from public.sent_notifications s),
    'inbox_threads', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.inbox_threads t),
    'inbox_messages', (select coalesce(jsonb_agg(to_jsonb(m)), '[]') from public.inbox_messages m)
  )),
  timeout_milliseconds := 30000
) as request_id;`;
  const out = process.argv[3];
  if (!out) throw new Error("pullsql needs an output path");
  writeFileSync(out, sql);
  console.log(`wrote ${out}`);
}

/** Insert rows into a table, skipping generated columns and columns the new table doesn't have. */
async function insertRows(c, schema, table, rows, conflict = "do nothing") {
  if (!rows?.length) return 0;
  const { rows: cols } = await c.query(
    `select column_name from information_schema.columns where table_schema = $1 and table_name = $2 and is_generated = 'NEVER' order by ordinal_position`,
    [schema, table],
  );
  const names = cols.map((r) => r.column_name).filter((n) => n in rows[0]);
  const list = names.map((n) => `"${n}"`).join(", ");
  let n = 0;
  for (const row of rows) {
    const res = await c.query(
      `insert into ${schema}.${table} (${list}) select ${list} from jsonb_populate_record(null::${schema}.${table}, $1::jsonb) on conflict ${conflict}`,
      [JSON.stringify(row)],
    );
    n += res.rowCount;
  }
  return n;
}

async function importData() {
  const c = await db();
  try {
    const { rows } = await c.query("select payload from public._import order by created_at desc limit 1");
    if (!rows.length) throw new Error("nothing in the drop box yet");
    const p = rows[0].payload;
    await c.query("begin");
    const counts = {
      users: await insertRows(c, "auth", "users", p.users),
      identities: await insertRows(c, "auth", "identities", p.identities),
      app_state: await insertRows(c, "public", "app_state", p.app_state, "(user_id) do update set data = excluded.data, updated_at = excluded.updated_at"),
      push_subscriptions: await insertRows(c, "public", "push_subscriptions", p.push_subscriptions),
      sent_notifications: await insertRows(c, "public", "sent_notifications", p.sent_notifications),
      inbox_threads: await insertRows(c, "public", "inbox_threads", p.inbox_threads),
      inbox_messages: await insertRows(c, "public", "inbox_messages", p.inbox_messages),
    };
    await c.query("commit");
    console.log("imported", counts);

    // Reminders: pg_cron calls the live app every minute (the app then reads the slim slice).
    const env = readEnv(".env.local");
    if (!env.CRON_SECRET) throw new Error("CRON_SECRET missing from .env.local");
    await c.query("select cron.unschedule(jobid) from cron.job where jobname = 'planner-reminders'");
    await c.query(
      `select cron.schedule('planner-reminders', '* * * * *', format($f$select net.http_post(
         url := 'https://davids-planner.vercel.app/api/cron/reminders',
         headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', %L),
         body := '{}'::jsonb, timeout_milliseconds := 20000)$f$, $1::text))`,
      [env.CRON_SECRET],
    );
    console.log("reminder cron scheduled");

    await c.query("drop table public._import");
    console.log("drop box removed");
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}

function switchEnv() {
  const file = join(root, ".env.local");
  const text = readFileSync(file, "utf8");
  if (!existsSync(join(root, ".env.oldproject"))) writeFileSync(join(root, ".env.oldproject"), text);
  const set = (t, k, v) => (new RegExp(`^${k}=.*$`, "m").test(t) ? t.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${v}`) : `${t}\n${k}=${v}`);
  let next = set(text, "NEXT_PUBLIC_SUPABASE_URL", newUrl);
  next = set(next, "NEXT_PUBLIC_SUPABASE_ANON_KEY", nu.NEW_SUPABASE_ANON_KEY);
  next = set(next, "SUPABASE_SERVICE_ROLE_KEY", nu.NEW_SUPABASE_SERVICE_ROLE_KEY);
  writeFileSync(file, next);
  console.log(".env.local now points at the new project (old copy in .env.oldproject)");
}

async function check() {
  const c = await db();
  try {
    const { rows } = await c.query(`select
      (select count(*) from auth.users) users,
      (select count(*) from public.app_state) app_state,
      (select octet_length(data::text) from public.app_state limit 1) blob_bytes,
      (select count(*) from public.push_subscriptions) push_subscriptions,
      (select count(*) from public.inbox_threads) inbox_threads,
      (select count(*) from cron.job where jobname = 'planner-reminders') cron_jobs`);
    console.log(rows[0]);
  } finally {
    await c.end();
  }
}

const steps = { setup, pullsql: pullSql, import: importData, env: switchEnv, check };
if (!steps[step]) {
  console.error("usage: node scripts/move-project.mjs setup|pullsql <file>|import|env|check");
  process.exit(1);
}
await steps[step]();
