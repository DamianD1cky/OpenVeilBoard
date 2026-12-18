-- Pre-Launch A4: Multi-source room music support, transactional 4-bucket storage GC
-- queue with BEFORE DELETE campaign collector, authoritative reference re-checker,
-- and supabase_realtime publication trimming for 0-row legacy tables.

-- 1) Extend room music validation to support builtin & external_url tracks while
-- keeping 100% backward compatibility for uploaded campaign-audio tracks.
create or replace function private.veilboard_valid_music_tracks(
  p_tracks jsonb,
  p_campaign_id uuid
)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  item jsonb;
  v_source_kind text;
  v_path text;
  v_external_url text;
begin
  if p_tracks is null or jsonb_typeof(p_tracks) <> 'array' or jsonb_array_length(p_tracks) > 12 then
    return false;
  end if;
  for item in select jsonb_array_elements(p_tracks) loop
    if jsonb_typeof(item) <> 'object' then
      return false;
    end if;
    if coalesce(item->>'id', '') = '' or char_length(item->>'id') > 80 then
      return false;
    end if;
    if coalesce(item->>'name', '') = '' or char_length(item->>'name') > 80 then
      return false;
    end if;
    v_source_kind := coalesce(nullif(item->>'sourceKind', ''), 'uploaded');
    v_path := coalesce(item->>'path', '');
    v_external_url := coalesce(item->>'externalUrl', '');
    if v_source_kind = 'uploaded' then
      if v_path = '' or not starts_with(v_path, p_campaign_id::text || '/audio-') then
        return false;
      end if;
    elsif v_source_kind = 'builtin' then
      if v_path = '' or char_length(v_path) > 200 or not starts_with(v_path, 'builtin://') then
        return false;
      end if;
    elsif v_source_kind = 'external_url' then
      if v_external_url = '' or char_length(v_external_url) > 1024 or not starts_with(lower(v_external_url), 'https://') then
        return false;
      end if;
    else
      return false;
    end if;
  end loop;
  return true;
end;
$$;

revoke all on function private.veilboard_valid_music_tracks(jsonb, uuid)
  from public, anon, authenticated;

create or replace function public.update_campaign_music(
  p_campaign_id uuid,
  p_config jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  active_id text;
  playing_value boolean;
  loop_value boolean;
  tracks_value jsonb;
  canonical jsonb;
begin
  perform private.lock_campaign(p_campaign_id, 'gm');

  if p_config is null or jsonb_typeof(p_config) <> 'object' then
    raise exception 'INVALID_CAMPAIGN_MUSIC';
  end if;

  active_id := coalesce(p_config->>'activeTrackId', '');
  if char_length(active_id) > 80 then
    raise exception 'INVALID_CAMPAIGN_MUSIC';
  end if;

  if coalesce(jsonb_typeof(p_config->'playing'), '') <> 'boolean'
    or coalesce(jsonb_typeof(p_config->'loop'), '') <> 'boolean'
  then
    raise exception 'INVALID_CAMPAIGN_MUSIC';
  end if;

  playing_value := (p_config->>'playing')::boolean;
  loop_value := (p_config->>'loop')::boolean;
  tracks_value := coalesce(p_config->'tracks', '[]'::jsonb);

  if not private.veilboard_valid_music_tracks(tracks_value, p_campaign_id) then
    raise exception 'INVALID_CAMPAIGN_MUSIC';
  end if;

  canonical := jsonb_build_object(
    'activeTrackId', active_id,
    'playing', playing_value,
    'loop', loop_value,
    'tracks', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', t->>'id',
            'name', t->>'name',
            'path', coalesce(t->>'path', ''),
            'sourceKind', coalesce(nullif(t->>'sourceKind', ''), 'uploaded'),
            'externalUrl', nullif(coalesce(t->>'externalUrl', ''), ''),
            'mimeType', nullif(coalesce(t->>'mimeType', ''), ''),
            'sizeBytes', case when jsonb_typeof(t->'sizeBytes') = 'number' then (t->>'sizeBytes')::bigint else null end,
            'uploadedBy', nullif(coalesce(t->>'uploadedBy', ''), ''),
            'uploadedAt', coalesce(nullif(t->>'uploadedAt', ''), now()::text)
          )
        ),
        '[]'::jsonb
      )
      from jsonb_array_elements(tracks_value) t
    ),
    'updatedAt', clock_timestamp()
  );

  update public.campaign_settings
  set music_config = canonical,
      updated_at = now()
  where campaign_id = p_campaign_id;

  if not found then
    insert into public.campaign_settings(campaign_id, music_config, updated_at)
    values (p_campaign_id, canonical, now());
  end if;

  return canonical;
end;
$$;

-- 2) Transactional Storage GC Queue
create table if not exists private.storage_gc_queue (
  id bigserial primary key,
  bucket_id text not null check (bucket_id in ('campaign-media', 'campaign-audio', 'campaign-portraits', 'campaign-maps')),
  object_path text not null check (char_length(btrim(object_path)) > 0),
  campaign_id uuid null,
  reason text not null default 'unreferenced',
  enqueued_at timestamptz not null default now(),
  retry_count integer not null default 0,
  last_error text null,
  unique (bucket_id, object_path)
);

create index if not exists storage_gc_queue_due_idx
  on private.storage_gc_queue (enqueued_at asc, id asc);

revoke all on table private.storage_gc_queue from public, anon, authenticated;
grant all on table private.storage_gc_queue to service_role;
grant usage, select on sequence private.storage_gc_queue_id_seq to service_role;

create or replace function private.enqueue_storage_gc(
  p_bucket_id text,
  p_object_path text,
  p_campaign_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text := nullif(btrim(coalesce(p_object_path, '')), '');
begin
  if v_path is null then
    return;
  end if;
  if starts_with(v_path, 'http://')
    or starts_with(v_path, 'https://')
    or starts_with(v_path, 'builtin://')
    or starts_with(v_path, 'data:')
    or starts_with(v_path, 'blob:')
    or starts_with(v_path, 'idb-blob:')
  then
    return;
  end if;

  insert into private.storage_gc_queue (bucket_id, object_path, campaign_id, reason, enqueued_at)
  values (p_bucket_id, v_path, p_campaign_id, coalesce(nullif(p_reason, ''), 'unreferenced'), now())
  on conflict (bucket_id, object_path) do update
    set
      reason = excluded.reason,
      enqueued_at = least(private.storage_gc_queue.enqueued_at, excluded.enqueued_at);
end;
$$;

revoke all on function private.enqueue_storage_gc(text, text, uuid, text) from public, anon, authenticated;

create or replace function private.gc_on_notes_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  if tg_op = 'DELETE' then
    perform private.enqueue_storage_gc('campaign-media', old.image_path, old.campaign_id, 'note_deleted');
    for v_path in
      select elem->>'path'
      from jsonb_array_elements(coalesce(old.media, '[]'::jsonb)) elem
      where nullif(elem->>'path', '') is not null
    loop
      perform private.enqueue_storage_gc('campaign-media', v_path, old.campaign_id, 'note_deleted');
    end loop;
    return old;
  end if;

  if old.image_path is not null and old.image_path is distinct from new.image_path then
    perform private.enqueue_storage_gc('campaign-media', old.image_path, old.campaign_id, 'note_image_replaced');
  end if;

  if old.media is distinct from new.media then
    for v_path in
      select old_elem->>'path'
      from jsonb_array_elements(coalesce(old.media, '[]'::jsonb)) old_elem
      where nullif(old_elem->>'path', '') is not null
        and not exists (
          select 1
          from jsonb_array_elements(coalesce(new.media, '[]'::jsonb)) new_elem
          where new_elem->>'path' = old_elem->>'path'
        )
    loop
      perform private.enqueue_storage_gc('campaign-media', v_path, old.campaign_id, 'note_media_removed');
    end loop;
  end if;

  return new;
end;
$$;

create or replace function private.gc_on_veilboard_secrets_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign_id uuid;
  v_path text;
  v_old_img text := old.content->>'image_path';
  v_new_img text := case when tg_op = 'UPDATE' then new.content->>'image_path' else null end;
begin
  select n.campaign_id into v_campaign_id from public.notes n where n.id = old.note_id;
  v_campaign_id := coalesce(v_campaign_id, private.storage_campaign_id(v_old_img));

  if tg_op = 'DELETE' then
    perform private.enqueue_storage_gc('campaign-media', v_old_img, v_campaign_id, 'secret_note_deleted');
    for v_path in
      select elem->>'path'
      from jsonb_array_elements(coalesce(old.content->'media', '[]'::jsonb)) elem
      where nullif(elem->>'path', '') is not null
    loop
      perform private.enqueue_storage_gc('campaign-media', v_path, coalesce(v_campaign_id, private.storage_campaign_id(v_path)), 'secret_note_deleted');
    end loop;
    return old;
  end if;

  if v_old_img is not null and v_old_img is distinct from v_new_img then
    perform private.enqueue_storage_gc('campaign-media', v_old_img, v_campaign_id, 'secret_image_replaced');
  end if;

  if (old.content->'media') is distinct from (new.content->'media') then
    for v_path in
      select old_elem->>'path'
      from jsonb_array_elements(coalesce(old.content->'media', '[]'::jsonb)) old_elem
      where nullif(old_elem->>'path', '') is not null
        and not exists (
          select 1
          from jsonb_array_elements(coalesce(new.content->'media', '[]'::jsonb)) new_elem
          where new_elem->>'path' = old_elem->>'path'
        )
    loop
      perform private.enqueue_storage_gc('campaign-media', v_path, coalesce(v_campaign_id, private.storage_campaign_id(v_path)), 'secret_media_removed');
    end loop;
  end if;

  return new;
end;
$$;

create or replace function private.gc_on_campaign_settings_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  if old.background_path is not null and old.background_path is distinct from new.background_path then
    perform private.enqueue_storage_gc('campaign-media', old.background_path, old.campaign_id, 'background_replaced');
  end if;
  if old.note_texture_path is not null and old.note_texture_path is distinct from new.note_texture_path then
    perform private.enqueue_storage_gc('campaign-media', old.note_texture_path, old.campaign_id, 'note_texture_replaced');
  end if;

  if old.music_config is distinct from new.music_config then
    for v_path in
      select old_t->>'path'
      from jsonb_array_elements(coalesce(old.music_config->'tracks', '[]'::jsonb)) old_t
      where coalesce(nullif(old_t->>'sourceKind', ''), 'uploaded') = 'uploaded'
        and nullif(old_t->>'path', '') is not null
        and not exists (
          select 1
          from jsonb_array_elements(coalesce(new.music_config->'tracks', '[]'::jsonb)) new_t
          where new_t->>'path' = old_t->>'path'
        )
    loop
      perform private.enqueue_storage_gc('campaign-audio', v_path, old.campaign_id, 'music_track_removed');
    end loop;
  end if;

  return new;
end;
$$;

create or replace function private.gc_on_campaign_sheets_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.enqueue_storage_gc('campaign-portraits', old.portrait_path, old.campaign_id, 'sheet_deleted');
    return old;
  end if;
  if old.portrait_path is not null and old.portrait_path is distinct from new.portrait_path then
    perform private.enqueue_storage_gc('campaign-portraits', old.portrait_path, old.campaign_id, 'sheet_portrait_replaced');
  end if;
  return new;
end;
$$;

create or replace function private.gc_on_campaign_sheet_secrets_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.enqueue_storage_gc('campaign-portraits', old.secret_portrait_path, old.campaign_id, 'sheet_secret_deleted');
    return old;
  end if;
  if old.secret_portrait_path is not null and old.secret_portrait_path is distinct from new.secret_portrait_path then
    perform private.enqueue_storage_gc('campaign-portraits', old.secret_portrait_path, old.campaign_id, 'sheet_secret_portrait_replaced');
  end if;
  return new;
end;
$$;

create or replace function private.gc_on_tactical_map_scenes_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.enqueue_storage_gc('campaign-maps', old.player_image_path, old.campaign_id, 'tactical_map_deleted');
    return old;
  end if;
  if nullif(old.player_image_path, '') is not null and old.player_image_path is distinct from new.player_image_path then
    perform private.enqueue_storage_gc('campaign-maps', old.player_image_path, old.campaign_id, 'tactical_map_replaced');
  end if;
  return new;
end;
$$;

create or replace function private.gc_on_tactical_map_bodies_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign_id uuid;
begin
  select s.campaign_id into v_campaign_id from public.tactical_map_scenes s where s.id = old.scene_id;
  v_campaign_id := coalesce(v_campaign_id, private.storage_campaign_id(old.gm_image_path));

  if tg_op = 'DELETE' then
    perform private.enqueue_storage_gc('campaign-maps', old.gm_image_path, v_campaign_id, 'tactical_map_gm_deleted');
    return old;
  end if;
  if old.gm_image_path is not null and old.gm_image_path is distinct from new.gm_image_path then
    perform private.enqueue_storage_gc('campaign-maps', old.gm_image_path, v_campaign_id, 'tactical_map_gm_replaced');
  end if;
  return new;
end;
$$;

create or replace function private.gc_before_campaign_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  -- campaign-media: notes, veilboard_secrets, campaign_settings, archiveEntries
  for v_path in
    select distinct p.path
    from (
      select n.image_path as path from public.notes n where n.campaign_id = old.id and n.image_path is not null
      union all
      select elem->>'path' from public.notes n, jsonb_array_elements(coalesce(n.media, '[]'::jsonb)) elem
        where n.campaign_id = old.id and nullif(elem->>'path', '') is not null
      union all
      select s.content->>'image_path' from private.veilboard_secrets s
        join public.notes n on n.id = s.note_id
        where n.campaign_id = old.id and nullif(s.content->>'image_path', '') is not null
      union all
      select elem->>'path' from private.veilboard_secrets s
        join public.notes n on n.id = s.note_id,
        jsonb_array_elements(coalesce(s.content->'media', '[]'::jsonb)) elem
        where n.campaign_id = old.id and nullif(elem->>'path', '') is not null
      union all
      select cs.background_path from public.campaign_settings cs where cs.campaign_id = old.id and cs.background_path is not null
      union all
      select cs.note_texture_path from public.campaign_settings cs where cs.campaign_id = old.id and cs.note_texture_path is not null
      union all
      select e->>'imageUrl' from public.campaign_settings cs,
        jsonb_array_elements(coalesce(cs.style_tokens->'archiveEntries', '[]'::jsonb)) e
        where cs.campaign_id = old.id and nullif(e->>'imageUrl', '') is not null
      union all
      select e->>'imageUrl' from private.campaign_archive_secrets cas,
        jsonb_array_elements(coalesce(cas.entries, '[]'::jsonb)) e
        where cas.campaign_id = old.id and nullif(e->>'imageUrl', '') is not null
    ) p
    where p.path is not null
  loop
    perform private.enqueue_storage_gc('campaign-media', v_path, old.id, 'campaign_deleted');
  end loop;

  -- campaign-audio
  for v_path in
    select distinct t->>'path'
    from public.campaign_settings cs,
      jsonb_array_elements(coalesce(cs.music_config->'tracks', '[]'::jsonb)) t
    where cs.campaign_id = old.id
      and coalesce(nullif(t->>'sourceKind', ''), 'uploaded') = 'uploaded'
      and nullif(t->>'path', '') is not null
  loop
    perform private.enqueue_storage_gc('campaign-audio', v_path, old.id, 'campaign_deleted');
  end loop;

  -- campaign-portraits
  for v_path in
    select distinct p.path
    from (
      select sh.portrait_path as path from public.campaign_sheets sh where sh.campaign_id = old.id and sh.portrait_path is not null
      union all
      select ss.secret_portrait_path from private.campaign_sheet_secrets ss where ss.campaign_id = old.id and ss.secret_portrait_path is not null
    ) p
  loop
    perform private.enqueue_storage_gc('campaign-portraits', v_path, old.id, 'campaign_deleted');
  end loop;

  -- campaign-maps
  for v_path in
    select distinct p.path
    from (
      select tm.player_image_path as path from public.tactical_map_scenes tm where tm.campaign_id = old.id and nullif(tm.player_image_path, '') is not null
      union all
      select tb.gm_image_path from private.tactical_map_scene_bodies tb
        join public.tactical_map_scenes tm on tm.id = tb.scene_id
        where tm.campaign_id = old.id and tb.gm_image_path is not null
    ) p
  loop
    perform private.enqueue_storage_gc('campaign-maps', v_path, old.id, 'campaign_deleted');
  end loop;

  return old;
end;
$$;

revoke all on function private.gc_on_notes_change() from public, anon, authenticated;
revoke all on function private.gc_on_veilboard_secrets_change() from public, anon, authenticated;
revoke all on function private.gc_on_campaign_settings_change() from public, anon, authenticated;
revoke all on function private.gc_on_campaign_sheets_change() from public, anon, authenticated;
revoke all on function private.gc_on_campaign_sheet_secrets_change() from public, anon, authenticated;
revoke all on function private.gc_on_tactical_map_scenes_change() from public, anon, authenticated;
revoke all on function private.gc_on_tactical_map_bodies_change() from public, anon, authenticated;
revoke all on function private.gc_before_campaign_delete() from public, anon, authenticated;

drop trigger if exists trg_notes_storage_gc on public.notes;
create trigger trg_notes_storage_gc
  after update or delete on public.notes
  for each row execute function private.gc_on_notes_change();

drop trigger if exists trg_veilboard_secrets_storage_gc on private.veilboard_secrets;
create trigger trg_veilboard_secrets_storage_gc
  after update or delete on private.veilboard_secrets
  for each row execute function private.gc_on_veilboard_secrets_change();

drop trigger if exists trg_campaign_settings_storage_gc on public.campaign_settings;
create trigger trg_campaign_settings_storage_gc
  after update on public.campaign_settings
  for each row execute function private.gc_on_campaign_settings_change();

drop trigger if exists trg_campaign_sheets_storage_gc on public.campaign_sheets;
create trigger trg_campaign_sheets_storage_gc
  after update or delete on public.campaign_sheets
  for each row execute function private.gc_on_campaign_sheets_change();

drop trigger if exists trg_campaign_sheet_secrets_storage_gc on private.campaign_sheet_secrets;
create trigger trg_campaign_sheet_secrets_storage_gc
  after update or delete on private.campaign_sheet_secrets
  for each row execute function private.gc_on_campaign_sheet_secrets_change();

drop trigger if exists trg_tactical_map_scenes_storage_gc on public.tactical_map_scenes;
create trigger trg_tactical_map_scenes_storage_gc
  after update or delete on public.tactical_map_scenes
  for each row execute function private.gc_on_tactical_map_scenes_change();

drop trigger if exists trg_tactical_map_bodies_storage_gc on private.tactical_map_scene_bodies;
create trigger trg_tactical_map_bodies_storage_gc
  after update or delete on private.tactical_map_scene_bodies
  for each row execute function private.gc_on_tactical_map_bodies_change();

drop trigger if exists trg_campaigns_before_delete_storage_gc on public.campaigns;
create trigger trg_campaigns_before_delete_storage_gc
  before delete on public.campaigns
  for each row execute function private.gc_before_campaign_delete();

-- 3) Authoritative reference re-check & service_role RPCs for storage-gc Edge Function
create or replace function private.is_storage_object_referenced(
  p_bucket_id text,
  p_object_path text
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_campaign_id uuid := private.storage_campaign_id(p_object_path);
  v_media_probe jsonb := jsonb_build_array(jsonb_build_object('path', p_object_path));
begin
  if p_object_path is null or btrim(p_object_path) = '' then
    return false;
  end if;

  if p_bucket_id = 'campaign-media' then
    if exists (
      select 1 from public.notes n
      where (v_campaign_id is null or n.campaign_id = v_campaign_id)
        and (n.image_path = p_object_path or n.media @> v_media_probe)
    ) then
      return true;
    end if;
    if exists (
      select 1 from private.veilboard_secrets s
      join public.notes n on n.id = s.note_id
      where (v_campaign_id is null or n.campaign_id = v_campaign_id)
        and (
          s.content->>'image_path' = p_object_path
          or coalesce(s.content->'media', '[]'::jsonb) @> v_media_probe
        )
    ) then
      return true;
    end if;
    if exists (
      select 1 from public.campaign_settings cs
      where (v_campaign_id is null or cs.campaign_id = v_campaign_id)
        and (
          cs.background_path = p_object_path
          or cs.note_texture_path = p_object_path
          or exists (
            select 1
            from jsonb_array_elements(coalesce(cs.style_tokens->'archiveEntries', '[]'::jsonb)) e
            where e->>'imageUrl' = p_object_path
          )
        )
    ) then
      return true;
    end if;
    if exists (
      select 1 from private.campaign_archive_secrets cas,
        jsonb_array_elements(coalesce(cas.entries, '[]'::jsonb)) e
      where (v_campaign_id is null or cas.campaign_id = v_campaign_id)
        and e->>'imageUrl' = p_object_path
    ) then
      return true;
    end if;
    return false;
  elsif p_bucket_id = 'campaign-audio' then
    return exists (
      select 1 from public.campaign_settings cs,
        jsonb_array_elements(coalesce(cs.music_config->'tracks', '[]'::jsonb)) t
      where (v_campaign_id is null or cs.campaign_id = v_campaign_id)
        and t->>'path' = p_object_path
    );
  elsif p_bucket_id = 'campaign-portraits' then
    return exists (
      select 1 from public.campaign_sheets sh
      where (v_campaign_id is null or sh.campaign_id = v_campaign_id)
        and sh.portrait_path = p_object_path
    ) or exists (
      select 1 from private.campaign_sheet_secrets ss
      where (v_campaign_id is null or ss.campaign_id = v_campaign_id)
        and ss.secret_portrait_path = p_object_path
    );
  elsif p_bucket_id = 'campaign-maps' then
    return exists (
      select 1 from public.tactical_map_scenes tm
      where (v_campaign_id is null or tm.campaign_id = v_campaign_id)
        and tm.player_image_path = p_object_path
    ) or exists (
      select 1 from private.tactical_map_scene_bodies tb
      join public.tactical_map_scenes tm on tm.id = tb.scene_id
      where (v_campaign_id is null or tm.campaign_id = v_campaign_id)
        and tb.gm_image_path = p_object_path
    );
  end if;

  return false;
end;
$$;

revoke all on function private.is_storage_object_referenced(text, text) from public, anon, authenticated;
grant execute on function private.is_storage_object_referenced(text, text) to service_role;

create or replace function public.list_due_storage_gc(
  p_grace_hours integer default 24,
  p_batch_size integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_grace integer := greatest(24, coalesce(p_grace_hours, 24));
  v_limit integer := greatest(1, least(100, coalesce(p_batch_size, 50)));
  v_rows jsonb;
begin
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'bucket_id', q.bucket_id,
        'object_path', q.object_path,
        'campaign_id', q.campaign_id,
        'reason', q.reason,
        'enqueued_at', q.enqueued_at,
        'retry_count', q.retry_count,
        'referenced', private.is_storage_object_referenced(q.bucket_id, q.object_path)
      )
      order by q.enqueued_at asc, q.id asc
    ),
    '[]'::jsonb
  )
  into v_rows
  from (
    select *
    from private.storage_gc_queue
    where enqueued_at <= now() - make_interval(hours => v_grace)
    order by enqueued_at asc, id asc
    limit v_limit
  ) q;

  return v_rows;
end;
$$;

create or replace function public.complete_storage_gc(
  p_done_ids bigint[] default '{}'::bigint[],
  p_failures jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer := 0;
  v_failed integer := 0;
  v_item jsonb;
begin
  if coalesce(array_length(p_done_ids, 1), 0) > 0 then
    delete from private.storage_gc_queue
    where id = any(p_done_ids);
    get diagnostics v_deleted = row_count;
  end if;

  if p_failures is not null and jsonb_typeof(p_failures) = 'array' then
    for v_item in select jsonb_array_elements(p_failures) loop
      update private.storage_gc_queue
      set
        retry_count = retry_count + 1,
        last_error = left(coalesce(v_item->>'error', 'unknown_error'), 500)
      where id = (v_item->>'id')::bigint;
      v_failed := v_failed + 1;
    end loop;
  end if;

  return jsonb_build_object('removedFromQueue', v_deleted, 'recordedFailures', v_failed);
end;
$$;

revoke all on function public.list_due_storage_gc(integer, integer) from public, anon, authenticated;
grant execute on function public.list_due_storage_gc(integer, integer) to service_role;
revoke all on function public.complete_storage_gc(bigint[], jsonb) from public, anon, authenticated;
grant execute on function public.complete_storage_gc(bigint[], jsonb) to service_role;

-- 4) Remove 0-row legacy dice tables from supabase_realtime publication
do $realtime$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['dice_checks', 'dice_presets', 'dice_reactions'] loop
      if exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = t
      ) then
        execute format('alter publication supabase_realtime drop table public.%I', t);
      end if;
    end loop;
  end if;
end;
$realtime$;
