-- Pre-Launch A1: Indexed Storage RLS, set-based get_veilboard, and single-row get_veilboard_note.

create index if not exists notes_campaign_image_path_idx
  on public.notes (campaign_id, image_path)
  where image_path is not null;

create index if not exists notes_media_gin_idx
  on public.notes using gin (media jsonb_path_ops)
  where media is not null and media <> '[]'::jsonb;

create index if not exists notes_campaign_layer_idx
  on public.notes (campaign_id, layer);

create index if not exists notes_campaign_active_idx
  on public.notes (campaign_id, updated_at desc)
  where archived_at is null;

create or replace function private.veilboard_image_allowed(path text, uploader text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_campaign_id uuid := private.storage_campaign_id(path);
  v_media_probe jsonb := jsonb_build_array(jsonb_build_object('path', path));
  v_secret_matched boolean := false;
  v_secret_blocked boolean := false;
begin
  if path is null or path = '' then
    return false;
  end if;

  select
    coalesce(bool_or(true), false),
    coalesce(bool_or(not private.veilboard_can_read(n)), false)
  into v_secret_matched, v_secret_blocked
  from private.veilboard_secrets s
  join public.notes n on n.id = s.note_id
  where (v_campaign_id is null or n.campaign_id = v_campaign_id)
    and (
      s.content->>'image_path' = path
      or coalesce(s.content->'media', '[]'::jsonb) @> v_media_probe
    );

  if v_secret_blocked then
    return false;
  end if;

  if path !~ '^[0-9a-f-]{36}/note-' then
    return true;
  end if;

  if uploader is not null and uploader = auth.uid()::text then
    return true;
  end if;

  if v_secret_matched then
    return true;
  end if;

  if v_campaign_id is null then
    return false;
  end if;

  if exists (
    select 1
    from public.notes n
    where n.campaign_id = v_campaign_id
      and n.image_path = path
  ) then
    return true;
  end if;

  if exists (
    select 1
    from public.notes n
    where n.campaign_id = v_campaign_id
      and n.media @> v_media_probe
  ) then
    return true;
  end if;

  return false;
end;
$$;

revoke all on function private.veilboard_image_allowed(text, text) from public, anon, authenticated;
grant execute on function private.veilboard_image_allowed(text, text) to anon, authenticated;

create or replace function public.get_veilboard(p_campaign_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_is_gm boolean;
  v_clock jsonb;
  v_music jsonb;
  v_surface_mode text;
begin
  v_actor := private.require_actor();
  if not private.is_member(p_campaign_id) then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  v_is_gm := private.has_role(p_campaign_id, 'gm');

  select
    cs.clock_config,
    cs.music_config,
    coalesce(cs.surface_mode, 'physical')
  into v_clock, v_music, v_surface_mode
  from public.campaign_settings cs
  where cs.campaign_id = p_campaign_id;

  return jsonb_build_object(
    'notes', (
      select coalesce(
        jsonb_agg(
          to_jsonb(n)
          || case
            when s.note_id is not null and (
              v_is_gm
              or not exists (
                select 1
                from jsonb_array_elements(n.capabilities) c
                where c->>'type' = 'secret'
                  and (c->>'enabled')::boolean
                  and coalesce(c->'data'->>'scope', 'all') <> 'all'
                  and not (
                    c->'data'->>'scope' = 'selected'
                    and c->'data'->'users' @> jsonb_build_array(v_actor::text)
                  )
              )
            ) then s.content
            else '{}'::jsonb
          end
          || jsonb_build_object('author_name', coalesce(p.display_name, ''))
          order by n.layer
        ),
        '[]'::jsonb
      )
      from public.notes n
      left join public.profiles p on p.id = n.author_id
      left join private.veilboard_secrets s on s.note_id = n.id
      where n.campaign_id = p_campaign_id
    ),
    'edges', (
      select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb)
      from public.note_links e
      where e.campaign_id = p_campaign_id
    ),
    'clock', v_clock,
    'music', v_music,
    'surfaceMode', coalesce(v_surface_mode, 'physical'),
    'members', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'user_id', m.user_id,
            'character_name', m.character_name,
            'role', m.role
          )
        ),
        '[]'::jsonb
      )
      from public.campaign_members m
      where m.campaign_id = p_campaign_id
        and m.active
    )
  );
end;
$$;

revoke all on function public.get_veilboard(uuid) from public, anon, authenticated;
grant execute on function public.get_veilboard(uuid) to authenticated;

create or replace function public.get_veilboard_note(
  p_campaign_id uuid,
  p_note_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_is_gm boolean;
  v_result jsonb;
begin
  v_actor := private.require_actor();
  if not private.is_member(p_campaign_id) then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  v_is_gm := private.has_role(p_campaign_id, 'gm');

  select
    to_jsonb(n)
    || case
      when s.note_id is not null and (
        v_is_gm
        or not exists (
          select 1
          from jsonb_array_elements(n.capabilities) c
          where c->>'type' = 'secret'
            and (c->>'enabled')::boolean
            and coalesce(c->'data'->>'scope', 'all') <> 'all'
            and not (
              c->'data'->>'scope' = 'selected'
              and c->'data'->'users' @> jsonb_build_array(v_actor::text)
            )
        )
      ) then s.content
      else '{}'::jsonb
    end
    || jsonb_build_object('author_name', coalesce(p.display_name, ''))
  into v_result
  from public.notes n
  left join public.profiles p on p.id = n.author_id
  left join private.veilboard_secrets s on s.note_id = n.id
  where n.campaign_id = p_campaign_id
    and n.id = p_note_id;

  return v_result;
end;
$$;

revoke all on function public.get_veilboard_note(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_veilboard_note(uuid, uuid) to authenticated;
