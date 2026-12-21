-- Room-level GM-authoritative tabletop note scale (0.55 ~ 1.20, default 1.00)

alter table public.campaign_settings
  add column if not exists note_scale numeric(4,2) not null default 1.00
  check (note_scale >= 0.55 and note_scale <= 1.20);

create or replace function public.set_campaign_note_scale(
  p_campaign_id uuid,
  p_note_scale numeric
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  normalized_scale numeric(4,2);
begin
  if p_note_scale is null or not (p_note_scale >= 0.55 and p_note_scale <= 1.20) then
    raise exception 'INVALID_NOTE_SCALE';
  end if;

  normalized_scale := round(p_note_scale, 2);

  perform private.lock_campaign(p_campaign_id, 'gm');

  insert into public.campaign_settings(campaign_id, note_scale, updated_at)
  values (p_campaign_id, normalized_scale, now())
  on conflict (campaign_id) do update
    set note_scale = excluded.note_scale,
        updated_at = now();

  return normalized_scale;
end;
$$;

revoke all on function public.set_campaign_note_scale(uuid, numeric)
  from public, anon, authenticated;
grant execute on function public.set_campaign_note_scale(uuid, numeric)
  to authenticated;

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
  v_note_scale numeric;
begin
  v_actor := private.require_actor();
  if not private.is_member(p_campaign_id) then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  v_is_gm := private.has_role(p_campaign_id, 'gm');

  select
    cs.clock_config,
    cs.music_config,
    coalesce(cs.surface_mode, 'physical'),
    coalesce(cs.note_scale, 1.00)
  into v_clock, v_music, v_surface_mode, v_note_scale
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
    'noteScale', coalesce(v_note_scale, 1.00),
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
