-- 房间同步背景音乐（方案 A）：新增私有音频存储桶 campaign-audio，
-- 在 campaign_settings 中保存房间曲库与播放状态，并通过 Realtime 广播给全房成员。

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'campaign-audio',
  'campaign-audio',
  false,
  20971520,
  array[
    'audio/mpeg',
    'audio/mp3',
    'audio/webm',
    'audio/ogg',
    'audio/wav',
    'audio/x-wav',
    'audio/mp4',
    'audio/x-m4a',
    'audio/aac'
  ]
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists campaign_audio_member_select on storage.objects;
create policy campaign_audio_member_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'campaign-audio'
  and name ~ '^[0-9a-f-]{36}/audio-[0-9a-f-]{36}\.[a-z0-9]{2,5}$'
  and private.is_member((split_part(name, '/', 1))::uuid)
);

drop policy if exists campaign_audio_gm_insert on storage.objects;
create policy campaign_audio_gm_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'campaign-audio'
  and name ~ '^[0-9a-f-]{36}/audio-[0-9a-f-]{36}\.[a-z0-9]{2,5}$'
  and private.has_role((split_part(name, '/', 1))::uuid, 'gm')
);

drop policy if exists campaign_audio_gm_delete on storage.objects;
create policy campaign_audio_gm_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'campaign-audio'
  and name ~ '^[0-9a-f-]{36}/audio-[0-9a-f-]{36}\.[a-z0-9]{2,5}$'
  and private.has_role((split_part(name, '/', 1))::uuid, 'gm')
);

alter table public.campaign_settings
  add column if not exists music_config jsonb;

alter table public.campaign_settings
  drop constraint if exists campaign_settings_music_config_object;

alter table public.campaign_settings
  add constraint campaign_settings_music_config_object
  check (
    music_config is null
    or jsonb_typeof(music_config) = 'object'
  );

create or replace function private.veilboard_valid_music_tracks(
  p_tracks jsonb,
  p_campaign_id uuid
) returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  item jsonb;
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
    if coalesce(item->>'path', '') = '' or not starts_with(item->>'path', p_campaign_id::text || '/audio-') then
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
            'path', t->>'path',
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
    raise exception 'CAMPAIGN_SETTINGS_NOT_FOUND';
  end if;

  return canonical;
end;
$$;

revoke all on function public.update_campaign_music(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.update_campaign_music(uuid, jsonb)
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
