// 3 Dec 2026: add the Merseyside cards that were in PROJECT_PLAN.md / the teach plan but not on the board:
// SQL Q1 to Q10 (E.1 to E.6), Excel on the Merseyside data (N.1 to N.4), ML (6.6), ways of working (W.1 to W.8).
// Also appends sections E and N to the repo's PROJECT_PLAN.md so the plan and the board match.
//   node scripts/ms-add-cards.mjs            dry run
//   node scripts/ms-add-cards.mjs --apply    backs up the Merseyside cards, then adds
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";

const root = "C:/dev/planner";
const REPO = "C:/dev/PROJECTS/Merseyside-Crime-Intelligence-Analytics-";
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

const sqlRules = "Each question: its own .sql file in analysis/sql/ (q01_concentration.sql ...), on a branch with a pull request (W.3). Before the query, say it in one sentence and what one row of the answer is. After: sanity-check the total (303,687 rows, or 271,546 crime + 31,894 ASB) and write the caveat.";

const PARTS = [
  { title: "6. Analysis in Python", existing: true, cards: [
    { n: "6.6", t: "Machine learning: predict an area's crime rate on areas the model has never seen", mins: 150,
      why: "6.3 explains, this predicts: how well can we predict an area we haven't looked at, and does a non-linear model beat the straight line. Two sittings.",
      done: "You can say in a minute: what it predicts, why you split by ward, which model won and by how much over the baseline, what leakage is and how you avoided it, and why it's not used to target people.",
      steps: [
        "Write the question and what 'good' means before any code. Hint: 'predict log crime rate per area from deprivation; judged by error on areas held out of training'",
        "Features: the six domain scores from 6.3 and population. LEAVE OUT the crime domain, the IMD score, the share_ columns, asb_count and crime_count. Why: they're built from crime, so the model would see the answer (leakage)",
        "Baseline first: DummyRegressor(strategy='median'). Every model has to beat 'just guess the median'",
        "Models: LinearRegression (should match 6.3), RandomForestRegressor, HistGradientBoostingRegressor. Scaling and model in one Pipeline so the scaler only learns from training rows",
        "Split by place: GroupKFold(n_splits=5) with groups=df['ward_name']. Then a random KFold too and compare the scores: that gap is the point. GroupKFold reduces the next-door leak, it doesn't remove it",
        "Metrics with cross_validate: MAE back on the rate scale (np.expm1) and R-squared. Big train vs test gap = overfitting",
        "Tune one thing (max_depth or min_samples_leaf) with GridSearchCV using the same GroupKFold. Hint: tuning on the test folds is leakage too",
        "permutation_importance on held-out data. Does it agree with the 6.3 coefficients? Say why it might not",
        "Optional: top 10% of areas = 'hotspot', LogisticRegression(class_weight='balanced'). Precision, recall and a confusion matrix, not accuracy",
        "Ethics paragraph: recorded crime reflects where police already look. Area-level planning only, never for judging individuals",
        "Save marts.analysis_ml_scores and marts.analysis_ml_predictions (lsoa_code, actual, predicted, error) for Power BI",
      ] },
  ] },
  { title: "E. SQL on the marts (Q1 to Q10)", cards: [
    { n: "E.1", t: "Join drills on the marts", mins: 45,
      why: "Joins are the most asked SQL topic. Drill each type on your own tables before the questions lean on them.",
      done: "You've written each join type once on the marts, can say what it returns, and caught a fan-out with a row count.",
      steps: [
        "Inner join: fact_crime to dim_crime_type. Count rows before and after: they must match. Why would they not?",
        "Left join: every dim_lsoa area with its crime count, including areas with none. Hint: count(f.crime_key), not count(*)",
        "Anti join: areas in the lookup with no IMD score, with NOT EXISTS. Expect 1,917 (the Welsh LSOAs). Then the same with LEFT JOIN ... WHERE ... IS NULL",
        "Self join or a join to itself through a CTE: each area next to the average of its own ward",
        "Fan-out trap: join fact_crime to something with more than one row per key on purpose, watch the total go wrong, then fix it",
        "Rep 2: one join of each type on a different pair of tables, no hints",
      ] },
    { n: "E.2", t: "Q1 concentration and Q2 deprivation", mins: 60,
      why: "The main question. Window functions and medians, the two techniques interviews ask for most after joins.",
      done: "Q1 and Q2 run from their .sql files, the totals check out, and you can say each answer and its caveat in one sentence.",
      steps: [
        sqlRules,
        "Q1: share of all crime in the top 10% of areas. ntile(10) over (order by crime_count desc), or a running total over the grand total. Table: mart_lsoa. Trap: crime_count, not the rate",
        "Q2: median rate per IMD decile, and how many times higher decile 1 is than decile 10. percentile_cont(0.5) within group (order by ...). Then again without the city centre: does it still hold?",
        "Rep 2: Q1 again by council instead of area",
      ] },
    { n: "E.3", t: "Q3 worst per council and Q4 growing or shrinking", mins: 60,
      why: "Ranking inside groups and comparing periods: partition by, filter, lag and rolling averages.",
      done: "Q3 and Q4 run from their .sql files and you can explain partition by and why the periods are full 12-month blocks.",
      steps: [
        sqlRules,
        "Q3: top 3 areas by rate in each council. rank() over (partition by council_name order by crimes_per_1000_per_year desc) in a CTE, then where rnk <= 3",
        "Q4: each crime type, first 12 months vs next 12, as a % change. count(*) filter (where month_date < '2025-10-01'). Trap: full 12-month blocks so seasons cancel out",
        "Q4 extra: month by month with lag() and a 3-month rolling average (rows between 2 preceding and current row)",
        "Rep 2: rank() vs dense_rank() vs row_number() on the same query. When do they differ?",
      ] },
    { n: "E.4", t: "Q5 no suspect and Q6 crime types linked to deprivation", mins: 60,
      why: "Multi-table joins with the outcome traps, and a pivot with filter.",
      done: "Q5 and Q6 run from their .sql files, and you can say why recent months and ASB are left out of Q5.",
      steps: [
        sqlRules,
        "Q5: share of crimes with outcome_group 'No suspect identified', by council and by IMD decile. Join fact_crime to dim_outcome and dim_month. avg((outcome_group = 'No suspect identified')::int). Trap: where is_settled and where not is_asb",
        "Q6: for each crime type, rate in decile 1 divided by rate in decile 10. CTE of crimes per type per decile, joined to population per decile, pivot with filter. Alternative: corr(rate, imd_score) per type",
        "Rep 2: Q5 again by crime type instead of council",
      ] },
    { n: "E.5", t: "Q7 areas that buck the trend and Q8 hotspots", mins: 45,
      why: "Comparing each row to its group, and grouping by location. Q7 should agree with your regression residuals later.",
      done: "Q7 and Q8 run from their .sql files and you can say what a map 'point' really is.",
      steps: [
        sqlRules,
        "Q7: median rate per decile in a CTE, join back to each area, rate / decile_median. Top and bottom 10",
        "Q8: the 20 map points with the most crime. group by latitude, longitude, join back to dim_lsoa for the name. Trap: points are snapped to shared anonymous locations",
      ] },
    { n: "E.6", t: "Q9 what residents complain about and Q10 seasonality", mins: 45,
      why: "Text with CASE and ILIKE, and extract plus rank for seasonality. Q10 only if time.",
      done: "Q9 runs and compares complaint themes with recorded crime; Q10 done or noted as 'what I'd do next'.",
      steps: [
        sqlRules,
        "Q9: count priorities by theme with case when issue ilike '%drug%' then 'Drugs' ... Compare each theme's share with the share of recorded crime of that type. Extra: the 74 priorities with no police action yet",
        "Q10 (if time): extract(month ...), rank() over (partition by crime_type order by count desc), keep rank 1",
        "Stakeholder session (W.7): explain three SQL findings to the council manager in plain English",
      ] },
  ] },
  { title: "N. Excel on the Merseyside data", cards: [
    { n: "N.1", t: "Export, reconcile and format checks", mins: 45,
      why: "Excel's everyday job: two lists side by side, every difference found and explained. The same daily routine as fund or master data roles.",
      done: "Your Excel totals match your SQL totals, the 1,917 unmatched areas are found and explained, and bad codes are flagged by formula.",
      steps: [
        "Export with \\copy in psql: mart_lsoa, one month of fact_crime with its dims, and the raw lookup and IMD codes, to CSV in analysis/excel/",
        "Make each one a proper Excel Table (Ctrl+T) so formulas use column names",
        "Reconcile: XLOOKUP each lookup code into IMD, plus a COUNTIFS match column. Filter the no-matches: expect 1,917. Say why (Welsh areas, IMD is England only)",
        "Totals: crimes for that month by council with SUMIFS, then the same in SQL. They must match; explain any difference",
        "Format check: LEFT, LEN and IF to flag any LSOA code that isn't E01 or W01 plus 6 digits. TRIM, PROPER and TEXT to standardise a messy column",
        "Rep 2: reconcile population codes against the lookup the same way, less help",
      ] },
    { n: "N.2", t: "Pivot tables, slicers and Power Query", mins: 60,
      why: "Fast exploration without a query, and repeatable cleaning without code.",
      done: "A pivot with slicers answers 'crime by type by month by decile', and a Power Query loads two months of raw police CSVs and refreshes.",
      steps: [
        "Pivot table on the fact export: crime type by month, then add IMD decile. Slicers for council and crime type. One pivot chart",
        "Power Query: load two months of raw police CSVs from a folder, tidy names, fix types, append, close and load",
        "Drop a third month into the folder and Refresh. That's a repeatable pipeline with no code",
        "Write next to each applied step what load_files.py or the dbt staging model does for the same job",
        "Rep 2: a pivot on mart_lsoa (median-ish view by decile) and say why a pivot's 'average' can mislead here",
      ] },
    { n: "N.3", t: "A review queue with controls and a corrections log", mins: 45,
      why: "The part SQL and Python don't do: a human-in-the-loop process someone else can follow and audit.",
      done: "Exceptions are flagged, worked through with a status dropdown, logged with evidence, and only the log can be edited.",
      steps: [
        "Exceptions sheet: the 1,917 unmatched areas and the flagged codes from N.1",
        "Conditional formatting to highlight each kind of exception; filters to work the queue",
        "Data validation dropdowns: status (open / fixed / accepted) and reason",
        "Corrections log: date, what, evidence, who checked it",
        "Protect the sheets so only the log columns can be edited",
        "Write a decision record for how the Welsh gap is handled (accepted, out of scope), in docs/decisions/",
      ] },
    { n: "N.4", t: "What-if, Power Pivot and a one-sheet summary", mins: 45,
      why: "Excel's other strengths: what-if questions, a data model that leads into Power BI, and a sheet a manager can open.",
      done: "One Goal Seek answer, one DAX measure in Power Pivot, and a one-sheet summary with no raw data showing.",
      steps: [
        "Goal Seek: how much would burglary have to fall in decile 1 to match the average rate? Then a one-variable data table. Know Scenario Manager and Solver exist",
        "Power Pivot: add mart_lsoa and the fact export to the data model, relate them, write one DAX measure (crimes per 1,000)",
        "One-sheet summary for a council manager: formatted table, sparklines, no raw data showing",
        "Say out loud: which job you'd do in Excel, SQL or Python, and why",
      ] },
  ] },
  { title: "W. Ways of working", cards: [
    { n: "W.1", t: "Requirements, scope and acceptance criteria", mins: 45,
      why: "On a real job this comes first. Write it as if the council had asked for this work.",
      done: "docs/REQUIREMENTS.md exists and every card traces back to a requirement.",
      steps: [
        "Role-play a requirements meeting: AI plays a council community safety manager with a vague ask. Ask questions until it's measurable: who uses it, what decision, by when, what would change their mind",
        "docs/REQUIREMENTS.md: problem, users, business questions (link analysis/QUESTIONS.md), in and out of scope, deliverables, acceptance criteria, assumptions, dependencies, risks",
        "Three user stories: 'As a ..., I want ..., so that ...', each with acceptance criteria",
        "Hint: a requirement is what they need, not what they asked for",
      ] },
    { n: "W.2", t: "Decision log", mins: 30,
      why: "So you can explain every choice, not just show that it runs. Your planner Decision notes become these.",
      done: "At least 5 decision records, each one you can say out loud in under a minute.",
      steps: [
        "docs/decisions/, one numbered file per decision: 0001-elt-not-etl.md, 0002-lsoa-as-the-unit.md, 0003-star-schema.md ...",
        "Each: the decision, why, alternatives, evidence, consequences, how to reproduce or change it",
        "Write 3 now for choices already made (ELT, LSOA, star schema), then one every time you make a real choice",
      ] },
    { n: "W.3", t: "Git like a team", mins: 30,
      why: "Branches, pull requests and conflicts, so team Git isn't new on day one.",
      done: "Your next three cards each went through a branch and a pull request.",
      steps: [
        "A branch per card: git switch -c ms-q01-concentration. Small commits that say why",
        "Pull request into main, say what changed and how you tested it, review your own diff before merging",
        "Cause one merge conflict on purpose and fix it",
      ] },
    { n: "W.4", t: "Data dictionary and governance pack", mins: 60,
      why: "So a new analyst could use the marts without asking you.",
      done: "A new analyst could read the dictionary and governance notes and use the marts without asking.",
      steps: [
        "docs/DATA_DICTIONARY.md: every mart column with type, meaning, source, business rule, example. Hint: descriptions in _marts.yml and dbt docs generate",
        "docs/GOVERNANCE.md: owners, licence (OGL v3), personal data (none), retention, access, change approval",
        "A read-only analyst login that can only SELECT from marts. Test it can't read raw or write",
        "dbt docs generate and serve, screenshot the lineage graph for the README",
      ] },
    { n: "W.5", t: "Run it on a schedule, with logs and a freshness check", mins: 60,
      why: "A pipeline isn't real until it runs without you.",
      done: "A scheduled run happens without you, and you can show its log.",
      steps: [
        "One run_pipeline script: fetch, load, dbt build, in order, stop if a step fails (check return codes)",
        "Log each run: start, end, rows loaded, tests passed or failed",
        "dbt source freshness on the raw tables, set to match monthly publishing",
        "Windows Task Scheduler, monthly. Note what you'd use at work (Airflow, Azure Data Factory, dbt Cloud)",
      ] },
    { n: "W.6", t: "When things go wrong: errors, retries, reruns and backfills", mins: 60,
      why: "What happens on a bad day, and how you recover with evidence.",
      done: "You can explain what happens on a failed run and how to recover, with evidence.",
      steps: [
        "Idempotency: prove a rerun changes nothing (counts before and after), and say how the hash skip works",
        "Retries: explain the backoff line in extract_api.py, test it with a bad URL",
        "Bad file: decide stop, quarantine or load good rows; decision record; make the loader do it",
        "Backfill: delete one month from raw and reload just that month",
        "Full vs incremental: which dbt models could be incremental and why they aren't",
      ] },
    { n: "W.7", t: "Stakeholder sessions (AI role-play, spread through the project)", mins: 100,
      why: "Explaining to non-technical people is half the job. About 20 minutes each.",
      done: "Each session done once, with notes on what you'd say better next time.",
      steps: [
        "After the SQL questions: three findings in plain English",
        "Changing requirements: results by ward instead of LSOA. Impact and time cost",
        "'So deprivation causes crime?': correlation vs causation, confounding, the ecological fallacy, without lecturing",
        "A police analyst says your city centre figures are wrong: the denominator problem (residents, not footfall)",
        "Present the dashboard and recommendations in 5 minutes, then questions",
      ] },
    { n: "W.8", t: "Handover", mins: 45,
      why: "Someone else should be able to run and maintain it from your docs alone.",
      done: "Someone else could run and maintain it from the runbook alone.",
      steps: [
        "docs/RUNBOOK.md: set up, run, check and fix, for someone who has never seen it",
        "Known issues and limits, and what you'd build next",
        "Follow your own runbook in a fresh terminal and fix anything it misses",
      ] },
  ] },
];

const parts = await svc("parts", { with_tasks: true });
const proj = parts.projects.find((p) => /merseyside/i.test(p.name));
if (!proj) throw new Error("no Merseyside project");
const existing = parts.tasks.filter((t) => t.projectId === proj.id);
const now = new Date().toISOString();
const features = [...(proj.features ?? [])];
const changes = [];
let mins = 0;

for (const part of PARTS) {
  let feat = features.find((f) => f.title === part.title);
  if (!feat) { if (part.existing) throw new Error(`missing part ${part.title}`); feat = { id: randomUUID(), title: part.title }; features.push(feat); }
  for (const c of part.cards) {
    const title = `MS ${c.n} ${c.t}`;
    if (existing.some((t) => t.title.startsWith(`MS ${c.n} `))) { console.log(`  already there: MS ${c.n}`); continue; }
    const task = {
      id: randomUUID(), day: null, kind: "flexible", tags: ["portfolio"], time: null,
      notes: `${c.why}\n\nDone when: ${c.done}`, title, listId: proj.listId, status: "todo", closedAt: null,
      deadline: null, duration: c.mins, priority: 2,
      checklist: c.steps.map((text, k) => ({ id: `${k}`, done: false, text })),
      createdAt: now, featureId: feat.id, projectId: proj.id, updatedAt: now,
    };
    changes.push({ kind: "task", id: task.id, stamp: now, data: task });
    mins += c.mins;
    console.log(`  + [${part.title}] ${title} (${c.steps.length} steps, ${c.mins} min)`);
  }
}
changes.unshift({ kind: "project", id: proj.id, stamp: now, data: { ...proj, features, updatedAt: now } });
console.log(`\n${changes.length - 1} cards, ${(mins / 60).toFixed(1)} h. Parts: ${features.map((f) => f.title).join(" | ")}`);

// PROJECT_PLAN.md: add sections E and N before W (W and 6.6 are already there)
const planPath = `${REPO}/PROJECT_PLAN.md`;
let plan = readFileSync(planPath, "utf8");
const addPlan = !plan.includes("## E. SQL on the marts");
if (addPlan) {
  const md = [];
  for (const part of PARTS.filter((p) => p.title.startsWith("E.") || p.title.startsWith("N."))) {
    md.push(`## ${part.title}`, "");
    for (const c of part.cards) {
      md.push(`### [ ] MS ${c.n} ${c.t} (~${c.mins} min)`, "", c.why, "");
      for (const s of c.steps) md.push(`- [ ] ${s}`);
      md.push("", `**Done when:** ${c.done}`, "");
    }
  }
  const at = plan.indexOf("## W. Ways of working");
  if (at < 0) throw new Error("no W section in PROJECT_PLAN.md");
  plan = plan.slice(0, at) + md.join("\n") + "\n" + plan.slice(at);
}

if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  writeFileSync(`${root}/backups/2026-12-03-before-ms-add-cards.json`, JSON.stringify({ project: proj, cards: existing }, null, 2));
  await svc("sync", { user_id: parts.user_id, since: Number.MAX_SAFE_INTEGER, changes });
  if (addPlan) writeFileSync(planPath, plan);
  console.log(`sent. backup: backups/2026-12-03-before-ms-add-cards.json${addPlan ? ", PROJECT_PLAN.md updated" : ""}`);
} else console.log("dry run, add --apply to save");
