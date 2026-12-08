// 27 Nov 2026: Merseyside board v4, the hands-on version. David writes every line of code himself;
// Claude only gives hints and reviews. Replaces the old v3 cards (none were started), points the project
// at his own empty repo, and writes PROJECT_PLAN.md there.
//   npx -y tsx C:/dev/planner/scripts/ms-hands-on-plan.mts           (dry run)
//   npx -y tsx C:/dev/planner/scripts/ms-hands-on-plan.mts --apply   (backs up, then saves)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import type { AppState, Task } from "../src/lib/types";

const require = createRequire("C:/dev/planner/package.json");
const { createClient } = require("@supabase/supabase-js");
const root = "C:/dev/planner";
const env = Object.fromEntries(
  readFileSync(`${root}/.env.local`, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")]),
);
const apply = process.argv.includes("--apply");

const FOLDER = "C:\\dev\\PROJECTS\\Merseyside-Crime-Intelligence-Analytics-";
const OLD = "C:\\dev\\public-sector-data-platform";

// must = do before Tuesday. extra = only if there's time; otherwise it's "what I'd build next".
type Card = { n: string; t: string; mins: number; extra?: boolean; why: string; done: string; steps: string[] };
type Part = { title: string; cards: Card[] };

const PARTS: Part[] = [
  { title: "0. Set up", cards: [
    { n: "0.1", t: "Make the project, the venv and the database", mins: 30,
      why: "Your own folder, your own database. Nothing borrowed from the old project except the data files.",
      done: "dbt and Python can both log in to your database, and the three schemas exist.",
      steps: [
        `Folder: ${FOLDER} (already a git repo, empty). Make folders: ingest, dbt, analysis, docs, data/raw/police, data/raw/imd, data/raw/population, data/raw/geography`,
        ".gitignore first: .env, .venv/, data/, dbt/target/, dbt/logs/, __pycache__/. Hint: do this BEFORE your first commit so the password and 300k rows never reach GitHub",
        "python -m venv .venv, then .venv\\Scripts\\activate, then pip install pandas psycopg[binary] python-dotenv requests openpyxl dbt-postgres scipy statsmodels scikit-learn. Then pip freeze > requirements.txt",
        "DBeaver as postgres: CREATE ROLE ms_loader LOGIN PASSWORD '...'; CREATE DATABASE merseyside OWNER ms_loader;",
        "Reconnect to merseyside as ms_loader: CREATE SCHEMA raw; CREATE SCHEMA staging; CREATE SCHEMA marts;",
        ".env with PGHOST=localhost, PGPORT=5432, PGDATABASE=merseyside, PGUSER=ms_loader, PGPASSWORD=... Also .env.example with the same names and no values (that one IS committed)",
      ] },
    { n: "0.2", t: "Get the data files and write down what each one is", mins: 30,
      why: "Downloading isn't the skill being tested, so copy the files already fetched. Knowing exactly what each one holds IS the skill.",
      done: "docs/sources.md has one row per source, and you can say 'one row = ...' for each without looking.",
      steps: [
        `Copy ${OLD}\\data\\raw\\* into your data\\raw\\ (24 months of police CSVs, IoD 2025 File 7, ONS population xlsx, LSOA lookup csv). These are the real published files`,
        "Open one police CSV, File 7, the population xlsx and the lookup in Excel. Don't clean anything yet, just look",
        "docs/sources.md, a table: source | who publishes it | format | licence (all Open Government Licence v3.0) | one row = ... | the key that joins it (LSOA 2021 code)",
        "Hint: the population xlsx has title rows above the headers. Note which row the headers are on and which sheet is mid-2024",
        "5th source, the police.uk API: open https://data.police.uk/api/merseyside/neighbourhoods in your browser, then https://data.police.uk/api/merseyside/{one id}/priorities. Note what one item looks like",
      ] },
  ] },
  { title: "1. Design", cards: [
    { n: "1.1", t: "Write the question and design the star schema", mins: 45,
      why: "Made Tech asks for conceptual, logical and physical models by name. Do the design on paper before any SQL.",
      done: "docs/DESIGN.md has the question, the three model levels and a picture you can talk through.",
      steps: [
        "The business question, one paragraph: a community safety team wants to know where crime is concentrated and how it relates to deprivation, so it can decide where to focus",
        "Conceptual (no columns, just things and how they relate): a Crime happens in a Neighbourhood, in a Month, is of a Crime type, has an Outcome. A Neighbourhood has Deprivation and Population",
        "Logical (columns and keys, no data types): fact_crime grain = ONE ROW PER RECORDED CRIME. Its keys point to dim_lsoa, dim_month, dim_crime_type, dim_outcome. List the columns on each",
        "Physical (how Postgres actually holds it): data types, primary keys, which schema (raw, staging, marts), which are tables vs views",
        "Decisions with a 'why' each: ELT not ETL (raw kept untouched, transform in dbt, every step tested and rerunnable). When you'd pick ETL instead: data that must be cut down before it lands, e.g. personal data",
        "Draw it in draw.io: the pipeline (sources > Python > raw > dbt staging > marts > analysis + Power BI) and the star (fact in the middle, dims round it). Save PNGs in docs/",
      ] },
  ] },
  { title: "2. Python extractor: files into raw", cards: [
    { n: "2.1", t: "ingest/load_files.py: connect, read, tidy column names", mins: 45,
      why: "The first half of the loader: get any file into a DataFrame with predictable column names.",
      done: "You can call read_file() on each of the 4 sources and print df.shape and df.columns.",
      steps: [
        "get_conn(): load_dotenv(), then return psycopg.connect(host=os.getenv('PGHOST'), ...). Hint: never write the password in the .py file",
        "SOURCES dict at the top, one entry per raw table: {'police_street': {'files': 'data/raw/police/**/*-street.csv', 'required': [...]}, 'ons_population': {'files': ..., 'sheet': 'Mid-2024 LSOA 2021', 'header': 3}, ...}. Hint: glob.glob(pattern, recursive=True) finds the files",
        "read_file(path, cfg): CSV with pd.read_csv(path, dtype=str, keep_default_na=False). Excel with pd.read_excel(path, sheet_name=cfg['sheet'], header=cfg['header'], dtype=str). Hint: dtype=str on purpose, raw keeps everything as text exactly as it arrived; typing happens in dbt",
        "clean_columns(df): lower case, anything not a letter or number becomes _, strip _ off the ends. Hint: df.columns.str.lower().str.replace(r'[^a-z0-9]+', '_', regex=True).str.strip('_')",
        "Try it: print the columns of every source. Copy the real names into each SOURCES 'required' list",
      ] },
    { n: "2.2", t: "load_files.py: checks at the door and audit columns", mins: 45,
      why: "Refuse a bad file before it lands, and make every raw row traceable back to its file and line.",
      done: "A file with a column deleted is refused with a clear message, and nothing from it is loaded.",
      steps: [
        "check_columns(df, required, path): work out which required columns are missing. If any, raise ValueError naming the file and the columns. Hint: set(required) - set(df.columns)",
        "file_hash(path): hashlib.sha256(Path(path).read_bytes()).hexdigest(). This is the file's fingerprint",
        "add_audit_columns(df, path, file_hash, batch_id): add _source_file, _file_hash, _row_number (1, 2, 3...), _batch_id, _loaded_at. Hint: batch_id = one uuid4 per run, so you can see what one run loaded",
        "Test: copy a police CSV to a temp folder, delete the crime_type column in Excel, point the loader at it. It must say no",
      ] },
    { n: "2.3", t: "load_files.py: load, log, and safe to rerun", mins: 60,
      why: "Get 300k rows in fast, and make running it twice harmless. That's what makes a pipeline you can schedule.",
      done: "raw.police_street row count = total CSV rows. Run it again: every file says 'skipped, already loaded'.",
      steps: [
        "create_log_table(conn): raw._load_log (file_path, file_hash, table_name, rows, status, batch_id, loaded_at). CREATE TABLE IF NOT EXISTS",
        "already_loaded(conn, file_hash): SELECT 1 FROM raw._load_log WHERE file_hash = %s AND status = 'loaded'. Hint: always %s placeholders, never f-strings in SQL",
        "ensure_table(conn, table, columns): CREATE TABLE IF NOT EXISTS raw.<table> with every column as text",
        "copy_rows(conn, table, df): COPY is far faster than INSERT for 300k rows. Hint: with cur.copy('COPY raw.x (a, b) FROM STDIN') as cp: then cp.write_row(row) for each row. Use psycopg.sql.Identifier for table and column names",
        "log_load(conn, ...): one row in raw._load_log per file: loaded, skipped or failed",
        "main(): for each source, for each file: hash > skip if loaded > read > clean > check > audit > copy > log. Wrap each file in its own transaction (with conn.transaction():) so a failure loads nothing from that file",
        "Check in DBeaver: SELECT _source_file, count(*) FROM raw.police_street GROUP BY 1. Compare with the line counts of the files",
      ] },
  ] },
  { title: "3. Python extractor: police.uk API", cards: [
    { n: "3.1", t: "ingest/extract_api.py: neighbourhoods and priorities", mins: 75,
      why: "A real API with a rate limit. This is the 5th source and it holds free text, which is your qualitative data.",
      done: "raw.api_neighbourhoods has 139 rows, raw.api_priorities has every priority, and a rerun gives the same counts.",
      steps: [
        "BASE = 'https://data.police.uk/api'",
        "get_json(path, tries=5): requests.get(BASE + path, timeout=30). If status is 429 (too many requests), sleep and try again, waiting longer each time: time.sleep(2 ** attempt). Then r.raise_for_status() and return r.json()",
        "get_neighbourhoods(): get_json('/merseyside/neighbourhoods') returns a list of {id, name}",
        "get_priorities(nid): get_json(f'/merseyside/{nid}/priorities'). Each item has issue, action, issue-date, action-date. Hint: the text has HTML tags in it. Leave them, raw is untouched; strip them in dbt",
        "save_json(conn, table, rows, nid): store each item whole as jsonb: raw.api_priorities (neighbourhood_id text, payload jsonb, _extracted_at timestamptz). Hint: psycopg.types.json.Jsonb(item)",
        "main(): neighbourhoods first, then loop priorities with time.sleep(1) between calls. Full refresh: TRUNCATE then reload. Why (say this in the interview): it's a small list, so reloading it all is simpler and safer than tracking changes",
        "Log what you got: neighbourhoods, priorities, how many neighbourhoods had none",
      ] },
    { n: "3.2", t: "extract_api.py: crimes per neighbourhood", mins: 60, extra: true,
      why: "Only needed to compare what residents raise (priorities) with recorded crime per neighbourhood in 7.2.",
      done: "raw.api_crimes has the last 3 months for every neighbourhood.",
      steps: [
        "get_boundary(nid): get_json(f'/merseyside/{nid}/boundary') returns a list of {latitude, longitude}",
        "to_poly(points): 'lat,lng:lat,lng:...' Hint: ':'.join(f\"{p['latitude']},{p['longitude']}\" for p in points)",
        "get_crimes(poly, month): requests.post(BASE + '/crimes-street/all-crime', data={'poly': poly, 'date': month}). POST, because a long boundary is too long for a URL. A 503 means over 10,000 crimes: note it and move on",
        "Save to raw.api_crimes (neighbourhood_id, month, payload jsonb). Months: the latest from get_json('/crimes-street-dates') and the 2 before",
      ] },
  ] },
  { title: "4. dbt staging", cards: [
    { n: "4.1", t: "Set up dbt and declare the raw tables", mins: 30,
      why: "dbt needs to know where the database is and what the raw tables are before it can build on them.",
      done: "dbt debug says 'All checks passed'.",
      steps: [
        "cd dbt, then dbt init merseyside. Pick postgres, then your .env details. Hint: profiles.yml lands in C:\\Users\\ayoda\\.dbt\\. Use env_var('PGPASSWORD') in it instead of the real password",
        "dbt_project.yml: staging models materialise as views in schema staging, marts as tables in schema marts",
        "models/staging/_sources.yml: source 'raw' with every raw table listed",
        "Hint: dbt puts schemas as <default>_<custom> unless you override generate_schema_name. Look it up in the dbt docs if your tables land in 'public_staging'",
        "dbt debug",
      ] },
    { n: "4.2", t: "stg_police_street, and the traps in it", mins: 75,
      why: "The biggest table and the one with the traps. Find them yourself with a query each before you fix anything: this is your Drive to Deliver story.",
      done: "dbt build passes, and you can explain each trap and the decision you took.",
      steps: [
        "Profile first in DBeaver, one query each: blank crime_id by crime_type. Rows that look like exact duplicates. Blank last_outcome_category by crime_type. Columns that are always blank. LSOAs that aren't in Merseyside",
        "Write down each finding and your decision in docs/data-quality.md BEFORE fixing it. Hint: check WHY rows look duplicated before you delete anything. What crime type are they?",
        "Model: rename to snake_case, to_date(month, 'YYYY-MM') AS month_date, lat and long to numeric, nullif(crime_id, '')",
        "A key for every row, including ones with no crime_id: md5(_source_file || '-' || _row_number) AS crime_key",
        "Outcome: blank outcome for anti-social behaviour becomes a label, not a gap. Hint: CASE WHEN crime_type = 'Anti-social behaviour' THEN 'Not applicable (ASB)' ...",
        "_staging.yml tests: crime_key unique and not_null. crime_type accepted_values",
      ] },
    { n: "4.3", t: "stg_imd, stg_population, stg_lsoa_lookup, stg_priorities", mins: 60,
      why: "The smaller sources: rename, give them proper types, keep only what you'll use.",
      done: "dbt build passes. Each staging model is one row per LSOA (or per priority) with a test proving it.",
      steps: [
        "stg_imd: LSOA code, IMD score and decile, and each domain score cast to numeric (income, employment, education, health, crime, housing, living environment)",
        "stg_population: LSOA code and total cast to integer. Hint: Excel numbers can arrive as '1234.0'. Cast to numeric first, then integer",
        "stg_lsoa_lookup: LSOA code and name, ward, council (local authority) code and name",
        "stg_priorities: payload->>'issue' etc. Strip HTML: regexp_replace(text, '<[^>]+>', '', 'g'). Dates with ::date",
        "Tests: unique and not_null on the LSOA code in each",
      ] },
  ] },
  { title: "5. dbt marts: the star schema", cards: [
    { n: "5.1", t: "The dimensions", mins: 60,
      why: "The tables around the fact. Each answers 'which one?': which area, which month, which type, which outcome.",
      done: "dim_lsoa has exactly 923 rows (every Merseyside LSOA), and every dim's key is tested unique.",
      steps: [
        "dim_lsoa: join lookup + IMD + population. Keep only Merseyside's 5 councils: Liverpool, Knowsley, Sefton, St. Helens, Wirral. Expect 923",
        "dim_month: one row per month with year, month number, month name. Hint: SELECT DISTINCT from staging, or generate_series in Postgres",
        "dim_crime_type and dim_outcome: SELECT DISTINCT plus a key. Hint: row_number() OVER (ORDER BY name) AS crime_type_key",
        "_marts.yml: unique and not_null on every dim key. Write a custom test: every dim_lsoa row has a population and an IMD score",
      ] },
    { n: "5.2", t: "fact_crime and the area table for analysis", mins: 60,
      why: "The fact table holds the events. The area table is what the statistics read.",
      done: "Row count of fact_crime = raw.police_street. Relationship tests pass. mart_lsoa has 923 rows with a rate per 1,000.",
      steps: [
        "fact_crime: crime_key, the 4 dim keys, lat, long, in_merseyside flag. ONE ROW PER CRIME (the grain from 1.1)",
        "Relationship tests: every key in fact_crime exists in its dim. Hint: dbt's built-in 'relationships' test",
        "Reconciliation test (tests/assert_fact_matches_raw.sql): returns a row if count(fact_crime) <> count(raw.police_street). dbt fails a test that returns rows",
        "mart_lsoa: one row per Merseyside LSOA: crimes, crimes per 1,000 per year, deprivation scores, plus one column per crime type as a share of that area's total (clustering needs these). Hint: 24 months of data, so divide by 2 for a yearly rate. Use 1000.0 so Postgres doesn't do whole-number division",
        "Hint for the share columns: count(*) FILTER (WHERE crime_type = 'Burglary') * 1.0 / count(*)",
      ] },
  ] },
  { title: "6. Analysis in Python", cards: [
    { n: "6.1", t: "Explore before you test", mins: 30,
      why: "Look at the shape of the data first. It decides which test you're allowed to use.",
      done: "You can say how skewed the rates are and why the city centre looks extreme.",
      steps: [
        "analysis/analysis.ipynb (or .py). Read mart_lsoa into pandas with pd.read_sql or your get_conn()",
        "df['rate'].describe(), and a histogram. Hint: a long right tail means the data isn't normal",
        "The 10 highest-rate areas and their population. Hint: city centre areas have few residents and huge footfall, so rates per resident look extreme. That's a limitation to write up",
        "Median rate by IMD decile, as a bar chart",
      ] },
    { n: "6.2", t: "Hypothesis test: is crime higher in the most deprived areas?", mins: 45,
      why: "The spec names hypothesis testing. State the claim first, then test it.",
      done: "One sentence: the result, the p-value, how big the gap is, and what it does NOT prove.",
      steps: [
        "Write down H0 and H1 first. H0: crime rates in decile 1 (most deprived) and decile 10 (least) come from the same distribution. H1: decile 1 is higher",
        "Pick the test and say why: rates are skewed, so Mann-Whitney U, not a t-test. scipy.stats.mannwhitneyu(d1, d10, alternative='greater')",
        "Effect size: the ratio of the two medians ('about X times higher'). A p-value says the gap is real, not how big it is",
        "The sentence ends with what it can't prove: association, not cause. Recorded crime, not all crime",
      ] },
    { n: "6.3", t: "Regression: which kinds of deprivation go with more crime?", mins: 60,
      why: "The spec names regression. This shows which parts of deprivation matter, holding the others fixed.",
      done: "You can explain one coefficient, the R-squared, and why you left two variables out.",
      steps: [
        "Target: log of the rate. Why: it's skewed, and the log makes it closer to normal. np.log1p(df['rate'])",
        "Predictors: income, employment, education, health, housing, living environment. LEAVE OUT the crime domain and the overall IMD score. Why: they contain crime, so the model would be predicting crime with crime (circular)",
        "statsmodels.formula.api.ols('log_rate ~ income + employment + ...', data=df).fit(), then print(model.summary())",
        "Check the predictors aren't copies of each other: variance_inflation_factor from statsmodels.stats.outliers_influence. Over about 5 is a problem. Hint: income and employment are probably very close. Drop one and say why",
        "Data mining: the 10 areas with the biggest positive residuals (far more crime than their deprivation predicts). What are they? That's a pattern nobody asked for",
      ] },
    { n: "6.4", t: "Clustering: group neighbourhoods into types", mins: 60,
      why: "The spec names clustering. Let the data find the area types, then name them in plain English.",
      done: "Each cluster has a plain name, a size and a one-line description.",
      steps: [
        "Features: the crime-type share columns from mart_lsoa (what kind of crime, not how much). Optionally the rate as well",
        "StandardScaler().fit_transform(X). Why: k-means measures distance, so a big-number column would drown out the rest",
        "Try k from 2 to 8: KMeans(n_clusters=k, n_init=10, random_state=42). Plot inertia (elbow) and silhouette_score. Pick k and say why",
        "Profile: df.groupby('cluster').mean() on the shares, the rate and the IMD decile. Name each, e.g. 'city centre, theft and night-time violence', 'residential, burglary and vehicle crime'",
      ] },
    { n: "6.5", t: "Save the results to the database", mins: 30,
      why: "So Power BI shows the same numbers as your analysis, and they refresh when the data does.",
      done: "marts.analysis_deciles, marts.analysis_regression and marts.analysis_clusters exist.",
      steps: [
        "write_result(conn, name, df): DROP TABLE IF EXISTS marts.analysis_<name>, create it, insert the rows. Hint: reuse your copy_rows() from 2.3",
        "Deciles: decile, median rate, count, plus the test result. Regression: one row per term with estimate, p-value, R-squared. Clusters: one row per LSOA with its cluster name",
      ] },
  ] },
  { title: "7. Qualitative analysis", cards: [
    { n: "7.1", t: "Code the neighbourhood priorities into themes", mins: 60,
      why: "Qualitative analysis and synthesis is in the spec. This is real free text from residents' meetings.",
      done: "A theme count table, and you checked 20 tagged priorities by hand.",
      steps: [
        "Read 30 priorities yourself first (stg_priorities). Write a theme list from what you see: ASB, drugs, speeding and roads, youth, burglary, vehicle crime... Hint: themes come from the text, not from the crime categories",
        "Write the rules down: one sentence per theme saying what counts. This is your codebook",
        "THEMES dict: theme to keywords. tag(text) returns every theme whose keywords appear (lower case the text first)",
        "Count priorities by theme. Then check 20 tagged ones by hand: how many did you agree with? That's your accuracy, say it",
      ] },
    { n: "7.2", t: "Compare what residents raise with what's recorded", mins: 45, extra: true,
      why: "The synthesis: put the words next to the numbers and say what it means.",
      done: "Three sentences a council officer would understand.",
      steps: [
        "Share of priorities per theme against share of recorded crime per matching type, force-wide. With 3.2 done, do it per neighbourhood",
        "Where they differ is the finding, e.g. residents raise speeding a lot but it isn't in recorded crime at all (it's a traffic matter). What would you tell the safety team?",
      ] },
  ] },
  { title: "8. Power BI", cards: [
    { n: "8.1", t: "Connect and model", mins: 30,
      why: "Power BI's model view should match your star schema exactly.",
      done: "Model view shows fact_crime in the middle, one-to-many lines to each dim.",
      steps: [
        "Get data > PostgreSQL database > localhost, merseyside. Choose Import. Tick the marts tables and the analysis tables",
        "Model view: check each relationship is one (dim) to many (fact), single direction",
        "DAX measures: Crimes = COUNTROWS(fact_crime). Rate per 1,000 = DIVIDE([Crimes], SUM(dim_lsoa[population])) * 1000 / 2 (24 months)",
      ] },
    { n: "8.2", t: "One report page a council manager can read", mins: 75,
      why: "For non-technical readers: every title says the finding, not the chart type.",
      done: "One page, readable without you there, plus screenshots in docs/.",
      steps: [
        "Cards: total crimes, rate per 1,000, areas in the top decile",
        "Bar: rate by IMD decile. Title that says what it shows, e.g. 'The most deprived tenth of areas has X times the crime rate of the least'",
        "Table or map of LSOAs: rate, decile, cluster. Slicers: council, crime type",
        "Colour-blind safe colours (one colour plus grey beats a rainbow). Alt text on each visual",
        "Screenshots into docs/screenshots/. The .pbix file stays on your laptop",
      ] },
  ] },
  { title: "9. Write it up and say it", cards: [
    { n: "9.1", t: "README: findings, recommendations, limits", mins: 60,
      why: "So they understand it in 2 minutes, and so you've practised saying it.",
      done: "README with 5 findings, an action for each, and the limits.",
      steps: [
        "Top: the question in 2 lines and the pipeline picture",
        "Sources, how to run it, tests (how many, what they check)",
        "5 findings, each with what the safety team should do about it",
        "Limits: recorded crime isn't all crime. Locations are moved to a nearby point on purpose. City centre rates per resident are inflated. Population is mid-2024. Association, not cause",
      ] },
    { n: "9.2", t: "Push to GitHub", mins: 15,
      why: "The link goes on your CV and in the interview chat.",
      done: "Repo public, README shows on the front page, pinned on your profile.",
      steps: [
        "git status first: no .env, no data/ files. Then commit as you go, not one big commit at the end",
        "Tell Claude before your first push: GitHub still has the older version of this repo, so the first push needs sorting out",
        "Pin it on your GitHub profile",
      ] },
    { n: "9.3", t: "Match each interview question to a card", mins: 30,
      why: "Every 'tell me about a time' should point at something you built.",
      done: "Each skill has a card you can point at, said out loud once.",
      steps: [
        "Multi-source: 2.x + 3.1. ELT and data models: 1.1, 4.x, 5.x. Data quality: 2.2 + the traps in 4.2. Hypothesis: 6.2. Regression and data mining: 6.3. Clustering: 6.4. Qualitative: 7.1. Non-technical: 8.2 + 9.1",
        "The 2-minute version of the whole project, out loud, timed",
      ] },
  ] },
];

const INTRO =
  "Real police and neighbourhood data for Merseyside. This time YOU write every line: the extractors, the dbt models, the star schema, the analysis. " +
  "Claude only gives hints and checks your code when you ask. Claude doesn't write it.\n\n" +
  `Your code: ${FOLDER} (empty, yours). The old version Claude built is in ${OLD}. Treat it as the answer key: only open it after you've been stuck 20 minutes.\n\n` +
  "Each card lists the functions or models to write, with a hint for each. 'Done when' tells you when to tick it. Cards marked (if time) can become 'what I'd build next' in the interview.\n\n" +
  "Next: MS 0.1.";

function planMd(): string {
  const out = ["# Merseyside crime and deprivation: the plan", "", INTRO.replace(/\n\n/g, "\n\n"), "",
    "Same list is on the planner board. Tick things off there.", ""];
  for (const part of PARTS) {
    out.push(`## ${part.title}`, "");
    for (const c of part.cards) {
      out.push(`### [ ] MS ${c.n} ${c.t}${c.extra ? " (if time)" : ""} (~${c.mins} min)`, "", c.why, "");
      for (const s of c.steps) out.push(`- [ ] ${s}`);
      out.push("", `**Done when:** ${c.done}`, "");
    }
  }
  return out.join("\n");
}

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: rows, error } = await db.from("app_state").select("user_id, data");
if (error) throw error;
const { user_id } = rows[0];
const data = rows[0].data as AppState;
const nowIso = new Date().toISOString();

const proj = (data.projects ?? []).find((x) => /^Merseyside/.test(x.name))!;
const old = data.tasks.filter((t) => t.projectId === proj.id);
const started = old.filter((t) => t.status !== "todo" || (t.checklist ?? []).some((c) => c.done));
if (started.length) { console.log("Some old cards were started, nothing saved:", started.map((t) => t.title)); process.exit(1); }

data.deleted = data.deleted ?? {};
for (const t of old) data.deleted[t.id] = nowIso;
data.tasks = data.tasks.filter((t) => t.projectId !== proj.id);

proj.features = PARTS.map((p) => ({ id: randomUUID(), title: p.title }));
proj.method = "kanban";
proj.folder = FOLDER;
proj.notes = INTRO + "\n[plan v4, hands-on]";
proj.updatedAt = nowIso;

let total = 0, must = 0;
PARTS.forEach((part, i) => {
  for (const c of part.cards) {
    const t: Task = {
      id: randomUUID(), title: `MS ${c.n} ${c.t}${c.extra ? " (if time)" : ""}`,
      notes: `${c.why}\n\nDone when: ${c.done}`,
      listId: proj.listId, tags: ["portfolio"], priority: c.extra ? 1 : 2, day: null, time: null, duration: c.mins,
      deadline: null, kind: "flexible", status: "todo", createdAt: nowIso, closedAt: null, updatedAt: nowIso,
      projectId: proj.id, featureId: proj.features[i].id,
      checklist: c.steps.map((text, k) => ({ id: `${k}`, text, done: false })),
    } as Task;
    data.tasks.push(t);
    total += c.mins; if (!c.extra) must += c.mins;
    console.log(`  ${t.title}  (${c.steps.length} steps, ${c.mins} min)`);
  }
});
data.metaUpdatedAt = nowIso;
console.log(`\n${old.length} old cards removed. Must-do: ${(must / 60).toFixed(1)} h, with extras ${(total / 60).toFixed(1)} h`);

if (apply) {
  mkdirSync(`${root}/backups`, { recursive: true });
  const { data: fresh } = await db.from("app_state").select("data").eq("user_id", user_id);
  writeFileSync(`${root}/backups/2026-11-27-before-ms-hands-on.json`, JSON.stringify(fresh![0].data));
  const { error: e2 } = await db.from("app_state").update({ data, updated_at: nowIso }).eq("user_id", user_id);
  if (e2) throw e2;
  writeFileSync(`${FOLDER}/PROJECT_PLAN.md`, planMd());
  console.log("saved. backup: backups/2026-11-27-before-ms-hands-on.json, plan written to PROJECT_PLAN.md");
} else console.log("dry run, add --apply to save");
