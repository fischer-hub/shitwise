begin;

create schema trip_private;

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  starts_on date not null,
  ends_on date not null check (ends_on between starts_on and starts_on + 30),
  time_zone text not null
);

create table public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  primary key (trip_id, user_id)
);

create index trip_members_user_idx on public.trip_members (user_id);

create table public.bathrooms (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  position smallint not null,
  unique (trip_id, id),
  unique (trip_id, position)
);

create table public.trip_bookings (
  trip_id uuid not null,
  bathroom_id uuid not null,
  user_id uuid not null,
  booking_date date not null,
  slot smallint not null check (slot between 0 and 95),
  primary key (bathroom_id, booking_date, slot),
  foreign key (trip_id, bathroom_id) references public.bathrooms (trip_id, id) on delete cascade,
  foreign key (trip_id, user_id) references public.trip_members (trip_id, user_id) on delete cascade
);

create table trip_private.invites (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  token uuid not null unique default gen_random_uuid()
);

create function trip_private.is_member(p_trip uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = p_trip and user_id = (select auth.uid())
  );
$$;

revoke all on schema trip_private from public, anon, authenticated;
grant usage on schema trip_private to authenticated;
revoke all on function trip_private.is_member(uuid) from public, anon, authenticated;
grant execute on function trip_private.is_member(uuid) to authenticated;

alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.bathrooms enable row level security;
alter table public.trip_bookings enable row level security;

revoke all on public.trips, public.trip_members, public.bathrooms, public.trip_bookings
  from public, anon, authenticated;
grant select on public.trips, public.trip_members, public.bathrooms, public.trip_bookings
  to authenticated;

create policy trip_read on public.trips for select to authenticated
  using (trip_private.is_member(id));
create policy trip_member_read on public.trip_members for select to authenticated
  using (trip_private.is_member(trip_id));
create policy bathroom_read on public.bathrooms for select to authenticated
  using (trip_private.is_member(trip_id));
create policy trip_booking_read on public.trip_bookings for select to authenticated
  using (trip_private.is_member(trip_id));

create function public.create_trip(
  p_name text, p_starts_on date, p_ends_on date, p_time_zone text,
  p_display_name text, p_bathrooms text[]
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  member_id uuid := auth.uid();
  new_trip uuid;
begin
  if member_id is null then
    raise exception 'Sign in to create a trip.' using errcode = '42501';
  end if;
  if p_bathrooms is null or cardinality(p_bathrooms) not between 1 and 10
    or exists (
      select 1 from unnest(p_bathrooms) as bathroom(name)
      where name is null or char_length(btrim(name)) not between 1 and 40
    )
    or (select count(distinct lower(btrim(name))) from unnest(p_bathrooms) as bathroom(name))
      <> cardinality(p_bathrooms)
  then
    raise exception 'Enter 1 to 10 distinct bathroom names (up to 40 characters each).';
  end if;
  if p_time_zone is null or not exists (
    select 1 from pg_catalog.pg_timezone_names where name = p_time_zone
  ) then
    raise exception 'Enter a time zone such as Europe/Berlin.';
  end if;
  if p_starts_on is null or p_ends_on is null
    or p_ends_on not between p_starts_on and p_starts_on + 30
  then
    raise exception 'Choose a trip spanning 1 to 31 calendar days.';
  end if;

  insert into public.trips (host_id, name, starts_on, ends_on, time_zone)
  values (member_id, btrim(p_name), p_starts_on, p_ends_on, p_time_zone)
  returning id into new_trip;
  insert into public.trip_members (trip_id, user_id, display_name)
  values (new_trip, member_id, btrim(p_display_name));
  insert into public.bathrooms (trip_id, name, position)
  select new_trip, btrim(name), position
  from unnest(p_bathrooms) with ordinality as bathroom(name, position);
  insert into trip_private.invites (trip_id) values (new_trip);
  return new_trip;
end;
$$;

create function public.get_trip_invite(p_trip uuid) returns uuid
language sql stable security definer set search_path = ''
as $$
  select invite.token
  from trip_private.invites as invite
  join public.trips as trip on trip.id = invite.trip_id
  where trip.id = p_trip and trip.host_id = (select auth.uid());
$$;

create function public.join_trip(p_token uuid, p_display_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  member_id uuid := auth.uid();
  target_trip uuid;
begin
  if member_id is null then
    raise exception 'Sign in to join a trip.' using errcode = '42501';
  end if;
  select trip.id into target_trip
  from trip_private.invites as invite
  join public.trips as trip on trip.id = invite.trip_id
  where invite.token = p_token and timezone(trip.time_zone, now())::date <= trip.ends_on;

  if not found then
    raise exception 'This invite is invalid or the trip has ended.';
  end if;

  insert into public.trip_members (trip_id, user_id, display_name)
  values (target_trip, member_id, btrim(p_display_name))
  on conflict (trip_id, user_id) do nothing;
  return target_trip;
end;
$$;

create function public.book_trip_slot(p_bathroom uuid, p_date date, p_slot smallint) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  trip public.trips%rowtype;
  local_start timestamp;
begin
  select t.* into trip
  from public.bathrooms as b join public.trips as t on t.id = b.trip_id
  where b.id = p_bathroom and trip_private.is_member(t.id);

  if not found then
    raise exception 'Join the trip before booking.' using errcode = '42501';
  end if;
  if p_date is null or p_date not between trip.starts_on and trip.ends_on
    or p_slot is null or p_slot not between 0 and 95
  then
    raise exception 'Choose a slot during the trip.';
  end if;
  local_start := p_date + make_interval(mins => p_slot * 15);
  if local_start <= timezone(trip.time_zone, now())
    or timezone(trip.time_zone, timezone(trip.time_zone, local_start)) <> local_start
  then
    raise exception 'That time is unavailable.';
  end if;

  insert into public.trip_bookings (trip_id, bathroom_id, user_id, booking_date, slot)
  values (trip.id, p_bathroom, auth.uid(), p_date, p_slot);
end;
$$;

create function public.cancel_trip_slot(p_bathroom uuid, p_date date, p_slot smallint) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.trip_bookings as booking
  using public.trips as trip
  where trip.id = booking.trip_id and booking.user_id = auth.uid()
    and booking.bathroom_id = p_bathroom and booking.booking_date = p_date and booking.slot = p_slot
    and p_date + make_interval(mins => p_slot * 15) > timezone(trip.time_zone, now());

  if not found then
    raise exception 'You can only cancel your own upcoming bookings.' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.create_trip(text, date, date, text, text, text[]),
  public.get_trip_invite(uuid), public.join_trip(uuid, text),
  public.book_trip_slot(uuid, date, smallint), public.cancel_trip_slot(uuid, date, smallint)
  from public, anon, authenticated;

grant execute on function public.create_trip(text, date, date, text, text, text[]),
  public.get_trip_invite(uuid), public.join_trip(uuid, text),
  public.book_trip_slot(uuid, date, smallint), public.cancel_trip_slot(uuid, date, smallint)
  to authenticated;

commit;
