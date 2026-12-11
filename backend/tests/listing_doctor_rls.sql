-- Run only against an empty, disposable PostgreSQL instance before the migration.
create role authenticated;
create role anon;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as
  $$ select current_setting('request.jwt.claim.sub')::uuid $$;
grant usage on schema auth to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),
                              ('00000000-0000-0000-0000-000000000002');

-- APPLY MIGRATION HERE

set role service_role;
insert into public.listing_analyses(user_id,marketplace,original_title,original_description,original_tags,overall_score,analysis_result)
values ('00000000-0000-0000-0000-000000000001','redbubble','Cat','Orange cat','{cat}',80,'{}'),
       ('00000000-0000-0000-0000-000000000002','teepublic','Dog','Brown dog','{dog}',70,'{}');
do $$ begin
  assert public.take_listing_doctor_attempt('client');
  assert public.take_listing_doctor_attempt('client');
  assert not public.take_listing_doctor_attempt('client');
  for i in 1..98 loop
    assert public.take_listing_doctor_attempt('other' || i);
  end loop;
  assert not public.take_listing_doctor_attempt('overbudget');
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
do $$ begin
  assert not has_table_privilege('anon','public.listing_analyses','select');
  assert not has_table_privilege('authenticated','public.listing_analyses','insert');
  assert not has_function_privilege('authenticated','public.take_listing_doctor_attempt(text)','execute');
  assert (select count(*) from public.listing_analyses) = 1;
  assert (select original_title from public.listing_analyses) = 'Cat';
  delete from public.listing_analyses;
  assert (select count(*) from public.listing_analyses) = 0;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.listing_analyses) = 1;
  assert (select original_title from public.listing_analyses) = 'Dog';
end $$;
