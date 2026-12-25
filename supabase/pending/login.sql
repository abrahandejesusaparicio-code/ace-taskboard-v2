-- NOT APPLIED. It lives outside migrations/ so that no command runs it on its own.
--
-- It closes the board: whoever wants to see it has to sign in, and sees only their own rows.
-- Until then, anyone with the app's public key can read and change everything.
--
-- 1. Create your account first: "Crear cuenta" in the app, and confirm the email.
-- 2. Write that email below, where it says `mine`, and run the whole file in Supabase's SQL editor.
--    If something isn't as expected, it says so and changes nothing. Running it twice is fine.
-- 3. The table at the end says what can still be read without signing in: it should be nothing.
--
-- No row is deleted or modified: the ones there are now become yours. The first Ace Taskboard and
-- its website can't sign in, so from then on they don't see the board. login-undo.sql opens it again.

begin;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- Whose board this is. What the organizer writes from the computer goes to them.
create table if not exists private.board (
  id boolean primary key default true check (id),
  owner uuid not null references auth.users (id)
);
alter table private.board enable row level security;

do $$
declare
  mine text := 'tu-correo@ejemplo.com';
  account uuid;
begin
  if exists (select 1 from private.board) then return; end if;
  select id into account from auth.users where lower(email) = lower(trim(mine)) and email_confirmed_at is not null;
  if account is null then
    raise exception 'No hay ninguna cuenta confirmada con el correo %. Créala en la app, confírmala y vuelve a ejecutar esto. No se cambió nada.', mine;
  end if;
  insert into private.board (owner) values (account);
end $$;

-- A new row belongs to whoever writes it, or to the owner when it's the organizer.
create or replace function private.whose() returns uuid
language sql stable security definer set search_path = '' as
$$ select coalesce((select auth.uid()), (select owner from private.board)) $$;
revoke all on function private.whose() from public, anon;
grant execute on function private.whose() to authenticated, service_role;

-- The website asks this before spending the owner's AI key or reading their Moodle.
create or replace function public.is_board_owner() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from private.board where owner = (select auth.uid())) $$;
revoke all on function public.is_board_owner() from public, anon;
grant execute on function public.is_board_owner() to authenticated;

-- And the organizer, so as not to touch anyone else's rows: its key sees them all.
create or replace function public.board_owner() returns uuid
language sql stable security definer set search_path = '' as
$$ select owner from private.board $$;
revoke all on function public.board_owner() from public, anon, authenticated;
grant execute on function public.board_owner() to service_role;

do $$
declare
  account uuid := (select owner from private.board);
  t text;
  x record;
begin
  foreach t in array array['subjects', 'tasks', 'courses', 'schedule_entries', 'schedule_profile', 'sync_status'] loop
    if to_regclass('public.' || t) is null then continue; end if;

    -- Given as the column's default, what is already there gets its owner without being rewritten.
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'user_id') then
      execute format('alter table public.%I add column user_id uuid not null default %L references auth.users (id)', t, account);
    end if;
    execute format('alter table public.%I alter column user_id set default private.whose()', t);
    execute format('create index if not exists %I on public.%I (user_id)', t || '_user_id_idx', t);

    -- What could be there only once (an assignment, the student's profile) now is once for each person.
    for x in
      select i.indexrelid::regclass::text as index, pg_get_indexdef(i.indexrelid) as made, c.conname
      from pg_index i left join pg_constraint c on c.conindid = i.indexrelid and c.contype in ('p', 'u')
      where i.indrelid = ('public.' || t)::regclass and i.indisunique and not (i.indisprimary and t <> 'sync_status')
        and not exists (select 1 from pg_attribute a where a.attrelid = i.indrelid and a.attnum = any (i.indkey) and a.attname = 'user_id')
    loop
      if x.conname is not null then execute format('alter table public.%I drop constraint %I', t, x.conname);
      else execute format('drop index %s', x.index);
      end if;
      execute regexp_replace(x.made, '\(', '(user_id, ');
    end loop;

    -- The old rules let anyone in, so they all go.
    for x in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', x.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;

  -- The Labs section no longer exists. Its rows stay where they are, closed (archive_labs.sql).
  foreach t in array array['physics_labs', 'lab_tasks'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- sync_status had its name as its key; a table without one doesn't send its changes to the app.
do $$
begin
  if to_regclass('public.sync_status') is null then return; end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.sync_status'::regclass and contype = 'p') then
    alter table public.sync_status add primary key using index sync_status_pkey;
  end if;
end $$;

commit;

notify pgrst, 'reload schema';

select c.relname as "tabla", case when has_table_privilege('anon', c.oid, 'select') and (not c.relrowsecurity or exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.roles && array['anon', 'public']::name[])) then 'SÍ' else 'no' end as "se puede leer sin entrar"
from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') order by 2 desc, 1;
