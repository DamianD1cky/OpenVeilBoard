-- Physical Tactical Map Cloud Sync (3D Scroll / Mobile Fullscreen 2D)
-- 1 private storage bucket (campaign-maps) + 2 public tables + 2 private tables + 11 SECURITY DEFINER RPCs

-- ============================================================================
-- 1. Tables & Indexes
-- ============================================================================

create table if not exists public.tactical_map_scenes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  sort_order int not null default 0,
  folder text not null default '',
  title text not null check (char_length(btrim(title)) between 1 and 80),
  subtitle text not null default '',
  system_tag text not null default '',
  width int not null check (width between 64 and 16384),
  height int not null check (height between 64 and 16384),
  player_image_path text not null default '',
  grid jsonb not null,
  is_unlocked boolean not null default true,
  body_revision int not null default 1,
  legacy_client_id text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, legacy_client_id)
);

create index if not exists tactical_map_scenes_campaign_sort_idx
  on public.tactical_map_scenes (campaign_id, sort_order, created_at);

create table if not exists private.tactical_map_scene_bodies (
  scene_id uuid primary key references public.tactical_map_scenes(id) on delete cascade,
  gm_image_path text null,
  fog_enabled boolean not null default false,
  fog_shapes jsonb not null default '[]'::jsonb,
  drawings jsonb not null default '[]'::jsonb,
  pins jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists private.tactical_map_tokens (
  id uuid primary key default gen_random_uuid(),
  scene_id uuid not null references public.tactical_map_scenes(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  owner_user_id uuid null references public.profiles(id) on delete set null,
  label text not null check (char_length(btrim(label)) between 1 and 60),
  subtitle text not null default '',
  faction text not null check (faction in ('player', 'enemy', 'neutral', 'objective')),
  color text not null,
  size real not null default 1 check (size > 0 and size <= 12),
  x real not null,
  y real not null,
  rotation real not null default 0,
  hp int null,
  max_hp int null,
  ac int null,
  heat int null,
  conditions jsonb not null default '[]'::jsonb,
  hidden boolean not null default false,
  locked boolean not null default false,
  note_id uuid null,
  revision int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tactical_map_tokens_scene_idx
  on private.tactical_map_tokens (scene_id);
create index if not exists tactical_map_tokens_campaign_owner_idx
  on private.tactical_map_tokens (campaign_id, owner_user_id);

create table if not exists public.tactical_map_sync (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  catalog_rev int not null default 0,
  updated_scene_id uuid null,
  body_rev int not null default 0,
  tokens_rev int not null default 0,
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 2. Table RLS, Grants & Realtime Publication
-- ============================================================================

alter table public.tactical_map_scenes enable row level security;
alter table public.tactical_map_sync enable row level security;

drop policy if exists tactical_map_scenes_select on public.tactical_map_scenes;
create policy tactical_map_scenes_select
  on public.tactical_map_scenes
  for select
  to authenticated
  using (
    private.is_member(campaign_id)
    and (is_unlocked or private.has_role(campaign_id, 'gm'))
  );

drop policy if exists tactical_map_sync_select on public.tactical_map_sync;
create policy tactical_map_sync_select
  on public.tactical_map_sync
  for select
  to authenticated
  using (private.is_member(campaign_id));

revoke all on table public.tactical_map_scenes from public, anon, authenticated;
grant select on table public.tactical_map_scenes to authenticated;

revoke all on table public.tactical_map_sync from public, anon, authenticated;
grant select on table public.tactical_map_sync to authenticated;

revoke all on table private.tactical_map_scene_bodies from public, anon, authenticated;
revoke all on table private.tactical_map_tokens from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'tactical_map_sync'
    ) then
      alter publication supabase_realtime add table public.tactical_map_sync;
    end if;
  end if;
end;
$$;

-- ============================================================================
-- 3. Private Storage Bucket `campaign-maps` & Storage Helpers / RLS
-- ============================================================================

create or replace function private.storage_map_scene_id(object_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  segment text := split_part(object_name, '/', 2);
begin
  if segment ~ '^map-[0-9a-f-]{36}$' then
    return substr(segment, 5)::uuid;
  end if;
  return null;
exception when invalid_text_representation then
  return null;
end;
$$;

revoke all on function private.storage_map_scene_id(text) from public, anon, authenticated;
grant execute on function private.storage_map_scene_id(text) to authenticated;

create or replace function private.map_storage_quota_available(p_campaign_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_campaign_id is not null
    and private.has_role(p_campaign_id, 'gm')
    and exists (
      select 1
      from public.campaigns c
      where c.id = p_campaign_id
        and c.status = 'active'
    )
    and (
      select count(*)
      from storage.objects o
      where o.bucket_id = 'campaign-maps'
        and o.name like p_campaign_id::text || '/%'
    ) < 30;
$$;

revoke all on function private.map_storage_quota_available(uuid) from public, anon, authenticated;
grant execute on function private.map_storage_quota_available(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'campaign-maps',
  'campaign-maps',
  false,
  4194304,
  array['image/webp', 'image/jpeg']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 4194304,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists campaign_maps_select on storage.objects;
create policy campaign_maps_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'campaign-maps'
    and storage.objects.name ~ '^[0-9a-f-]{36}/map-[0-9a-f-]{36}/(player|gm)-[0-9a-f-]{36}\.(webp|jpg)$'
    and (
      private.has_role(private.storage_campaign_id(storage.objects.name), 'gm')
      or (
        split_part(storage.objects.name, '/', 3) like 'player-%'
        and private.is_member(private.storage_campaign_id(storage.objects.name))
        and exists (
          select 1
          from public.tactical_map_scenes s
          where s.id = private.storage_map_scene_id(storage.objects.name)
            and s.campaign_id = private.storage_campaign_id(storage.objects.name)
            and s.is_unlocked = true
        )
      )
    )
  );

drop policy if exists campaign_maps_insert on storage.objects;
create policy campaign_maps_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'campaign-maps'
    and storage.objects.name ~ '^[0-9a-f-]{36}/map-[0-9a-f-]{36}/(player|gm)-[0-9a-f-]{36}\.(webp|jpg)$'
    and private.has_role(private.storage_campaign_id(storage.objects.name), 'gm')
    and private.map_storage_quota_available(private.storage_campaign_id(storage.objects.name))
    and exists (
      select 1
      from public.tactical_map_scenes s
      where s.id = private.storage_map_scene_id(storage.objects.name)
        and s.campaign_id = private.storage_campaign_id(storage.objects.name)
    )
  );

drop policy if exists campaign_maps_update on storage.objects;
create policy campaign_maps_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'campaign-maps'
    and storage.objects.name ~ '^[0-9a-f-]{36}/map-[0-9a-f-]{36}/(player|gm)-[0-9a-f-]{36}\.(webp|jpg)$'
    and private.has_role(private.storage_campaign_id(storage.objects.name), 'gm')
    and exists (
      select 1
      from public.campaigns c
      where c.id = private.storage_campaign_id(storage.objects.name)
        and c.status = 'active'
    )
  )
  with check (
    bucket_id = 'campaign-maps'
    and storage.objects.name ~ '^[0-9a-f-]{36}/map-[0-9a-f-]{36}/(player|gm)-[0-9a-f-]{36}\.(webp|jpg)$'
    and private.has_role(private.storage_campaign_id(storage.objects.name), 'gm')
    and exists (
      select 1
      from public.campaigns c
      where c.id = private.storage_campaign_id(storage.objects.name)
        and c.status = 'active'
    )
  );

drop policy if exists campaign_maps_delete on storage.objects;
create policy campaign_maps_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'campaign-maps'
    and storage.objects.name ~ '^[0-9a-f-]{36}/map-[0-9a-f-]{36}/(player|gm)-[0-9a-f-]{36}\.(webp|jpg)$'
    and private.has_role(private.storage_campaign_id(storage.objects.name), 'gm')
    and exists (
      select 1
      from public.campaigns c
      where c.id = private.storage_campaign_id(storage.objects.name)
        and c.status = 'active'
    )
  );

-- ============================================================================
-- 4. Internal Helpers: UUID parsing, Fog Geometry, Serialization, Sync Signals
-- ============================================================================

create or replace function private.try_parse_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_text is null or btrim(p_text) = '' then
    return null;
  end if;
  return btrim(p_text)::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

revoke all on function private.try_parse_uuid(text) from public, anon, authenticated;

create or replace function private.tactical_validate_image_path(
  p_path text,
  p_campaign_id uuid,
  p_scene_id uuid,
  p_kind text
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_clean text := coalesce(btrim(p_path), '');
  v_pattern text;
begin
  if v_clean = '' then
    return '';
  end if;
  v_pattern := '^' || p_campaign_id::text || '/map-' || p_scene_id::text || '/' || p_kind || '-[0-9a-f-]{36}\.(webp|jpg)$';
  if v_clean !~ v_pattern then
    raise exception 'INVALID_IMAGE_PATH';
  end if;
  return v_clean;
end;
$$;

revoke all on function private.tactical_validate_image_path(text, uuid, uuid, text) from public, anon, authenticated;

create or replace function private.tactical_point_is_revealed(
  p_x double precision,
  p_y double precision,
  p_fog_shapes jsonb
)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_revealed boolean := false;
  v_shape jsonb;
  v_points jsonb;
  v_ax double precision;
  v_ay double precision;
  v_bx double precision;
  v_by double precision;
  v_min_x double precision;
  v_max_x double precision;
  v_min_y double precision;
  v_max_y double precision;
  v_mode text;
begin
  if p_fog_shapes is null or jsonb_typeof(p_fog_shapes) <> 'array' then
    return false;
  end if;

  for v_shape in select * from jsonb_array_elements(p_fog_shapes)
  loop
    if jsonb_typeof(v_shape) <> 'object' then
      continue;
    end if;
    if coalesce(v_shape->>'shape', '') <> 'rect' then
      continue;
    end if;
    v_mode := coalesce(v_shape->>'mode', '');
    if v_mode not in ('reveal', 'cover') then
      continue;
    end if;
    v_points := v_shape->'points';
    if v_points is null or jsonb_typeof(v_points) <> 'array' or jsonb_array_length(v_points) < 2 then
      continue;
    end if;
    begin
      v_ax := (v_points->0->>'x')::double precision;
      v_ay := (v_points->0->>'y')::double precision;
      v_bx := (v_points->1->>'x')::double precision;
      v_by := (v_points->1->>'y')::double precision;
    exception when others then
      continue;
    end;
    if v_ax is null or v_ay is null or v_bx is null or v_by is null then
      continue;
    end if;
    v_min_x := least(v_ax, v_bx);
    v_max_x := greatest(v_ax, v_bx);
    v_min_y := least(v_ay, v_by);
    v_max_y := greatest(v_ay, v_by);
    if p_x >= v_min_x and p_x <= v_max_x and p_y >= v_min_y and p_y <= v_max_y then
      if v_mode = 'reveal' then
        v_revealed := true;
      else
        v_revealed := false;
      end if;
    end if;
  end loop;

  return v_revealed;
end;
$$;

revoke all on function private.tactical_point_is_revealed(double precision, double precision, jsonb) from public, anon, authenticated;

create or replace function private.tactical_drawing_is_revealed(
  p_drawing jsonb,
  p_fog_shapes jsonb
)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_shape text := coalesce(p_drawing->>'shape', '');
  v_points jsonb := p_drawing->'points';
  v_pt jsonb;
  v_px double precision;
  v_py double precision;
  v_ax double precision;
  v_ay double precision;
  v_cx double precision;
  v_cy double precision;
  v_min_x double precision;
  v_max_x double precision;
  v_min_y double precision;
  v_max_y double precision;
  v_x2 double precision;
  v_y2 double precision;
  v_aoe_kind text := coalesce(p_drawing->>'aoeKind', '');
begin
  if p_drawing is null or jsonb_typeof(p_drawing) <> 'object' then
    return false;
  end if;

  if v_shape = 'freehand' and v_points is not null and jsonb_typeof(v_points) = 'array' and jsonb_array_length(v_points) > 0 then
    for v_pt in select * from jsonb_array_elements(v_points)
    loop
      begin
        v_px := (v_pt->>'x')::double precision;
        v_py := (v_pt->>'y')::double precision;
      exception when others then
        continue;
      end;
      if v_px is null or v_py is null then
        continue;
      end if;
      if v_ax is null then
        v_ax := v_px;
        v_ay := v_py;
        v_min_x := v_px;
        v_max_x := v_px;
        v_min_y := v_py;
        v_max_y := v_py;
      else
        v_min_x := least(v_min_x, v_px);
        v_max_x := greatest(v_max_x, v_px);
        v_min_y := least(v_min_y, v_py);
        v_max_y := greatest(v_max_y, v_py);
      end if;
    end loop;
    if v_ax is null then
      return false;
    end if;
    v_cx := (v_min_x + v_max_x) / 2.0;
    v_cy := (v_min_y + v_max_y) / 2.0;
    return private.tactical_point_is_revealed(v_ax, v_ay, p_fog_shapes)
       and private.tactical_point_is_revealed(v_cx, v_cy, p_fog_shapes);
  end if;

  begin
    v_ax := (p_drawing->>'x')::double precision;
    v_ay := (p_drawing->>'y')::double precision;
    v_x2 := coalesce((p_drawing->>'x2')::double precision, v_ax);
    v_y2 := coalesce((p_drawing->>'y2')::double precision, v_ay);
  exception when others then
    return false;
  end;

  if v_ax is null or v_ay is null then
    return false;
  end if;

  if v_shape = 'circle' or (v_shape = 'aoe' and v_aoe_kind in ('blast', 'burst')) then
    v_cx := v_ax;
    v_cy := v_ay;
  else
    v_cx := (v_ax + v_x2) / 2.0;
    v_cy := (v_ay + v_y2) / 2.0;
  end if;

  return private.tactical_point_is_revealed(v_ax, v_ay, p_fog_shapes)
     and private.tactical_point_is_revealed(v_cx, v_cy, p_fog_shapes);
end;
$$;

revoke all on function private.tactical_drawing_is_revealed(jsonb, jsonb) from public, anon, authenticated;

create or replace function private.tactical_validate_body_payload(
  p_fog_shapes jsonb,
  p_drawings jsonb,
  p_pins jsonb
)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_shape jsonb;
  v_total_bytes int;
begin
  if p_fog_shapes is null or jsonb_typeof(p_fog_shapes) <> 'array' then
    raise exception 'INVALID_BODY';
  end if;
  if p_drawings is null or jsonb_typeof(p_drawings) <> 'array' then
    raise exception 'INVALID_BODY';
  end if;
  if p_pins is null or jsonb_typeof(p_pins) <> 'array' then
    raise exception 'INVALID_BODY';
  end if;
  if jsonb_array_length(p_fog_shapes) > 200 then
    raise exception 'TOO_LARGE';
  end if;

  for v_shape in select * from jsonb_array_elements(p_fog_shapes)
  loop
    if jsonb_typeof(v_shape) <> 'object'
       or coalesce(v_shape->>'shape', '') <> 'rect'
       or coalesce(v_shape->>'mode', '') not in ('reveal', 'cover')
       or jsonb_typeof(v_shape->'points') <> 'array'
       or jsonb_array_length(v_shape->'points') < 2
    then
      raise exception 'INVALID_FOG_SHAPE';
    end if;
  end loop;

  v_total_bytes :=
    octet_length(p_fog_shapes::text)
    + octet_length(p_drawings::text)
    + octet_length(p_pins::text);
  if v_total_bytes > 131072 then
    raise exception 'TOO_LARGE';
  end if;
end;
$$;

revoke all on function private.tactical_validate_body_payload(jsonb, jsonb, jsonb) from public, anon, authenticated;

create or replace function private.tactical_serialize_scene_header(
  p_scene public.tactical_map_scenes
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_scene.id,
    'campaignId', p_scene.campaign_id,
    'sortOrder', p_scene.sort_order,
    'folder', p_scene.folder,
    'title', p_scene.title,
    'subtitle', p_scene.subtitle,
    'systemTag', p_scene.system_tag,
    'width', p_scene.width,
    'height', p_scene.height,
    'playerImagePath', p_scene.player_image_path,
    'grid', p_scene.grid,
    'isUnlocked', p_scene.is_unlocked,
    'bodyRevision', p_scene.body_revision,
    'legacyClientId', p_scene.legacy_client_id,
    'createdAt', p_scene.created_at,
    'updatedAt', p_scene.updated_at
  );
$$;

revoke all on function private.tactical_serialize_scene_header(public.tactical_map_scenes) from public, anon, authenticated;

create or replace function private.tactical_serialize_token(
  p_token private.tactical_map_tokens
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_token.id,
    'kind', 'token',
    'layer', 'CHARACTER',
    'sceneId', p_token.scene_id,
    'ownerUserId', p_token.owner_user_id,
    'label', p_token.label,
    'subtitle', p_token.subtitle,
    'faction', p_token.faction,
    'color', p_token.color,
    'size', p_token.size,
    'x', p_token.x,
    'y', p_token.y,
    'rotation', p_token.rotation,
    'hp', p_token.hp,
    'maxHp', p_token.max_hp,
    'ac', p_token.ac,
    'heat', p_token.heat,
    'conditions', p_token.conditions,
    'hidden', p_token.hidden,
    'locked', p_token.locked,
    'noteId', p_token.note_id,
    'revision', p_token.revision
  );
$$;

revoke all on function private.tactical_serialize_token(private.tactical_map_tokens) from public, anon, authenticated;

create or replace function private.bump_tactical_map_sync(
  p_campaign_id uuid,
  p_scene_id uuid,
  p_catalog boolean default false,
  p_body boolean default false,
  p_tokens boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not p_catalog and not p_body and not p_tokens then
    return;
  end if;
  insert into public.tactical_map_sync (
    campaign_id,
    catalog_rev,
    updated_scene_id,
    body_rev,
    tokens_rev,
    updated_at
  )
  values (
    p_campaign_id,
    case when p_catalog then 1 else 0 end,
    p_scene_id,
    case when p_body then 1 else 0 end,
    case when p_tokens then 1 else 0 end,
    now()
  )
  on conflict (campaign_id) do update
  set
    catalog_rev = public.tactical_map_sync.catalog_rev + case when p_catalog then 1 else 0 end,
    updated_scene_id = coalesce(p_scene_id, public.tactical_map_sync.updated_scene_id),
    body_rev = public.tactical_map_sync.body_rev + case when p_body then 1 else 0 end,
    tokens_rev = public.tactical_map_sync.tokens_rev + case when p_tokens then 1 else 0 end,
    updated_at = now();
end;
$$;

revoke all on function private.bump_tactical_map_sync(uuid, uuid, boolean, boolean, boolean) from public, anon, authenticated;

create or replace function private.tactical_player_visible_body(
  p_fog_enabled boolean,
  p_fog_shapes jsonb,
  p_drawings jsonb,
  p_pins jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_fog_enabled boolean := coalesce(p_fog_enabled, false);
  v_fog_shapes jsonb := coalesce(p_fog_shapes, '[]'::jsonb);
  v_drawings jsonb;
  v_pins jsonb;
begin
  select coalesce(jsonb_agg(d), '[]'::jsonb)
  into v_drawings
  from jsonb_array_elements(coalesce(p_drawings, '[]'::jsonb)) as d
  where not coalesce((d->>'hidden')::boolean, false)
    and (
      not v_fog_enabled
      or private.tactical_drawing_is_revealed(d, v_fog_shapes)
    );

  select coalesce(jsonb_agg(p), '[]'::jsonb)
  into v_pins
  from jsonb_array_elements(coalesce(p_pins, '[]'::jsonb)) as p
  where not coalesce((p->>'hidden')::boolean, false)
    and (
      not v_fog_enabled
      or private.tactical_point_is_revealed(
        coalesce((p->>'x')::double precision, -1),
        coalesce((p->>'y')::double precision, -1),
        v_fog_shapes
      )
    );

  return jsonb_build_object(
    'fogEnabled', v_fog_enabled,
    'fogShapes', v_fog_shapes,
    'drawings', v_drawings,
    'pins', v_pins
  );
end;
$$;

revoke all on function private.tactical_player_visible_body(boolean, jsonb, jsonb, jsonb) from public, anon, authenticated;

create or replace function private.tactical_default_grid()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'type', 'square',
    'sizePx', 60,
    'offsetX', 0,
    'offsetY', 0,
    'unitPerCell', 5,
    'unitLabel', 'ft',
    'opacity', 0.25,
    'color', '#3b4b3e',
    'measurement', 'chebyshev'
  );
$$;

revoke all on function private.tactical_default_grid() from public, anon, authenticated;

-- ============================================================================
-- 5. Public SECURITY DEFINER RPCs (11 functions)
-- ============================================================================

-- 5.1 list_tactical_map_scenes
create or replace function public.list_tactical_map_scenes(
  p_campaign_id uuid,
  p_as_player boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_effective_gm boolean;
  v_scenes jsonb;
begin
  if not private.is_member(p_campaign_id) then
    raise exception 'NOT_MEMBER';
  end if;
  v_effective_gm := private.has_role(p_campaign_id, 'gm') and not coalesce(p_as_player, false);

  select coalesce(
    jsonb_agg(private.tactical_serialize_scene_header(s) order by s.sort_order asc, s.created_at asc),
    '[]'::jsonb
  )
  into v_scenes
  from public.tactical_map_scenes s
  where s.campaign_id = p_campaign_id
    and (v_effective_gm or s.is_unlocked = true);

  return v_scenes;
end;
$$;

revoke all on function public.list_tactical_map_scenes(uuid, boolean) from public, anon, authenticated;
grant execute on function public.list_tactical_map_scenes(uuid, boolean) to authenticated;

-- 5.2 get_tactical_map_scene
create or replace function public.get_tactical_map_scene(
  p_scene_id uuid,
  p_as_player boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scene public.tactical_map_scenes;
  v_body private.tactical_map_scene_bodies;
  v_effective_gm boolean;
  v_drawings jsonb;
  v_pins jsonb;
  v_tokens jsonb;
begin
  select * into v_scene
  from public.tactical_map_scenes
  where id = p_scene_id;
  if not found then
    raise exception 'SCENE_NOT_FOUND';
  end if;

  if not private.is_member(v_scene.campaign_id) then
    raise exception 'NOT_MEMBER';
  end if;

  v_effective_gm := private.has_role(v_scene.campaign_id, 'gm') and not coalesce(p_as_player, false);
  if not v_effective_gm and not v_scene.is_unlocked then
    raise exception 'SCENE_LOCKED';
  end if;

  select * into v_body
  from private.tactical_map_scene_bodies
  where scene_id = p_scene_id;

  if not found then
    v_body.scene_id := p_scene_id;
    v_body.gm_image_path := null;
    v_body.fog_enabled := false;
    v_body.fog_shapes := '[]'::jsonb;
    v_body.drawings := '[]'::jsonb;
    v_body.pins := '[]'::jsonb;
  end if;

  if v_effective_gm then
    v_drawings := coalesce(v_body.drawings, '[]'::jsonb);
    v_pins := coalesce(v_body.pins, '[]'::jsonb);
    select coalesce(
      jsonb_agg(private.tactical_serialize_token(t) order by t.created_at asc, t.id asc),
      '[]'::jsonb
    )
    into v_tokens
    from private.tactical_map_tokens t
    where t.scene_id = p_scene_id;
  else
    select coalesce(jsonb_agg(d), '[]'::jsonb)
    into v_drawings
    from jsonb_array_elements(coalesce(v_body.drawings, '[]'::jsonb)) as d
    where not coalesce((d->>'hidden')::boolean, false)
      and (
        not v_body.fog_enabled
        or private.tactical_drawing_is_revealed(d, v_body.fog_shapes)
      );

    select coalesce(jsonb_agg(p), '[]'::jsonb)
    into v_pins
    from jsonb_array_elements(coalesce(v_body.pins, '[]'::jsonb)) as p
    where not coalesce((p->>'hidden')::boolean, false)
      and (
        not v_body.fog_enabled
        or private.tactical_point_is_revealed(
          coalesce((p->>'x')::double precision, -1),
          coalesce((p->>'y')::double precision, -1),
          v_body.fog_shapes
        )
      );

    select coalesce(
      jsonb_agg(private.tactical_serialize_token(t) order by t.created_at asc, t.id asc),
      '[]'::jsonb
    )
    into v_tokens
    from private.tactical_map_tokens t
    where t.scene_id = p_scene_id
      and not t.hidden
      and (
        not v_body.fog_enabled
        or private.tactical_point_is_revealed(t.x::double precision, t.y::double precision, v_body.fog_shapes)
      );
  end if;

  return jsonb_build_object(
    'scene', private.tactical_serialize_scene_header(v_scene),
    'body', jsonb_build_object(
      'gmImagePath', case when v_effective_gm then v_body.gm_image_path else null end,
      'fogEnabled', v_body.fog_enabled,
      'fogShapes', coalesce(v_body.fog_shapes, '[]'::jsonb),
      'drawings', v_drawings,
      'pins', v_pins
    ),
    'tokens', v_tokens
  );
end;
$$;

revoke all on function public.get_tactical_map_scene(uuid, boolean) from public, anon, authenticated;
grant execute on function public.get_tactical_map_scene(uuid, boolean) to authenticated;

-- 5.3 list_tactical_map_tokens
create or replace function public.list_tactical_map_tokens(
  p_scene_id uuid,
  p_as_player boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scene public.tactical_map_scenes;
  v_body private.tactical_map_scene_bodies;
  v_effective_gm boolean;
  v_tokens jsonb;
begin
  select * into v_scene
  from public.tactical_map_scenes
  where id = p_scene_id;
  if not found then
    raise exception 'SCENE_NOT_FOUND';
  end if;

  if not private.is_member(v_scene.campaign_id) then
    raise exception 'NOT_MEMBER';
  end if;

  v_effective_gm := private.has_role(v_scene.campaign_id, 'gm') and not coalesce(p_as_player, false);
  if not v_effective_gm and not v_scene.is_unlocked then
    raise exception 'SCENE_LOCKED';
  end if;

  select * into v_body
  from private.tactical_map_scene_bodies
  where scene_id = p_scene_id;

  if v_effective_gm then
    select coalesce(
      jsonb_agg(private.tactical_serialize_token(t) order by t.created_at asc, t.id asc),
      '[]'::jsonb
    )
    into v_tokens
    from private.tactical_map_tokens t
    where t.scene_id = p_scene_id;
  else
    select coalesce(
      jsonb_agg(private.tactical_serialize_token(t) order by t.created_at asc, t.id asc),
      '[]'::jsonb
    )
    into v_tokens
    from private.tactical_map_tokens t
    where t.scene_id = p_scene_id
      and not t.hidden
      and (
        not coalesce(v_body.fog_enabled, false)
        or private.tactical_point_is_revealed(t.x::double precision, t.y::double precision, coalesce(v_body.fog_shapes, '[]'::jsonb))
      );
  end if;

  return v_tokens;
end;
$$;

revoke all on function public.list_tactical_map_tokens(uuid, boolean) from public, anon, authenticated;
grant execute on function public.list_tactical_map_tokens(uuid, boolean) to authenticated;

-- 5.4 create_tactical_map_scene
create or replace function public.create_tactical_map_scene(
  p_campaign_id uuid,
  p_meta jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
  v_max_sort int;
  v_title text;
  v_subtitle text;
  v_folder text;
  v_system_tag text;
  v_width int;
  v_height int;
  v_grid jsonb;
  v_is_unlocked boolean;
  v_legacy_id text;
  v_scene public.tactical_map_scenes;
begin
  perform private.lock_campaign(p_campaign_id, 'gm');

  select count(*), coalesce(max(sort_order), -1)
  into v_count, v_max_sort
  from public.tactical_map_scenes
  where campaign_id = p_campaign_id;

  if v_count >= 15 then
    raise exception 'MAP_LIMIT_REACHED';
  end if;

  v_title := left(btrim(coalesce(p_meta->>'title', '未命名地图')), 80);
  if char_length(v_title) = 0 then
    v_title := '未命名地图';
  end if;
  v_subtitle := left(coalesce(p_meta->>'subtitle', ''), 200);
  v_folder := left(coalesce(p_meta->>'folder', ''), 60);
  v_system_tag := left(coalesce(p_meta->>'systemTag', p_meta->>'system_tag', ''), 32);
  v_width := greatest(64, least(16384, coalesce((p_meta->>'width')::int, 1200)));
  v_height := greatest(64, least(16384, coalesce((p_meta->>'height')::int, 800)));
  v_grid := case
    when jsonb_typeof(p_meta->'grid') = 'object' then p_meta->'grid'
    else private.tactical_default_grid()
  end;
  v_is_unlocked := coalesce((p_meta->>'isUnlocked')::boolean, (p_meta->>'is_unlocked')::boolean, true);
  v_legacy_id := nullif(btrim(coalesce(p_meta->>'legacyClientId', p_meta->>'legacy_client_id', '')), '');

  insert into public.tactical_map_scenes (
    campaign_id,
    sort_order,
    folder,
    title,
    subtitle,
    system_tag,
    width,
    height,
    player_image_path,
    grid,
    is_unlocked,
    legacy_client_id
  )
  values (
    p_campaign_id,
    coalesce((p_meta->>'sortOrder')::int, (p_meta->>'sort_order')::int, v_max_sort + 1),
    v_folder,
    v_title,
    v_subtitle,
    v_system_tag,
    v_width,
    v_height,
    '',
    v_grid,
    v_is_unlocked,
    v_legacy_id
  )
  returning * into v_scene;

  insert into private.tactical_map_scene_bodies (
    scene_id,
    gm_image_path,
    fog_enabled,
    fog_shapes,
    drawings,
    pins
  )
  values (
    v_scene.id,
    null,
    coalesce((p_meta->>'fogEnabled')::boolean, false),
    '[]'::jsonb,
    '[]'::jsonb,
    '[]'::jsonb
  );

  if v_scene.is_unlocked then
    perform private.bump_tactical_map_sync(p_campaign_id, v_scene.id, true, false, false);
  end if;

  return jsonb_build_object(
    'scene', private.tactical_serialize_scene_header(v_scene)
  );
end;
$$;

revoke all on function public.create_tactical_map_scene(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_tactical_map_scene(uuid, jsonb) to authenticated;

-- 5.5 update_tactical_map_scene
create or replace function public.update_tactical_map_scene(
  p_scene_id uuid,
  p_patch jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scene public.tactical_map_scenes;
  v_saved public.tactical_map_scenes;
  v_superseded text[] := array[]::text[];
  v_new_player_path text;
  v_title text;
  v_width int;
  v_height int;
begin
  select * into v_scene
  from public.tactical_map_scenes
  where id = p_scene_id
  for update;
  if not found then
    raise exception 'SCENE_NOT_FOUND';
  end if;

  perform private.require_active_campaign_write(v_scene.campaign_id);
  if not private.has_role(v_scene.campaign_id, 'gm') then
    raise exception 'FORBIDDEN';
  end if;

  v_new_player_path := v_scene.player_image_path;
  if p_patch ? 'playerImagePath' or p_patch ? 'player_image_path' then
    v_new_player_path := private.tactical_validate_image_path(
      coalesce(p_patch->>'playerImagePath', p_patch->>'player_image_path', ''),
      v_scene.campaign_id,
      v_scene.id,
      'player'
    );
    if v_scene.player_image_path <> '' and v_scene.player_image_path <> v_new_player_path then
      v_superseded := array_append(v_superseded, v_scene.player_image_path);
    end if;
  end if;

  v_title := case
    when p_patch ? 'title' then left(btrim(coalesce(p_patch->>'title', '')), 80)
    else v_scene.title
  end;
  if char_length(v_title) = 0 then
    raise exception 'INVALID_TITLE';
  end if;

  v_width := case
    when p_patch ? 'width' then greatest(64, least(16384, (p_patch->>'width')::int))
    else v_scene.width
  end;
  v_height := case
    when p_patch ? 'height' then greatest(64, least(16384, (p_patch->>'height')::int))
    else v_scene.height
  end;

  update public.tactical_map_scenes
  set
    sort_order = case
      when p_patch ? 'sortOrder' then (p_patch->>'sortOrder')::int
      when p_patch ? 'sort_order' then (p_patch->>'sort_order')::int
      else sort_order
    end,
    folder = case when p_patch ? 'folder' then left(coalesce(p_patch->>'folder', ''), 60) else folder end,
    title = v_title,
    subtitle = case when p_patch ? 'subtitle' then left(coalesce(p_patch->>'subtitle', ''), 200) else subtitle end,
    system_tag = case
      when p_patch ? 'systemTag' then left(coalesce(p_patch->>'systemTag', ''), 32)
      when p_patch ? 'system_tag' then left(coalesce(p_patch->>'system_tag', ''), 32)
      else system_tag
    end,
    width = v_width,
    height = v_height,
    player_image_path = v_new_player_path,
    grid = case when p_patch ? 'grid' and jsonb_typeof(p_patch->'grid') = 'object' then p_patch->'grid' else grid end,
    is_unlocked = case
      when p_patch ? 'isUnlocked' then (p_patch->>'isUnlocked')::boolean
      when p_patch ? 'is_unlocked' then (p_patch->>'is_unlocked')::boolean
      else is_unlocked
    end,
    updated_at = now()
  where id = p_scene_id
  returning * into v_saved;

  if v_scene.is_unlocked or v_saved.is_unlocked then
    perform private.bump_tactical_map_sync(v_saved.campaign_id, v_saved.id, true, false, false);
  end if;

  return jsonb_build_object(
    'scene', private.tactical_serialize_scene_header(v_saved),
    'supersededPaths', to_jsonb(v_superseded)
  );
end;
$$;

revoke all on function public.update_tactical_map_scene(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_tactical_map_scene(uuid, jsonb) to authenticated;

-- 5.6 delete_tactical_map_scene
create or replace function public.delete_tactical_map_scene(
  p_scene_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scene public.tactical_map_scenes;
  v_gm_path text;
  v_superseded text[] := array[]::text[];
begin
  select * into v_scene
  from public.tactical_map_scenes
  where id = p_scene_id;
  if not found then
    raise exception 'SCENE_NOT_FOUND';
  end if;

  perform private.lock_campaign(v_scene.campaign_id, 'gm');

  select * into v_scene
  from public.tactical_map_scenes
  where id = p_scene_id
  for update;
  if not found then
    raise exception 'SCENE_NOT_FOUND';
  end if;

  select gm_image_path into v_gm_path
  from private.tactical_map_scene_bodies
  where scene_id = p_scene_id;

  if v_scene.player_image_path <> '' then
    v_superseded := array_append(v_superseded, v_scene.player_image_path);
  end if;
  if coalesce(v_gm_path, '') <> '' then
    v_superseded := array_append(v_superseded, v_gm_path);
  end if;

  delete from public.tactical_map_scenes
  where id = p_scene_id;

  if v_scene.is_unlocked then
    perform private.bump_tactical_map_sync(v_scene.campaign_id, null, true, false, false);
  end if;

  return jsonb_build_object(
    'deletedSceneId', p_scene_id,
    'supersededPaths', to_jsonb(v_superseded)
  );
end;
$$;

revoke all on function public.delete_tactical_map_scene(uuid) from public, anon, authenticated;
grant execute on function public.delete_tactical_map_scene(uuid) to authenticated;

-- 5.7 save_tactical_map_body
create or replace function public.save_tactical_map_body(
  p_scene_id uuid,
  p_expected_body_rev int,
  p_body jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scene public.tactical_map_scenes;
  v_old_body private.tactical_map_scene_bodies;
  v_new_gm_path text;
  v_new_fog_enabled boolean;
  v_new_fog_shapes jsonb;
  v_new_drawings jsonb;
  v_new_pins jsonb;
  v_superseded text[] := array[]::text[];
  v_next_rev int;
  v_before_proj jsonb;
  v_after_proj jsonb;
begin
  select * into v_scene
  from public.tactical_map_scenes
  where id = p_scene_id
  for update;
  if not found then
    raise exception 'SCENE_NOT_FOUND';
  end if;

  perform private.require_active_campaign_write(v_scene.campaign_id);
  if not private.has_role(v_scene.campaign_id, 'gm') then
    raise exception 'FORBIDDEN';
  end if;

  if v_scene.body_revision <> p_expected_body_rev then
    raise exception 'MAP_BODY_CONFLICT';
  end if;

  select * into v_old_body
  from private.tactical_map_scene_bodies
  where scene_id = p_scene_id
  for update;

  if p_body ? 'gmImagePath' or p_body ? 'gm_image_path' then
    v_new_gm_path := nullif(
      private.tactical_validate_image_path(
        coalesce(p_body->>'gmImagePath', p_body->>'gm_image_path', ''),
        v_scene.campaign_id,
        v_scene.id,
        'gm'
      ),
      ''
    );
  else
    v_new_gm_path := v_old_body.gm_image_path;
  end if;

  if coalesce(v_old_body.gm_image_path, '') <> ''
     and v_old_body.gm_image_path is distinct from v_new_gm_path
  then
    v_superseded := array_append(v_superseded, v_old_body.gm_image_path);
  end if;

  v_new_fog_enabled := coalesce(
    (p_body->>'fogEnabled')::boolean,
    (p_body->>'fog_enabled')::boolean,
    coalesce(v_old_body.fog_enabled, false)
  );
  v_new_fog_shapes := case
    when p_body ? 'fogShapes' then p_body->'fogShapes'
    when p_body ? 'fog_shapes' then p_body->'fog_shapes'
    else coalesce(v_old_body.fog_shapes, '[]'::jsonb)
  end;
  v_new_drawings := case
    when p_body ? 'drawings' then p_body->'drawings'
    else coalesce(v_old_body.drawings, '[]'::jsonb)
  end;
  v_new_pins := case
    when p_body ? 'pins' then p_body->'pins'
    else coalesce(v_old_body.pins, '[]'::jsonb)
  end;

  perform private.tactical_validate_body_payload(v_new_fog_shapes, v_new_drawings, v_new_pins);

  insert into private.tactical_map_scene_bodies (
    scene_id,
    gm_image_path,
    fog_enabled,
    fog_shapes,
    drawings,
    pins,
    updated_at
  )
  values (
    p_scene_id,
    v_new_gm_path,
    v_new_fog_enabled,
    v_new_fog_shapes,
    v_new_drawings,
    v_new_pins,
    now()
  )
  on conflict (scene_id) do update
  set
    gm_image_path = excluded.gm_image_path,
    fog_enabled = excluded.fog_enabled,
    fog_shapes = excluded.fog_shapes,
    drawings = excluded.drawings,
    pins = excluded.pins,
    updated_at = now();

  update public.tactical_map_scenes
  set
    body_revision = body_revision + 1,
    updated_at = now()
  where id = p_scene_id
  returning body_revision into v_next_rev;

  if v_scene.is_unlocked then
    v_before_proj := private.tactical_player_visible_body(
      coalesce(v_old_body.fog_enabled, false),
      coalesce(v_old_body.fog_shapes, '[]'::jsonb),
      coalesce(v_old_body.drawings, '[]'::jsonb),
      coalesce(v_old_body.pins, '[]'::jsonb)
    );
    v_after_proj := private.tactical_player_visible_body(
      v_new_fog_enabled,
      v_new_fog_shapes,
      v_new_drawings,
      v_new_pins
    );
    if v_before_proj is distinct from v_after_proj then
      perform private.bump_tactical_map_sync(v_scene.campaign_id, v_scene.id, false, true, false);
    end if;
  end if;

  return jsonb_build_object(
    'bodyRevision', v_next_rev,
    'supersededPaths', to_jsonb(v_superseded)
  );
end;
$$;

revoke all on function public.save_tactical_map_body(uuid, int, jsonb) from public, anon, authenticated;
grant execute on function public.save_tactical_map_body(uuid, int, jsonb) to authenticated;

-- 5.8 upsert_tactical_token
create or replace function public.upsert_tactical_token(
  p_scene_id uuid,
  p_token jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scene public.tactical_map_scenes;
  v_body private.tactical_map_scene_bodies;
  v_existing private.tactical_map_tokens;
  v_has_existing boolean := false;
  v_token_id uuid;
  v_token_count int;
  v_label text;
  v_subtitle text;
  v_faction text;
  v_color text;
  v_size real;
  v_x real;
  v_y real;
  v_rotation real;
  v_hp int;
  v_max_hp int;
  v_ac int;
  v_heat int;
  v_conditions jsonb;
  v_hidden boolean;
  v_locked boolean;
  v_owner_id uuid;
  v_note_id uuid;
  v_saved private.tactical_map_tokens;
  v_was_visible boolean := false;
  v_now_visible boolean := false;
begin
  select * into v_scene
  from public.tactical_map_scenes
  where id = p_scene_id;
  if not found then
    raise exception 'SCENE_NOT_FOUND';
  end if;

  perform private.require_active_campaign_write(v_scene.campaign_id);
  if not private.has_role(v_scene.campaign_id, 'gm') then
    raise exception 'FORBIDDEN';
  end if;

  select * into v_body
  from private.tactical_map_scene_bodies
  where scene_id = p_scene_id;

  v_token_id := private.try_parse_uuid(p_token->>'id');
  if v_token_id is not null then
    select * into v_existing
    from private.tactical_map_tokens
    where id = v_token_id
      and scene_id = p_scene_id
    for update;
    v_has_existing := found;
  end if;

  if not v_has_existing then
    select count(*) into v_token_count
    from private.tactical_map_tokens
    where scene_id = p_scene_id;
    if v_token_count >= 200 then
      raise exception 'TOO_LARGE';
    end if;
    if v_token_id is null then
      v_token_id := gen_random_uuid();
    end if;
  end if;

  v_label := left(btrim(coalesce(p_token->>'label', case when v_has_existing then v_existing.label else '棋子' end)), 60);
  if char_length(v_label) = 0 then
    v_label := '棋子';
  end if;
  v_subtitle := left(coalesce(p_token->>'subtitle', case when v_has_existing then v_existing.subtitle else '' end), 120);
  v_faction := coalesce(p_token->>'faction', case when v_has_existing then v_existing.faction else 'neutral' end);
  if v_faction not in ('player', 'enemy', 'neutral', 'objective') then
    v_faction := 'neutral';
  end if;
  v_color := left(coalesce(p_token->>'color', case when v_has_existing then v_existing.color else '#2e9c74' end), 32);
  v_size := greatest(0.25, least(12.0, coalesce((p_token->>'size')::real, case when v_has_existing then v_existing.size else 1.0 end)));
  v_x := coalesce((p_token->>'x')::real, case when v_has_existing then v_existing.x else 0.0 end);
  v_y := coalesce((p_token->>'y')::real, case when v_has_existing then v_existing.y else 0.0 end);
  if v_x <> v_x or v_y <> v_y or v_x < 0 or v_x > v_scene.width or v_y < 0 or v_y > v_scene.height then
    raise exception 'OUT_OF_BOUNDS';
  end if;
  v_rotation := coalesce((p_token->>'rotation')::real, case when v_has_existing then v_existing.rotation else 0.0 end);
  v_hp := case
    when p_token ? 'hp' then nullif(p_token->>'hp', '')::int
    when v_has_existing then v_existing.hp
    else null
  end;
  v_max_hp := case
    when p_token ? 'maxHp' then nullif(p_token->>'maxHp', '')::int
    when p_token ? 'max_hp' then nullif(p_token->>'max_hp', '')::int
    when v_has_existing then v_existing.max_hp
    else null
  end;
  v_ac := case
    when p_token ? 'ac' then nullif(p_token->>'ac', '')::int
    when v_has_existing then v_existing.ac
    else null
  end;
  v_heat := case
    when p_token ? 'heat' then nullif(p_token->>'heat', '')::int
    when v_has_existing then v_existing.heat
    else null
  end;
  v_conditions := case
    when p_token ? 'conditions' and jsonb_typeof(p_token->'conditions') = 'array' then p_token->'conditions'
    when v_has_existing then v_existing.conditions
    else '[]'::jsonb
  end;
  v_hidden := coalesce((p_token->>'hidden')::boolean, case when v_has_existing then v_existing.hidden else false end);
  v_locked := coalesce((p_token->>'locked')::boolean, case when v_has_existing then v_existing.locked else false end);
  v_owner_id := case
    when p_token ? 'ownerUserId' then private.try_parse_uuid(p_token->>'ownerUserId')
    when p_token ? 'owner_user_id' then private.try_parse_uuid(p_token->>'owner_user_id')
    when v_has_existing then v_existing.owner_user_id
    else null
  end;
  v_note_id := case
    when p_token ? 'noteId' then private.try_parse_uuid(p_token->>'noteId')
    when p_token ? 'note_id' then private.try_parse_uuid(p_token->>'note_id')
    when v_has_existing then v_existing.note_id
    else null
  end;

  if v_has_existing then
    v_was_visible :=
      v_scene.is_unlocked
      and not v_existing.hidden
      and (
        not coalesce(v_body.fog_enabled, false)
        or private.tactical_point_is_revealed(v_existing.x::double precision, v_existing.y::double precision, coalesce(v_body.fog_shapes, '[]'::jsonb))
      );

    update private.tactical_map_tokens
    set
      owner_user_id = v_owner_id,
      label = v_label,
      subtitle = v_subtitle,
      faction = v_faction,
      color = v_color,
      size = v_size,
      x = v_x,
      y = v_y,
      rotation = v_rotation,
      hp = v_hp,
      max_hp = v_max_hp,
      ac = v_ac,
      heat = v_heat,
      conditions = v_conditions,
      hidden = v_hidden,
      locked = v_locked,
      note_id = v_note_id,
      revision = revision + 1,
      updated_at = now()
    where id = v_existing.id
    returning * into v_saved;
  else
    insert into private.tactical_map_tokens (
      id,
      scene_id,
      campaign_id,
      owner_user_id,
      label,
      subtitle,
      faction,
      color,
      size,
      x,
      y,
      rotation,
      hp,
      max_hp,
      ac,
      heat,
      conditions,
      hidden,
      locked,
      note_id
    )
    values (
      v_token_id,
      p_scene_id,
      v_scene.campaign_id,
      v_owner_id,
      v_label,
      v_subtitle,
      v_faction,
      v_color,
      v_size,
      v_x,
      v_y,
      v_rotation,
      v_hp,
      v_max_hp,
      v_ac,
      v_heat,
      v_conditions,
      v_hidden,
      v_locked,
      v_note_id
    )
    returning * into v_saved;
  end if;

  v_now_visible :=
    v_scene.is_unlocked
    and not v_saved.hidden
    and (
      not coalesce(v_body.fog_enabled, false)
      or private.tactical_point_is_revealed(v_saved.x::double precision, v_saved.y::double precision, coalesce(v_body.fog_shapes, '[]'::jsonb))
    );

  if v_was_visible or v_now_visible then
    perform private.bump_tactical_map_sync(v_scene.campaign_id, v_scene.id, false, false, true);
  end if;

  return jsonb_build_object(
    'token', private.tactical_serialize_token(v_saved)
  );
end;
$$;

revoke all on function public.upsert_tactical_token(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.upsert_tactical_token(uuid, jsonb) to authenticated;

-- 5.9 delete_tactical_token
create or replace function public.delete_tactical_token(
  p_token_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token private.tactical_map_tokens;
  v_scene public.tactical_map_scenes;
  v_body private.tactical_map_scene_bodies;
  v_was_visible boolean := false;
begin
  select * into v_token
  from private.tactical_map_tokens
  where id = p_token_id
  for update;
  if not found then
    raise exception 'TOKEN_NOT_FOUND';
  end if;

  perform private.require_active_campaign_write(v_token.campaign_id);
  if not private.has_role(v_token.campaign_id, 'gm') then
    raise exception 'FORBIDDEN';
  end if;

  select * into v_scene
  from public.tactical_map_scenes
  where id = v_token.scene_id;

  select * into v_body
  from private.tactical_map_scene_bodies
  where scene_id = v_token.scene_id;

  v_was_visible :=
    coalesce(v_scene.is_unlocked, false)
    and not v_token.hidden
    and (
      not coalesce(v_body.fog_enabled, false)
      or private.tactical_point_is_revealed(v_token.x::double precision, v_token.y::double precision, coalesce(v_body.fog_shapes, '[]'::jsonb))
    );

  delete from private.tactical_map_tokens
  where id = p_token_id;

  if v_was_visible then
    perform private.bump_tactical_map_sync(v_token.campaign_id, v_token.scene_id, false, false, true);
  end if;

  return jsonb_build_object(
    'deletedTokenId', p_token_id
  );
end;
$$;

revoke all on function public.delete_tactical_token(uuid) from public, anon, authenticated;
grant execute on function public.delete_tactical_token(uuid) to authenticated;

-- 5.10 move_tactical_token (single-row FOR UPDATE; never calls lock_campaign)
create or replace function public.move_tactical_token(
  p_token_id uuid,
  p_x real,
  p_y real,
  p_expected_revision int
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_campaign_id uuid;
  v_token private.tactical_map_tokens;
  v_scene public.tactical_map_scenes;
  v_body private.tactical_map_scene_bodies;
  v_is_gm boolean;
  v_saved private.tactical_map_tokens;
  v_was_visible boolean := false;
  v_now_visible boolean := false;
begin
  select campaign_id into v_campaign_id
  from private.tactical_map_tokens
  where id = p_token_id;
  if not found then
    raise exception 'TOKEN_NOT_FOUND';
  end if;

  v_actor := private.require_active_campaign_write(v_campaign_id);

  select * into v_token
  from private.tactical_map_tokens
  where id = p_token_id
  for update;
  if not found then
    raise exception 'TOKEN_NOT_FOUND';
  end if;

  select * into v_scene
  from public.tactical_map_scenes
  where id = v_token.scene_id;
  if not found then
    raise exception 'SCENE_NOT_FOUND';
  end if;

  select * into v_body
  from private.tactical_map_scene_bodies
  where scene_id = v_token.scene_id;

  v_is_gm := private.has_role(v_token.campaign_id, 'gm');

  if not v_is_gm then
    if not private.is_member(v_token.campaign_id) then
      raise exception 'TOKEN_NOT_OWNED';
    end if;
    if not v_scene.is_unlocked then
      raise exception 'SCENE_LOCKED';
    end if;
    if not private.has_role(v_token.campaign_id, 'player')
       or v_token.owner_user_id is distinct from v_actor
       or v_token.hidden
       or v_token.locked
    then
      raise exception 'TOKEN_NOT_OWNED';
    end if;
  end if;

  if p_x is null or p_y is null or p_x <> p_x or p_y <> p_y
     or p_x < 0 or p_x > v_scene.width
     or p_y < 0 or p_y > v_scene.height
  then
    raise exception 'OUT_OF_BOUNDS';
  end if;

  if not v_is_gm and coalesce(v_body.fog_enabled, false) then
    if not private.tactical_point_is_revealed(v_token.x::double precision, v_token.y::double precision, coalesce(v_body.fog_shapes, '[]'::jsonb))
       or not private.tactical_point_is_revealed(p_x::double precision, p_y::double precision, coalesce(v_body.fog_shapes, '[]'::jsonb))
    then
      raise exception 'FOG_BLOCKED';
    end if;
  end if;

  if v_token.revision <> p_expected_revision then
    raise exception 'TOKEN_CONFLICT';
  end if;

  v_was_visible :=
    v_scene.is_unlocked
    and not v_token.hidden
    and (
      not coalesce(v_body.fog_enabled, false)
      or private.tactical_point_is_revealed(v_token.x::double precision, v_token.y::double precision, coalesce(v_body.fog_shapes, '[]'::jsonb))
    );

  update private.tactical_map_tokens
  set
    x = p_x,
    y = p_y,
    revision = revision + 1,
    updated_at = now()
  where id = p_token_id
  returning * into v_saved;

  v_now_visible :=
    v_scene.is_unlocked
    and not v_saved.hidden
    and (
      not coalesce(v_body.fog_enabled, false)
      or private.tactical_point_is_revealed(v_saved.x::double precision, v_saved.y::double precision, coalesce(v_body.fog_shapes, '[]'::jsonb))
    );

  if v_was_visible or v_now_visible then
    perform private.bump_tactical_map_sync(v_saved.campaign_id, v_saved.scene_id, false, false, true);
  end if;

  return jsonb_build_object(
    'token', private.tactical_serialize_token(v_saved)
  );
end;
$$;

revoke all on function public.move_tactical_token(uuid, real, real, int) from public, anon, authenticated;
grant execute on function public.move_tactical_token(uuid, real, real, int) to authenticated;

-- 5.11 import_legacy_tactical_maps (idempotent by (campaign_id, legacy_client_id), atomic Pin targetMapId rewrite)
create or replace function public.import_legacy_tactical_maps(
  p_campaign_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scenes_arr jsonb;
  v_item jsonb;
  v_legacy_id text;
  v_existing_id uuid;
  v_scene_id uuid;
  v_id_map jsonb := '{}'::jsonb;
  v_imported_ids uuid[] := array[]::uuid[];
  v_current_count int;
  v_max_sort int;
  v_imported_count int := 0;
  v_skipped_count int := 0;
  v_any_unlocked boolean := false;
  v_width int;
  v_height int;
  v_title text;
  v_is_unlocked boolean;
  v_raw_fog jsonb;
  v_clean_fog jsonb;
  v_raw_drawings jsonb;
  v_raw_pins jsonb;
  v_raw_tokens jsonb;
  v_tok jsonb;
  v_tok_count int;
  v_tok_owner uuid;
  v_tok_note uuid;
  v_tok_faction text;
  v_tok_x real;
  v_tok_y real;
  v_rewrite_scene_id uuid;
  v_orig_pins jsonb;
  v_new_pins jsonb;
  v_pin jsonb;
  v_pin_target text;
  v_mapped_target text;
  v_pin_note uuid;
begin
  perform private.lock_campaign(p_campaign_id, 'gm');

  if p_payload is null then
    raise exception 'INVALID_PAYLOAD';
  end if;
  if jsonb_typeof(p_payload) = 'array' then
    v_scenes_arr := p_payload;
  elsif jsonb_typeof(p_payload) = 'object' and jsonb_typeof(p_payload->'scenes') = 'array' then
    v_scenes_arr := p_payload->'scenes';
  else
    raise exception 'INVALID_PAYLOAD';
  end if;

  select count(*), coalesce(max(sort_order), -1)
  into v_current_count, v_max_sort
  from public.tactical_map_scenes
  where campaign_id = p_campaign_id;

  -- Pre-populate idMap with any already-migrated legacy_client_id rows in this campaign
  select coalesce(jsonb_object_agg(legacy_client_id, id::text), '{}'::jsonb)
  into v_id_map
  from public.tactical_map_scenes
  where campaign_id = p_campaign_id
    and legacy_client_id is not null;

  -- Pass 1: Idempotently create scenes, bodies, and tokens
  for v_item in select * from jsonb_array_elements(v_scenes_arr)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      continue;
    end if;
    v_legacy_id := nullif(btrim(coalesce(v_item->>'legacyClientId', v_item->>'legacyId', v_item->>'id', '')), '');
    if v_legacy_id is null then
      continue;
    end if;

    select id into v_existing_id
    from public.tactical_map_scenes
    where campaign_id = p_campaign_id
      and legacy_client_id = v_legacy_id;

    if found then
      v_id_map := jsonb_set(v_id_map, array[v_legacy_id], to_jsonb(v_existing_id::text), true);
      v_skipped_count := v_skipped_count + 1;
      continue;
    end if;

    if v_current_count >= 15 then
      raise exception 'MAP_LIMIT_REACHED';
    end if;

    v_title := left(btrim(coalesce(v_item->>'title', '导入地图')), 80);
    if char_length(v_title) = 0 then
      v_title := '导入地图';
    end if;
    v_width := greatest(64, least(16384, coalesce((v_item->>'width')::int, 1200)));
    v_height := greatest(64, least(16384, coalesce((v_item->>'height')::int, 800)));
    v_is_unlocked := coalesce((v_item->>'isUnlocked')::boolean, true);
    v_max_sort := v_max_sort + 1;

    insert into public.tactical_map_scenes (
      campaign_id,
      sort_order,
      folder,
      title,
      subtitle,
      system_tag,
      width,
      height,
      player_image_path,
      grid,
      is_unlocked,
      legacy_client_id
    )
    values (
      p_campaign_id,
      coalesce((v_item->>'sortOrder')::int, v_max_sort),
      left(coalesce(v_item->>'folder', ''), 60),
      v_title,
      left(coalesce(v_item->>'subtitle', ''), 200),
      left(coalesce(v_item->>'systemTag', ''), 32),
      v_width,
      v_height,
      '',
      case when jsonb_typeof(v_item->'grid') = 'object' then v_item->'grid' else private.tactical_default_grid() end,
      v_is_unlocked,
      v_legacy_id
    )
    returning id into v_scene_id;

    v_current_count := v_current_count + 1;
    v_imported_count := v_imported_count + 1;
    if v_is_unlocked then
      v_any_unlocked := true;
    end if;

    v_id_map := jsonb_set(v_id_map, array[v_legacy_id], to_jsonb(v_scene_id::text), true);
    v_imported_ids := array_append(v_imported_ids, v_scene_id);

    -- Filter legacy fog shapes to valid v1 rect shapes, capped at 200
    v_raw_fog := case when jsonb_typeof(v_item->'fogShapes') = 'array' then v_item->'fogShapes' else '[]'::jsonb end;
    select coalesce(jsonb_agg(sub.elem), '[]'::jsonb)
    into v_clean_fog
    from (
      select elem
      from jsonb_array_elements(v_raw_fog) with ordinality as t(elem, ord)
      where jsonb_typeof(elem) = 'object'
        and coalesce(elem->>'shape', '') = 'rect'
        and coalesce(elem->>'mode', '') in ('reveal', 'cover')
        and jsonb_typeof(elem->'points') = 'array'
        and jsonb_array_length(elem->'points') >= 2
      order by ord asc
      limit 200
    ) sub;

    v_raw_drawings := case when jsonb_typeof(v_item->'drawings') = 'array' then v_item->'drawings' else '[]'::jsonb end;
    v_raw_pins := case when jsonb_typeof(v_item->'pins') = 'array' then v_item->'pins' else '[]'::jsonb end;

    perform private.tactical_validate_body_payload(v_clean_fog, v_raw_drawings, v_raw_pins);

    insert into private.tactical_map_scene_bodies (
      scene_id,
      gm_image_path,
      fog_enabled,
      fog_shapes,
      drawings,
      pins
    )
    values (
      v_scene_id,
      null,
      coalesce((v_item->>'fogEnabled')::boolean, false),
      v_clean_fog,
      v_raw_drawings,
      v_raw_pins
    );

    -- Insert tokens (up to 200 per scene), sanitizing non-UUID noteId & ownerUserId
    v_raw_tokens := case when jsonb_typeof(v_item->'tokens') = 'array' then v_item->'tokens' else '[]'::jsonb end;
    v_tok_count := 0;
    for v_tok in select * from jsonb_array_elements(v_raw_tokens)
    loop
      exit when v_tok_count >= 200;
      if jsonb_typeof(v_tok) <> 'object' then
        continue;
      end if;
      v_tok_owner := private.try_parse_uuid(coalesce(v_tok->>'ownerUserId', v_tok->>'owner_user_id'));
      if v_tok_owner is not null and not exists (select 1 from public.profiles pr where pr.id = v_tok_owner) then
        v_tok_owner := null;
      end if;
      v_tok_note := private.try_parse_uuid(coalesce(v_tok->>'noteId', v_tok->>'note_id'));
      v_tok_faction := coalesce(v_tok->>'faction', 'neutral');
      if v_tok_faction not in ('player', 'enemy', 'neutral', 'objective') then
        v_tok_faction := 'neutral';
      end if;
      v_tok_x := greatest(0.0, least(v_width::real, coalesce((v_tok->>'x')::real, 0.0)));
      v_tok_y := greatest(0.0, least(v_height::real, coalesce((v_tok->>'y')::real, 0.0)));

      insert into private.tactical_map_tokens (
        scene_id,
        campaign_id,
        owner_user_id,
        label,
        subtitle,
        faction,
        color,
        size,
        x,
        y,
        rotation,
        hp,
        max_hp,
        ac,
        heat,
        conditions,
        hidden,
        locked,
        note_id
      )
      values (
        v_scene_id,
        p_campaign_id,
        v_tok_owner,
        coalesce(nullif(left(btrim(coalesce(v_tok->>'label', '')), 60), ''), '棋子'),
        left(coalesce(v_tok->>'subtitle', ''), 120),
        v_tok_faction,
        left(coalesce(v_tok->>'color', '#2e9c74'), 32),
        greatest(0.25, least(12.0, coalesce((v_tok->>'size')::real, 1.0))),
        v_tok_x,
        v_tok_y,
        coalesce((v_tok->>'rotation')::real, 0.0),
        nullif(v_tok->>'hp', '')::int,
        nullif(coalesce(v_tok->>'maxHp', v_tok->>'max_hp'), '')::int,
        nullif(v_tok->>'ac', '')::int,
        nullif(v_tok->>'heat', '')::int,
        case when jsonb_typeof(v_tok->'conditions') = 'array' then v_tok->'conditions' else '[]'::jsonb end,
        coalesce((v_tok->>'hidden')::boolean, false),
        coalesce((v_tok->>'locked')::boolean, false),
        v_tok_note
      );
      v_tok_count := v_tok_count + 1;
    end loop;
  end loop;

  -- Pass 2: Atomically rewrite PinItem.targetMapId and sanitize non-UUID noteId across imported scenes
  foreach v_rewrite_scene_id in array v_imported_ids
  loop
    select pins into v_orig_pins
    from private.tactical_map_scene_bodies
    where scene_id = v_rewrite_scene_id;

    v_new_pins := '[]'::jsonb;
    for v_pin in select * from jsonb_array_elements(coalesce(v_orig_pins, '[]'::jsonb))
    loop
      if jsonb_typeof(v_pin) <> 'object' then
        continue;
      end if;
      if v_pin ? 'targetMapId' then
        v_pin_target := nullif(btrim(coalesce(v_pin->>'targetMapId', '')), '');
        if v_pin_target is not null and v_id_map ? v_pin_target then
          v_mapped_target := v_id_map ->> v_pin_target;
          v_pin := jsonb_set(v_pin, '{targetMapId}', to_jsonb(v_mapped_target), true);
        elsif v_pin_target is not null and private.try_parse_uuid(v_pin_target) is null then
          v_pin := v_pin - 'targetMapId';
        end if;
      end if;
      if v_pin ? 'noteId' then
        v_pin_note := private.try_parse_uuid(v_pin->>'noteId');
        if v_pin_note is null then
          v_pin := v_pin - 'noteId';
        else
          v_pin := jsonb_set(v_pin, '{noteId}', to_jsonb(v_pin_note::text), true);
        end if;
      end if;
      v_new_pins := v_new_pins || jsonb_build_array(v_pin);
    end loop;

    update private.tactical_map_scene_bodies
    set pins = v_new_pins, updated_at = now()
    where scene_id = v_rewrite_scene_id;
  end loop;

  if v_imported_count > 0 and v_any_unlocked then
    perform private.bump_tactical_map_sync(p_campaign_id, null, true, false, false);
  end if;

  return jsonb_build_object(
    'idMap', v_id_map,
    'importedCount', v_imported_count,
    'skippedCount', v_skipped_count
  );
end;
$$;

revoke all on function public.import_legacy_tactical_maps(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.import_legacy_tactical_maps(uuid, jsonb) to authenticated;
