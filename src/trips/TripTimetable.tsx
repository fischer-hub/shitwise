import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Bathroom,
  changeSlot,
  inviteFor,
  listBathrooms,
  listSlots,
  nextShittapointment,
  SlotBooking,
  Trip,
} from './tripApi';
import {shiftDay, skippedSlots, slotTime, tripClock} from './tripTime';
import BathroomReviews from './BathroomReviews';
import TripRecap from './TripRecap';
import type {VisitRatingBooking} from './ratingApi';
import TripReminders from './TripReminders';
import {errorMessage} from './serviceError';

const hours = Array.from({length: 24}, (_, hour) => hour);
const minutes = [0, 1, 2, 3];
const dayLabel = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

function TripInvite({tripId}: {tripId: string}) {
  const [link, setLink] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);

  async function showInvite() {
    setLoading(true);
    setStatus('');
    try {
      const token = await inviteFor(tripId);
      if (!token) {
        throw new Error('Invite unavailable.');
      }
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = new URLSearchParams({invite: token}).toString();
      setLink(url.href);
    } catch (failure) {
      setStatus(errorMessage(failure));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={link ? 'trip-invite trip-invite-link' : 'trip-invite'}>
      {link ? (
        <>
          <label>
            Invite link
            <input
              readOnly
              value={link}
              onFocus={event => event.currentTarget.select()}
            />
          </label>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setStatus('Invite copied.');
              } catch {
                setStatus('Select the link and copy it.');
              }
            }}>
            Copy link
          </button>
        </>
      ) : (
        <button type="button" disabled={loading} onClick={showInvite}>
          Invite friends
        </button>
      )}
      {status ? <p role="status">{status}</p> : null}
    </div>
  );
}

export default function TripTimetable({
  trip,
  userId,
  initialDay,
  ratingsOnly = false,
  ratingsVersion = 0,
  onVisitRated,
}: {
  trip: Trip;
  userId: string;
  initialDay?: string;
  ratingsOnly?: boolean;
  ratingsVersion?: number;
  onVisitRated?: (booking: VisitRatingBooking) => void;
}) {
  const [clock, setClock] = useState(() => tripClock(trip.time_zone));
  const [day, setDay] = useState(() => {
    const requested = initialDay ? new Date(initialDay) : undefined;
    if (
      initialDay &&
      requested &&
      /^\d{4}-\d{2}-\d{2}$/.test(initialDay) &&
      initialDay >= trip.starts_on &&
      initialDay <= trip.ends_on &&
      Number.isFinite(requested.getTime()) &&
      requested.toISOString().slice(0, 10) === initialDay
    ) {
      return initialDay;
    }
    if (clock.day < trip.starts_on) {
      return trip.starts_on;
    }
    return clock.day > trip.ends_on ? trip.ends_on : clock.day;
  });
  const [bathrooms, setBathrooms] = useState<Bathroom[]>([]);
  const [bathroomId, setBathroomId] = useState('');
  const [loaded, setLoaded] = useState<{
    day: string;
    version: number;
    bookings: SlotBooking[];
  }>();
  const [version, setVersion] = useState(0);
  const [readError, setReadError] = useState('');
  const [bookingError, setBookingError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [showFullDay, setShowFullDay] = useState(false);
  const [requestedSlot, setRequestedSlot] = useState<number>();
  const [nextOwn, setNextOwn] =
    useState<Awaited<ReturnType<typeof nextShittapointment>>>();
  const [nextError, setNextError] = useState('');
  const detail = useRef<HTMLDivElement>(null);
  const focusDetail = useRef(false);
  const bookingAlert = useRef<HTMLParagraphElement>(null);
  const remindersOffer = useRef<HTMLDivElement>(null);
  const tripTitle = useRef<HTMLHeadingElement>(null);
  const tripEnded = clock.day > trip.ends_on;

  useEffect(() => {
    const timer = setInterval(
      () => setClock(tripClock(trip.time_zone)),
      15_000,
    );
    return () => clearInterval(timer);
  }, [trip.time_zone]);

  useEffect(() => {
    const request = new AbortController();
    let refreshing = false;
    let roomsLoaded = false;
    async function refresh(initial = false) {
      if (refreshing) {
        return;
      }
      refreshing = true;
      if (initial) {
        setReadError('');
      }
      try {
        const [rooms, bookings] = await Promise.all([
          roomsLoaded ? undefined : listBathrooms(trip.id, request.signal),
          listSlots(trip.id, day, request.signal),
        ]);
        if (!request.signal.aborted) {
          if (rooms) {
            roomsLoaded = true;
            setBathrooms(rooms);
            setBathroomId(current => current || rooms[0]?.id || '');
          }
          setReadError('');
          setLoaded({day, version, bookings});
        }
      } catch (failure) {
        if (initial && !request.signal.aborted) {
          setReadError(errorMessage(failure));
        }
      } finally {
        refreshing = false;
      }
    }
    refresh(true);
    if (tripEnded || ratingsOnly || typeof document === 'undefined') {
      return () => request.abort();
    }
    function syncVisible() {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    }
    const timer = window.setInterval(syncVisible, 10_000);
    document.addEventListener('visibilitychange', syncVisible);
    window.addEventListener('focus', syncVisible);
    return () => {
      request.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncVisible);
      window.removeEventListener('focus', syncVisible);
    };
  }, [trip.id, day, version, tripEnded, ratingsOnly]);

  const ready = loaded?.day === day && loaded.version === version;
  const room = bathrooms.find(item => item.id === bathroomId);
  const dayBookings = ready ? loaded.bookings : [];
  const roomBookings = dayBookings
    .filter(item => item.bathroom_id === room?.id)
    .sort((a, b) => a.slot - b.slot);
  const booked = new Map(roomBookings.map(item => [item.slot, item]));
  const firstFutureSlot =
    day < clock.day ? 96 : day === clock.day ? clock.slot + 1 : 0;
  const completedVisits = roomBookings.filter(
    booking =>
      day < clock.day || (day === clock.day && booking.slot < clock.slot),
  );
  const unbookable = useMemo(
    () => skippedSlots(day, trip.time_zone),
    [day, trip.time_zone],
  );
  const firstVisibleHour =
    day === clock.day ? Math.floor(firstFutureSlot / 4) : 0;
  const visibleHours = showFullDay ? hours : hours.slice(firstVisibleHour);
  const upcoming = roomBookings.filter(item => item.slot >= firstFutureSlot);
  const nextBooking = upcoming[0];
  const ownBookings = upcoming.filter(item => item.user_id === userId);
  const ownBooking = ownBookings.find(item => item.slot === requestedSlot);
  const nextBathroom = bathrooms.find(item => item.id === nextOwn?.bathroom_id);
  const {day: today, slot: currentSlot} = clock;

  useEffect(() => {
    if (tripEnded || ratingsOnly) {
      return;
    }
    const request = new AbortController();
    setNextError('');
    setNextOwn(undefined);
    nextShittapointment(trip, userId, today, currentSlot, request.signal)
      .then(booking => {
        if (!request.signal.aborted) {
          setNextOwn(booking);
        }
      })
      .catch(failure => {
        if (!request.signal.aborted) {
          setNextError(errorMessage(failure));
        }
      });
    return () => request.abort();
  }, [trip, tripEnded, ratingsOnly, userId, today, currentSlot, version]);

  useEffect(() => {
    if (ready && focusDetail.current) {
      focusDetail.current = false;
      detail.current?.focus();
    }
  }, [ready, day, bathroomId, requestedSlot]);

  useEffect(() => {
    if (bookingError) {
      bookingAlert.current?.focus();
    }
  }, [bookingError]);

  function nextFreeTime(roomId: string) {
    const taken = new Set(
      dayBookings
        .filter(item => item.bathroom_id === roomId)
        .map(item => item.slot),
    );
    for (let slot = firstFutureSlot; slot < 96; slot++) {
      if (!taken.has(slot) && !unbookable.has(slot)) {
        return `Next free ${slotTime(slot)}`;
      }
    }
    return 'No free slots';
  }

  function moveDay(offset: number) {
    setBookingError('');
    setNotice('');
    setShowFullDay(false);
    focusDetail.current = false;
    setRequestedSlot(undefined);
    setDay(current => shiftDay(current, offset));
  }

  async function updateSlot(slot: number, cancel: boolean) {
    if (
      !room ||
      saving ||
      !ready ||
      slot < firstFutureSlot ||
      unbookable.has(slot)
    ) {
      return;
    }
    setBookingError('');
    setNotice('');
    setSaving(true);
    try {
      await changeSlot(room.id, day, slot, cancel);
      if (!cancel) {
        focusDetail.current = true;
        setRequestedSlot(slot);
      } else {
        setRequestedSlot(undefined);
        setNotice('Shittapointment canceled.');
      }
    } catch (failure) {
      setBookingError(errorMessage(failure));
    } finally {
      setVersion(current => current + 1);
      setSaving(false);
    }
  }

  function selectOwnSlot(slot: number) {
    if (ownBooking?.slot === slot) {
      detail.current?.focus();
    } else {
      focusDetail.current = true;
      setRequestedSlot(slot);
    }
  }

  function showNextBooking() {
    if (!nextOwn) {
      return;
    }
    if (day === nextOwn.booking_date && bathroomId === nextOwn.bathroom_id) {
      selectOwnSlot(nextOwn.slot);
      return;
    }
    setNotice('');
    setBookingError('');
    setShowFullDay(false);
    focusDetail.current = true;
    setDay(nextOwn.booking_date);
    setBathroomId(nextOwn.bathroom_id);
    setRequestedSlot(nextOwn.slot);
  }

  const reviews =
    ready && room && (completedVisits.length > 0 || tripEnded) ? (
      <BathroomReviews
        key={`${room.id}:${day}:${ratingsOnly ? version : 0}:${ratingsVersion}`}
        bathroom={room}
        day={day}
        userId={userId}
        visits={completedVisits}
        tripEnded={tripEnded}
        onVisitRated={onVisitRated}
      />
    ) : null;

  const schedule =
    ready && room ? (
      <div
        className="trip-timetable"
        id="trip-time-slots"
        aria-label={`Time slots for ${room.name}`}>
        {visibleHours.map(hour => (
          <div className="trip-hour" key={hour}>
            {minutes.map(quarter => {
              const slot = hour * 4 + quarter;
              const start = slotTime(slot);
              const booking = booked.get(slot);
              const mine = booking?.user_id === userId;
              const past = slot < firstFutureSlot;
              if (!showFullDay && day === clock.day && past) {
                return null;
              }
              const skipped = unbookable.has(slot);
              const status = mine
                ? 'Yours'
                : booking?.guest.display_name ??
                  (past ? 'Past' : skipped ? 'Unavailable' : null);
              return (
                <button
                  type="button"
                  key={slot}
                  className={
                    mine
                      ? 'trip-booked trip-mine'
                      : booking
                      ? 'trip-booked'
                      : undefined
                  }
                  style={{gridColumn: quarter + 1}}
                  disabled={
                    saving || past || skipped || Boolean(booking && !mine)
                  }
                  aria-label={
                    booking
                      ? mine && !past
                        ? `View your ${start} shittapointment`
                        : `${start} booked by ${booking.guest.display_name}`
                      : past
                      ? `${start} has passed`
                      : skipped
                      ? `${start} is unavailable`
                      : `Book ${start}`
                  }
                  onClick={() =>
                    mine ? selectOwnSlot(slot) : updateSlot(slot, false)
                  }>
                  <time dateTime={start}>{start}</time>
                  {status ? <small>{status}</small> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    ) : null;

  const controls = (
    <div className="trip-schedule-controls">
      <div
        className="trip-actions trip-bathrooms"
        role="group"
        aria-label="Bathrooms">
        {bathrooms.map(item => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item.id === bathroomId}
            disabled={saving}
            onClick={() => {
              setBathroomId(item.id);
              focusDetail.current = false;
              setRequestedSlot(undefined);
              setBookingError('');
              setNotice('');
            }}>
            <span>{item.name}</span>
            {!ratingsOnly && ready && day >= clock.day ? (
              <small>{nextFreeTime(item.id)}</small>
            ) : null}
          </button>
        ))}
      </div>
      <div className="trip-day">
        <div className="trip-day-navigation">
          <button
            type="button"
            aria-label="Previous day"
            disabled={saving || day <= trip.starts_on}
            onClick={() => moveDay(-1)}>
            ‹
          </button>
          <strong>{dayLabel.format(new Date(`${day}T00:00:00Z`))}</strong>
          <button
            type="button"
            aria-label="Next day"
            disabled={saving || day >= trip.ends_on}
            onClick={() => moveDay(1)}>
            ›
          </button>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => setVersion(current => current + 1)}>
          Refresh
        </button>
      </div>
    </div>
  );

  if (ratingsOnly) {
    return (
      <>
        {controls}
        {readError ? (
          <p role="alert" className="trip-error">
            {readError}
          </p>
        ) : null}
        {!ready && !readError ? <p role="status">Loading ratings…</p> : null}
        {ready && !reviews ? (
          <p>
            Completed shittapointments can be rated here. Overall bathroom
            ratings open after the trip.
          </p>
        ) : (
          reviews
        )}
      </>
    );
  }

  return (
    <section aria-label="Trip timetable">
      <div className="trip-heading">
        <div>
          <h2 id="trip-screen-title" tabIndex={-1} ref={tripTitle}>
            {trip.name}
          </h2>
          <p>{trip.time_zone} · 15-minute slots</p>
        </div>
        {!tripEnded && trip.host_id === userId ? (
          <TripInvite tripId={trip.id} />
        ) : null}
      </div>
      {tripEnded ? <TripRecap tripId={trip.id} /> : null}
      <div ref={remindersOffer} />
      {!tripEnded ? (
        <section
          className="trip-next-own"
          aria-labelledby="trip-next-own-title">
          <div>
            <h3 id="trip-next-own-title">Your next shittapointment</h3>
            <p role="status">
              {nextError ? (
                'Couldn’t load your next shittapointment.'
              ) : nextOwn ? (
                <>
                  <time
                    className="trip-next-own-time"
                    dateTime={`${nextOwn.booking_date}T${slotTime(
                      nextOwn.slot,
                    )}`}>
                    {slotTime(nextOwn.slot)}
                  </time>{' '}
                  {dayLabel.format(
                    new Date(`${nextOwn.booking_date}T00:00:00Z`),
                  )}
                  {nextBathroom ? ` · ${nextBathroom.name}` : null}
                </>
              ) : nextOwn === null ? (
                'No upcoming shittapointments.'
              ) : (
                'Loading your booking…'
              )}
            </p>
          </div>
          {nextOwn && nextBathroom ? (
            <button type="button" disabled={saving} onClick={showNextBooking}>
              View booking
            </button>
          ) : nextError ? (
            <button
              type="button"
              onClick={() => setVersion(current => current + 1)}>
              Retry
            </button>
          ) : null}
        </section>
      ) : null}
      {controls}
      {notice ? <p role="status">{notice}</p> : null}
      {bookingError ? (
        <p role="alert" className="trip-error" tabIndex={-1} ref={bookingAlert}>
          {bookingError}
        </p>
      ) : null}
      {readError ? (
        <p role="alert" className="trip-error">
          {readError}
        </p>
      ) : null}
      {!ready && !readError ? <p role="status">Loading timetable…</p> : null}
      {ready && room && day >= clock.day ? (
        <div className="trip-next-guest">
          <p>
            <strong>Up next</strong>{' '}
            {nextBooking
              ? `${
                  nextBooking.user_id === userId
                    ? 'You'
                    : nextBooking.guest.display_name
                } · ${slotTime(nextBooking.slot)}`
              : 'No upcoming shittapointments for this day.'}
          </p>
          <button
            type="button"
            className="trip-day-view"
            aria-expanded={showFullDay}
            aria-controls="trip-time-slots"
            disabled={day !== clock.day}
            onClick={() => setShowFullDay(value => !value)}>
            {showFullDay ? 'Show from now' : 'Show full day'}
          </button>
        </div>
      ) : null}
      {tripEnded ? reviews : null}
      {ready && room && ownBooking ? (
        <div
          className="trip-own-slot"
          role="region"
          tabIndex={-1}
          ref={detail}
          aria-label="Your shittapointment">
          <div>
            <strong>Your shittapointment</strong>
            <div>
              {room.name} · {slotTime(ownBooking.slot)}–
              {slotTime(ownBooking.slot + 1)}
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => updateSlot(ownBooking.slot, true)}>
            Cancel shittapointment
          </button>
        </div>
      ) : null}
      {schedule && tripEnded ? (
        <details className="trip-past-timetable">
          <summary>View timetable</summary>
          {schedule}
        </details>
      ) : null}
      {!tripEnded ? schedule : null}
      {!tripEnded ? reviews : null}
      <TripReminders
        userId={userId}
        offerOnOpen={!tripEnded}
        offerTarget={remindersOffer}
        tripHeading={tripTitle}
      />
    </section>
  );
}
