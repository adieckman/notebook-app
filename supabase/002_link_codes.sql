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
