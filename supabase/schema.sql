-- Notebook sync: run this once in Supabase → SQL Editor → New query → Run.
-- Safe to run again; it only creates what's missing.
--
-- How it works: each device signs in anonymously (no email or password).
-- Typing a sync code on a device makes it a member of that code's "space".
-- The database only stores a hash of the code, never the code itself.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.members (
  user_id uuid not null references auth.users on delete cascade,
  space text not null,
  joined_at timestamptz not null default now(),
  primary key (user_id, space)
);

create sequence if not exists public.items_seq;

create table if not exists public.items (
  space text not null,
  id text not null,
  data jsonb,
  deleted boolean not null default false,
  updated_at bigint not null,          -- when the change was made (device clock, ms)
  seq bigint not null default nextval('public.items_seq'),  -- server order, for "what changed since"
  primary key (space, id)
);
create index if not exists items_space_seq on public.items (space, seq);

create or replace function public.items_bump_seq() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.seq := nextval('public.items_seq');
  return new;
end $$;

drop trigger if exists items_bump_seq on public.items;
create trigger items_bump_seq before update on public.items
  for each row execute function public.items_bump_seq();

create or replace function public.my_spaces() returns setof text
language sql stable security definer set search_path = '' as $$
  select space from public.members where user_id = auth.uid()
$$;

alter table public.members enable row level security;
alter table public.items enable row level security;

drop policy if exists "read own memberships" on public.members;
create policy "read own memberships" on public.members
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "read items in my spaces" on public.items;
create policy "read items in my spaces" on public.items
  for select to authenticated using (space in (select public.my_spaces()));

-- Writes only go through these two functions.

create or replace function public.join_space(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_space text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if length(trim(p_code)) < 12 then raise exception 'code too short'; end if;
  v_space := encode(extensions.digest('notebook:' || lower(trim(p_code)), 'sha256'), 'hex');
  insert into public.members (user_id, space) values (auth.uid(), v_space) on conflict do nothing;
  return v_space;
end $$;

create or replace function public.push_items(p_space text, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.members where user_id = auth.uid() and space = p_space) then
    raise exception 'not a member of this notebook';
  end if;
  insert into public.items (space, id, data, deleted, updated_at)
  select p_space, r->>'id', r->'data', coalesce((r->>'deleted')::boolean, false), (r->>'updated_at')::bigint
  from jsonb_array_elements(p_rows) r
  on conflict (space, id) do update
    set data = excluded.data, deleted = excluded.deleted, updated_at = excluded.updated_at
    where public.items.updated_at < excluded.updated_at;  -- newest change wins
end $$;

revoke all on function public.join_space(text) from public, anon;
revoke all on function public.push_items(text, jsonb) from public, anon;
grant execute on function public.join_space(text) to authenticated;
grant execute on function public.push_items(text, jsonb) to authenticated;

-- Live updates between devices.
do $$ begin
  alter publication supabase_realtime add table public.items;
exception when duplicate_object then null; end $$;

-- Photos: private bucket, one folder per notebook.
insert into storage.buckets (id, name, public) values ('photos', 'photos', false)
  on conflict (id) do nothing;

drop policy if exists "notebook photos read" on storage.objects;
create policy "notebook photos read" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] in (select public.my_spaces()));

drop policy if exists "notebook photos write" on storage.objects;
create policy "notebook photos write" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] in (select public.my_spaces()));

drop policy if exists "notebook photos update" on storage.objects;
create policy "notebook photos update" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] in (select public.my_spaces()));
-- Short, temporary codes for linking a new device. Run once in Supabase → SQL Editor.
-- A synced device asks for a 6-digit code; a new device types it (or scans the QR)
-- within 10 minutes and receives the notebook's sync code. Each code works once.

create table if not exists public.link_codes (
  pin text primary key,
  sync_code text not null,
  created_by uuid not null,
  expires_at timestamptz not null
);
alter table public.link_codes enable row level security;  -- no policies: only the functions below touch it

create table if not exists public.link_failures (at timestamptz not null default now());
alter table public.link_failures enable row level security;

create or replace function public.create_link_code(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_space text; v_pin text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  v_space := encode(extensions.digest('notebook:' || lower(trim(p_code)), 'sha256'), 'hex');
  if not exists (select 1 from public.members where user_id = auth.uid() and space = v_space) then
    raise exception 'not a member of this notebook';
  end if;
  delete from public.link_codes where expires_at < now() or created_by = auth.uid();
  loop
    v_pin := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.link_codes where pin = v_pin);
  end loop;
  insert into public.link_codes (pin, sync_code, created_by, expires_at)
    values (v_pin, lower(trim(p_code)), auth.uid(), now() + interval '10 minutes');
  return v_pin;
end $$;

create or replace function public.redeem_link_code(p_pin text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.link_failures where at < now() - interval '10 minutes';
  -- Guessing protection: after too many wrong codes from anyone, pause linking briefly.
  if (select count(*) from public.link_failures) >= 30 then
    raise exception 'Too many wrong codes. Wait a few minutes and try again.';
  end if;
  delete from public.link_codes
    where pin = regexp_replace(p_pin, '\D', '', 'g') and expires_at > now()
    returning sync_code into v_code;
  if v_code is null then
    insert into public.link_failures default values;
    raise exception 'That code is wrong or has expired.';
  end if;
  return v_code;
end $$;

revoke all on function public.create_link_code(text) from public, anon;
revoke all on function public.redeem_link_code(text) from public, anon;
grant execute on function public.create_link_code(text) to authenticated;
grant execute on function public.redeem_link_code(text) to authenticated;
