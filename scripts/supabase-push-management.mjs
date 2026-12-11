import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadEnv } from "vite";

const VEILBOARD_MIN_VERSION = "20261123000000";
const PROJECT_REF_RE = /^[a-z]{20}$/;

function readArgValue(prefix) {
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length).trim() : "";
}

function parseEnvFile(filePath) {
  const resolved = resolve(process.cwd(), filePath);
  if (!existsSync(resolved)) return {};
  const parsed = {};
  for (const rawLine of readFileSync(resolved, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    const value = line
      .slice(eqIndex + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    parsed[key] = value;
  }
  return parsed;
}

function extractProjectRef(candidate) {
  const trimmed = String(candidate ?? "").trim();
  if (!trimmed) return "";
  if (PROJECT_REF_RE.test(trimmed)) return trimmed;
  try {
    const hostRef = new URL(trimmed).hostname.split(".")[0] ?? "";
    return PROJECT_REF_RE.test(hostRef) ? hostRef : "";
  } catch {
    return "";
  }
}

function resolveTargetProject(target, explicitProject) {
  if (explicitProject) {
    const ref = extractProjectRef(explicitProject);
    if (!ref) throw new Error(`无效的 --project 参数: ${explicitProject}`);
    return { ref, source: "--project" };
  }

  if (target === "staging") {
    const candidates = [
      ["process.env.SUPABASE_STAGING_PROJECT_REF", process.env.SUPABASE_STAGING_PROJECT_REF],
      ["process.env.SUPABASE_STAGING_URL", process.env.SUPABASE_STAGING_URL],
      ...["SUPABASE_STAGING_PROJECT_REF", "SUPABASE_STAGING_URL", "VITE_SUPABASE_URL"].flatMap(
        (key) =>
          [".env.supabase.targets.local", ".env.staging.local", ".env.supabase.local", ".env.migration.local"].map(
            (file) => [`${file}:${key}`, parseEnvFile(file)[key]],
          ),
      ),
    ];
    for (const [source, value] of candidates) {
      const ref = extractProjectRef(value);
      if (ref) return { ref, source };
    }
    throw new Error(
      "未找到 staging 目标数据库配置，请设置 SUPABASE_STAGING_PROJECT_REF / SUPABASE_STAGING_URL，或传入 --project=<ref>。",
    );
  }

  if (target === "production" || target === "prod") {
    const candidates = [
      ["process.env.SUPABASE_PRODUCTION_PROJECT_REF", process.env.SUPABASE_PRODUCTION_PROJECT_REF],
      ["process.env.SUPABASE_PRODUCTION_URL", process.env.SUPABASE_PRODUCTION_URL],
      ...["SUPABASE_PRODUCTION_PROJECT_REF", "SUPABASE_PRODUCTION_URL", "VITE_SUPABASE_URL"].flatMap(
        (key) =>
          [".env.supabase.targets.local", ".env.production.local", ".env.veilboard.local", ".env.local"].map(
            (file) => [`${file}:${key}`, parseEnvFile(file)[key]],
          ),
      ),
    ];
    for (const [source, value] of candidates) {
      const ref = extractProjectRef(value);
      if (ref) return { ref, source };
    }
    throw new Error(
      "未找到 production 目标数据库配置，请设置 SUPABASE_PRODUCTION_PROJECT_REF / SUPABASE_PRODUCTION_URL，或传入 --project=<ref>。",
    );
  }

  if (target) {
    throw new Error(`不支持的 --target=${target}，可选值: staging | production`);
  }

  const env = loadEnv("development", process.cwd(), "VITE_");
  const ref = extractProjectRef(env.VITE_SUPABASE_URL);
  if (!ref) throw new Error("请先配置目标 Supabase URL。");
  return { ref, source: ".env.local:VITE_SUPABASE_URL" };
}

const target = readArgValue("--target=").toLowerCase();
const explicitProject = readArgValue("--project=");
const dry = process.argv.includes("--dry-run");
const { ref: project, source: projectSource } = resolveTargetProject(
  target,
  explicitProject,
);

function parseQueryRows(stdout) {
  const objStart = stdout.indexOf("{");
  const arrStart = stdout.indexOf("[");
  if (objStart >= 0 && (arrStart < 0 || objStart < arrStart)) {
    const parsed = JSON.parse(stdout.slice(objStart));
    return Array.isArray(parsed?.rows) ? parsed.rows : [];
  }
  if (arrStart >= 0) {
    const parsed = JSON.parse(stdout.slice(arrStart));
    return Array.isArray(parsed) ? parsed : [];
  }
  return [];
}

function query(args, readonly = true) {
  const result = spawnSync(
    "node_modules/.bin/supabase",
    [
      "db",
      "query",
      `--remote=${project}`,
      ...(readonly ? ["--read-only"] : ["--yes"]),
      "--output",
      "json",
      ...args,
    ],
    { encoding: "utf8", timeout: 60_000, maxBuffer: 1024 * 1024 * 8 },
  );
  if (result.status !== 0)
    throw new Error(result.stderr || "Supabase 查询失败。");
  return parseQueryRows(result.stdout);
}

const migrationsDir = new URL("../supabase/migrations/", import.meta.url);
const migrations = (await readdir(migrationsDir))
  .filter((file) => /^\d{14}_.+\.sql$/.test(file))
  .sort()
  .map((file) => {
    const match = file.match(/^(\d{14})_(.+)\.sql$/);
    return {
      version: match[1],
      name: match[2],
      file,
      note: `VeilBoard incremental migration ${match[2]}`,
    };
  })
  .filter((migration) => migration.version >= VEILBOARD_MIN_VERSION);

if (!migrations.length) {
  throw new Error("未在 supabase/migrations/ 中找到 VeilBoard 增量迁移。");
}

const targetLabel = target || "default";
console.log(`Target [${targetLabel}]: ${project} (${projectSource})`);
const versionList = migrations.map((m) => `'${m.version}'`).join(",");
const appliedRows = query([
  `select version from supabase_migrations.schema_migrations where version in (${versionList})`,
]);
const appliedSet = new Set(appliedRows.map((r) => String(r.version)));
const pending = migrations.filter((m) => !appliedSet.has(m.version));

if (!pending.length) {
  console.log(`All ${migrations.length} VeilBoard migrations are already applied.`);
  process.exit(0);
}

const required = query([
  "select table_name from information_schema.tables where table_schema='public' and table_name in ('notes','note_links','campaign_settings','profiles','campaign_members')",
]);
if (required.length !== 5)
  throw new Error("目标数据库缺少旧版基础表，停止增量迁移。");

for (const m of pending) console.log(`Pending: ${m.file}`);
if (dry) process.exit(0);

const directory = await mkdtemp(join(tmpdir(), "veilboard-migration-"));
try {
  for (const m of pending) {
    const sql = await readFile(
      new URL(`../supabase/migrations/${m.file}`, import.meta.url),
      "utf8",
    );
    const file = join(directory, `${m.version}.sql`);
    await writeFile(
      file,
      `begin;
select pg_advisory_xact_lock(hashtextextended('veilboard-migrations',0));
do $guard$ begin
  if exists(select 1 from supabase_migrations.schema_migrations where version='${m.version}') then raise exception 'MIGRATION_ALREADY_APPLIED'; end if;
end $guard$;
${sql}
insert into supabase_migrations.schema_migrations(version,statements,name)
values('${m.version}',array['${m.note}'],'${m.name}');
commit;`,
      { mode: 0o600 },
    );
    query(["--file", file], false);
    console.log(`Applied: ${m.file}`);
  }
  query(["notify pgrst, 'reload schema'"], false);
  console.log("Reloaded PostgREST schema cache.");
} finally {
  await rm(directory, { recursive: true, force: true });
}
