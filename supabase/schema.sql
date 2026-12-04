-- Finance app cloud schema for Supabase. Run once in Supabase SQL Editor.
create table if not exists public.finance_transactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,60}$'),
  type text not null check (type in ('income','expense','transfer')),
  amount numeric(14,2) not null check (amount > 0),
  transaction_date date not null,
  account_id text not null,
  to_account_id text,
  category text not null default 'อื่นๆ',
  note text not null default '',
  is_deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id,id),
  check (type = 'transfer' or to_account_id is null),
  check (type <> 'transfer' or to_account_id is not null)
);
create table if not exists public.finance_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  budgets jsonb not null default '{}'::jsonb,
  accounts jsonb not null default '[]'::jsonb,
  ai jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.finance_transactions enable row level security;
alter table public.finance_profiles enable row level security;
revoke all on table public.finance_transactions from anon, authenticated;
revoke all on table public.finance_profiles from anon, authenticated;
grant select, insert, update on table public.finance_transactions to authenticated;
grant select, insert, update on table public.finance_profiles to authenticated;

drop policy if exists "Read own finance transactions" on public.finance_transactions;
create policy "Read own finance transactions" on public.finance_transactions for select to authenticated
using ((select auth.uid()) = user_id);
drop policy if exists "Insert own finance transactions" on public.finance_transactions;
create policy "Insert own finance transactions" on public.finance_transactions for insert to authenticated
with check ((select auth.uid()) = user_id);
drop policy if exists "Update own finance transactions" on public.finance_transactions;
create policy "Update own finance transactions" on public.finance_transactions for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "Read own finance profile" on public.finance_profiles;
create policy "Read own finance profile" on public.finance_profiles for select to authenticated
using ((select auth.uid()) = user_id);
drop policy if exists "Insert own finance profile" on public.finance_profiles;
create policy "Insert own finance profile" on public.finance_profiles for insert to authenticated
with check ((select auth.uid()) = user_id);
drop policy if exists "Update own finance profile" on public.finance_profiles;
create policy "Update own finance profile" on public.finance_profiles for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create table if not exists public.finance_ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_day date not null,
  requests integer not null default 0 check (requests >= 0),
  primary key (user_id, usage_day)
);
alter table public.finance_ai_usage enable row level security;
revoke all on table public.finance_ai_usage from anon, authenticated;

create or replace function public.consume_finance_ai_quota()
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
declare
  request_count integer;
  caller uuid := (select auth.uid());
begin
  if caller is null then return false; end if;
  insert into public.finance_ai_usage (user_id, usage_day, requests)
  values (caller, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, usage_day)
  do update set requests = public.finance_ai_usage.requests + 1
  returning requests into request_count;
  return request_count <= 20;
end;
$$;
revoke all on function public.consume_finance_ai_quota() from public, anon;
grant execute on function public.consume_finance_ai_quota() to authenticated;
