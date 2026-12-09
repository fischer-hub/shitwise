begin;

create table trip_private.declined_visit_rating_prompts (
  bathroom_id uuid not null,
  booking_date date not null,
  slot smallint not null,
  primary key (bathroom_id, booking_date, slot),
  foreign key (bathroom_id, booking_date, slot)
    references public.trip_bookings (bathroom_id, booking_date, slot) on delete cascade
);

alter table trip_private.declined_visit_rating_prompts enable row level security;

create function public.next_visit_rating_prompt()
returns table (
  bathroom_id uuid, booking_date date, slot smallint,
  bathroom_name text, trip_name text
)
language sql stable security definer set search_path = ''
as $$
  select b.bathroom_id, b.booking_date, b.slot, room.name, t.name
  from public.trip_bookings b
  join public.trips t on t.id = b.trip_id
  join public.bathrooms room on room.id = b.bathroom_id
  cross join lateral (
    select b.booking_date + make_interval(mins => (b.slot + 1) * 15) as local_end
  ) booking
  where b.user_id = (select auth.uid())
    and booking.local_end <= timezone(t.time_zone, now())
    and not exists (
      select 1 from public.visit_ratings r
      where (r.bathroom_id, r.booking_date, r.slot) = (b.bathroom_id, b.booking_date, b.slot)
    )
    and not exists (
      select 1 from trip_private.declined_visit_rating_prompts d
      where (d.bathroom_id, d.booking_date, d.slot) = (b.bathroom_id, b.booking_date, b.slot)
    )
  order by booking.local_end at time zone t.time_zone desc, b.bathroom_id
  limit 1;
$$;

create function public.decline_visit_rating_prompt(
  p_bathroom uuid, p_date date, p_slot smallint
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into trip_private.declined_visit_rating_prompts (bathroom_id, booking_date, slot)
  select b.bathroom_id, b.booking_date, b.slot
  from public.trip_bookings b
  join public.trips t on t.id = b.trip_id
  where (b.bathroom_id, b.booking_date, b.slot) = (p_bathroom, p_date, p_slot)
    and b.user_id = (select auth.uid())
    and b.booking_date + make_interval(mins => (b.slot + 1) * 15) <= timezone(t.time_zone, now())
  on conflict do nothing;
end;
$$;

revoke all on function public.next_visit_rating_prompt(),
  public.decline_visit_rating_prompt(uuid, date, smallint) from public, anon, authenticated;
grant execute on function public.next_visit_rating_prompt(),
  public.decline_visit_rating_prompt(uuid, date, smallint) to authenticated;

commit;
