-- Historical Supabase upgrade only. Skip for server-local SQLite.
-- Apply after migration_pod_trends.sql. Preserve existing trend IDs and sightings.
begin;
alter table public.pod_trend_sources drop constraint pod_trend_sources_id_check;
alter table public.pod_trend_sources add constraint pod_trend_sources_id_check
  check (id in ('google','wiki','calendar'));
alter table public.pod_trend_sources add column period date, add column events jsonb;
update public.pod_trend_sources set period=(last_success at time zone 'UTC')::date where id='google';
insert into public.pod_trend_sources(id,country,source_url) values
 ('wiki','US','https://wikimedia.org/api/rest_v1/metrics/pageviews/top-per-country/US/all-access/'),
 ('calendar','US','https://date.nager.at/api/v3/PublicHolidays/');
alter table public.pod_trend_observations drop constraint pod_trend_observations_pkey;
alter table public.pod_trend_observations add primary key(trend_id,fetched_at),
 add column views_ceil integer check(views_ceil>0), add column article_url text,
 alter column published_at drop not null;
create index pod_recent on public.pod_trend_observations(fetched_at desc);

create function public.claim_pod_hour(provider text) returns boolean
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  update pod_trend_sources set last_attempt=now()
    where id=provider and (last_attempt is null or last_attempt < date_trunc('hour',now()))
      and (provider<>'calendar' or last_success is null or last_success<date_trunc('day',now()))
      and (provider<>'wiki' or period is null or period<(now() at time zone 'UTC')::date-1);
  return found;
end $$;

create function public.save_pod_batch(provider text, observed_day date, entries jsonb) returns integer
language plpgsql security invoker set search_path=public,pg_temp as $$
declare saved integer;
begin
  if entries is null or jsonb_array_length(entries) not between 1 and 1000 or observed_day is null then
    raise exception 'Missing or invalid source data';
  end if;
  update pod_trend_sources set last_success=now(), period=observed_day, failed=false,
    events=case when provider='calendar' then entries else events end
    where id=provider and (last_success is null or last_success < date_trunc('hour',now()))
      and (provider<>'wiki' or period is null or period<observed_day);
  if not found then return 0; end if;
  if provider='calendar' then return jsonb_array_length(entries); end if;
  with incoming as (
    select * from jsonb_to_recordset(entries) as r(term_key text,term text,published_at timestamptz,
      traffic text, news jsonb, category text, keyword text, views_ceil integer, article_url text)
  ), saved_terms as (
    insert into pod_trends(source,term_key,first_seen,last_seen)
      select provider,term_key,observed_day,observed_day from incoming
    on conflict (source,term_key) do update set
      last_seen=excluded.last_seen, appearances=pod_trends.appearances+1
    returning id,term_key
  )
  insert into pod_trend_observations(trend_id,snapshot_day,published_at,term,traffic,news,category,keyword,views_ceil,article_url)
    select id,observed_day,published_at,term,traffic,news,category,keyword,views_ceil,article_url
    from incoming join saved_terms using(term_key);
  get diagnostics saved = row_count;
  return saved;
end $$;

create function public.pod_feed(provider text, span_days integer, selected_category text,
  selected_id uuid, only_matches boolean, page_offset integer)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
 with meta as (
   select * from pod_trend_sources where id=provider
 ), recent as (
   select distinct on (o.trend_id) o.trend_id,o.fetched_at
   from pod_trend_observations o join pod_trends t on t.id=o.trend_id join meta m on t.source=m.id
   where ((span_days=0 and o.fetched_at=m.last_success) or
     (span_days in (1,7,30,90) and o.snapshot_day between m.period-(span_days-1) and m.period))
     and (selected_id is null or t.id=selected_id)
   order by o.trend_id, o.fetched_at desc
 ), filtered as (
   select t.id,t.first_seen,t.appearances,o.fetched_at,o.category,o.term
   from recent r join pod_trends t on t.id=r.trend_id join pod_trend_observations o using(trend_id,fetched_at)
   where (selected_category is null or o.category=selected_category)
 ), page as (
   select * from filtered where not only_matches or category is not null
   order by fetched_at desc,term,id limit 24 offset page_offset
 ), records as (
   select p.*, (select jsonb_agg(to_jsonb(o)-'trend_id' order by o.fetched_at desc)
     from pod_trend_observations o where o.trend_id=p.id and
       ((selected_id is null and o.fetched_at=p.fetched_at) or
        (selected_id is not null and o.snapshot_day >= m.period-(span_days-1)))) as history
   from page p cross join meta m
 )
 select jsonb_build_object('last_success',last_success,'failed',failed,'country',country,
   'source_url',source_url,'snapshot_day',period,'events',events,
   'total',(select count(*) from filtered),
   'matches',(select count(*) from filtered where category is not null),
   'new_topics',(select count(*) from filtered where appearances=1),
   'items',coalesce((select jsonb_agg(to_jsonb(r) order by r.fetched_at desc,r.term,r.id)
      from records r),'[]'::jsonb)) from meta
$$;
revoke all on function public.claim_pod_hour(text),public.save_pod_batch(text,date,jsonb),
 public.pod_feed(text,integer,text,uuid,boolean,integer) from public,anon,authenticated;
grant execute on function public.claim_pod_hour(text),public.save_pod_batch(text,date,jsonb),
 public.pod_feed(text,integer,text,uuid,boolean,integer) to service_role;
commit;
