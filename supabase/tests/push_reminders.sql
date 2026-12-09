begin;

insert into auth.users (id) values
  ('71900000-0000-4000-8000-000000000001'),
  ('71900000-0000-4000-8000-000000000002'),
  ('71900000-0000-4000-8000-000000000003');

insert into public.trips (id, host_id, name, starts_on, ends_on, time_zone)
values (
  '71910000-0000-4000-8000-000000000001', '71900000-0000-4000-8000-000000000001',
  'Push test', '2030-07-12', '2030-07-13', 'Europe/Berlin'
);
insert into public.trip_members (trip_id, user_id, display_name)
select '71910000-0000-4000-8000-000000000001', id, 'Guest'
from auth.users where id::text like '71900000-%';

insert into public.bathrooms (id, trip_id, name, position) values
  ('71920000-0000-4000-8000-000000000001', '71910000-0000-4000-8000-000000000001', 'Upstairs', 1),
  ('71920000-0000-4000-8000-000000000002', '71910000-0000-4000-8000-000000000001', 'Downstairs', 2);

set local role authenticated;
select set_config('request.jwt.claim.sub', '71900000-0000-4000-8000-000000000001', true);
select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/first',
  repeat('a', 87), repeat('b', 22), true, true);
select public.save_push_subscription('https://web.push.apple.com/test/second-device',
  repeat('a', 87), repeat('b', 22), false, false);

do $$
begin
  if (select count(*) from public.get_push_preferences('https://fcm.googleapis.com/fcm/send/first')
      where booking_reminders and evening_reminders) <> 1 then
    raise exception 'Could not read own preferences';
  end if;
  begin
    perform public.claim_trip_reminders('2030-07-12 18:00Z');
    raise exception 'A guest could claim reminders';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform public.save_push_subscription('https://example.com/fake',
      repeat('a', 87), repeat('b', 22), true, true);
    raise exception 'Accepted an unsupported push service';
  exception when raise_exception then
    if sqlerrm <> 'This browser provided an invalid push subscription.' then
      raise;
    end if;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '71900000-0000-4000-8000-000000000002', true);
select public.save_push_subscription('https://updates.push.services.mozilla.com/wpush/v2/second',
  repeat('a', 87), repeat('b', 22), true, true);

do $$
begin
  if exists (select 1 from public.get_push_preferences('https://fcm.googleapis.com/fcm/send/first')) then
    raise exception 'Could read another guest’s preferences';
  end if;
  begin
    perform public.save_push_subscription('https://fcm.googleapis.com/fcm/send/first',
      repeat('c', 87), repeat('d', 22), false, false);
    raise exception 'Could change another guest’s preferences';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '71900000-0000-4000-8000-000000000003', true);
select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/third',
  repeat('a', 87), repeat('b', 22), true, false);
reset role;

insert into public.trip_bookings (trip_id, bathroom_id, user_id, booking_date, slot) values
  ('71910000-0000-4000-8000-000000000001', '71920000-0000-4000-8000-000000000001',
    '71900000-0000-4000-8000-000000000001', '2030-07-12', 72),
  ('71910000-0000-4000-8000-000000000001', '71920000-0000-4000-8000-000000000002',
    '71900000-0000-4000-8000-000000000003', '2030-07-12', 72),
  ('71910000-0000-4000-8000-000000000001', '71920000-0000-4000-8000-000000000002',
    '71900000-0000-4000-8000-000000000002', '2030-07-13', 24);

-- Cancel the downstairs booking before the dispatch window.
delete from public.trip_bookings where user_id = '71900000-0000-4000-8000-000000000003';

set local role service_role;
do $$
declare
  reminder record;
begin
  if exists (select 1 from public.claim_trip_reminders('2030-07-12 15:54Z')) then
    raise exception 'Booking reminder was sent early';
  end if;
  select * into strict reminder from public.claim_trip_reminders('2030-07-12 15:55Z');
  if reminder.kind <> 'booking' or reminder.endpoint not like '%/first'
    or reminder.day <> '2030-07-12'::date then
    raise exception 'Unexpected booking reminder %', reminder;
  end if;
  if exists (select 1 from public.claim_trip_reminders('2030-07-12 15:56Z')) then
    raise exception 'A second worker immediately claimed the same reminder';
  end if;
  select * into strict reminder from public.claim_trip_reminders('2030-07-12 15:57Z');
  perform public.finish_trip_reminder(reminder.endpoint, reminder.event_key);
  if exists (select 1 from public.claim_trip_reminders('2030-07-12 15:59Z')) then
    raise exception 'Sent booking reminder was claimed again';
  end if;
  if exists (select 1 from public.claim_trip_reminders('2030-07-12 17:59Z')) then
    raise exception 'Evening reminder was sent early';
  end if;
  select * into strict reminder from public.claim_trip_reminders('2030-07-12 18:00Z');
  if reminder.kind <> 'evening' or reminder.endpoint not like '%/first'
    or reminder.day <> '2030-07-13'::date then
    raise exception 'Unexpected evening reminder %', reminder;
  end if;
  perform public.finish_trip_reminder(reminder.endpoint, reminder.event_key);
  if exists (select 1 from public.claim_trip_reminders('2030-07-12 18:45Z')) then
    raise exception 'Evening reminder was claimed twice';
  end if;
  if exists (select 1 from public.claim_trip_reminders('2030-07-13 18:00Z')) then
    raise exception 'Evening reminder on the last night';
  end if;
end;
$$;
reset role;

-- Make the morning full in both bathrooms and opt in a guest without a booking.
insert into public.trip_bookings (trip_id, bathroom_id, user_id, booking_date, slot)
select room.trip_id, room.id, '71900000-0000-4000-8000-000000000002', '2030-07-13', slot
from public.bathrooms room cross join generate_series(24, 47) slot
where room.trip_id = '71910000-0000-4000-8000-000000000001'
on conflict do nothing;

set local role authenticated;
select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/third',
  repeat('a', 87), repeat('b', 22), false, true);
reset role;
set local role service_role;
do $$
begin
  if exists (select 1 from public.claim_trip_reminders('2030-07-12 18:45Z')) then
    raise exception 'Evening reminder when both bathrooms are full';
  end if;
end;
$$;

rollback;
