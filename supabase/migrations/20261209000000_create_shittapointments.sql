begin;

create table public.shittapointments (
  id uuid primary key default gen_random_uuid(),
  "begin" timestamptz not null,
  "end" timestamptz not null,
  name text not null,
  constraint shittapointments_end_after_begin check ("end" > "begin"),
  constraint shittapointments_name_not_blank check (length(btrim(name)) > 0)
);

create index shittapointments_begin_idx on public.shittapointments ("begin");

alter table public.shittapointments enable row level security;

revoke all on table public.shittapointments from public, anon, authenticated;
grant select ("begin", "end", name), insert ("begin", "end", name)
  on table public.shittapointments to anon;

create policy "Visitors can read bookings"
  on public.shittapointments for select to anon
  using (true);

create policy "Visitors can add bookings"
  on public.shittapointments for insert to anon
  with check (true);

commit;
