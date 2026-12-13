-- Initial migration for the public US RSS cache. Apply once.
begin;
create table public.pod_trend_sources (
  id text primary key check (id='google'),
  country text not null check (country='US'),
  source_url text not null,
  last_success timestamptz,
  last_attempt timestamptz,
  failed boolean not null default false
);
insert into public.pod_trend_sources(id,country,source_url)
values ('google','US','https://trends.google.com/trending/rss?geo=US');

create table public.pod_trends (
  id uuid primary key default gen_random_uuid(),
  source text not null references public.pod_trend_sources,
  term_key text not null,
  first_seen date not null,
  last_seen date not null,
  appearances integer not null default 1,
  unique(source,term_key)
);
create table public.pod_trend_observations (
  trend_id uuid references public.pod_trends,
  snapshot_day date not null,
  fetched_at timestamptz not null default now(),
  published_at timestamptz not null,
  term text not null check (length(term) between 1 and 200),
  traffic text,
  news jsonb not null check (jsonb_typeof(news)='array'),
  category text,
  keyword text,
  primary key(trend_id,snapshot_day)
);
create index pod_observations_day on public.pod_trend_observations(snapshot_day desc);
alter table public.pod_trend_sources enable row level security;
alter table public.pod_trends enable row level security;
alter table public.pod_trend_observations enable row level security;
revoke all on public.pod_trend_sources,public.pod_trends,public.pod_trend_observations from public,anon,authenticated;
grant select,update on public.pod_trend_sources to service_role;
grant select,insert,update on public.pod_trends to service_role;
grant select,insert on public.pod_trend_observations to service_role;

create function public.claim_pod_refresh() returns boolean
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  update pod_trend_sources set last_attempt=now()
    where id='google' and (last_attempt is null or
      (last_attempt at time zone 'UTC')::date < (now() at time zone 'UTC')::date);
  return found;
end $$;

create function public.save_pod_snapshot(entries jsonb) returns integer
language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  today date := (now() at time zone 'UTC')::date;
  saved integer;
begin
  if entries is null or jsonb_array_length(entries) not between 1 and 500 then
    raise exception 'Invalid daily snapshot';
  end if;
  update pod_trend_sources set last_success=now(), failed=false where id='google'
    and (last_success is null or (last_success at time zone 'UTC')::date < today);
  if not found then return 0; end if;
  with incoming as (
    select * from jsonb_to_recordset(entries) as r(term_key text,term text,published_at timestamptz,
      traffic text, news jsonb, category text, keyword text)
  ), saved_terms as (
    insert into pod_trends(source,term_key,first_seen,last_seen)
      select 'google',term_key,today,today from incoming
    on conflict (source,term_key) do update set
      last_seen=today, appearances=pod_trends.appearances+1
    returning id,term_key
  )
  insert into pod_trend_observations(trend_id,snapshot_day,published_at,term,traffic,news,category,keyword)
    select id,today,published_at,term,traffic,news,category,keyword
    from incoming join saved_terms using(term_key);
  get diagnostics saved = row_count;
  return saved;
end $$;

create function public.read_pod_snapshot(span_days integer, selected_category text, selected_id uuid)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  with meta as (
    select *, (last_success at time zone 'UTC')::date as latest from pod_trend_sources where id='google'
  ), matches as (
    select t.id,t.first_seen,t.appearances,max(o.snapshot_day) as last_seen,
      jsonb_agg(to_jsonb(o)-'trend_id' order by o.snapshot_day desc) as history
    from pod_trend_observations o join pod_trends t on t.id=o.trend_id cross join meta
    where o.snapshot_day between meta.latest - (span_days-1) and meta.latest
      and span_days in (1,7,30,90) and o.category is not null and o.keyword is not null
      and (selected_id is null or t.id=selected_id)
      and (selected_category is null or o.category=selected_category)
    group by t.id order by last_seen desc,t.term_key limit 60
  )
  select jsonb_build_object('last_success',last_success,'failed',failed,'country',country,
    'source_url',source_url,'snapshot_day',latest,
    'items',coalesce((select jsonb_agg(to_jsonb(m) order by m.last_seen desc,m.history->0->>'term')
      from matches m),'[]'::jsonb)) from meta
$$;
revoke all on function public.claim_pod_refresh(),public.save_pod_snapshot(jsonb),
  public.read_pod_snapshot(integer,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_pod_refresh(),public.save_pod_snapshot(jsonb),
  public.read_pod_snapshot(integer,text,uuid) to service_role;
commit;
