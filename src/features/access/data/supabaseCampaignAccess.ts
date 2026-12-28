import { requireSupabase, rpc } from "../../../lib/supabase/client";
import {
  clearSupabaseAppSession,
  getSupabaseAppSession,
  prepareSupabaseSession,
  requireSupabaseSession,
} from "./supabaseSession";
import { usernameToEmail, validateNewPassword, validateDisplayName } from "../domain/account";
import type {
  GmAccess,
  CampaignJoinRequest,
  ActiveCampaignAccess,
} from "../domain/types";
import type { RoomSurfaceMode } from "../../../domain/types";
import {
  extractCampaignSurfaceMode,
  queryWithSurfaceModeFallback,
} from "../domain/surfaceAccess";
import type { EmployeePosition } from "../../campaign/domain/types";
import {
  campaignThemePacks,
  type CampaignThemePackId,
} from "../../campaign/domain/themePacks";
import type {
  PublicCampaign,
  VisitorMessage,
} from "../../campaign/domain/types";
interface RemoteRequest {
  id: string;
  campaign_id: string;
  user_id: string;
  campaign_name: string;
  character_name: string;
  job_title: CampaignJoinRequest["jobTitle"];
  profile_text: string;
  status: CampaignJoinRequest["status"];
  requested_at: string;
  reviewed_at: string | null;
  review_note: string;
}
function toRequest(r: RemoteRequest): CampaignJoinRequest {
  return {
    id: r.id,
    campaignId: r.campaign_id,
    userId: r.user_id,
    campaignName: r.campaign_name,
    characterName: r.character_name,
    jobTitle: r.job_title,
    profileText: r.profile_text,
    status: r.status,
    requestedAt: r.requested_at,
    reviewedAt: r.reviewed_at,
    reviewNote: r.review_note,
  };
}
export async function getActiveCampaigns(): Promise<ActiveCampaignAccess[]> {
  const session = await requireSupabaseSession();
  const supabase = requireSupabase();
  type CampaignMemberRow = {
    campaign_id: string;
    role: ActiveCampaignAccess["role"];
    character_name: string;
    job_title: EmployeePosition;
    joined_at: string;
    campaign: {
      name: string;
      join_code: string;
      status: "active" | "archived";
      campaign_settings?:
        | { surface_mode?: string | null }
        | Array<{ surface_mode?: string | null }>
        | null;
    };
  };
  const { data: rows } = await queryWithSurfaceModeFallback<CampaignMemberRow[]>(
    async () =>
      (await supabase
        .from("campaign_members")
        .select(
          "campaign_id,role,character_name,job_title,joined_at,campaign:campaigns!inner(name,join_code,status,campaign_settings(surface_mode))",
        )
        .eq("user_id", session.user.id)
        .eq("active", true)
        .eq("campaign.status", "active")
        .order("joined_at", { ascending: false })) as unknown as {
        data: CampaignMemberRow[] | null;
        error: unknown;
      },
    async () =>
      (await supabase
        .from("campaign_members")
        .select(
          "campaign_id,role,character_name,job_title,joined_at,campaign:campaigns!inner(name,join_code,status)",
        )
        .eq("user_id", session.user.id)
        .eq("active", true)
        .eq("campaign.status", "active")
        .order("joined_at", { ascending: false })) as unknown as {
        data: CampaignMemberRow[] | null;
        error: unknown;
      },
    (cause) => {
      console.warn(
        "[veilboard] campaign_settings.surface_mode missing; falling back to physical mode",
        cause,
      );
    },
  );
  return (rows ?? []).map((row) => ({
    campaignId: row.campaign_id,
    name: row.campaign.name,
    joinCode: row.campaign.join_code,
    status: row.campaign.status,
    role: row.role,
    characterName: row.character_name,
    jobTitle: row.job_title,
    joinedAt: row.joined_at,
    surfaceMode: extractCampaignSurfaceMode(row.campaign),
  }));
}
interface GmAccessRow {
  user_id: string;
  account_name: string;
  display_name: string;
  status: GmAccess["status"];
  requested_at: string;
  reviewed_at: string | null;
  review_note: string;
}
function toGmAccess(r: GmAccessRow): GmAccess {
  return {
    userId: r.user_id,
    accountName: r.account_name,
    displayName: r.display_name,
    status: r.status,
    requestedAt: r.requested_at,
    reviewedAt: r.reviewed_at,
    reviewNote: r.review_note,
  };
}
/** Read-only GM status; reading it never creates an application. */
export async function getGmAccess(): Promise<GmAccess | null> {
  const r = await rpc<GmAccessRow | null>("get_gm_access");
  // PostgREST returns a row of null fields (not null) when the function
  // returns a null composite, so absence is detected by the empty user id.
  return r?.user_id ? toGmAccess(r) : null;
}
/** Explicitly apply for the GM capability on this account. */
export async function applyForGm(): Promise<GmAccess> {
  return toGmAccess(await rpc<GmAccessRow>("request_gm_access"));
}
export async function registerAccount(input: {
  username: string;
  password: string;
  displayName: string;
}) {
  validateNewPassword(input.password, input.password);
  const displayName = validateDisplayName(input.displayName);
  const { data, error } = await requireSupabase().auth.signUp({
    email: usernameToEmail(input.username),
    password: input.password,
    options: {
      data: {
        displayName,
        gmUsername: input.username.trim().toLowerCase(),
      },
    },
  });
  if (error) throw error;
  if (!data.session) throw new Error("账号需激活，请联系站长检查注册配置。");
  return prepareSupabaseSession(data.session);
}
export async function signInAccount(input: {
  username: string;
  password: string;
}) {
  const { data, error } = await requireSupabase().auth.signInWithPassword({
    email: usernameToEmail(input.username),
    password: input.password,
  });
  if (error) throw error;
  if (!data.session) throw new Error("AUTH_REQUIRED");
  return prepareSupabaseSession(data.session);
}
export async function createCampaign(input: {
  name: string;
  characterName: string;
  jobTitle?: string;
  themePack?: CampaignThemePackId;
  surfaceMode?: RoomSurfaceMode;
}): Promise<string> {
  const pack = campaignThemePacks[input.themePack ?? "veil"];
  const jobTitle = input.jobTitle?.trim() || pack.gmJobTitle;
  const surfaceMode: RoomSurfaceMode =
    input.surfaceMode === "terminal" ? "terminal" : "physical";
  const created = await rpc<
    Array<{ id: string; join_code?: string; surface_mode?: string }> | { id: string }
  >("create_campaign_with_surface", {
    p_name: input.name.trim(),
    p_character_name: input.characterName.trim(),
    p_job_title: jobTitle,
    p_surface_mode: surfaceMode,
  });
  const row = Array.isArray(created) ? created[0] : created;
  if (!row?.id) throw new Error("创建房间失败，未返回房间 ID。");
  if ((input.themePack ?? "veil") === "crisis_diner") {
    await rpc("update_board_appearance", {
      p_campaign_id: row.id,
      p_appearance: pack.appearance(),
    });
    await rpc("patch_campaign_settings", {
      p_campaign_id: row.id,
      p_patch: {
        sectionTitles: pack.sectionTitles,
        sectionColors: pack.sectionColors,
        resourceTitles: pack.resourceTitles,
      },
      p_expected: {
        sectionTitles: Object.fromEntries(
          Object.keys(pack.sectionTitles).map((key) => [key, null]),
        ),
        sectionColors: Object.fromEntries(
          Object.keys(pack.sectionColors).map((key) => [key, null]),
        ),
        resourceTitles: Object.fromEntries(
          Object.keys(pack.resourceTitles).map((key) => [key, null]),
        ),
      },
    });
  }
  return row.id;
}
export async function joinCampaign(input: {
  joinCode: string;
  characterName: string;
  jobTitle: string;
  profileText: string;
}) {
  await requireSupabaseSession();
  if (
    (await getActiveCampaigns()).some((campaign) => campaign.role === "player")
  )
    throw new Error("ONE_ACTIVE_CAMPAIGN_PER_PLAYER");
  await rpc("request_campaign_join", {
    p_join_code: input.joinCode.trim().toUpperCase(),
    p_character_name: input.characterName.trim(),
    p_job_title: input.jobTitle,
    p_profile_text: input.profileText.trim(),
  });
}
export async function getOwnJoinRequest(): Promise<CampaignJoinRequest | null> {
  const session = await requireSupabaseSession();
  const { data, error } = await requireSupabase()
    .from("campaign_join_requests")
    .select("*")
    .eq("user_id", session.user.id)
    .in("status", ["pending", "rejected"])
    .order("requested_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data ? toRequest(data as RemoteRequest) : null;
}
export async function getCampaignJoinInbox(campaignId: string) {
  const { data, error, count } = await requireSupabase()
    .from("campaign_join_requests")
    .select("*", { count: "exact" })
    .eq("campaign_id", campaignId)
    .eq("status", "pending")
    .order("requested_at")
    .order("id")
    .limit(30);
  if (error) throw error;
  return {
    requests: (data as RemoteRequest[]).map(toRequest),
    total: count ?? 0,
  };
}
export async function reviewCampaignJoin(
  id: string,
  approved: boolean,
  note: string,
) {
  await rpc("review_campaign_join", {
    p_request_id: id,
    p_approved: approved,
    p_note: note.trim(),
  });
}
export async function cancelCampaignJoin(id: string) {
  await rpc("cancel_campaign_join", { p_request_id: id });
}
export async function archiveCampaign(campaignId: string): Promise<void> {
  await rpc("archive_campaign", { p_campaign_id: campaignId });
}
export async function listPublicCampaigns(): Promise<PublicCampaign[]> {
  const rows = await rpc<
    Array<{
      id: string;
      name: string;
      burger_index: number;
      published_at: string;
      message_count: number;
    }>
  >("list_public_campaigns");
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    burgerIndex: row.burger_index,
    publishedAt: row.published_at,
    messageCount: Number(row.message_count),
  }));
}
export async function getVisitorMessages(
  campaignId: string,
): Promise<VisitorMessage[]> {
  const rows = await rpc<
    Array<{
      id: string;
      display_name: string;
      body: string;
      created_at: string;
      is_own: boolean;
    }>
  >("get_visitor_messages", { p_campaign_id: campaignId });
  return rows.map((row) => ({
    id: row.id,
    displayName: row.display_name,
    body: row.body,
    createdAt: row.created_at,
    isOwn: row.is_own,
  }));
}
export async function submitVisitorMessage(input: {
  campaignId: string;
  displayName: string;
  body: string;
}) {
  await requireSupabaseSession();
  await rpc("submit_visitor_message", {
    p_campaign_id: input.campaignId,
    p_display_name: input.displayName.trim(),
    p_body: input.body.trim(),
  });
}
export async function deleteVisitorMessage(
  campaignId: string,
  messageId: string,
) {
  await rpc("delete_visitor_message", {
    p_campaign_id: campaignId,
    p_message_id: messageId,
  });
}
export async function signOut() {
  const previousUserId = getSupabaseAppSession()?.user.authUserId ?? null;
  clearSupabaseAppSession();
  if (previousUserId) {
    void getSharedMediaCache().clearUserPartition(previousUserId);
  }
  const { error } = await requireSupabase().auth.signOut({ scope: "local" });
  // The SDK clears the local session even when remote revocation fails.
  if (error) throw error;
}
import { getSharedMediaCache } from "../../../data/clientMediaCache";

