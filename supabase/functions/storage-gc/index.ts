import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

interface DueGcEntry {
  id: number;
  bucket_id: string;
  object_path: string;
  campaign_id: string | null;
  reason: string;
  enqueued_at: string;
  retry_count: number;
  referenced: boolean;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function isAuthorized(req: Request, serviceRoleKey: string, adminToken: string): boolean {
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (bearer && serviceRoleKey && bearer === serviceRoleKey) {
    return true;
  }
  const customToken = (req.headers.get("x-storage-gc-token") ?? "").trim();
  if (adminToken && customToken && customToken === adminToken) {
    return true;
  }
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const adminToken = Deno.env.get("STORAGE_GC_ADMIN_TOKEN") ?? "";

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "SERVER_MISCONFIGURED" }, 500);
  }

  if (!isAuthorized(req, serviceRoleKey, adminToken)) {
    return jsonResponse({ error: "UNAUTHORIZED" }, 401);
  }

  let payload: { dryRun?: boolean; graceHours?: number; batchSize?: number } = {};
  try {
    const raw = await req.text();
    if (raw.trim()) {
      payload = JSON.parse(raw);
    }
  } catch {
    return jsonResponse({ error: "INVALID_JSON" }, 400);
  }

  const dryRun = payload.dryRun !== false;
  const graceHours = Math.max(24, Math.floor(Number(payload.graceHours ?? 24) || 24));
  const batchSize = Math.max(1, Math.min(100, Math.floor(Number(payload.batchSize ?? 50) || 50)));

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: dueEntries, error: listError } = await adminClient.rpc("list_due_storage_gc", {
    p_grace_hours: graceHours,
    p_batch_size: batchSize,
  });

  if (listError) {
    return jsonResponse({ error: "LIST_GC_FAILED", detail: listError.message }, 500);
  }

  const entries = (Array.isArray(dueEntries) ? dueEntries : []) as DueGcEntry[];
  const doneIds: number[] = [];
  const failures: Array<{ id: number; error: string }> = [];
  const candidatesByBucket = new Map<string, DueGcEntry[]>();
  let skippedReferenced = 0;

  for (const entry of entries) {
    if (entry.referenced) {
      skippedReferenced += 1;
      if (!dryRun) {
        doneIds.push(entry.id);
      }
      continue;
    }
    const group = candidatesByBucket.get(entry.bucket_id) ?? [];
    group.push(entry);
    candidatesByBucket.set(entry.bucket_id, group);
  }

  let deleted = 0;
  const plannedDeletes: Array<{ bucket: string; path: string; reason: string }> = [];

  for (const [bucket, group] of candidatesByBucket.entries()) {
    if (dryRun) {
      for (const entry of group) {
        plannedDeletes.push({
          bucket,
          path: entry.object_path,
          reason: entry.reason,
        });
      }
      continue;
    }

    const paths = group.map((entry) => entry.object_path);
    const { error: removeError } = await adminClient.storage.from(bucket).remove(paths);
    if (removeError) {
      for (const entry of group) {
        failures.push({ id: entry.id, error: removeError.message });
      }
      continue;
    }

    deleted += group.length;
    for (const entry of group) {
      doneIds.push(entry.id);
    }
  }

  if (!dryRun && (doneIds.length > 0 || failures.length > 0)) {
    const { error: completeError } = await adminClient.rpc("complete_storage_gc", {
      p_done_ids: doneIds,
      p_failures: failures,
    });
    if (completeError) {
      return jsonResponse(
        {
          error: "COMPLETE_GC_FAILED",
          detail: completeError.message,
          deleted,
          skippedReferenced,
          failed: failures.length,
        },
        500,
      );
    }
  }

  return jsonResponse({
    dryRun,
    graceHours,
    batchSize,
    scanned: entries.length,
    deleted,
    skippedReferenced,
    failed: failures.length,
    ...(dryRun ? { plannedDeletes } : {}),
  });
});
