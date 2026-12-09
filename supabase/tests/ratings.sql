-- Run after applying the trip and ratings migrations. All fixture data is rolled back.
begin;

insert into auth.users (id) values
  ('b2000000-0000-4000-8000-000000000001'),
  ('b2000000-0000-4000-8000-000000000002'),
  ('b2000000-0000-4000-8000-000000000003');

insert into public.trips (id, host_id, name, starts_on, ends_on, time_zone) values
  ('b2100000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000001',
   'Finished trip', current_date - 1, current_date - 1, 'UTC'),
  ('b2100000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000001',
   'Active trip', current_date - 1, current_date + 1, 'UTC');

insert into public.trip_members (trip_id, user_id, display_name) values
  ('b2100000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000001', 'Host'),
  ('b2100000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000002', 'Guest'),
  ('b2100000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000001', 'Host');

insert into public.bathrooms (id, trip_id, name, position) values
  ('b2200000-0000-4000-8000-000000000001', 'b2100000-0000-4000-8000-000000000001', 'Upstairs', 1),
  ('b2200000-0000-4000-8000-000000000002', 'b2100000-0000-4000-8000-000000000001', 'Downstairs', 2),
  ('b2200000-0000-4000-8000-000000000003', 'b2100000-0000-4000-8000-000000000002', 'Upstairs', 1);

insert into public.trip_bookings (trip_id, bathroom_id, user_id, booking_date, slot) values
  ('b2100000-0000-4000-8000-000000000001', 'b2200000-0000-4000-8000-000000000001',
   'b2000000-0000-4000-8000-000000000001', current_date - 1, 32),
  ('b2100000-0000-4000-8000-000000000002', 'b2200000-0000-4000-8000-000000000003',
   'b2000000-0000-4000-8000-000000000001', current_date - 1, 32),
  ('b2100000-0000-4000-8000-000000000002', 'b2200000-0000-4000-8000-000000000003',
   'b2000000-0000-4000-8000-000000000001', current_date + 1, 32);

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b2000000-0000-4000-8000-000000000001', true);

do $$
declare
  upstairs uuid := 'b2200000-0000-4000-8000-000000000001';
  downstairs uuid := 'b2200000-0000-4000-8000-000000000002';
  active_room uuid := 'b2200000-0000-4000-8000-000000000003';
  yesterday date := current_date - 1;
begin
  perform public.save_visit_rating(upstairs, yesterday, 32::smallint, 5::smallint, '  Clean  ');
  if not exists (select from public.visit_ratings where bathroom_id = upstairs and rating = 5 and comment = 'Clean') then
    raise exception 'Visit rating or trimmed comment was not saved';
  end if;
  perform public.save_visit_rating(upstairs, yesterday, 32::smallint, 4::smallint, '   ');
  if (select count(*) from public.visit_ratings where bathroom_id = upstairs) <> 1
    or not exists (select from public.visit_ratings where bathroom_id = upstairs and rating = 4 and comment is null) then
    raise exception 'Editing a visit rating should update the same row and allow a blank comment';
  end if;
  perform public.save_visit_rating(active_room, yesterday, 32::smallint, 5::smallint, null);
  begin
    perform public.save_visit_rating(active_room, current_date + 1, 32::smallint, 5::smallint, null);
    raise exception 'An upcoming booking was rateable';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_bathroom_rating(active_room, 4::smallint, null);
    raise exception 'An active trip allowed an overall review';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_bathroom_rating(upstairs, 6::smallint, null);
    raise exception 'An invalid star rating was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_bathroom_rating(upstairs, 4::smallint, repeat('x', 501));
    raise exception 'An overly long comment was accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.save_bathroom_rating(upstairs, 5::smallint, 'Lots of space');
  perform public.save_bathroom_rating(downstairs, 3::smallint, null);
  if (select count(*) from public.bathroom_ratings) <> 2 then
    raise exception 'Two bathrooms should allow separate overall ratings';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'b2000000-0000-4000-8000-000000000002', true);

do $$
declare
  upstairs uuid := 'b2200000-0000-4000-8000-000000000001';
begin
  if (select count(*) from public.visit_ratings) <> 1 then
    raise exception 'Guests should only see visit ratings for their own trips';
  end if;
  begin
    perform public.save_visit_rating(upstairs, current_date - 1, 32::smallint, 1::smallint, null);
    raise exception 'A guest could edit another person’s visit rating';
  exception when insufficient_privilege then null;
  end;
  perform public.save_bathroom_rating(upstairs, 4::smallint, null);
  if (select count(*) from public.bathroom_ratings where bathroom_id = upstairs) <> 2 then
    raise exception 'Members must have separate overall ratings for the same bathroom';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'b2000000-0000-4000-8000-000000000003', true);

do $$
begin
  if exists (select from public.visit_ratings) or exists (select from public.bathroom_ratings) then
    raise exception 'An outsider could read ratings';
  end if;
  begin
    perform public.save_bathroom_rating('b2200000-0000-4000-8000-000000000001', 5::smallint, null);
    raise exception 'An outsider could rate a bathroom';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
