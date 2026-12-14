-- Daybook: database setup for Supabase
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Running it twice is safe.

create table if not exists public.docs (
  path       text primary key,
  parent     text not null,
  writer     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reader     uuid references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists docs_parent_idx on public.docs(parent);
create index if not exists docs_reader_idx on public.docs(reader);

alter table public.docs enable row level security;

-- Which paths a signed-in person may write, and who may read them:
--   data/users/<me>/...          my own records (only me)
--   accounts/<me>                my name, email and phone (others find me only through find_account below)
--   members/<them>/books/<id>    a copy of my book that I share with them (they can read it)
--   members/<me>/outbox/<id>     an entry I add to someone's shared book (that book's owner can read it)
create or replace function public.docs_path_ok(p text, w uuid, r uuid) returns boolean
language sql immutable set search_path = public as $$
  select case
    when p like 'data/users/%' then split_part(p,'/',3) = w::text and r is null
    when p like 'accounts/%'   then split_part(p,'/',2) = w::text and r is null and split_part(p,'/',3) = ''
    when p like 'members/%/books/%'  then r is not null and split_part(p,'/',2) = r::text and r <> w
    when p like 'members/%/outbox/%' then split_part(p,'/',2) = w::text and r is not null and r <> w
    else false end
$$;

drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select to authenticated
  using (writer = auth.uid() or reader = auth.uid());

drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert to authenticated
  with check (writer = auth.uid() and public.docs_path_ok(path, writer, reader));

drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update to authenticated
  using (writer = auth.uid())
  with check (writer = auth.uid() and public.docs_path_ok(path, writer, reader));

drop policy if exists docs_delete on public.docs;
create policy docs_delete on public.docs for delete to authenticated
  using (writer = auth.uid() or (reader = auth.uid() and path like 'members/%/outbox/%'));

-- Find a registered Daybook person by the exact email or phone number the owner typed.
create or replace function public.find_account(p_email text default null, p_phone text default null)
returns table(id uuid, name text, email text, phone text, at bigint)
language sql stable security definer set search_path = public as $$
  select d.writer, d.data->>'name', d.data->>'email', d.data->>'phone', coalesce((d.data->>'at')::bigint, 0)
  from public.docs d
  where auth.uid() is not null
    and d.path like 'accounts/%'
    and d.writer <> auth.uid()
    and ((coalesce(p_email,'') <> '' and d.data->>'email' = lower(trim(p_email)))
      or (coalesce(p_phone,'') <> '' and d.data->>'phone' = p_phone))
  order by 5 desc
  limit 1
$$;
revoke all on function public.find_account(text, text) from public, anon;
grant execute on function public.find_account(text, text) to authenticated;

-- Let open Daybook screens hear about new entries straight away.
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; when undefined_object then null; end $$;
