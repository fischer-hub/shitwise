-- Run after all migrations using a local test database. All changes roll back.
begin;

delete from trip_private.creation_gate;
insert into auth.users (id) values
  ('b3000000-0000-4000-8000-000000000001'),
  ('b3000000-0000-4000-8000-000000000002');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b3000000-0000-4000-8000-000000000001', true);

do $$
begin
  if has_table_privilege('trip_private.creation_gate', 'select') then
    raise exception 'Guests can read the stored password hash';
  end if;
  if has_function_privilege('trip_private.set_trip_creation_password(text)', 'execute') then
    raise exception 'Guests can change the creation password';
  end if;
  if has_function_privilege('trip_private.create_trip(text,date,date,text,text,text[])', 'execute')
    or to_regprocedure('public.create_trip(text,date,date,text,text,text[])') is not null then
    raise exception 'Guests can bypass the password using the original create function';
  end if;

  begin
    perform public.create_trip('Fixture', current_date, current_date, 'UTC', 'Host', array['Upstairs'], 'local-organizer-test');
    raise exception 'Creation worked before any password was configured';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

reset role;
select trip_private.set_trip_creation_password('local-organizer-test');
set local role authenticated;

do $$
declare
  new_trip uuid;
begin
  begin
    perform public.create_trip('Fixture', current_date, current_date, 'UTC', 'Host', array['Upstairs'], 'wrong');
    raise exception 'The wrong password was accepted';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform public.create_trip('Fixture', current_date, current_date, 'UTC', 'Host', array['Upstairs'], null);
    raise exception 'A missing password was accepted';
  exception when insufficient_privilege then
    null;
  end;

  new_trip := public.create_trip('Fixture', current_date, current_date, 'UTC', 'Host', array['Upstairs'], 'local-organizer-test');
  if (select count(*) from public.trips where id = new_trip) <> 1 then
    raise exception 'The correct password did not create an accessible trip';
  end if;
  perform set_config('test.trip', new_trip::text, true);
  perform set_config('test.invite', public.get_trip_invite(new_trip)::text, true);
end;
$$;

select set_config('request.jwt.claim.sub', 'b3000000-0000-4000-8000-000000000002', true);

do $$
begin
  if public.join_trip(current_setting('test.invite')::uuid, 'Invitee')
    is distinct from current_setting('test.trip')::uuid then
    raise exception 'Invited guests should still be able to join without the password';
  end if;
end;
$$;

rollback;
