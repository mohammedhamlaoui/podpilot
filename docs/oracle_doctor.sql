-- Apply once to the dedicated Oracle PostgreSQL instance as its local administrator.
begin;
create role doctor_api login;
revoke create on schema public from public;
create table public.listing_analyses (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null,
 marketplace text not null check (marketplace in ('redbubble','teepublic')),
 original_title text not null,
 original_description text not null,
 original_tags text[] not null,
 overall_score smallint not null check (overall_score between 0 and 100),
 analysis_result jsonb not null,
 created_at timestamptz not null default now(),
 imported boolean not null default false
);
create index doctor_history on public.listing_analyses(user_id,created_at desc,id desc);
alter table public.listing_analyses enable row level security;
create policy doctor_owner on public.listing_analyses to doctor_api
 using (user_id = nullif(current_setting('doctor.owner', true),'')::uuid)
 with check (user_id = nullif(current_setting('doctor.owner', true),'')::uuid);
grant select,insert,delete on public.listing_analyses to doctor_api;
commit;
