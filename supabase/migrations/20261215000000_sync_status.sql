-- The last Moodle sync (scripts/sorter.ts and /api/moodle/sync write it; the board's
-- "Sync Status" card reads it). One row, id = 'moodle'. Additive only.
create table if not exists sync_status (
  id text primary key,
  last_run_at timestamptz not null default now(),
  ok boolean not null default true,
  summary text not null default ''
);

alter table sync_status enable row level security;
-- Nothing private in it: a time, ok/failed and a short summary.
drop policy if exists "sync_status readable" on sync_status;
create policy "sync_status readable" on sync_status for select using (true);
-- The native app runs the sync itself with the anon key (like every other table here).
drop policy if exists "sync_status writable" on sync_status;
create policy "sync_status writable" on sync_status for all using (true) with check (true);

alter publication supabase_realtime add table sync_status;
