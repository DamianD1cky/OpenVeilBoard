import { isSupabaseConfigured, rpc } from "../../../lib/supabase/client";
import {
  ACCESS_GATE_SUPABASE_KEY,
  ACCESS_GATE_SUPABASE_URL,
  ACCESS_PASSCODE,
  IS_REMOTE_ACCESS_GATE_ENABLED,
  clearStoredRemoteGrant,
  isPasscodeValid,
  storePasscodeGrant,
  storeRemoteGrant,
} from "../../../lib/appEnv";

export interface StagingAccessCodeRecord {
  id: string;
  code: string;
  note: string;
  max_uses: number | null;
  used_count: number;
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
}

export type RedeemStagingCodeReason =
  | "invalid"
  | "revoked"
  | "expired"
  | "exhausted"
  | "network";

export interface RedeemStagingCodeResult {
  valid: boolean;
  reason?: RedeemStagingCodeReason;
  grantId?: string;
  expiresAt?: string | null;
}

export function getRedeemErrorMessage(
  reason: RedeemStagingCodeReason | undefined,
): string {
  switch (reason) {
    case "revoked":
      return "该访问码已作废，请联系管理员重新获取。";
    case "expired":
      return "该访问码已过期，请联系管理员重新获取。";
    case "exhausted":
      return "该访问码已达到使用次数上限，请联系管理员重新获取。";
    case "network":
      return "暂时无法连接校验服务，请检查网络后重试。";
    default:
      return "访问码不正确，请检查后重试。";
  }
}

export async function canManageStagingAccessCodes(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  try {
    const allowed = await rpc<boolean>("can_manage_staging_access_codes");
    return Boolean(allowed);
  } catch {
    return false;
  }
}

export async function listStagingAccessCodes(
  limit = 30,
): Promise<StagingAccessCodeRecord[]> {
  const rows = await rpc<StagingAccessCodeRecord[]>(
    "list_staging_access_codes",
    { p_limit: limit },
  );
  return Array.isArray(rows) ? rows : [];
}

export async function createStagingAccessCode(input: {
  note?: string;
  maxUses: number | null;
  expiresHours: number | null;
}): Promise<StagingAccessCodeRecord> {
  return rpc<StagingAccessCodeRecord>("create_staging_access_code", {
    p_note: input.note?.trim() ?? "",
    p_max_uses: input.maxUses,
    p_expires_hours: input.expiresHours,
  });
}

export async function revokeStagingAccessCode(
  id: string,
): Promise<StagingAccessCodeRecord> {
  return rpc<StagingAccessCodeRecord>("revoke_staging_access_code", {
    p_id: id,
  });
}

async function callGateRpc<T>(
  fnName: string,
  payload: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(
    `${ACCESS_GATE_SUPABASE_URL}/rest/v1/rpc/${fnName}`,
    {
      method: "POST",
      headers: {
        apikey: ACCESS_GATE_SUPABASE_KEY,
        Authorization: `Bearer ${ACCESS_GATE_SUPABASE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) {
    throw new Error(`GATE_RPC_${response.status}`);
  }
  return (await response.json()) as T;
}

export async function redeemStagingAccessCode(
  candidate: string,
): Promise<RedeemStagingCodeResult> {
  if (ACCESS_PASSCODE && isPasscodeValid(candidate, ACCESS_PASSCODE)) {
    storePasscodeGrant();
    return { valid: true };
  }
  if (!IS_REMOTE_ACCESS_GATE_ENABLED) {
    return { valid: false, reason: "invalid" };
  }
  try {
    const data = await callGateRpc<{
      valid?: boolean;
      reason?: RedeemStagingCodeReason;
      grant_id?: string;
      expires_at?: string | null;
    }>("redeem_staging_access_code", { p_code: candidate });
    if (data?.valid && data.grant_id) {
      storeRemoteGrant(data.grant_id, data.expires_at ?? null);
      return {
        valid: true,
        grantId: data.grant_id,
        expiresAt: data.expires_at ?? null,
      };
    }
    return { valid: false, reason: data?.reason ?? "invalid" };
  } catch {
    return { valid: false, reason: "network" };
  }
}

export async function verifyStoredRemoteAccessGrant(
  grantId: string,
): Promise<boolean> {
  if (!IS_REMOTE_ACCESS_GATE_ENABLED) return false;
  try {
    const data = await callGateRpc<{ valid?: boolean }>(
      "check_staging_access_grant",
      { p_grant_id: grantId },
    );
    if (data?.valid) return true;
    clearStoredRemoteGrant();
    return false;
  } catch {
    return false;
  }
}
