begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table trip_private.creation_gate (
  singleton boolean primary key default true check (singleton),
  password_hash text not null
);

revoke all on trip_private.creation_gate from public, anon, authenticated;

create function trip_private.set_trip_creation_password(p_password text) returns void
language plpgsql set search_path = ''
as $$
begin
  if p_password is null or char_length(p_password) < 12 or octet_length(p_password) > 72 then
    raise exception 'Choose a trip creation password with at least 12 characters and at most 72 bytes.'
      using errcode = '22023';
  end if;

  insert into trip_private.creation_gate (singleton, password_hash)
  values (true, extensions.crypt(p_password, extensions.gen_salt('bf', 12)))
  on conflict (singleton) do update set password_hash = excluded.password_hash;
end;
$$;

revoke all on function trip_private.set_trip_creation_password(text) from public, anon, authenticated;

alter function public.create_trip(text, date, date, text, text, text[]) set schema trip_private;
revoke all on function trip_private.create_trip(text, date, date, text, text, text[]) from public, anon, authenticated;

create function public.create_trip(
  p_name text, p_starts_on date, p_ends_on date, p_time_zone text,
  p_display_name text, p_bathrooms text[], p_creation_password text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  stored_hash text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to create a trip.' using errcode = '42501';
  end if;

  select password_hash into stored_hash from trip_private.creation_gate where singleton;
  if stored_hash is null then
    raise exception 'Trip creation is unavailable until an organizer password is set.' using errcode = '42501';
  end if;
  if p_creation_password is null or octet_length(p_creation_password) > 72
    or extensions.crypt(p_creation_password, stored_hash) is distinct from stored_hash
  then
    raise exception 'The trip creation password is incorrect.' using errcode = '42501';
  end if;

  return trip_private.create_trip(p_name, p_starts_on, p_ends_on, p_time_zone, p_display_name, p_bathrooms);
end;
$$;

revoke all on function public.create_trip(text, date, date, text, text, text[], text) from public, anon, authenticated;
grant execute on function public.create_trip(text, date, date, text, text, text[], text) to authenticated;

commit;
