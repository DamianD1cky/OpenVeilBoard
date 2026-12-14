import { createClient } from "@supabase/supabase-js";
import { recordLastRpcError } from "../diagnosticsRegistry.ts";
const env = (import.meta as { env?: Record<string, string | undefined> }).env;
const url = env?.VITE_SUPABASE_URL?.trim();
const key = env?.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
export const isSupabaseConfigured = Boolean(url && key);
const storageKey = url ? `sb-${new URL(url).hostname.split(".")[0]}-auth-token` : "";
export const supabase = url && key
  ? createClient(url, key, { auth: { storageKey } })
  : null;

export function clearLocalAuthStorage() {
  if (!storageKey) return;
  for (const suffix of ["", "-code-verifier", "-user"]) {
    window.localStorage.removeItem(storageKey + suffix);
  }
}
export function requireSupabase() {
  if (!supabase) throw new Error("Supabase 尚未配置");
  return supabase;
}
export async function rpc<T>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await requireSupabase().rpc(name, args);
  if (error) {
    const code = error.code ?? "RPC_ERROR";
    recordLastRpcError({
      rpcName: name,
      code,
      message: error.message,
      at: new Date().toISOString(),
    });
    if (error.code === "PGRST202") {
      console.warn(`[veilboard] RPC migration missing: ${name}`, error.message);
    }
    const err = new Error(
      error.code === "PGRST202"
        ? "服务器尚未部署此功能所需的数据库更新，请更新后重试。"
        : error.message,
    ) as Error & { code?: string; rpcName?: string };
    err.code = error.code;
    err.rpcName = name;
    throw err;
  }
  return data as T;
}
