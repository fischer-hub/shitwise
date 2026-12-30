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
  -- Receipt in the private "receipts" bucket at <trip id>/<bill id>.
  receipt_path text,
  receipt_type text check (receipt_type in
    ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  receipt_name text check (char_length(receipt_name) <= 120),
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

-- Shared by add_trip_bill and update_trip_bill; raises on invalid input.
create function trip_private.check_trip_bill(
  p_trip uuid, p_description text, p_amount_cents integer, p_paid_by uuid,
  p_split_type text, p_splits jsonb
) returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  split_count integer;
begin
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

end;
$$;

create function public.add_trip_bill(
  p_trip uuid, p_description text, p_amount_cents integer, p_paid_by uuid,
  p_split_type text, p_splits jsonb
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  new_bill uuid;
begin
  if not trip_private.is_member(p_trip) then
    raise exception 'Join the trip before adding bills.' using errcode = '42501';
  end if;
  perform trip_private.check_trip_bill(
    p_trip, p_description, p_amount_cents, p_paid_by, p_split_type, p_splits);

  insert into public.trip_bills
    (trip_id, description, amount_cents, paid_by, split_type, splits, created_by)
  values
    (p_trip, btrim(p_description), p_amount_cents, p_paid_by, p_split_type, p_splits, auth.uid())
  returning id into new_bill;
  return new_bill;
end;
$$;

create function public.update_trip_bill(
  p_bill uuid, p_description text, p_amount_cents integer, p_paid_by uuid,
  p_split_type text, p_splits jsonb
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  bill_trip uuid;
begin
  select trip_id into bill_trip from public.trip_bills
  where id = p_bill and trip_private.is_member(trip_id);
  if not found then
    raise exception 'That bill does not exist on your trips.' using errcode = '42501';
  end if;
  perform trip_private.check_trip_bill(
    bill_trip, p_description, p_amount_cents, p_paid_by, p_split_type, p_splits);

  update public.trip_bills
  set description = btrim(p_description), amount_cents = p_amount_cents,
      paid_by = p_paid_by, split_type = p_split_type, splits = p_splits
  where id = p_bill;
end;
$$;

-- Records (or with p_path null clears) the receipt the client uploaded to
-- storage at <trip id>/<bill id>.
create function public.set_trip_bill_receipt(
  p_bill uuid, p_path text, p_type text, p_name text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  bill public.trip_bills%rowtype;
begin
  select * into bill from public.trip_bills
  where id = p_bill and trip_private.is_member(trip_id);
  if not found then
    raise exception 'That bill does not exist on your trips.' using errcode = '42501';
  end if;
  if p_path is not null and (
    p_path <> bill.trip_id::text || '/' || bill.id::text
    or p_type is null
    or p_type not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')
  ) then
    raise exception 'Receipts must be a photo (JPEG, PNG, WebP, HEIC) or a PDF.' using errcode = '22023';
  end if;

  update public.trip_bills
  set receipt_path = p_path,
      receipt_type = case when p_path is null then null else p_type end,
      receipt_name = case when p_path is null then null
                     else left(coalesce(nullif(btrim(p_name), ''), 'receipt'), 120) end
  where id = p_bill;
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

revoke all on function trip_private.check_trip_bill(uuid, text, integer, uuid, text, jsonb)
  from public, anon, authenticated;

revoke all on function public.add_trip_bill(uuid, text, integer, uuid, text, jsonb),
  public.update_trip_bill(uuid, text, integer, uuid, text, jsonb),
  public.set_trip_bill_receipt(uuid, text, text, text),
  public.delete_trip_bill(uuid),
  public.add_trip_settlement(uuid, uuid, uuid, integer),
  public.delete_trip_settlement(uuid)
  from public, anon, authenticated;
grant execute on function public.add_trip_bill(uuid, text, integer, uuid, text, jsonb),
  public.update_trip_bill(uuid, text, integer, uuid, text, jsonb),
  public.set_trip_bill_receipt(uuid, text, text, text),
  public.delete_trip_bill(uuid),
  public.add_trip_settlement(uuid, uuid, uuid, integer),
  public.delete_trip_settlement(uuid)
  to authenticated;

-- Receipt files: private bucket, objects at <trip id>/<bill id>, readable and
-- writable by members of that trip only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do nothing;

create function trip_private.can_access_receipt(p_name text) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  parts text[] := string_to_array(p_name, '/');
  uuid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if cardinality(parts) <> 2 or parts[1] !~ uuid_pattern or parts[2] !~ uuid_pattern then
    return false;
  end if;
  return exists (
    select 1 from public.trip_bills b
    where b.id = parts[2]::uuid and b.trip_id = parts[1]::uuid
      and trip_private.is_member(b.trip_id)
  );
end;
$$;

revoke all on function trip_private.can_access_receipt(text) from public, anon, authenticated;
grant execute on function trip_private.can_access_receipt(text) to authenticated;

create policy receipt_read on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and trip_private.can_access_receipt(name));
create policy receipt_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and trip_private.can_access_receipt(name));
create policy receipt_update on storage.objects for update to authenticated
  using (bucket_id = 'receipts' and trip_private.can_access_receipt(name))
  with check (bucket_id = 'receipts' and trip_private.can_access_receipt(name));
create policy receipt_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and trip_private.can_access_receipt(name));

commit;
