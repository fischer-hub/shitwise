-- Tables for the split-bills feature (Supabase storage backend).
-- Run this in the Supabase SQL editor or via `supabase db push`.

create table if not exists public.bills (
  id           text primary key,
  description  text not null,
  amount_cents integer not null check (amount_cents > 0),
  paid_by      text not null,
  split_type   text not null check (split_type in ('equal', 'exact', 'percent', 'shares', 'adjustment')),
  -- [{ "participant": "Barb", "value": 50, "amountCents": 1250 }, ...]
  splits       jsonb not null,
  created_at   timestamptz not null default now()
);

create table if not exists public.settlements (
  id           text primary key,
  from_name    text not null,
  to_name      text not null,
  amount_cents integer not null check (amount_cents > 0),
  created_at   timestamptz not null default now()
);

-- The app uses the anon key, so allow anon access like the existing shittapointments table.
alter table public.bills enable row level security;
alter table public.settlements enable row level security;
create policy "anon full access bills" on public.bills for all to anon using (true) with check (true);
create policy "anon full access settlements" on public.settlements for all to anon using (true) with check (true);
