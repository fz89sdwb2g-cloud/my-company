-- Apply once. Real supplier balances must be imported privately.
create table public.cust_supplier_snapshots (
  user_id uuid not null references auth.users(id),
  as_of date not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  imported_at timestamptz not null default now(),
  primary key (user_id, as_of)
);
alter table public.cust_supplier_snapshots enable row level security;
revoke all on public.cust_supplier_snapshots from anon, authenticated;
grant select on public.cust_supplier_snapshots to authenticated;
grant select, insert, update, delete on public.cust_supplier_snapshots to service_role;
create policy cust_supplier_owner_read on public.cust_supplier_snapshots
for select to authenticated using ((select auth.uid()) = user_id);

