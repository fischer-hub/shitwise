import React, {useEffect, useState} from 'react';
import {listTripBookings, TripBooking} from './tripApi';
import {errorMessage} from './serviceError';
import {slotTime} from './tripTime';

export function summarizeBookings(bookings: TripBooking[]) {
  const members = new Map<
    string,
    {name: string; slots: number; longest: number}
  >();
  const lastByRoomAndUser = new Map<
    string,
    {position: number; length: number}
  >();
  const hours = Array.from({length: 24}, (_, hour) => ({hour, count: 0}));
  let earliestSlot = 96;
  const earliest = new Set<string>();
  const chronological = [...bookings].sort(
    (a, b) => a.booking_date.localeCompare(b.booking_date) || a.slot - b.slot,
  );

  for (const booking of chronological) {
    const {user_id, bathroom_id, booking_date, slot, guest} = booking;
    const member = members.get(user_id) ?? {
      name: guest.display_name,
      slots: 0,
      longest: 0,
    };
    member.slots += 1;
    const day = Date.parse(`${booking_date}T00:00:00Z`) / 86_400_000;
    const position = day * 96 + slot;
    const roomAndUser = `${bathroom_id}:${user_id}`;
    const previous = lastByRoomAndUser.get(roomAndUser);
    const length =
      previous?.position === position - 1 ? previous.length + 1 : 1;
    lastByRoomAndUser.set(roomAndUser, {position, length});
    member.longest = Math.max(member.longest, length);
    members.set(user_id, member);
    hours[Math.floor(slot / 4)].count += 1;
    if (slot < earliestSlot) {
      earliestSlot = slot;
      earliest.clear();
    }
    if (slot === earliestSlot) {
      earliest.add(user_id);
    }
  }

  const guests = [...members.values()];
  const most = Math.max(0, ...guests.map(member => member.slots));
  const longest = Math.max(0, ...guests.map(member => member.longest));
  const sortedNames = (names: string[]) =>
    names.sort((a, b) => a.localeCompare(b));
  return {
    most,
    mostNames: sortedNames(
      guests.filter(member => member.slots === most).map(member => member.name),
    ),
    longest,
    longestNames: sortedNames(
      guests
        .filter(member => member.longest === longest)
        .map(member => member.name),
    ),
    earliestSlot,
    earliestNames: sortedNames([...earliest].map(id => members.get(id)!.name)),
    busiest: hours
      .filter(hour => hour.count > 0)
      .sort((a, b) => b.count - a.count || a.hour - b.hour)
      .slice(0, 5),
  };
}

export default function TripRecap({tripId}: {tripId: string}) {
  const [bookings, setBookings] = useState<TripBooking[]>();
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    setError('');
    listTripBookings(tripId, request.signal)
      .then(result => {
        if (!request.signal.aborted) {
          setBookings(result);
        }
      })
      .catch(failure => {
        if (!request.signal.aborted) {
          setError(errorMessage(failure));
        }
      });
    return () => request.abort();
  }, [tripId, version]);

  const recap = bookings?.length ? summarizeBookings(bookings) : null;

  return (
    <section className="trip-recap" aria-labelledby="trip-recap-title">
      <h3 id="trip-recap-title">Trip recap</h3>
      {error ? (
        <>
          <p role="alert" className="trip-error">
            {error}
          </p>
          <button
            type="button"
            onClick={() => setVersion(current => current + 1)}>
            Retry recap
          </button>
        </>
      ) : recap ? (
        <>
          <dl className="trip-recap-stats">
            <div>
              <dt>Most slots booked</dt>
              <dd>
                <strong>
                  {recap.most} {recap.most === 1 ? 'slot' : 'slots'}
                </strong>{' '}
                · {recap.most * 15} min booked
              </dd>
              <dd>{recap.mostNames.join(', ')}</dd>
            </div>
            <div>
              <dt>Longest shittapointment</dt>
              <dd>
                <strong>{recap.longest * 15} min</strong>
              </dd>
              <dd>{recap.longestNames.join(', ')}</dd>
            </div>
            <div>
              <dt>Earliest shittapointment</dt>
              <dd>
                <strong>{slotTime(recap.earliestSlot)}</strong>
              </dd>
              <dd>{recap.earliestNames.join(', ')}</dd>
            </div>
          </dl>
          <h4>Busiest hours</h4>
          <ul className="trip-recap-chart">
            {recap.busiest.map(({hour, count}) => (
              <li key={hour}>
                <span>{slotTime(hour * 4)}</span>
                <span className="trip-recap-track" aria-hidden="true">
                  <span
                    style={{
                      width: `${(100 * count) / recap.busiest[0].count}%`,
                    }}
                  />
                </span>
                <span>
                  {count} {count === 1 ? 'slot' : 'slots'}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p role="status">
          {bookings ? 'No bookings for this trip.' : 'Loading recap…'}
        </p>
      )}
    </section>
  );
}
