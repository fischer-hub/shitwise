begin;

create table public.visit_ratings (
  trip_id uuid not null,
  bathroom_id uuid not null,
  booking_date date not null,
  slot smallint not null,
  user_id uuid not null,
  rating smallint not null check (rating between 1 and 5),
  comment text check (char_length(comment) <= 500),
  primary key (bathroom_id, booking_date, slot),
  foreign key (bathroom_id, booking_date, slot)
    references public.trip_bookings (bathroom_id, booking_date, slot) on delete cascade,
  foreign key (trip_id, user_id)
    references public.trip_members (trip_id, user_id) on delete cascade
);

create table public.bathroom_ratings (
  trip_id uuid not null,
  bathroom_id uuid not null,
  user_id uuid not null,
  rating smallint not null check (rating between 1 and 5),
  comment text check (char_length(comment) <= 500),
  primary key (bathroom_id, user_id),
  foreign key (trip_id, bathroom_id)
    references public.bathrooms (trip_id, id) on delete cascade,
  foreign key (trip_id, user_id)
    references public.trip_members (trip_id, user_id) on delete cascade
);

alter table public.visit_ratings enable row level security;
alter table public.bathroom_ratings enable row level security;

revoke all on public.visit_ratings, public.bathroom_ratings from public, anon, authenticated;
grant select on public.visit_ratings, public.bathroom_ratings to authenticated;

create policy visit_rating_read on public.visit_ratings for select to authenticated
  using (trip_private.is_member(trip_id));
create policy bathroom_rating_read on public.bathroom_ratings for select to authenticated
  using (trip_private.is_member(trip_id));

create function public.save_visit_rating(
  p_bathroom uuid, p_date date, p_slot smallint, p_rating smallint, p_comment text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  booking public.trip_bookings%rowtype;
  trip_time_zone text;
begin
  select b.* into booking
  from public.trip_bookings b
  where b.bathroom_id = p_bathroom and b.booking_date = p_date
    and b.slot = p_slot and b.user_id = auth.uid();

  if not found then
    raise exception 'You can only rate your own shittapointments.' using errcode = '42501';
  end if;

  select t.time_zone into trip_time_zone from public.trips t where t.id = booking.trip_id;
  if booking.booking_date + make_interval(mins => (booking.slot + 1) * 15)
    > timezone(trip_time_zone, now())
  then
    raise exception 'You can rate this shittapointment once it ends.' using errcode = '22023';
  end if;
  if p_rating is null or p_rating not between 1 and 5 or char_length(btrim(p_comment)) > 500 then
    raise exception 'Choose 1 to 5 stars and keep comments to 500 characters.' using errcode = '22023';
  end if;

  insert into public.visit_ratings (trip_id, bathroom_id, booking_date, slot, user_id, rating, comment)
  values (booking.trip_id, p_bathroom, p_date, p_slot, auth.uid(), p_rating, nullif(btrim(p_comment), ''))
  on conflict (bathroom_id, booking_date, slot)
  do update set rating = excluded.rating, comment = excluded.comment;
end;
$$;

create function public.save_bathroom_rating(
  p_bathroom uuid, p_rating smallint, p_comment text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  trip public.trips%rowtype;
begin
  select t.* into trip
  from public.bathrooms b join public.trips t on t.id = b.trip_id
  where b.id = p_bathroom and trip_private.is_member(t.id);

  if not found then
    raise exception 'Join the trip before rating a bathroom.' using errcode = '42501';
  end if;
  if timezone(trip.time_zone, now())::date <= trip.ends_on then
    raise exception 'Overall bathroom ratings open after the trip ends.' using errcode = '22023';
  end if;
  if p_rating is null or p_rating not between 1 and 5 or char_length(btrim(p_comment)) > 500 then
    raise exception 'Choose 1 to 5 stars and keep comments to 500 characters.' using errcode = '22023';
  end if;

  insert into public.bathroom_ratings (trip_id, bathroom_id, user_id, rating, comment)
  values (trip.id, p_bathroom, auth.uid(), p_rating, nullif(btrim(p_comment), ''))
  on conflict (bathroom_id, user_id)
  do update set rating = excluded.rating, comment = excluded.comment;
end;
$$;

revoke all on function public.save_visit_rating(uuid, date, smallint, smallint, text),
  public.save_bathroom_rating(uuid, smallint, text) from public, anon, authenticated;
grant execute on function public.save_visit_rating(uuid, date, smallint, smallint, text),
  public.save_bathroom_rating(uuid, smallint, text) to authenticated;

commit;
