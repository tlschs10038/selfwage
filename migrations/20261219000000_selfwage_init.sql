-- Selfwage — initial schema for the AWS Amplify (Gen 3) backend.
--
-- The shipped app is local-first: everything lives in the browser's
-- localStorage, so this migration is NOT applied by a static deployment.
-- It is the ready-to-use schema for the optional "sign-in + sync" upgrade:
--
--   aws amplifygen3 local backend add        (turns on the backend block)
--   aws amplifygen3 local run                (optional: test locally in Docker)
--   aws amplifygen3 deploy                   (applies this migration)
--
-- Every table is private to its owner through PostgreSQL row-level security:
-- auth.uid() returns the signed-in user's id as text, and each policy checks
-- owner_id. Nothing here is public.

-- ---------------------------------------------------------------------------
-- profiles: one row per signed-in user
-- ---------------------------------------------------------------------------
create table public.profiles (
  owner_id        text primary key default auth.uid()
                  references auth."user"(id) on delete cascade,
  business_name   text not null default '',
  owner_name      text not null default '',
  currency        text not null default 'USD',
  jurisdiction    text not null default 'US',
  tax_rate        numeric(5,2) not null default 25 check (tax_rate between 0 and 100),
  costs_rate      numeric(5,2) not null default 12 check (costs_rate between 0 and 100),
  cushion_rate    numeric(5,2) not null default 8 check (cushion_rate between 0 and 100),
  cushion_target  numeric(14,2) not null default 4000 check (cushion_target >= 0),
  pay_frequency   text not null default 'monthly'
                  check (pay_frequency in ('weekly','biweekly','monthly')),
  pay_amount      numeric(14,2) not null default 3000 check (pay_amount >= 0),
  pay_anchor      date not null default current_date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own" on public.profiles for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "profiles_insert_own" on public.profiles for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "profiles_update_own" on public.profiles for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "profiles_delete_own" on public.profiles for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- invoices
-- ---------------------------------------------------------------------------
create table public.invoices (
  id            bigint generated always as identity primary key,
  owner_id      text not null default auth.uid()
                references auth."user"(id) on delete cascade,
  number        text not null,
  client_name   text not null,
  client_email  text not null default '',
  issue_date    date not null,
  due_date      date not null,
  items         jsonb not null default '[]'::jsonb,
  notes         text not null default '',
  status        text not null default 'draft'
                check (status in ('draft','sent','paid')),
  paid_at       date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index invoices_owner_idx on public.invoices (owner_id);
create unique index invoices_owner_number_idx on public.invoices (owner_id, number);

alter table public.invoices enable row level security;

create policy "invoices_select_own" on public.invoices for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "invoices_insert_own" on public.invoices for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "invoices_update_own" on public.invoices for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "invoices_delete_own" on public.invoices for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.invoices to authenticated;

-- ---------------------------------------------------------------------------
-- ledger_entries: payments (with their saved split), expenses, draws, tax paid
-- ---------------------------------------------------------------------------
create table public.ledger_entries (
  id          bigint generated always as identity primary key,
  owner_id    text not null default auth.uid()
              references auth."user"(id) on delete cascade,
  type        text not null
              check (type in ('payment','expense','draw','tax_payment')),
  entry_date  date not null,
  amount      numeric(14,2) not null check (amount > 0),
  memo        text not null default '',
  category    text,
  invoice_id  bigint references public.invoices(id) on delete set null,
  -- snapshot of { tax, costs, cushion, owner, rates } taken when a payment lands,
  -- so changing rates later never rewrites history
  split       jsonb,
  created_at  timestamptz not null default now()
);

create index ledger_entries_owner_idx on public.ledger_entries (owner_id);
create index ledger_entries_invoice_idx on public.ledger_entries (invoice_id);

alter table public.ledger_entries enable row level security;

create policy "ledger_select_own" on public.ledger_entries for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "ledger_insert_own" on public.ledger_entries for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "ledger_update_own" on public.ledger_entries for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "ledger_delete_own" on public.ledger_entries for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.ledger_entries to authenticated;

-- ---------------------------------------------------------------------------
-- deadline_marks: which generated deadline is done, and when
-- ---------------------------------------------------------------------------
create table public.deadline_marks (
  owner_id      text not null default auth.uid()
                references auth."user"(id) on delete cascade,
  deadline_key  text not null,
  done_on       date not null default current_date,
  amount        numeric(14,2),
  entry_id      bigint references public.ledger_entries(id) on delete set null,
  primary key (owner_id, deadline_key)
);

alter table public.deadline_marks enable row level security;

create policy "deadline_marks_select_own" on public.deadline_marks for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "deadline_marks_insert_own" on public.deadline_marks for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "deadline_marks_update_own" on public.deadline_marks for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "deadline_marks_delete_own" on public.deadline_marks for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.deadline_marks to authenticated;

-- ---------------------------------------------------------------------------
-- custom_deadlines: user-added dates outside the statutory calendar
-- ---------------------------------------------------------------------------
create table public.custom_deadlines (
  id          bigint generated always as identity primary key,
  owner_id    text not null default auth.uid()
              references auth."user"(id) on delete cascade,
  title       text not null,
  due_date    date not null,
  note        text not null default '',
  created_at  timestamptz not null default now()
);

create index custom_deadlines_owner_idx on public.custom_deadlines (owner_id);

alter table public.custom_deadlines enable row level security;

create policy "custom_deadlines_select_own" on public.custom_deadlines for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "custom_deadlines_insert_own" on public.custom_deadlines for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "custom_deadlines_update_own" on public.custom_deadlines for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "custom_deadlines_delete_own" on public.custom_deadlines for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.custom_deadlines to authenticated;
