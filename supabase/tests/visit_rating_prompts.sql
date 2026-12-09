begin;

insert into auth.users (id) values
  ('75900000-0000-4000-8000-000000000001'),
  ('75900000-0000-4000-8000-000000000002');

insert into public.trips (id, host_id, name, starts_on, ends_on, time_zone)
values (
  '75910000-0000-4000-8000-000000000001', '75900000-0000-4000-8000-000000000001',
  'Prompt test', current_date - 2, current_date + 2, 'UTC'
);

insert into public.trip_members values
  ('75910000-0000-4000-8000-000000000001', '75900000-0000-4000-8000-000000000001', 'Host'),
  ('75910000-0000-4000-8000-000000000001', '75900000-0000-4000-8000-000000000002', 'Guest');

insert into public.bathrooms values
  ('75920000-0000-4000-8000-000000000001', '75910000-0000-4000-8000-000000000001', 'Upstairs', 1);

insert into public.trip_bookings values
  ('75910000-0000-4000-8000-000000000001', '75920000-0000-4000-8000-000000000001',
    '75900000-0000-4000-8000-000000000001', current_date - 1, 32),
  ('75910000-0000-4000-8000-000000000001', '75920000-0000-4000-8000-000000000001',
    '75900000-0000-4000-8000-000000000001', current_date - 1, 36),
  ('75910000-0000-4000-8000-000000000001', '75920000-0000-4000-8000-000000000001',
    '75900000-0000-4000-8000-000000000002', current_date - 1, 37),
  ('75910000-0000-4000-8000-000000000001', '75920000-0000-4000-8000-000000000001',
    '75900000-0000-4000-8000-000000000001', current_date + 1, 36);

set local role authenticated;
select set_config('request.jwt.claim.sub', '75900000-0000-4000-8000-000000000002', true);

do $$
begin
  if (select slot from public.next_visit_rating_prompt()) is distinct from 37 then
    raise exception 'Another guest’s booking appeared in the prompt';
  end if;
  perform public.decline_visit_rating_prompt(
    '75920000-0000-4000-8000-000000000001', current_date - 1, 36::smallint
  );
end;
$$;

select set_config('request.jwt.claim.sub', '75900000-0000-4000-8000-000000000001', true);

do $$
declare
  room uuid := '75920000-0000-4000-8000-000000000001';
begin
  if (select slot from public.next_visit_rating_prompt()) is distinct from 36 then
    raise exception 'Expected the newest own completed booking';
  end if;

  perform public.decline_visit_rating_prompt(room, current_date - 1, 36::smallint);
  perform public.decline_visit_rating_prompt(room, current_date - 1, 36::smallint);
  if (select slot from public.next_visit_rating_prompt()) is distinct from 32 then
    raise exception 'Declining should skip that booking and leave the older one eligible';
  end if;

  perform public.save_visit_rating(room, current_date - 1, 32::smallint, 5::smallint, 'Rated at startup');
  if exists (select 1 from public.next_visit_rating_prompt()) then
    raise exception 'Rated, declined, or future bookings appeared in the prompt';
  end if;

  perform public.save_visit_rating(room, current_date - 1, 36::smallint, 4::smallint, null);
  if not exists (
    select 1 from public.visit_ratings
    where bathroom_id = room and booking_date = current_date - 1 and slot = 36 and rating = 4
  ) then
    raise exception 'A declined booking could no longer be rated';
  end if;
end;
$$;

rollback;
