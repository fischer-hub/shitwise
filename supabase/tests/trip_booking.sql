-- Run against a local Supabase test database after applying the migrations.
begin;

insert into auth.users (id) values
  ('b1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000002'),
  ('b1000000-0000-4000-8000-000000000003');

select trip_private.set_trip_creation_password('local-booking-test-only');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000001', true);

select set_config('test.trip', public.create_trip(
  'Two bathroom test', current_date + 1, current_date + 2, 'UTC',
  'Organizer', array['Upstairs', 'Downstairs'], 'local-booking-test-only'
)::text, true);

do $$
declare
  trip uuid := current_setting('test.trip')::uuid;
  upstairs uuid;
  downstairs uuid;
begin
  select id into strict upstairs from public.bathrooms where trip_id = trip and name = 'Upstairs';
  select id into strict downstairs from public.bathrooms where trip_id = trip and name = 'Downstairs';
  if upstairs = downstairs then
    raise exception 'Expected separate bathrooms';
  end if;
  perform set_config('test.upstairs', upstairs::text, true);
  perform set_config('test.downstairs', downstairs::text, true);
  perform set_config('test.invite', public.get_trip_invite(trip)::text, true);
  perform public.book_trip_slot(upstairs, current_date + 1, 32::smallint);
end;
$$;

select set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000002', true);

do $$
declare
  trip uuid := current_setting('test.trip')::uuid;
  upstairs uuid := current_setting('test.upstairs')::uuid;
  downstairs uuid := current_setting('test.downstairs')::uuid;
  invite uuid := current_setting('test.invite')::uuid;
begin
  if exists (select from public.trips where id = trip) then
    raise exception 'An uninvited user can see the trip';
  end if;
  begin
    perform public.book_trip_slot(upstairs, current_date + 1, 33::smallint);
    raise exception 'An uninvited user can book';
  exception when insufficient_privilege then
    null;
  end;

  if public.join_trip(invite, 'Guest') is distinct from trip then
    raise exception 'The invite did not join the expected trip';
  end if;
  if public.get_trip_invite(trip) is not null then
    raise exception 'A guest could retrieve the organizer invite';
  end if;
  if (select count(*) from public.bathrooms where trip_id = trip) <> 2 then
    raise exception 'The invited guest cannot see both bathrooms';
  end if;

  begin
    perform public.book_trip_slot(upstairs, current_date + 1, 32::smallint);
    raise exception 'Double-booking was accepted';
  exception when unique_violation then
    null;
  end;
  perform public.book_trip_slot(downstairs, current_date + 1, 32::smallint);

  if (select count(*) from public.trip_bookings where trip_id = trip and slot = 32) <> 2 then
    raise exception 'The same time should work in two different bathrooms';
  end if;
  begin
    perform public.cancel_trip_slot(upstairs, current_date + 1, 32::smallint);
    raise exception 'A guest could cancel another member booking';
  exception when insufficient_privilege then
    null;
  end;
  perform public.cancel_trip_slot(downstairs, current_date + 1, 32::smallint);
  perform public.book_trip_slot(downstairs, current_date + 1, 33::smallint);
end;
$$;

select set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000001', true);
do $$
begin
  if not exists (
    select 1
    from public.trip_bookings b
    join public.trip_members m using (trip_id, user_id)
    where b.trip_id = current_setting('test.trip')::uuid
      and b.bathroom_id = current_setting('test.downstairs')::uuid
      and b.booking_date = current_date + 1 and b.slot = 33
      and m.display_name = 'Guest'
  ) then
    raise exception 'The host could not read the guest booking and display name';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-000000000003', true);

do $$
begin
  if exists (select from public.trip_bookings) then
    raise exception 'Booking details were visible outside trip membership';
  end if;
end;
$$;

rollback;
