-- Reviewed browser snapshots are private, read-only financial evidence.
-- No credentials, personal details, or real snapshot data belong in this file.
create table public.cust_debt_snapshots (
  user_id uuid not null references auth.users(id),
  as_of date not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  imported_at timestamptz not null default now(),
  primary key (user_id, as_of)
);
alter table public.cust_debt_snapshots enable row level security;
revoke all on public.cust_debt_snapshots from anon, authenticated;
grant select on public.cust_debt_snapshots to authenticated;
grant select, insert, update, delete on public.cust_debt_snapshots to service_role;
create policy cust_debts_owner_read on public.cust_debt_snapshots
for select to authenticated using ((select auth.uid()) = user_id);
