import React, {useEffect, useState} from 'react';
import {
  Bathroom,
  changeSlot,
  inviteFor,
  listBathrooms,
  listSlots,
  SlotBooking,
  Trip,
} from './tripApi';
import {shiftDay, slotTime, tripClock} from './tripTime';
import BathroomReviews from './BathroomReviews';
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
    <div className="trip-invite">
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
}: {
  trip: Trip;
  userId: string;
}) {
  const [clock, setClock] = useState(() => tripClock(trip.time_zone));
  const [day, setDay] = useState(() => {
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

  useEffect(() => {
    const timer = setInterval(
      () => setClock(tripClock(trip.time_zone)),
      15_000,
    );
    return () => clearInterval(timer);
  }, [trip.time_zone]);

  useEffect(() => {
    const request = new AbortController();
    async function refresh() {
      setReadError('');
      try {
        const [rooms, bookings] = await Promise.all([
          listBathrooms(trip.id, request.signal),
          listSlots(trip.id, day, request.signal),
        ]);
        if (!request.signal.aborted) {
          setBathrooms(rooms);
          setBathroomId(current => current || rooms[0]?.id || '');
          setLoaded({day, version, bookings});
        }
      } catch (failure) {
        if (!request.signal.aborted) {
          setReadError(errorMessage(failure));
        }
      }
    }
    refresh();
    return () => request.abort();
  }, [trip.id, day, version]);

  const ready = loaded?.day === day && loaded.version === version;
  const room = bathrooms.find(item => item.id === bathroomId);
  const booked = new Map(
    (ready ? loaded.bookings : [])
      .filter(item => item.bathroom_id === room?.id)
      .map(item => [item.slot, item]),
  );

  const completedVisits = Array.from(booked.values()).filter(
    booking =>
      day < clock.day || (day === clock.day && booking.slot < clock.slot),
  );
  const tripEnded = clock.day > trip.ends_on;

  function moveDay(offset: number) {
    setBookingError('');
    setNotice('');
    setDay(current => shiftDay(current, offset));
  }

  async function updateSlot(slot: number, cancel: boolean) {
    if (!room || saving || !ready) {
      return;
    }
    setBookingError('');
    setNotice('');
    setSaving(true);
    try {
      await changeSlot(room.id, day, slot, cancel);
      setNotice(
        cancel
          ? 'Shittapointment canceled.'
          : `Booked ${room.name} at ${slotTime(slot)}.`,
      );
    } catch (failure) {
      setBookingError(errorMessage(failure));
    } finally {
      setVersion(current => current + 1);
      setSaving(false);
    }
  }

  return (
    <section aria-label="Trip timetable">
      <div className="trip-heading">
        <div>
          <h2>{trip.name}</h2>
          <p>{trip.time_zone} · 15-minute slots</p>
        </div>
        {trip.host_id === userId ? <TripInvite tripId={trip.id} /> : null}
      </div>
      <div className="trip-actions" role="group" aria-label="Bathrooms">
        {bathrooms.map(item => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item.id === bathroomId}
            disabled={saving}
            onClick={() => {
              setBathroomId(item.id);
              setBookingError('');
              setNotice('');
            }}>
            {item.name}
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
      {notice ? <p role="status">{notice}</p> : null}
      {bookingError ? (
        <p role="alert" className="trip-error">
          {bookingError}
        </p>
      ) : null}
      {readError ? (
        <p role="alert" className="trip-error">
          {readError}
        </p>
      ) : null}
      {!ready && !readError ? <p role="status">Loading timetable…</p> : null}
      {ready && room && (completedVisits.length > 0 || tripEnded) ? (
        <BathroomReviews
          key={`${room.id}:${day}`}
          bathroom={room}
          day={day}
          userId={userId}
          visits={completedVisits}
          tripEnded={tripEnded}
        />
      ) : null}
      {ready && room ? (
        <div
          className="trip-timetable"
          aria-label={`Time slots for ${room.name}`}>
          {hours.map(hour => (
            <div className="trip-hour" key={hour}>
              {minutes.map(quarter => {
                const slot = hour * 4 + quarter;
                const start = slotTime(slot);
                const booking = booked.get(slot);
                const mine = booking?.user_id === userId;
                const past =
                  day < clock.day || (day === clock.day && slot <= clock.slot);
                const info = booking
                  ? mine
                    ? 'Yours · cancel'
                    : booking.guest.display_name
                  : past
                  ? 'Past'
                  : 'Book';
                return (
                  <button
                    type="button"
                    key={slot}
                    className={booking ? 'trip-booked' : undefined}
                    disabled={saving || past || Boolean(booking && !mine)}
                    aria-label={
                      booking
                        ? mine && !past
                          ? `Cancel your ${start} shittapointment`
                          : `${start} booked by ${booking.guest.display_name}`
                        : past
                        ? `${start} has passed`
                        : `Book ${start}`
                    }
                    onClick={() => updateSlot(slot, mine)}>
                    <time dateTime={start}>{start}</time>
                    <small>{mine && past ? 'Yours' : info}</small>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
