-- NOT APPLIED. It lives outside migrations/ so that no command runs it on its own.
--
-- Lets other people in. Whoever signs in has a board of their own from the first moment, and each person
-- only ever sees their own rows, as login.sql already had it. The board's owner can block someone in the
-- app, and from then on the database gives them nothing and takes nothing from them.
--
-- 1. login.sql has to be run before. This says so, and changes nothing, if it wasn't.
-- 2. Run the whole file in Supabase's SQL editor. Running it twice is fine, and also over the
--    first version of this file, where new people had to be approved: whoever was waiting comes in.
-- 3. The table at the end says what each kind of visitor can reach. Only then open new accounts.
--
-- No row of any board is deleted or modified.

begin;

do $$
declare
  ready boolean := to_regclass('private.board') is not null;
begin
  -- Apart, because a table that isn't there can't even be mentioned.
  if ready then execute 'select exists (select 1 from private.board)' into ready; end if;
  if not ready then raise exception 'Primero hay que ejecutar login.sql. No se cambió nada.'; end if;
end $$;

-- Who there is, and whether they are blocked.
create table if not exists private.people (
  user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null default 'in' check (status in ('in', 'blocked')),
  asked_at timestamptz not null default now(),
  decided_at timestamptz
);
alter table private.people enable row level security;
revoke all on private.people from public, anon, authenticated;
-- The first version of this file had people waiting.
alter table private.people alter column status set default 'in';
alter table private.people drop constraint if exists people_status_check;
update private.people set status = 'in' where status = 'waiting';
alter table private.people add constraint people_status_check check (status in ('in', 'blocked'));

insert into private.people (user_id) select id from auth.users on conflict (user_id) do nothing;

create or replace function private.someone_new() returns trigger
language plpgsql security definer set search_path = '' as
$$
begin
  insert into private.people (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end
$$;
revoke all on function private.someone_new() from public, anon, authenticated;
drop trigger if exists ace_someone_new on auth.users;
create trigger ace_someone_new after insert on auth.users for each row execute function private.someone_new();

-- Whether who is asking is in: they have an account, and it isn't blocked. Every rule below goes through here, so blocking works at once.
create or replace function private.is_in() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from private.people where user_id = (select auth.uid()) and status = 'in') $$;
revoke all on function private.is_in() from public, anon;
grant execute on function private.is_in() to authenticated, service_role;

do $$
declare
  t text;
  x record;
  mine text[] := array['subjects', 'tasks', 'courses', 'schedule_entries', 'schedule_profile', 'sync_status'];
begin
  foreach t in array mine loop
    if to_regclass('public.' || t) is null then continue; end if;
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'user_id') then
      raise exception 'A la tabla % le falta su dueño: ejecuta login.sql otra vez. No se cambió nada.', t;
    end if;
    -- Rules add up: one that was left over could let more through, so only this one stays.
    for x in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', x.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = (select auth.uid()) and (select private.is_in())) with check (user_id = (select auth.uid()) and (select private.is_in()))', t);
  end loop;

  -- What the organizer keeps, and what is left of the first version, is nobody else's business.
  for x in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and c.relname <> all (mine) loop
    execute format('revoke all on public.%I from public, anon, authenticated', x.relname);
  end loop;
end $$;

-- A task can only hang from a subject of the same person: a foreign key doesn't look at the rules above.
create or replace function private.own_subject() returns trigger
language plpgsql security definer set search_path = '' as
$$
begin
  if new.subject_id is not null and not exists (select 1 from public.subjects s where s.id = new.subject_id and s.user_id = new.user_id) then
    raise exception 'Esa materia no está en tu tablero.' using errcode = '23503';
  end if;
  return new;
end
$$;
revoke all on function private.own_subject() from public, anon, authenticated;
drop trigger if exists ace_own_subject on public.tasks;
create trigger ace_own_subject before insert or update of subject_id, user_id on public.tasks for each row execute function private.own_subject();

-- For the app: how the one asking stands, and whether the board's owner is them.
create or replace function public.my_place() returns json
language sql stable security definer set search_path = '' as
$$
  select json_build_object(
    'status', coalesce((select status from private.people where user_id = (select auth.uid())), 'blocked'),
    'owner', exists (select 1 from private.board where owner = (select auth.uid())))
$$;

create or replace function private.only_the_owner() returns void
language plpgsql stable security definer set search_path = '' as
$$
begin
  if not exists (select 1 from private.board where owner = (select auth.uid())) then
    raise exception 'Solo el dueño del tablero puede hacer eso.' using errcode = '42501';
  end if;
end
$$;
revoke all on function private.only_the_owner() from public, anon, authenticated;

-- Who there is. Nothing about their boards, only who they are.
create or replace function public.people() returns table (id uuid, email text, name text, status text, asked_at timestamptz, owner boolean)
language plpgsql stable security definer set search_path = '' as
$$
begin
  perform private.only_the_owner();
  return query
    select p.user_id, u.email::text, coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'), p.status, p.asked_at, b.owner is not null
    from private.people p join auth.users u on u.id = p.user_id left join private.board b on b.owner = p.user_id
    order by p.asked_at desc;
end
$$;

create or replace function public.decide(who uuid, said text) returns void
language plpgsql security definer set search_path = '' as
$$
begin
  perform private.only_the_owner();
  if said is null or said not in ('in', 'blocked') then raise exception 'Esa respuesta no existe.'; end if;
  if exists (select 1 from private.board where owner = who) then raise exception 'El dueño del tablero siempre está dentro.'; end if;
  update private.people set status = said, decided_at = now() where user_id = who;
  if not found then raise exception 'Esa persona ya no está.'; end if;
end
$$;

-- Everything of one person, and then the person. Only from the two functions below.
create or replace function private.erase(who uuid) returns void
language plpgsql security definer set search_path = '' as
$$
declare
  t text;
begin
  if who is null then raise exception 'Falta decir quién.'; end if;
  if exists (select 1 from private.board where owner = who) then
    raise exception 'La cuenta del dueño del tablero no se borra desde la app.' using errcode = '42501';
  end if;
  foreach t in array array['tasks', 'subjects', 'courses', 'schedule_entries', 'schedule_profile', 'sync_status'] loop
    if to_regclass('public.' || t) is not null then execute format('delete from public.%I where user_id = $1', t) using who; end if;
  end loop;
  delete from auth.users where id = who;
end
$$;
revoke all on function private.erase(uuid) from public, anon, authenticated;

create or replace function public.erase_me() returns void
language plpgsql security definer set search_path = '' as
$$ begin perform private.erase((select auth.uid())); end $$;

create or replace function public.erase_person(who uuid) returns void
language plpgsql security definer set search_path = '' as
$$ begin perform private.only_the_owner(); perform private.erase(who); end $$;

do $$
declare
  f text;
begin
  foreach f in array array['my_place()', 'people()', 'decide(uuid, text)', 'erase_me()', 'erase_person(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- "nada" for who hasn't signed in, everywhere. "solo lo suyo" for who has, only in the board's six tables.
select c.relname as "tabla",
  case when has_table_privilege('anon', c.oid, 'select, insert, update, delete') then 'REVISAR' else 'nada' end as "sin entrar",
  case when not has_table_privilege('authenticated', c.oid, 'select, insert, update, delete') then 'nada'
    when c.relrowsecurity and (select count(*) = 1 and bool_and(p.policyname = 'own rows' and p.qual like '%is_in%' and p.with_check like '%is_in%') from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) then 'solo lo suyo'
    else 'REVISAR' end as "con cuenta"
from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') order by 3 desc, 1;
