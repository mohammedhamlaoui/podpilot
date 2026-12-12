begin;
alter table listing_analyses add column if not exists design_id text;
alter table listing_analyses add column if not exists image_revision text;
create index if not exists doctor_design_history on listing_analyses
 (user_id,design_id,created_at desc,id desc) where design_id is not null;
commit;
