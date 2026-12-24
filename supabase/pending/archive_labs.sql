-- NOT APPLIED. It lives outside migrations/ so that no command runs it on its own.
--
-- The Labs section no longer exists. This keeps every row: its two tables move to a
-- private schema that the app's public key can't reach. Run it only after the first Ace
-- Taskboard is no longer in use, because that one still reads them.
--
-- To bring them back:
--   alter table archive.physics_labs set schema public;
--   alter table archive.lab_tasks set schema public;

begin;

create schema if not exists archive;
revoke all on schema archive from public, anon, authenticated;

do $$
begin
  if to_regclass('public.lab_tasks') is not null then
    alter table public.lab_tasks set schema archive;
  end if;
  if to_regclass('public.physics_labs') is not null then
    alter table public.physics_labs set schema archive;
  end if;
end $$;

commit;
