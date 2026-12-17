-- Phase 1 Realtime governance: room-scoped delete signals replacing unfiltered
-- cross-room DELETE listeners on notes, note_links, and campaign_sheets.

create table if not exists public.room_delete_signals (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  notes_del_rev int not null default 0,
  links_del_rev int not null default 0,
  sheets_del_rev int not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.room_delete_signals enable row level security;

drop policy if exists room_delete_signals_select on public.room_delete_signals;
create policy room_delete_signals_select
  on public.room_delete_signals
  for select
  to authenticated
  using (private.is_member(campaign_id));

revoke all on table public.room_delete_signals from public, anon, authenticated;
grant select on table public.room_delete_signals to authenticated;
grant all on table public.room_delete_signals to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'room_delete_signals'
    ) then
      alter publication supabase_realtime add table public.room_delete_signals;
    end if;
  end if;
end;
$$;

create or replace function private.bump_notes_delete_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.campaigns
    where id = old.campaign_id
  ) then
    return old;
  end if;

  insert into public.room_delete_signals(campaign_id, notes_del_rev, updated_at)
  values (old.campaign_id, 1, now())
  on conflict (campaign_id) do update
    set notes_del_rev = public.room_delete_signals.notes_del_rev + 1,
        updated_at = now();

  return old;
end;
$$;

create or replace function private.bump_links_delete_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.campaigns
    where id = old.campaign_id
  ) then
    return old;
  end if;

  insert into public.room_delete_signals(campaign_id, links_del_rev, updated_at)
  values (old.campaign_id, 1, now())
  on conflict (campaign_id) do update
    set links_del_rev = public.room_delete_signals.links_del_rev + 1,
        updated_at = now();

  return old;
end;
$$;

create or replace function private.bump_sheets_delete_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.visibility = 'gm_only' then
    return old;
  end if;

  if not exists (
    select 1
    from public.campaigns
    where id = old.campaign_id
  ) then
    return old;
  end if;

  insert into public.room_delete_signals(campaign_id, sheets_del_rev, updated_at)
  values (old.campaign_id, 1, now())
  on conflict (campaign_id) do update
    set sheets_del_rev = public.room_delete_signals.sheets_del_rev + 1,
        updated_at = now();

  return old;
end;
$$;

revoke all on function private.bump_notes_delete_signal() from public, anon, authenticated;
revoke all on function private.bump_links_delete_signal() from public, anon, authenticated;
revoke all on function private.bump_sheets_delete_signal() from public, anon, authenticated;

drop trigger if exists trg_notes_delete_signal on public.notes;
create trigger trg_notes_delete_signal
  after delete on public.notes
  for each row
  execute function private.bump_notes_delete_signal();

drop trigger if exists trg_note_links_delete_signal on public.note_links;
create trigger trg_note_links_delete_signal
  after delete on public.note_links
  for each row
  execute function private.bump_links_delete_signal();

drop trigger if exists trg_campaign_sheets_delete_signal on public.campaign_sheets;
create trigger trg_campaign_sheets_delete_signal
  after delete on public.campaign_sheets
  for each row
  execute function private.bump_sheets_delete_signal();
