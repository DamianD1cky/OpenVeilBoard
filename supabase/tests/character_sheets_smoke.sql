begin;
set local statement_timeout = '30s';

create temporary table sheet_smoke_state(key text primary key, value uuid);
grant all on sheet_smoke_state to authenticated, anon;

create function pg_temp.assert_true(p_condition boolean, p_message text)
returns void language plpgsql as $$
begin
  if p_condition is distinct from true then
    raise exception 'SHEET_SMOKE_FAILED: %', p_message;
  end if;
end;
$$;
grant execute on function pg_temp.assert_true(boolean, text) to authenticated, anon;

select pg_temp.assert_true(
  (select not public and file_size_limit = 1572864
   from storage.buckets where id = 'campaign-portraits'),
  'campaign-portraits bucket is private and capped at 1.5 MB'
);
select pg_temp.assert_true(
  not has_table_privilege('authenticated', 'public.campaign_sheets', 'INSERT,UPDATE,DELETE'),
  'authenticated cannot write campaign_sheets directly'
);
select pg_temp.assert_true(
  not has_table_privilege('anon', 'public.campaign_sheets', 'SELECT'),
  'anon cannot read campaign_sheets directly'
);
select pg_temp.assert_true(
  not has_table_privilege('authenticated', 'private.campaign_sheet_secrets', 'SELECT,INSERT,UPDATE,DELETE'),
  'authenticated cannot access private.campaign_sheet_secrets'
);

update private.runtime set business_writes = true where singleton;

insert into auth.users(id, email, is_anonymous, raw_user_meta_data) values
  ('c5e10000-0000-4000-8000-000000000001', 'sheet-gm@gm.local', false, '{}'),
  ('c5e10000-0000-4000-8000-000000000002', 'sheet-p1@gm.local', false, '{}'),
  ('c5e10000-0000-4000-8000-000000000003', 'sheet-p2@gm.local', false, '{}'),
  ('c5e10000-0000-4000-8000-000000000004', 'sheet-obs@gm.local', false, '{}');

select set_config('request.jwt.claim.sub', 'c5e10000-0000-4000-8000-000000000001', true),
       set_config('request.jwt.claims', '{"sub":"c5e10000-0000-4000-8000-000000000001","is_anonymous":false}', true);
set local role authenticated;
insert into sheet_smoke_state select 'gm', id from public.ensure_actor();
select public.request_gm_access();
reset role;

update public.gm_access set status = 'approved'
where user_id = (select value from sheet_smoke_state where key = 'gm');

select set_config('request.jwt.claim.sub', 'c5e10000-0000-4000-8000-000000000002', true),
       set_config('request.jwt.claims', '{"sub":"c5e10000-0000-4000-8000-000000000002","is_anonymous":false}', true);
set local role authenticated;
insert into sheet_smoke_state select 'p1', id from public.ensure_actor();
reset role;

select set_config('request.jwt.claim.sub', 'c5e10000-0000-4000-8000-000000000003', true),
       set_config('request.jwt.claims', '{"sub":"c5e10000-0000-4000-8000-000000000003","is_anonymous":false}', true);
set local role authenticated;
insert into sheet_smoke_state select 'p2', id from public.ensure_actor();
reset role;

select set_config('request.jwt.claim.sub', 'c5e10000-0000-4000-8000-000000000004', true),
       set_config('request.jwt.claims', '{"sub":"c5e10000-0000-4000-8000-000000000004","is_anonymous":false}', true);
set local role authenticated;
insert into sheet_smoke_state select 'obs', id from public.ensure_actor();
reset role;

select set_config('request.jwt.claim.sub', 'c5e10000-0000-4000-8000-000000000001', true),
       set_config('request.jwt.claims', '{"sub":"c5e10000-0000-4000-8000-000000000001","is_anonymous":false}', true);
set local role authenticated;
insert into sheet_smoke_state
select 'room', id from public.create_campaign('角色卡烟测', 'GM', '主持人');
reset role;

insert into public.campaign_members(campaign_id, user_id, role, character_name, job_title)
values
  ((select value from sheet_smoke_state where key = 'room'), (select value from sheet_smoke_state where key = 'p1'), 'player', '侦探甲', '私家侦探'),
  ((select value from sheet_smoke_state where key = 'room'), (select value from sheet_smoke_state where key = 'p2'), 'player', '记者乙', '调查记者'),
  ((select value from sheet_smoke_state where key = 'room'), (select value from sheet_smoke_state where key = 'obs'), 'observer', '旁观丙', '记录员');

insert into sheet_smoke_state
select 'crew', id from public.campaign_sheets
where campaign_id = (select value from sheet_smoke_state where key = 'room') and kind = 'crew';

insert into sheet_smoke_state
select 'p1_pc', id from public.campaign_sheets
where campaign_id = (select value from sheet_smoke_state where key = 'room')
  and kind = 'pc'
  and owner_user_id = (select value from sheet_smoke_state where key = 'p1');

select set_config('request.jwt.claim.sub', 'c5e10000-0000-4000-8000-000000000001', true),
       set_config('request.jwt.claims', '{"sub":"c5e10000-0000-4000-8000-000000000001","is_anonymous":false}', true);
set local role authenticated;
do $gm_flow$
declare
  room_id uuid := (select value from sheet_smoke_state where key = 'room');
  p1_id uuid := (select value from sheet_smoke_state where key = 'p1');
  p1_pc uuid := (select value from sheet_smoke_state where key = 'p1_pc');
  crew_id uuid := (select value from sheet_smoke_state where key = 'crew');
  created jsonb;
  danger_id uuid;
  secret_portrait text;
  revealed jsonb;
  updated jsonb;
  hidden jsonb;
  extra_pc uuid;
  swapped jsonb;
  patched jsonb;
  conflict jsonb;
begin
  created := public.create_campaign_sheet(
    room_id,
    'danger',
    'gm_only',
    '迷雾屠夫',
    '{"intro":"真身隐藏在码头","threatTag":"幕后黑手"}'::jsonb,
    '{"generic_attributes":{"items":{"atk":{"label":"攻击","value":3,"v":1}}}}'::jsonb,
    '{"gmNotes":"弱点是银器"}'::jsonb,
    '{}'::jsonb
  );
  danger_id := (created -> 'sheet' ->> 'id')::uuid;
  insert into sheet_smoke_state values ('danger', danger_id);
  perform pg_temp.assert_true(
    created -> 'sheet' ->> 'name' = '未公开档案',
    'gm_only public name must be redacted'
  );
  secret_portrait := room_id::text || '/sheet-' || danger_id::text || '/11111111-1111-4111-8111-111111111111.webp';
  insert into storage.objects(bucket_id, name, owner_id)
  values ('campaign-portraits', secret_portrait, 'c5e10000-0000-4000-8000-000000000001');
  perform public.upsert_campaign_sheet_secret(
    danger_id,
    secret_portrait,
    created -> 'sheet' -> 'secretOverlay' -> 'secretCore',
    created -> 'sheet' -> 'secretOverlay' -> 'secretModules'
  );
  revealed := public.reveal_campaign_sheet(danger_id, 'revealed', array['name','portrait','intro','threatTag','modules']);
  perform pg_temp.assert_true(
    revealed -> 'sheet' ->> 'name' = '迷雾屠夫'
      and revealed -> 'sheet' ->> 'portraitPath' = secret_portrait
      and not ((revealed -> 'sheet' -> 'coreData') ? 'gmNotes'),
    'reveal promotes whitelisted fields without leaking gmNotes'
  );
  updated := public.upsert_campaign_sheet_core(
    danger_id,
    '迷雾屠夫（现形）',
    secret_portrait,
    '{"intro":"已在码头现身","threatTag":"高危"}'::jsonb,
    (revealed -> 'sheet' ->> 'version')::int
  );
  hidden := public.reveal_campaign_sheet(danger_id, 'gm_only', array[]::text[]);
  perform pg_temp.assert_true(
    hidden -> 'sheet' ->> 'name' = '未公开档案'
      and hidden -> 'secretOverlay' -> 'secretCore' ->> 'name' = '迷雾屠夫（现形）'
      and hidden -> 'secretOverlay' -> 'secretCore' ->> 'gmNotes' = '弱点是银器',
    're-hiding preserves revealed edits and private gmNotes'
  );
  extra_pc := (public.create_campaign_sheet(room_id, 'pc', 'revealed', '替补调查员') -> 'sheet' ->> 'id')::uuid;
  swapped := public.assign_campaign_sheet_owner(extra_pc, p1_id);
  perform pg_temp.assert_true(
    (swapped ->> 'clearedSheetId')::uuid = p1_pc,
    'assign_campaign_sheet_owner atomically clears previous PC owner'
  );
  perform public.assign_campaign_sheet_owner(p1_pc, p1_id);
  perform public.delete_campaign_sheet(extra_pc);
  patched := public.patch_campaign_sheet_module(
    crew_id,
    'generic_attributes',
    '[{"op":"upsert_item","itemId":"clocks","fields":{"label":"线索池","value":1},"expectedItemVersion":null}]'::jsonb
  );
  perform pg_temp.assert_true((patched ->> 'ok')::boolean, 'crew item insert succeeds');
  patched := public.patch_campaign_sheet_module(
    crew_id,
    'generic_attributes',
    '[{"op":"delta_value","itemId":"clocks","delta":2}]'::jsonb
  );
  perform pg_temp.assert_true(
    (patched -> 'sheet' -> 'modules' -> 'generic_attributes' -> 'items' -> 'clocks' ->> 'value')::int = 3,
    'delta_value accumulates numerically'
  );
  conflict := public.patch_campaign_sheet_module(
    crew_id,
    'generic_attributes',
    '[{"op":"upsert_item","itemId":"clocks","fields":{"label":"旧版本"},"expectedItemVersion":1}]'::jsonb
  );
  perform pg_temp.assert_true(
    (conflict ->> 'ok')::boolean = false and (conflict ->> 'status')::int = 409,
    'stale per-item version returns HTTP 200 409 envelope'
  );
end;
$gm_flow$;
reset role;

select set_config('request.jwt.claim.sub', 'c5e10000-0000-4000-8000-000000000002', true),
       set_config('request.jwt.claims', '{"sub":"c5e10000-0000-4000-8000-000000000002","is_anonymous":false}', true);
set local role authenticated;
select pg_temp.assert_true(
  not exists (
    select 1 from public.campaign_sheets
    where id = (select value from sheet_smoke_state where key = 'danger')
  ),
  'player cannot see gm_only sheet via RLS'
);
select pg_temp.assert_true(
  (select count(*) from storage.objects where bucket_id = 'campaign-portraits'
     and name like (select value from sheet_smoke_state where key = 'room')::text || '/%') = 0,
  'player cannot read hidden secret portrait'
);
reset role;

select set_config('request.jwt.claim.sub', 'c5e10000-0000-4000-8000-000000000004', true),
       set_config('request.jwt.claims', '{"sub":"c5e10000-0000-4000-8000-000000000004","is_anonymous":false}', true);
set local role authenticated;
do $observer_check$
declare
  room_id uuid := (select value from sheet_smoke_state where key = 'room');
  crew_id uuid := (select value from sheet_smoke_state where key = 'crew');
begin
  begin
    insert into storage.objects(bucket_id, name, owner_id)
    values ('campaign-media', room_id::text || '/note-obs-denied.png', 'c5e10000-0000-4000-8000-000000000004');
    raise exception 'OBSERVER_MEDIA_ALLOWED';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects(bucket_id, name, owner_id)
    values (
      'campaign-portraits',
      room_id::text || '/sheet-' || crew_id::text || '/22222222-2222-4222-8222-222222222222.webp',
      'c5e10000-0000-4000-8000-000000000004'
    );
    raise exception 'OBSERVER_PORTRAIT_ALLOWED';
  exception when insufficient_privilege then null;
  end;
end;
$observer_check$;
reset role;

select set_config('request.jwt.claim.sub', '', true),
       set_config('request.jwt.claims', '{}', true);
set local role anon;
do $anon_check$
declare
  room_id uuid := (select value from sheet_smoke_state where key = 'room');
begin
  begin
    perform public.get_campaign_sheets(room_id);
    raise exception 'ANON_ALLOWED';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.assert_true(
    (select count(*) from storage.objects where bucket_id = 'campaign-portraits') = 0,
    'anon sees zero campaign-portraits rows'
  );
end;
$anon_check$;
reset role;

select set_config('request.jwt.claim.sub', 'c5e10000-0000-4000-8000-000000000001', true),
       set_config('request.jwt.claims', '{"sub":"c5e10000-0000-4000-8000-000000000001","is_anonymous":false}', true);
set local role authenticated;
do $quota_check$
declare
  room_id uuid := (select value from sheet_smoke_state where key = 'room');
  crew_id uuid := (select value from sheet_smoke_state where key = 'crew');
  idx int;
  existing_sheets int;
begin
  select count(*) into existing_sheets from public.campaign_sheets where campaign_id = room_id;
  for idx in (existing_sheets + 1)..60 loop
    perform public.create_campaign_sheet(room_id, 'npc', 'revealed', 'NPC-' || idx::text);
  end loop;
  begin
    perform public.create_campaign_sheet(room_id, 'npc', 'revealed', 'NPC-61');
    raise exception 'SHEET_QUOTA_NOT_ENFORCED';
  exception when raise_exception then
    if sqlerrm <> 'SHEET_QUOTA_EXCEEDED' then raise; end if;
  end;
  for idx in 2..80 loop
    insert into storage.objects(bucket_id, name, owner_id)
    values (
      'campaign-portraits',
      room_id::text || '/sheet-' || crew_id::text || '/33333333-3333-4333-8333-' || lpad(idx::text, 12, '0') || '.webp',
      'c5e10000-0000-4000-8000-000000000001'
    );
  end loop;
  begin
    insert into storage.objects(bucket_id, name, owner_id)
    values (
      'campaign-portraits',
      room_id::text || '/sheet-' || crew_id::text || '/33333333-3333-4333-8333-000000000081.webp',
      'c5e10000-0000-4000-8000-000000000001'
    );
    raise exception 'PORTRAIT_QUOTA_NOT_ENFORCED';
  exception when insufficient_privilege then null;
  end;
end;
$quota_check$;
reset role;

rollback;
select 'passed; character sheets smoke test writes rolled back' as smoke;
