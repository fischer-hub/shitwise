begin;

create table trip_private.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth_key text not null,
  booking_reminders boolean not null,
  evening_reminders boolean not null
);

create index push_subscriptions_user_idx on trip_private.push_subscriptions (user_id);
create index trip_bookings_trip_day_user_idx on public.trip_bookings (trip_id, booking_date, user_id);

create table trip_private.push_deliveries (
  endpoint text not null references trip_private.push_subscriptions (endpoint) on delete cascade,
  event_key text not null,
  claimed_at timestamptz not null,
  attempts integer not null default 1,
  finished boolean not null default false,
  primary key (endpoint, event_key)
);

alter table trip_private.push_subscriptions enable row level security;
alter table trip_private.push_deliveries enable row level security;

create function public.get_push_preferences(p_endpoint text)
returns table (booking_reminders boolean, evening_reminders boolean)
language sql stable security definer set search_path = ''
as $$
  select s.booking_reminders, s.evening_reminders
  from trip_private.push_subscriptions s
  where s.endpoint = p_endpoint and s.user_id = (select auth.uid());
$$;

create function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth_key text,
  p_booking_reminders boolean, p_evening_reminders boolean
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  member_id uuid := auth.uid();
begin
  if member_id is null then
    raise exception 'Sign in to enable reminders.' using errcode = '42501';
  end if;

  if not coalesce(
    length(p_endpoint) <= 2048 and
    p_endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[^[:space:]#]+$' and
    p_p256dh ~ '^[A-Za-z0-9_-]{87}$' and
    p_auth_key ~ '^[A-Za-z0-9_-]{22}$',
    false
  ) then
    raise exception 'This browser provided an invalid push subscription.';
  end if;

  insert into trip_private.push_subscriptions as s
    (endpoint, user_id, p256dh, auth_key, booking_reminders, evening_reminders)
  values
    (p_endpoint, member_id, p_p256dh, p_auth_key, p_booking_reminders, p_evening_reminders)
  on conflict (endpoint) do update
  set p256dh = excluded.p256dh, auth_key = excluded.auth_key,
      booking_reminders = excluded.booking_reminders,
      evening_reminders = excluded.evening_reminders
  where s.user_id = member_id;

  if not found then
    raise exception 'This browser’s subscription belongs to a different guest.' using errcode = '42501';
  end if;
end;
$$;

create function public.claim_trip_reminders(p_now timestamptz default now())
returns table (
  endpoint text, p256dh text, auth_key text, event_key text,
  kind text, trip_id uuid, day date
)
language sql security definer set search_path = ''
as $$
  delete from trip_private.push_deliveries d where d.claimed_at < p_now - interval '14 days';

  with local_trips as (
    select t.id, t.starts_on, t.ends_on, t.time_zone,
      p_now at time zone t.time_zone as local_now
    from public.trips t
    where t.starts_on <= (p_now at time zone 'UTC')::date + 2
      and t.ends_on >= (p_now at time zone 'UTC')::date - 1
  ),
  due as (
    select s.endpoint, b.trip_id, b.booking_date as day,
      'booking'::text as kind,
      concat('booking:', b.bathroom_id, ':', b.booking_date, ':', b.slot) as event_key
    from local_trips t
    join public.trip_bookings b on b.trip_id = t.id
      and b.booking_date between t.local_now::date and t.local_now::date + 1
    join trip_private.push_subscriptions s on s.user_id = b.user_id and s.booking_reminders
    cross join lateral (
      select (b.booking_date + make_interval(mins => b.slot * 15)) at time zone t.time_zone as starts_at
    ) booking
    where booking.starts_at > p_now and booking.starts_at <= p_now + interval '5 minutes'

    union all

    select s.endpoint, t.id, t.local_now::date + 1,
      'evening'::text, concat('evening:', t.id, ':', t.local_now::date + 1)
    from local_trips t
    join public.trip_members m on m.trip_id = t.id
    join trip_private.push_subscriptions s on s.user_id = m.user_id and s.evening_reminders
    where t.local_now::time >= time '20:00' and t.local_now::time < time '21:00'
      and t.local_now::date + 1 between t.starts_on and t.ends_on
      and not exists (
        select 1 from public.trip_bookings b
        where b.trip_id = t.id and b.user_id = m.user_id
          and b.booking_date = t.local_now::date + 1 and b.slot >= 24 and b.slot < 48
      )
      and exists (
        select 1 from public.bathrooms room
        cross join generate_series(24, 47) as morning(slot)
        where room.trip_id = t.id
          and ((t.local_now::date + 1 + make_interval(mins => morning.slot * 15))
            at time zone t.time_zone at time zone t.time_zone)
            = t.local_now::date + 1 + make_interval(mins => morning.slot * 15)
          and not exists (
            select 1 from public.trip_bookings b
            where b.bathroom_id = room.id and b.booking_date = t.local_now::date + 1
              and b.slot = morning.slot
          )
      )
  ),
  available as (
    select due.*
    from due
    where not exists (
      select 1 from trip_private.push_deliveries d
      where d.endpoint = due.endpoint and d.event_key = due.event_key
        and (d.finished or d.attempts >= 3 or d.claimed_at > p_now - interval '2 minutes')
    )
    order by kind, day, event_key, endpoint
    limit 100
  ),
  claimed as (
    insert into trip_private.push_deliveries as d (endpoint, event_key, claimed_at)
    select a.endpoint, a.event_key, p_now from available a
    on conflict (endpoint, event_key) do update
    set claimed_at = excluded.claimed_at, attempts = d.attempts + 1
    where not d.finished and d.attempts < 3 and d.claimed_at <= p_now - interval '2 minutes'
    returning d.endpoint, d.event_key
  )
  select s.endpoint, s.p256dh, s.auth_key, a.event_key, a.kind, a.trip_id, a.day
  from claimed c
  join available a using (endpoint, event_key)
  join trip_private.push_subscriptions s on s.endpoint = c.endpoint;
$$;

create function public.finish_trip_reminder(p_endpoint text, p_event_key text)
returns void
language sql security definer set search_path = ''
as $$
  update trip_private.push_deliveries
  set finished = true where endpoint = p_endpoint and event_key = p_event_key;
$$;

create function public.remove_expired_push_subscription(p_endpoint text)
returns void
language sql security definer set search_path = ''
as $$
  delete from trip_private.push_subscriptions where endpoint = p_endpoint;
$$;

revoke all on function public.get_push_preferences(text),
  public.save_push_subscription(text, text, text, boolean, boolean),
  public.claim_trip_reminders(timestamptz),
  public.finish_trip_reminder(text, text),
  public.remove_expired_push_subscription(text)
from public, anon, authenticated;

grant execute on function public.get_push_preferences(text),
  public.save_push_subscription(text, text, text, boolean, boolean) to authenticated;
grant execute on function public.claim_trip_reminders(timestamptz),
  public.finish_trip_reminder(text, text),
  public.remove_expired_push_subscription(text) to service_role;

commit;
