// Puts Kash Motors in as the first real client: Nestor, his project, what's done and what's left.
//   node scripts/add-kash.mjs --print   the client, project and tasks as JSON (for a local test copy)
//   node scripts/add-kash.mjs --apply   backs up the live data to backups/, then adds them to it
// Run --apply only once the app version with clients and projects is live: an older copy of the app drops them.
// Skips if a client called Kash Motors is already there.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const id = () => crypto.randomUUID();
const now = new Date().toISOString();
const at = (day) => new Date(`${day}T12:00:00`).toISOString();

/** Built from the Kash repos and notes as of 30 Oct 2026. */
export function kash(listId) {
  const client = {
    id: id(),
    business: "Kash Motors",
    name: "Nestor",
    email: "1kashmotors@gmail.com",
    phone: "087 160 7018",
    website: "kashmotors.ie",
    stage: "client",
    notes:
      "Dudley's Mills Business Park, Clonmel, Co. Tipperary. Window tints, CarPlay, callipers, paint correction, body kits.\n" +
      "His pain: DM time wasters and endless back and forth before anyone books. Likes the dark look.\n" +
      "He's owner of his office at kashmotors.ie/office/, I'm admin.",
    createdAt: at("2026-10-08"),
    updatedAt: now,
  };

  const parts = ["Website", "Office", "Online booking", "Card payments", "Emails", "Google and SEO", "Marketing", "Paperwork", "Shop (later)"].map((title) => ({ id: id(), title }));
  const part = (title) => parts.find((p) => p.title === title).id;

  const project = {
    id: id(),
    clientId: client.id,
    name: "Website, office and booking",
    status: "active",
    start: "2026-10-08",
    due: null,
    listId,
    features: parts,
    notes: "Live on kashmotors.ie since 28 Oct. Code: C:\\dev\\kashmotors (site) and C:\\dev\\travinyx-office (office, booking, emails).",
    log: [
      { id: id(), at: at("2026-10-20"), text: "Call with Nestor: 100% happy, picked the dark look. I'm doing his marketing too. Contract before building further." },
      { id: id(), at: at("2026-10-25"), text: "Nestor sent his photos and videos (OneDrive, Nestors images)." },
      { id: id(), at: at("2026-10-28"), text: "Site live on kashmotors.ie. Test booking confirmation landed in Gmail." },
    ],
    createdAt: at("2026-10-08"),
    updatedAt: now,
  };

  const task = (title, partTitle, extra = {}) => ({
    id: id(),
    title,
    notes: "",
    listId,
    tags: [],
    priority: 0,
    day: null,
    time: null,
    duration: 30,
    deadline: null,
    kind: "flexible",
    status: "todo",
    createdAt: now,
    closedAt: null,
    updatedAt: now,
    projectId: project.id,
    featureId: part(partTitle),
    ...extra,
  });
  const done = (day, title, partTitle) => task(title, partTitle, { status: "done", createdAt: at(day), closedAt: at(day) });

  const tasks = [
    done("2026-10-08", "Mockup with two looks, booking with deposits and automation demo", "Website"),
    done("2026-10-19", "First office from the client-dashboard skill", "Office"),
    done("2026-10-23", "Booking scope: our own booking instead of Cal.com", "Online booking"),
    done("2026-10-24", "Agreement drafted (AGREEMENT.md)", "Paperwork"),
    done("2026-10-24", "Shared multi-client database live", "Office"),
    done("2026-10-24", "New office app live at /office/", "Office"),
    done("2026-10-24", "Nestor set up as owner, me as admin", "Office"),
    done("2026-10-24", "Online booking into the office: free times, deposits, manage link", "Online booking"),
    done("2026-10-24", "Phone-first time picker", "Online booking"),
    done("2026-10-25", "Live site in the new dark look, wired to the office", "Website"),
    done("2026-10-25", "20% deposit rule set in the live database", "Online booking"),
    done("2026-10-26", "Wider desktop, closer phone hero, Our Work by service", "Website"),
    done("2026-10-26", "Invoices and payment receipts by email", "Office"),
    done("2026-10-28", "Live on kashmotors.ie", "Website"),
    done("2026-10-28", "Booking emails from bookings@kashmotors.ie (Resend)", "Emails"),
    done("2026-10-28", "Stripe Connect set up, live webhook connected", "Card payments"),
    done("2026-10-28", "Search Console verified, sitemap sent", "Google and SEO"),
    done("2026-10-30", "Review and Maps links pointed at his real Google listing", "Google and SEO"),
    done("2026-10-30", "His chrome badge as the header logo", "Website"),
    done("2026-10-30", "Booking reel (43s) made from his site and office", "Marketing"),

    task("Get Nestor to tap Connect Stripe in his office", "Card payments", {
      priority: 3,
      notes: "Until he does, tint and CarPlay deposits fall back to email (payments_not_ready).",
    }),
    task("Claim his Google listing with 1kashmotors@gmail.com", "Google and SEO", {
      priority: 3,
      notes: "A \"Kash motors\" listing already exists, unclaimed. Claim that one, never make a second. His unit sign says A&K Motors, which could trip the video check.",
    }),
    task("Agreement and data processing agreement signed, deposit paid", "Paperwork", { priority: 3 }),
    task("Get his opening hours, booking terms, prices, deposits and job lengths confirmed", "Online booking", { priority: 2 }),
    task("Multi-job booking live (migration 0013 + new booking function)", "Online booking", {
      priority: 2,
      notes: "The price changes (tint from €150, car size surcharges) wait in the kashmotors checkout until this is live.",
    }),
    task("Ask Nestor about the 24 numbered photos", "Website", { priority: 1, notes: "Sheet: C:\\dev\\kashmotors\\shots\\for-nestor-what-was-done.jpg" }),
    task("Solicitor checks privacy notice, booking terms and cancellation policy", "Paperwork", { priority: 1 }),
    task("Supabase Pro once he pays, then leaked password protection on", "Paperwork", { priority: 1 }),
    task("Bing Webmaster Tools", "Google and SEO", { priority: 1 }),
    task("Monthly photo and content updates", "Marketing"),
    task("Photo upload and publish to the gallery", "Office"),
    task("Export everything, so he can take his data", "Office"),
    task("Facebook, Instagram and WhatsApp in the office", "Office"),
    task("Shop goes live (shows coming soon for now)", "Shop (later)"),
  ];

  return { client, project, tasks };
}

const mode = process.argv[2];
if (mode === "--print") {
  console.log(JSON.stringify(kash(null)));
} else if (mode === "--apply") {
  const env = Object.fromEntries(
    readFileSync(join(root, ".env.local"), "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
      .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
  );
  const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const { data: rows, error } = await db.from("app_state").select("user_id, data");
  if (error) throw error;
  if (rows.length !== 1) throw new Error(`expected one planner account, found ${rows.length}`);
  const { user_id, data } = rows[0];

  mkdirSync(join(root, "backups"), { recursive: true });
  const backup = join(root, "backups", `planner-backup-${now.replace(/[:.]/g, "-")}.json`);
  writeFileSync(backup, JSON.stringify(data));

  if ((data.clients ?? []).some((c) => c.business === "Kash Motors")) {
    console.log("Kash Motors is already in, nothing added");
    process.exit(0);
  }
  const listId = data.lists.find((l) => l.name.toLowerCase() === "travinyx")?.id ?? null;
  const { client, project, tasks } = kash(listId);
  const next = { ...data, clients: [...(data.clients ?? []), client], projects: [...(data.projects ?? []), project], tasks: [...data.tasks, ...tasks] };
  const { error: e2 } = await db.from("app_state").update({ data: next, updated_at: now }).eq("user_id", user_id);
  if (e2) throw e2;
  const open = tasks.filter((t) => t.status === "todo").length;
  console.log(`added Kash Motors: 1 project, ${tasks.length - open} done, ${open} to do (list: ${listId ? "Travinyx" : "Inbox"}); backup ${backup}`);
} else {
  console.error("usage: node scripts/add-kash.mjs --print | --apply");
  process.exit(1);
}
