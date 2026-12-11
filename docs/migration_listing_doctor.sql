begin;

create table public.listing_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  marketplace text not null check (marketplace in ('redbubble','teepublic')),
  original_title text not null,
  original_description text not null,
  original_tags text[] not null,
  overall_score smallint not null check (overall_score between 0 and 100),
  analysis_result jsonb not null,
  created_at timestamptz not null default now()
);
create index listing_analyses_history on public.listing_analyses(user_id, created_at desc, id desc);
alter table public.listing_analyses enable row level security;
revoke all on public.listing_analyses from public, anon, authenticated;
grant select, delete on public.listing_analyses to authenticated;
grant select, insert, delete on public.listing_analyses to service_role;
create policy read_own_analysis on public.listing_analyses for select to authenticated
  using ((select auth.uid()) = user_id);
create policy delete_own_analysis on public.listing_analyses for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Service only. Serialize the daily budget across API workers.
create table public.listing_doctor_usage (
  day_key date not null,
  bucket text not null,
  attempts integer not null,
  primary key(day_key, bucket)
);
alter table public.listing_doctor_usage enable row level security;
revoke all on public.listing_doctor_usage from public, anon, authenticated;
grant select, insert, update, delete on public.listing_doctor_usage to service_role;

create function public.take_listing_doctor_attempt(client_key text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  today date := (now() at time zone 'UTC')::date;
begin
  perform pg_advisory_xact_lock(83409715);
  delete from public.listing_doctor_usage where day_key < today;
  if exists (select from public.listing_doctor_usage where day_key = today and
    ((bucket = 'all' and attempts >= 100) or (bucket = client_key and attempts >= 2)))
  then return false; end if;
  insert into public.listing_doctor_usage as u values (today, 'all', 1), (today, client_key, 1)
    on conflict (day_key, bucket) do update set attempts = u.attempts + 1;
  return true;
end;
$$;
revoke all on function public.take_listing_doctor_attempt(text) from public, anon, authenticated;
grant execute on function public.take_listing_doctor_attempt(text) to service_role;
commit;
