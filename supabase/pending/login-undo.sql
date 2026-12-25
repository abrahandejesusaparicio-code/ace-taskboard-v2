-- Undoes login.sql: the board can be read and changed again by anyone with the app's public key, as
-- before. Only for going back to the first Ace Taskboard. No row is touched.

begin;

do $$
declare
  t text;
begin
  foreach t in array array['subjects', 'tasks', 'courses', 'schedule_entries', 'schedule_profile', 'sync_status', 'physics_labs', 'lab_tasks'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists "own rows" on public.%I', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t) then
      execute format('create policy "open again" on public.%I for all using (true) with check (true)', t);
    end if;
    execute format('grant all on public.%I to anon, authenticated, service_role', t);
    if t not in ('physics_labs', 'lab_tasks') then
      execute format('alter table public.%I alter column user_id set default %L', t, (select owner from private.board));
    end if;
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';
