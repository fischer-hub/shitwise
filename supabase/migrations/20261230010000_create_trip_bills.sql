begin;

-- Split bills per trip (Splitwise style). Participants are trip members.
create table public.trip_bills (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  description text not null check (char_length(btrim(description)) between 1 and 120),
  amount_cents integer not null check (amount_cents between 1 and 100000000),
  paid_by uuid not null,
  split_type text not null
    check (split_type in ('equal', 'exact', 'percent', 'shares', 'adjustment')),
  -- [{"participant": "<user id>", "value": 50, "amountCents": 1250}, ...]
  splits jsonb not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (trip_id, paid_by) references public.trip_members (trip_id, user_id) on delete cascade,
  foreign key (trip_id, created_by) references public.trip_members (trip_id, user_id) on delete cascade
);

create index trip_bills_trip_idx on public.trip_bills (trip_id, created_at desc);

create table public.trip_settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  from_user uuid not null,
  to_user uuid not null check (to_user <> from_user),
  amount_cents integer not null check (amount_cents between 1 and 100000000),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (trip_id, from_user) references public.trip_members (trip_id, user_id) on delete cascade,
  foreign key (trip_id, to_user) references public.trip_members (trip_id, user_id) on delete cascade,
  foreign key (trip_id, created_by) references public.trip_members (trip_id, user_id) on delete cascade
);

create index trip_settlements_trip_idx on public.trip_settlements (trip_id, created_at desc);

alter table public.trip_bills enable row level security;
alter table public.trip_settlements enable row level security;

revoke all on public.trip_bills, public.trip_settlements from public, anon, authenticated;
grant select on public.trip_bills, public.trip_settlements to authenticated;

create policy trip_bill_read on public.trip_bills for select to authenticated
  using (trip_private.is_member(trip_id));
create policy trip_settlement_read on public.trip_settlements for select to authenticated
  using (trip_private.is_member(trip_id));

create function public.add_trip_bill(
  p_trip uuid, p_description text, p_amount_cents integer, p_paid_by uuid,
  p_split_type text, p_splits jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  new_bill uuid;
  split_count integer;
begin
  if not trip_private.is_member(p_trip) then
    raise exception 'Join the trip before adding bills.' using errcode = '42501';
  end if;
  if p_description is null or char_length(btrim(p_description)) not between 1 and 120 then
    raise exception 'Describe the bill in 1 to 120 characters.' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 100000000 then
    raise exception 'Enter an amount greater than 0.' using errcode = '22023';
  end if;
  if p_split_type is null
    or p_split_type not in ('equal', 'exact', 'percent', 'shares', 'adjustment')
  then
    raise exception 'Choose how to split the bill.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.trip_members where trip_id = p_trip and user_id = p_paid_by
  ) then
    raise exception 'The payer must be on the trip.' using errcode = '22023';
  end if;
  if p_splits is null or jsonb_typeof(p_splits) <> 'array'
    or jsonb_array_length(p_splits) not between 1 and 100
  then
    raise exception 'Select at least one person.' using errcode = '22023';
  end if;

  select count(*) into split_count
  from jsonb_array_elements(p_splits) as split(item)
  where jsonb_typeof(item -> 'participant') = 'string'
    and jsonb_typeof(item -> 'value') = 'number'
    and jsonb_typeof(item -> 'amountCents') = 'number'
    and (item ->> 'amountCents')::numeric >= 0
    and (item ->> 'amountCents')::numeric = trunc((item ->> 'amountCents')::numeric);
  if split_count <> jsonb_array_length(p_splits) then
    raise exception 'Every split needs a person and a whole amount in cents.' using errcode = '22023';
  end if;
  if (
    select count(distinct item ->> 'participant') from jsonb_array_elements(p_splits) as split(item)
  ) <> split_count
  or exists (
    select 1 from jsonb_array_elements(p_splits) as split(item)
    where not exists (
      select 1 from public.trip_members m
      where m.trip_id = p_trip and m.user_id::text = item ->> 'participant'
    )
  ) then
    raise exception 'Split only between different people on the trip.' using errcode = '22023';
  end if;
  if (
    select sum((item ->> 'amountCents')::numeric) from jsonb_array_elements(p_splits) as split(item)
  ) <> p_amount_cents then
    raise exception 'The split does not add up to the bill total.' using errcode = '22023';
  end if;

  insert into public.trip_bills
    (trip_id, description, amount_cents, paid_by, split_type, splits, created_by)
  values
    (p_trip, btrim(p_description), p_amount_cents, p_paid_by, p_split_type, p_splits, auth.uid())
  returning id into new_bill;
  return new_bill;
end;
$$;

create function public.delete_trip_bill(p_bill uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.trip_bills
  where id = p_bill and trip_private.is_member(trip_id);
  if not found then
    raise exception 'That bill does not exist on your trips.' using errcode = '42501';
  end if;
end;
$$;

create function public.add_trip_settlement(
  p_trip uuid, p_from uuid, p_to uuid, p_amount_cents integer
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  new_settlement uuid;
begin
  if not trip_private.is_member(p_trip) then
    raise exception 'Join the trip before recording payments.' using errcode = '42501';
  end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 100000000 then
    raise exception 'Enter an amount greater than 0.' using errcode = '22023';
  end if;
  if p_from is null or p_to is null or p_from = p_to
    or (select count(*) from public.trip_members
        where trip_id = p_trip and user_id in (p_from, p_to)) <> 2
  then
    raise exception 'A payment needs two different people on the trip.' using errcode = '22023';
  end if;

  insert into public.trip_settlements (trip_id, from_user, to_user, amount_cents, created_by)
  values (p_trip, p_from, p_to, p_amount_cents, auth.uid())
  returning id into new_settlement;
  return new_settlement;
end;
$$;

create function public.delete_trip_settlement(p_settlement uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.trip_settlements
  where id = p_settlement and trip_private.is_member(trip_id);
  if not found then
    raise exception 'That payment does not exist on your trips.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.add_trip_bill(uuid, text, integer, uuid, text, jsonb),
  public.delete_trip_bill(uuid),
  public.add_trip_settlement(uuid, uuid, uuid, integer),
  public.delete_trip_settlement(uuid)
  from public, anon, authenticated;
grant execute on function public.add_trip_bill(uuid, text, integer, uuid, text, jsonb),
  public.delete_trip_bill(uuid),
  public.add_trip_settlement(uuid, uuid, uuid, integer),
  public.delete_trip_settlement(uuid)
  to authenticated;

commit;
