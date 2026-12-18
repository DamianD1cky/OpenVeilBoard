import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnv } from "vite";

const PROJECT_REF_RE = /^[a-z]{20}$/;
const FREE_TIER_DB_BYTES = 500 * 1024 * 1024;
const FREE_TIER_STORAGE_BYTES = 1024 * 1024 * 1024;
const MONITORED_BUCKETS = [
  "campaign-media",
  "campaign-audio",
  "campaign-portraits",
  "campaign-maps",
];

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
          [
            ".env.supabase.targets.local",
            ".env.staging.local",
            ".env.supabase.local",
            ".env.migration.local",
          ].map((file) => [`${file}:${key}`, parseEnvFile(file)[key]]),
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
          [
            ".env.supabase.targets.local",
            ".env.production.local",
            ".env.veilboard.local",
            ".env.local",
          ].map((file) => [`${file}:${key}`, parseEnvFile(file)[key]]),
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
  if (!ref) throw new Error("请先配置目标 Supabase URL 或传入 --project=<ref>。");
  return { ref, source: ".env.local:VITE_SUPABASE_URL" };
}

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

function runReadOnlyQuery(projectRef, sql) {
  const result = spawnSync(
    "node_modules/.bin/supabase",
    [
      "db",
      "query",
      `--remote=${projectRef}`,
      "--read-only",
      "--output",
      "json",
      sql,
    ],
    { encoding: "utf8", timeout: 60_000, maxBuffer: 1024 * 1024 * 8 },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr?.trim() || "Supabase 只读查询失败。");
  }
  return parseQueryRows(result.stdout);
}

function tryReadOnlyQuery(projectRef, sql) {
  try {
    return { ok: true, rows: runReadOnlyQuery(projectRef, sql) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error), rows: [] };
  }
}

function formatMiB(bytes) {
  return `${(Number(bytes || 0) / (1024 * 1024)).toFixed(2)} MiB`;
}

const target = readArgValue("--target=").toLowerCase();
const explicitProject = readArgValue("--project=");
const warnPct = Number(readArgValue("--warn-threshold=") || 75);
const jsonOutput = process.argv.includes("--json");

const { ref: projectRef, source: projectSource } = resolveTargetProject(
  target,
  explicitProject,
);

const dbSizeRows = runReadOnlyQuery(
  projectRef,
  `select pg_database_size(current_database())::bigint as db_bytes;`,
);
const dbBytes = Number(dbSizeRows[0]?.db_bytes ?? 0);
const dbPct = (dbBytes / FREE_TIER_DB_BYTES) * 100;

const tableRows = runReadOnlyQuery(
  projectRef,
  `select schemaname,
          relname,
          pg_total_relation_size(relid)::bigint as total_bytes,
          n_live_tup::bigint as live_rows,
          n_dead_tup::bigint as dead_rows
   from pg_stat_user_tables
   where schemaname in ('public', 'private')
   order by pg_total_relation_size(relid) desc
   limit 12;`,
);

const bucketListSql = MONITORED_BUCKETS.map((b) => `'${b}'`).join(", ");
const storageRows = runReadOnlyQuery(
  projectRef,
  `select bucket_id,
          count(*)::bigint as object_count,
          coalesce(sum(nullif(metadata->>'size', '')::bigint), 0)::bigint as total_bytes
   from storage.objects
   where bucket_id in (${bucketListSql})
   group by bucket_id
   order by total_bytes desc;`,
);
const storageTotalBytes = storageRows.reduce(
  (sum, row) => sum + Number(row.total_bytes ?? 0),
  0,
);
const storagePct = (storageTotalBytes / FREE_TIER_STORAGE_BYTES) * 100;

const gcQueueResult = tryReadOnlyQuery(
  projectRef,
  `select bucket_id,
          count(*)::bigint as queued_count,
          count(*) filter (where queued_at <= now() - interval '24 hours')::bigint as due_count
   from private.storage_gc_queue
   group by bucket_id
   order by bucket_id;`,
);

const orphanResult = tryReadOnlyQuery(
  projectRef,
  `select o.bucket_id,
          count(*)::bigint as orphan_count,
          coalesce(sum(nullif(o.metadata->>'size', '')::bigint), 0)::bigint as orphan_bytes
   from storage.objects o
   where o.bucket_id in (${bucketListSql})
     and not private.is_storage_object_referenced(o.bucket_id, o.name)
   group by o.bucket_id
   order by orphan_bytes desc;`,
);

const slowQueriesResult = tryReadOnlyQuery(
  projectRef,
  `select left(regexp_replace(query, '\\s+', ' ', 'g'), 140) as query_preview,
          calls::bigint,
          round(mean_exec_time::numeric, 2) as mean_ms,
          round(total_exec_time::numeric, 2) as total_ms
   from pg_stat_statements
   order by mean_exec_time desc
   limit 10;`,
);

const warnings = [];
if (dbPct >= warnPct) {
  warnings.push(
    `DB watermark ${dbPct.toFixed(1)}% (${formatMiB(dbBytes)} / 500 MiB) >= ${warnPct}% threshold.`,
  );
}
if (storagePct >= warnPct) {
  warnings.push(
    `Storage watermark ${storagePct.toFixed(1)}% (${formatMiB(storageTotalBytes)} / 1024 MiB) >= ${warnPct}% threshold.`,
  );
}

const report = {
  checkedAt: new Date().toISOString(),
  projectRef,
  projectSource,
  warnThresholdPct: warnPct,
  database: {
    bytes: dbBytes,
    quotaBytes: FREE_TIER_DB_BYTES,
    watermarkPct: Number(dbPct.toFixed(2)),
    topTables: tableRows,
  },
  storage: {
    totalBytes: storageTotalBytes,
    quotaBytes: FREE_TIER_STORAGE_BYTES,
    watermarkPct: Number(storagePct.toFixed(2)),
    buckets: storageRows,
    gcQueue: gcQueueResult.ok ? gcQueueResult.rows : { unavailable: gcQueueResult.error },
    orphans: orphanResult.ok ? orphanResult.rows : { unavailable: orphanResult.error },
  },
  slowQueries: slowQueriesResult.ok
    ? slowQueriesResult.rows
    : { unavailable: slowQueriesResult.error },
  warnings,
};

if (jsonOutput) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`=== Supabase Storage & DB Audit (${projectRef} via ${projectSource}) ===`);
  console.log(
    `DB Size:      ${formatMiB(dbBytes)} / 500.00 MiB (${dbPct.toFixed(2)}%)`,
  );
  console.log(
    `Storage Size: ${formatMiB(storageTotalBytes)} / 1024.00 MiB (${storagePct.toFixed(2)}%)`,
  );
  console.log("\nTop Tables:");
  for (const row of tableRows) {
    console.log(
      `  ${row.schemaname}.${row.relname}: ${formatMiB(row.total_bytes)} (live=${row.live_rows}, dead=${row.dead_rows})`,
    );
  }
  console.log("\nStorage Buckets:");
  for (const row of storageRows) {
    console.log(
      `  ${row.bucket_id}: ${row.object_count} objects, ${formatMiB(row.total_bytes)}`,
    );
  }
  if (orphanResult.ok) {
    console.log("\nOrphaned Objects (Dry-Run):");
    if (!orphanResult.rows.length) {
      console.log("  none");
    } else {
      for (const row of orphanResult.rows) {
        console.log(
          `  ${row.bucket_id}: ${row.orphan_count} orphans, ${formatMiB(row.orphan_bytes)}`,
        );
      }
    }
  }
  if (gcQueueResult.ok) {
    console.log("\nStorage GC Queue:");
    if (!gcQueueResult.rows.length) {
      console.log("  empty");
    } else {
      for (const row of gcQueueResult.rows) {
        console.log(
          `  ${row.bucket_id}: queued=${row.queued_count}, due(>=24h)=${row.due_count}`,
        );
      }
    }
  }
  if (warnings.length) {
    console.error("\n[WATERMARK ALERT]");
    for (const warning of warnings) console.error(`  ! ${warning}`);
  }
}

if (warnings.length > 0) {
  process.exitCode = 2;
}
