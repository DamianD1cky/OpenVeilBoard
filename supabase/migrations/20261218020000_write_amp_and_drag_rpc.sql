-- Pre-Launch A2: Disable high-frequency event_log triggers, merge save_veilboard_note
-- creation double-write into a single INSERT, and add row-locked move_veilboard_note RPC.

drop trigger if exists notes_activity on public.notes;
drop trigger if exists quests_activity on public.quests;
drop trigger if exists resources_activity on public.resources;
drop trigger if exists checklist_activity on public.checklist_items;
drop trigger if exists campaign_settings_activity on public.campaign_settings;
drop trigger if exists event_clock_activity on public.event_clocks;

create or replace function public.save_veilboard_note(
  p_campaign_id uuid,
  p_id uuid,
  p_patch jsonb,
  p_expected jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := private.require_actor();
  old public.notes;
  current_value jsonb;
  next_value jsonb;
  seal jsonb;
  locked boolean;
  k text;
  effective_media jsonb;
  effective_image text;
  final_title text;
  final_body text;
  final_image text;
  final_media jsonb;
  final_burn jsonb;
  final_capabilities jsonb;
begin
  perform private.lock_campaign(p_campaign_id);
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'INVALID_NOTE';
  end if;
  if exists (
    select 1
    from jsonb_object_keys(p_patch) key
    where key not in (
      'title', 'body', 'color', 'surface_x', 'surface_y', 'rotation',
      'card_style', 'pin_color', 'image_path', 'media', 'burn_config',
      'archived_at', 'capabilities'
    )
  ) then
    raise exception 'INVALID_NOTE_PATCH';
  end if;

  select * into old from public.notes where id = p_id for update;
  if found then
    if old.campaign_id <> p_campaign_id
      or not private.veilboard_can_read(old)
      or not (old.author_id = actor or private.has_role(p_campaign_id, 'gm'))
    then
      raise exception 'NOTE_NOT_EDITABLE';
    end if;
    current_value := private.veilboard_note(old);
    current_value := current_value || jsonb_build_object(
      'surface_x', coalesce(old.surface_x, greatest(-0.5, least(0.5, (old.x - 44)::double precision / 2056 - 0.5))),
      'surface_y', coalesce(old.surface_y, greatest(-0.5, least(0.5, (old.y - 44)::double precision / 1118 - 0.5)))
    );
    if p_expected is null then
      raise exception 'NOTE_CONFLICT';
    end if;
    for k in select jsonb_object_keys(p_expected) loop
      if k = 'archived_at' then
        if (current_value->>k)::timestamptz is distinct from (p_expected->>k)::timestamptz then
          raise exception 'NOTE_CONFLICT';
        end if;
      elsif k in ('surface_x', 'surface_y', 'rotation') then
        if jsonb_typeof(current_value->k) = 'number' and jsonb_typeof(p_expected->k) = 'number' then
          if abs((current_value->>k)::double precision - (p_expected->>k)::double precision) > 1e-9 then
            raise exception 'NOTE_CONFLICT';
          end if;
        elsif current_value->k is distinct from p_expected->k then
          raise exception 'NOTE_CONFLICT';
        end if;
      elsif current_value->k is distinct from p_expected->k then
        raise exception 'NOTE_CONFLICT';
      end if;
    end loop;
  else
    if p_expected is not null then
      raise exception 'NOTE_CONFLICT';
    end if;
    current_value := jsonb_build_object(
      'title', '新便签',
      'body', '',
      'color', 'yellow',
      'capabilities', '[]'::jsonb,
      'surface_x', 0,
      'surface_y', 0,
      'rotation', 0,
      'card_style', 'note',
      'pin_color', 'red',
      'image_path', null,
      'media', '[]'::jsonb,
      'burn_config', null,
      'archived_at', null
    );
  end if;

  next_value := current_value || p_patch;
  if jsonb_typeof(next_value->'capabilities') <> 'array'
    or jsonb_array_length(next_value->'capabilities') > 20
  then
    raise exception 'INVALID_CAPABILITIES';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(next_value->'capabilities') c
    where c->>'type' not in ('checklist', 'event_clock', 'dice_action', 'comments', 'secret', 'resources', 'tags')
      or jsonb_typeof(c->'data') <> 'object'
      or jsonb_typeof(c->'enabled') <> 'boolean'
  ) then
    raise exception 'INVALID_CAPABILITIES';
  end if;
  if octet_length((next_value->'capabilities')::text) > 65536
    or exists (
      select 1
      from jsonb_array_elements(next_value->'capabilities') c
      where not private.veilboard_valid_capability(c)
    )
    or (select count(*) from jsonb_array_elements(next_value->'capabilities')) <>
       (select count(distinct c->>'id') from jsonb_array_elements(next_value->'capabilities') c)
  then
    raise exception 'INVALID_CAPABILITIES';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(next_value->'capabilities') c
    where c->>'type' = 'comments'
      and c->'data'->'entries' is distinct from coalesce(
        (
          select prior->'data'->'entries'
          from jsonb_array_elements(current_value->'capabilities') prior
          where prior->>'id' = c->>'id' and prior->>'type' = 'comments'
        ),
        '[]'::jsonb
      )
  ) then
    raise exception 'COMMENT_NOT_EDITABLE';
  end if;

  select c into seal
  from jsonb_array_elements(next_value->'capabilities') c
  where c->>'type' = 'secret' and (c->>'enabled')::boolean
  limit 1;

  if (
    select coalesce(jsonb_agg(c), '[]'::jsonb)
    from jsonb_array_elements(next_value->'capabilities') c
    where c->>'type' = 'secret'
  ) is distinct from (
    select coalesce(jsonb_agg(c), '[]'::jsonb)
    from jsonb_array_elements(current_value->'capabilities') c
    where c->>'type' = 'secret'
  ) and not private.has_role(p_campaign_id, 'gm') then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;

  if seal is not null and (
    coalesce(seal->'data'->>'scope', '') not in ('all', 'gm', 'selected')
    or (seal->'data'->>'scope' = 'selected' and coalesce(jsonb_typeof(seal->'data'->'users'), '') <> 'array')
  ) then
    raise exception 'INVALID_SECRET';
  end if;
  locked := seal is not null and seal->'data'->>'scope' <> 'all';

  effective_media := coalesce(next_value->'media', '[]'::jsonb);
  if not private.veilboard_valid_media(effective_media, p_campaign_id) then
    raise exception 'INVALID_NOTE';
  end if;
  if not private.veilboard_valid_burn(next_value->'burn_config') then
    raise exception 'INVALID_NOTE';
  end if;

  effective_image := coalesce(next_value->>'image_path', effective_media->0->>'path');
  if char_length(next_value->>'title') not between 1 and 80
    or char_length(next_value->>'body') > 1000
    or (effective_image is not null and not starts_with(effective_image, p_campaign_id::text || '/'))
  then
    raise exception 'INVALID_NOTE';
  end if;

  final_title := case when locked then '机密便签' else next_value->>'title' end;
  final_body := case when locked then '' else next_value->>'body' end;
  final_image := case when locked then null else effective_image end;
  final_media := case when locked then '[]'::jsonb else effective_media end;
  final_burn := case when jsonb_typeof(next_value->'burn_config') = 'null' then null else next_value->'burn_config' end;
  final_capabilities := case when locked then jsonb_build_array(seal) else next_value->'capabilities' end;

  if old.id is null then
    insert into public.notes (
      id, campaign_id, author_id, title, body, image_path, media, burn_config,
      capabilities, color, card_style, pin_color, rotation, surface_x, surface_y,
      archived_at, surface_version, updated_at
    )
    values (
      p_id, p_campaign_id, actor, final_title, final_body, final_image, final_media, final_burn,
      final_capabilities, next_value->>'color', next_value->>'card_style', next_value->>'pin_color',
      (next_value->>'rotation')::numeric, (next_value->>'surface_x')::double precision,
      (next_value->>'surface_y')::double precision, (next_value->>'archived_at')::timestamptz,
      1, now()
    )
    returning * into old;

    if locked then
      insert into private.veilboard_secrets(note_id, content)
      values (
        p_id,
        jsonb_build_object(
          'title', next_value->'title',
          'body', next_value->'body',
          'image_path', to_jsonb(effective_image),
          'media', effective_media,
          'capabilities', next_value->'capabilities'
        )
      )
      on conflict (note_id) do update set content = excluded.content;
    end if;
  else
    if locked then
      insert into private.veilboard_secrets(note_id, content)
      values (
        p_id,
        jsonb_build_object(
          'title', next_value->'title',
          'body', next_value->'body',
          'image_path', to_jsonb(effective_image),
          'media', effective_media,
          'capabilities', next_value->'capabilities'
        )
      )
      on conflict (note_id) do update set content = excluded.content;
    else
      delete from private.veilboard_secrets where note_id = p_id;
    end if;

    update public.notes set
      title = final_title,
      body = final_body,
      image_path = final_image,
      media = final_media,
      burn_config = final_burn,
      capabilities = final_capabilities,
      color = next_value->>'color',
      card_style = next_value->>'card_style',
      pin_color = next_value->>'pin_color',
      rotation = (next_value->>'rotation')::numeric,
      surface_x = (next_value->>'surface_x')::double precision,
      surface_y = (next_value->>'surface_y')::double precision,
      archived_at = (next_value->>'archived_at')::timestamptz,
      surface_version = surface_version + 1,
      updated_at = now()
    where id = p_id
    returning * into old;
  end if;

  return private.veilboard_note(old);
end;
$$;

create or replace function public.move_veilboard_note(
  p_campaign_id uuid,
  p_id uuid,
  p_surface_x double precision,
  p_surface_y double precision,
  p_rotation numeric default null,
  p_expected_x double precision default null,
  p_expected_y double precision default null,
  p_expected_rotation numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_campaign_status text;
  old public.notes;
  v_cur_x double precision;
  v_cur_y double precision;
begin
  v_actor := private.require_actor();
  perform private.require_writes();

  select c.status
  into v_campaign_status
  from public.campaigns c
  where c.id = p_campaign_id
  for key share;

  if not found or v_campaign_status <> 'active' then
    raise exception 'CAMPAIGN_NOT_ACTIVE';
  end if;
  if not private.is_member(p_campaign_id) then
    raise exception 'CAMPAIGN_ROLE_REQUIRED';
  end if;
  if p_surface_x is null or p_surface_y is null then
    raise exception 'INVALID_NOTE';
  end if;

  select *
  into old
  from public.notes n
  where n.id = p_id
    and n.campaign_id = p_campaign_id
  for update;

  if not found
    or not private.veilboard_can_read(old)
    or not (old.author_id = v_actor or private.has_role(p_campaign_id, 'gm'))
  then
    raise exception 'NOTE_NOT_EDITABLE';
  end if;

  v_cur_x := coalesce(old.surface_x, greatest(-0.5, least(0.5, (old.x - 44)::double precision / 2056 - 0.5)));
  v_cur_y := coalesce(old.surface_y, greatest(-0.5, least(0.5, (old.y - 44)::double precision / 1118 - 0.5)));

  if p_expected_x is not null and abs(v_cur_x - p_expected_x) > 1e-9 then
    raise exception 'NOTE_CONFLICT';
  end if;
  if p_expected_y is not null and abs(v_cur_y - p_expected_y) > 1e-9 then
    raise exception 'NOTE_CONFLICT';
  end if;
  if p_expected_rotation is not null and abs(coalesce(old.rotation, 0)::double precision - p_expected_rotation::double precision) > 1e-9 then
    raise exception 'NOTE_CONFLICT';
  end if;

  update public.notes
  set
    surface_x = p_surface_x,
    surface_y = p_surface_y,
    rotation = coalesce(p_rotation, rotation),
    surface_version = surface_version + 1,
    updated_at = now()
  where id = p_id
  returning * into old;

  return private.veilboard_note(old);
end;
$$;

revoke all on function public.move_veilboard_note(uuid, uuid, double precision, double precision, numeric, double precision, double precision, numeric) from public, anon, authenticated;
grant execute on function public.move_veilboard_note(uuid, uuid, double precision, double precision, numeric, double precision, double precision, numeric) to authenticated;
