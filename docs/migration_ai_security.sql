begin;

-- Only the API may acquire budgets. No user identifiers, tokens or prompts are stored.
create table public.ai_security_events (
  bucket text not null,
  expires_at timestamptz not null,
  lease uuid
);
alter table public.ai_security_events enable row level security;
revoke all on public.ai_security_events from public, anon, authenticated;
grant select,insert,delete on public.ai_security_events to service_role;
create index ai_security_bucket on public.ai_security_events(bucket,expires_at);
create index ai_security_expiry on public.ai_security_events(expires_at);
create index ai_security_lease on public.ai_security_events(lease) where lease is not null;

create function public.ai_security_gate(rules jsonb, lease_id uuid default null,
                                        release_only boolean default false)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  t timestamptz;
  rule jsonb;
  hits integer;
  oldest timestamptz;
  cooldown integer;
  k text;
begin
  if release_only then
    delete from public.ai_security_events where lease = lease_id;
    return '{}'::jsonb;
  end if;
  -- Short serialized transaction, never held during provider or network calls.
  perform pg_advisory_xact_lock(83409716);
  t := clock_timestamp();
  delete from public.ai_security_events where expires_at <= t;
  for rule in select * from jsonb_array_elements(rules) loop
    k := rule->>'bucket';
    select count(*) into hits from public.ai_security_events where bucket = k;
    select max(expires_at) into oldest from public.ai_security_events
      where bucket = 'pause:' || k;
    if oldest is not null then
      return jsonb_build_object('reason','cooldown','retry',ceil(extract(epoch from oldest-t)));
    end if;
    if hits >= (rule->>'limit')::int then
      cooldown := coalesce((rule->>'cooldown')::int,0);
      if cooldown > 0 then
        insert into public.ai_security_events values ('pause:' || k,t + make_interval(secs=>cooldown),null);
      end if;
      select min(expires_at) into oldest from public.ai_security_events where bucket = k;
      return jsonb_build_object('reason',rule->>'name',
         'retry',greatest(cooldown,ceil(extract(epoch from oldest-t))));
    end if;
  end loop;
  for rule in select * from jsonb_array_elements(rules) loop
    if coalesce((rule->>'check_only')::boolean,false) then continue; end if;
    insert into public.ai_security_events values
      (rule->>'bucket',t + make_interval(secs=>(rule->>'seconds')::int),
       case when (rule->>'leased')::boolean then lease_id else null end);
  end loop;
  return '{}'::jsonb;
end;
$$;
revoke all on function public.ai_security_gate(jsonb,uuid,boolean) from public,anon,authenticated;
grant execute on function public.ai_security_gate(jsonb,uuid,boolean) to service_role;

-- Retain the same guest defaults, counters and UTC boundaries.
create function public.ai_guest_attempt(client_key text, ip_cap integer, total_cap integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  today date := (now() at time zone 'UTC')::date;
begin
  perform pg_advisory_xact_lock(83409715);
  delete from public.listing_doctor_usage where day_key < today;
  if exists (select from public.listing_doctor_usage where day_key=today and
    ((bucket='all' and attempts>=total_cap) or (bucket=client_key and attempts>=ip_cap)))
  then return false; end if;
  insert into public.listing_doctor_usage as u values (today,'all',1),(today,client_key,1)
    on conflict (day_key,bucket) do update set attempts=u.attempts+1;
  return true;
end;
$$;
revoke all on function public.ai_guest_attempt(text,integer,integer) from public,anon,authenticated;
grant execute on function public.ai_guest_attempt(text,integer,integer) to service_role;
commit;
