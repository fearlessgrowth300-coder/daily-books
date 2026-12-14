-- Daybook: sharing subscriptions (Paystack), added to the Daybook Supabase project.
-- Price since 14 Dec 2026: only the book owner pays, ₦1,200 a month, to add any number of people. Members never pay.
-- Already run on the Daybook project. Running it again is safe.
-- Rule: using Daybook alone is free. A shared book (members/...) opens, and takes changes,
-- while the book's owner has a paid subscription (see owner_only_pricing at the end).

create table if not exists public.subscriptions (
  user_id           uuid primary key references auth.users(id) on delete cascade,
  email             text,
  status            text not null default 'none',   -- none, active, non-renewing, payment_failed, cancelled
  paid_until        timestamptz,
  customer_code     text,
  subscription_code text,
  email_token       text,
  updated_at        timestamptz not null default now()
);
create index if not exists subscriptions_customer_idx on public.subscriptions(customer_code);
create index if not exists subscriptions_email_idx on public.subscriptions(lower(email));
alter table public.subscriptions enable row level security;

create table if not exists public.payments (
  reference text primary key,
  user_id   uuid not null references auth.users(id) on delete cascade,
  amount    integer not null,
  currency  text not null,
  source    text not null,
  paid_at   timestamptz not null default now()
);
create index if not exists payments_user_idx on public.payments(user_id);
alter table public.payments enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='subscriptions' and policyname='subs_read_own') then
    create policy subs_read_own on public.subscriptions for select to authenticated using (user_id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='payments' and policyname='payments_read_own') then
    create policy payments_read_own on public.payments for select to authenticated using (user_id = auth.uid());
  end if;
end $$;
-- No insert, update or delete policies: only the Paystack functions (service role) write these tables.

-- Paid up? A 3-day grace period covers a renewal that Paystack takes a little late.
create or replace function public.sub_active(p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.subscriptions s
                where s.user_id = p_uid and s.paid_until is not null
                  and s.paid_until > now())
$$;
revoke all on function public.sub_active(uuid) from public, anon;
grant execute on function public.sub_active(uuid) to authenticated, service_role;

create or replace function public.share_ok(w uuid, r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.sub_active(w) and public.sub_active(r)
$$;
revoke all on function public.share_ok(uuid, uuid) from public, anon;
grant execute on function public.share_ok(uuid, uuid) to authenticated, service_role;

-- Record one successful payment once, and add 30 days from now or from the current end date, whichever is later.
create or replace function public.record_payment(p_reference text, p_user uuid, p_amount integer,
  p_currency text, p_source text, p_email text default null, p_customer text default null)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v timestamptz;
begin
  insert into public.payments(reference, user_id, amount, currency, source)
  values (p_reference, p_user, p_amount, p_currency, p_source)
  on conflict (reference) do nothing;
  if not found then
    select paid_until into v from public.subscriptions where user_id = p_user;
    return v;
  end if;
  insert into public.subscriptions(user_id, email, status, paid_until, customer_code, updated_at)
  values (p_user, p_email, 'active', now() + interval '30 days', p_customer, now())
  on conflict (user_id) do update set
    status = 'active',
    paid_until = greatest(coalesce(public.subscriptions.paid_until, now()), now()) + interval '30 days',
    email = coalesce(excluded.email, public.subscriptions.email),
    customer_code = coalesce(excluded.customer_code, public.subscriptions.customer_code),
    updated_at = now()
  returning paid_until into v;
  return v;
end $$;
revoke all on function public.record_payment(text, uuid, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_payment(text, uuid, integer, text, text, text, text) to service_role;

-- For the webhook: find the Daybook person a Paystack email belongs to.
create or replace function public.user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) order by created_at limit 1
$$;
revoke all on function public.user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.user_id_by_email(text) to service_role;

-- Books someone shared with me that I can't open yet, and whether the owner has paid.
create or replace function public.pending_shares()
returns table(owner_id uuid, owner text, books integer, owner_active boolean)
language sql stable security definer set search_path = public as $$
  select d.writer,
         coalesce(nullif(max(d.data->>'owner'), ''), nullif(max(d.data->>'ownerName'), ''), 'Someone'),
         count(*)::int,
         public.sub_active(d.writer)
  from public.docs d
  where auth.uid() is not null and d.reader = auth.uid()
    and d.path like 'members/%/books/%' and d.path !~ '\.c[0-9]+$'
  group by d.writer
$$;
revoke all on function public.pending_shares() from public, anon;
grant execute on function public.pending_shares() to authenticated;

-- Shared books: the owner must be paid to put a book copy in place for a member,
-- the member opens it only while both are paid, and an entry a member sends back needs both paid.
alter policy docs_read on public.docs
  using (writer = auth.uid() or (reader = auth.uid() and public.share_ok(writer, reader)));

alter policy docs_insert on public.docs
  with check (writer = auth.uid() and public.docs_path_ok(path, writer, reader)
              and (reader is null
                   or (public.sub_active(writer)
                       and (path not like 'members/%/outbox/%' or public.sub_active(reader)))));

alter policy docs_update on public.docs
  using (writer = auth.uid())
  with check (writer = auth.uid() and public.docs_path_ok(path, writer, reader)
              and (reader is null
                   or (public.sub_active(writer)
                       and (path not like 'members/%/outbox/%' or public.sub_active(reader)))));

-- Let the app hear straight away when a payment lands.
do $$ begin
  alter publication supabase_realtime add table public.subscriptions;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- owner_only_pricing (14 Dec 2026): only the book owner pays. Replaces the rules above that needed both people paid.
-- For a book copy (members/{member}/books/...) the owner is the writer; for an entry a member
-- sends back (members/{member}/outbox/...) the owner is the reader.
create or replace function public.share_paid(p text, w uuid, r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.sub_active(case when p like 'members/%/outbox/%' then r else w end)
$$;
revoke all on function public.share_paid(text, uuid, uuid) from public, anon;
grant execute on function public.share_paid(text, uuid, uuid) to authenticated, service_role;

alter policy docs_read on public.docs
  using (writer = auth.uid() or (reader = auth.uid() and public.share_paid(path, writer, reader)));
alter policy docs_insert on public.docs
  with check (writer = auth.uid() and public.docs_path_ok(path, writer, reader)
              and (reader is null or public.share_paid(path, writer, reader)));
alter policy docs_update on public.docs
  using (writer = auth.uid())
  with check (writer = auth.uid() and public.docs_path_ok(path, writer, reader)
              and (reader is null or public.share_paid(path, writer, reader)));
