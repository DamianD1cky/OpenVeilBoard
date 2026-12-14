-- Room-level authoritative surface mode lock ('physical' | 'terminal')

alter table public.campaign_settings
  add column if not exists surface_mode text not null default 'physical'
  check (surface_mode in ('physical', 'terminal'));

create or replace function public.create_campaign_with_surface(
  p_name text,
  p_character_name text,
  p_job_title text,
  p_surface_mode text default 'physical'
)
returns table(id uuid, join_code text, surface_mode text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_mode text := btrim(coalesce(p_surface_mode, 'physical'));
  created public.campaigns;
begin
  if normalized_mode not in ('physical', 'terminal') then
    raise exception 'INVALID_SURFACE_MODE';
  end if;

  select * into created
  from public.create_campaign(p_name, p_character_name, p_job_title);

  insert into public.campaign_settings(campaign_id, surface_mode, updated_at)
  values (created.id, normalized_mode, now())
  on conflict (campaign_id) do update
    set surface_mode = excluded.surface_mode,
        updated_at = now();

  return query select created.id, created.join_code, normalized_mode;
end;
$$;

revoke all on function public.create_campaign_with_surface(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_campaign_with_surface(text, text, text, text)
  to authenticated;

create or replace function public.set_campaign_surface_mode(
  p_campaign_id uuid,
  p_surface_mode text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_mode text := btrim(coalesce(p_surface_mode, ''));
begin
  if normalized_mode not in ('physical', 'terminal') then
    raise exception 'INVALID_SURFACE_MODE';
  end if;

  perform private.lock_campaign(p_campaign_id, 'gm');

  insert into public.campaign_settings(campaign_id, surface_mode, updated_at)
  values (p_campaign_id, normalized_mode, now())
  on conflict (campaign_id) do update
    set surface_mode = excluded.surface_mode,
        updated_at = now();

  return normalized_mode;
end;
$$;

revoke all on function public.set_campaign_surface_mode(uuid, text)
  from public, anon, authenticated;
grant execute on function public.set_campaign_surface_mode(uuid, text)
  to authenticated;

create or replace function public.get_veilboard(p_campaign_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_actor();
  if not private.is_member(p_campaign_id) then raise exception 'CAMPAIGN_ROLE_REQUIRED'; end if;
  return jsonb_build_object(
    'notes', (select coalesce(jsonb_agg(private.veilboard_note(n) order by n.layer), '[]') from public.notes n where campaign_id = p_campaign_id),
    'edges', (select coalesce(jsonb_agg(to_jsonb(e)), '[]') from public.note_links e where campaign_id = p_campaign_id),
    'clock', (select clock_config from public.campaign_settings where campaign_id = p_campaign_id),
    'music', (select music_config from public.campaign_settings where campaign_id = p_campaign_id),
    'surfaceMode', coalesce((select surface_mode from public.campaign_settings where campaign_id = p_campaign_id), 'physical'),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'character_name', character_name, 'role', role)), '[]')
      from public.campaign_members
      where campaign_id = p_campaign_id and active
    )
  );
end;
$$;

revoke all on function public.get_veilboard(uuid) from public, anon, authenticated;
grant execute on function public.get_veilboard(uuid) to authenticated;
