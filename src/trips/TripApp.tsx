import React, {FormEvent, useEffect, useRef, useState} from 'react';
import {
  createTrip,
  ensureGuest,
  errorMessage,
  joinTrip,
  listTrips,
  savedUser,
  Trip,
} from './tripApi';
import TripTimetable from './TripTimetable';
import {tripClock} from './tripTime';
import './trips.css';

function inviteFromUrl() {
  return new URLSearchParams(window.location.hash.slice(1)).get('invite');
}

function rememberTrip(id: string | null) {
  const url = new URL(window.location.href);
  if (id) {
    url.searchParams.set('trip', id);
  } else {
    url.searchParams.delete('trip');
  }
  url.hash = '';
  window.history.replaceState(null, '', url);
}

function TripSetup({
  onSubmit,
  disabled,
}: {
  onSubmit: (data: FormData) => void;
  disabled: boolean;
}) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [start, setStart] = useState(() => tripClock(timezone).day);
  const [end, setEnd] = useState(start);
  return (
    <form
      className="trip-form"
      onSubmit={event => {
        event.preventDefault();
        onSubmit(new FormData(event.currentTarget));
      }}>
      <h2>Create a trip</h2>
      <label>
        Trip name
        <input name="name" required maxLength={80} />
      </label>
      <label>
        Your name
        <input
          name="displayName"
          required
          maxLength={40}
          autoComplete="nickname"
        />
      </label>
      <div className="trip-date-fields">
        <label>
          First day
          <input
            name="start"
            type="date"
            required
            value={start}
            onChange={event => {
              const value = event.currentTarget.value;
              setStart(value);
              if (end < value) {
                setEnd(value);
              }
            }}
          />
        </label>
        <label>
          Last day
          <input
            name="end"
            type="date"
            required
            min={start}
            value={end}
            onChange={event => setEnd(event.currentTarget.value)}
          />
        </label>
      </div>
      <label>
        Trip time zone
        <input name="timezone" defaultValue={timezone} required />
      </label>
      <label>
        Bathroom names, one per line
        <textarea
          name="bathrooms"
          rows={3}
          defaultValue="Bathroom 1"
          required
        />
      </label>
      <button className="trip-primary" disabled={disabled}>
        Create trip
      </button>
    </form>
  );
}

export default function TripApp() {
  const [invite, setInvite] = useState(inviteFromUrl);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [userId, setUserId] = useState('');
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [startupError, setStartupError] = useState('');
  const [loadVersion, setLoadVersion] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const session = await savedUser();
        const available = session ? await listTrips() : [];
        if (active) {
          const savedTrip = new URLSearchParams(window.location.search).get(
            'trip',
          );
          setUserId(session?.id ?? '');
          setTrips(available);
          setSelectedId(
            available.find(trip => trip.id === savedTrip)?.id ??
              available[0]?.id ??
              null,
          );
        }
      } catch (failure) {
        if (active) {
          setStartupError(errorMessage(failure));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [loadVersion]);

  const trip = trips.find(item => item.id === selectedId);
  const chooseTrip = (id: string) => {
    setSelectedId(id);
    setCreating(false);
    setError('');
    rememberTrip(id);
  };

  async function submit(action: () => Promise<string>) {
    if (pending.current) {
      return;
    }
    pending.current = true;
    setError('');
    setSubmitting(true);
    try {
      const session = await ensureGuest();
      const id = await action();
      setUserId(session.id);
      setInvite(null);
      chooseTrip(id);
      try {
        setTrips(await listTrips());
      } catch (failure) {
        setStartupError(errorMessage(failure));
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  function submitSetup(form: FormData) {
    const value = (name: string) => String(form.get(name) ?? '').trim();
    submit(() =>
      createTrip({
        name: value('name'),
        startsOn: value('start'),
        endsOn: value('end'),
        timeZone: value('timezone'),
        displayName: value('displayName'),
        bathrooms: value('bathrooms')
          .split('\n')
          .map(name => name.trim())
          .filter(Boolean),
      }),
    );
  }

  function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invite === null) {
      return;
    }
    const name = String(
      new FormData(event.currentTarget).get('displayName') ?? '',
    ).trim();
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(invite)) {
      setError('This invite link is invalid.');
      return;
    }
    submit(() => joinTrip(invite, name));
  }

  const showSetup = creating || !trip;
  return (
    <main className="trip-app">
      <header className="trip-app-header">
        <h1>Shitwise</h1>
        {trip && !creating && !invite && !startupError ? (
          <button
            type="button"
            onClick={() => {
              setError('');
              setCreating(true);
            }}>
            New trip
          </button>
        ) : null}
      </header>
      {error ? (
        <p role="alert" className="trip-error">
          {error}
        </p>
      ) : null}
      {loading ? <p role="status">Loading trips…</p> : null}
      {startupError ? (
        <div>
          <p role="alert" className="trip-error">
            {startupError}
          </p>
          <button
            type="button"
            onClick={() => {
              setStartupError('');
              setLoading(true);
              setLoadVersion(value => value + 1);
            }}>
            Retry
          </button>
        </div>
      ) : null}
      {!loading && !startupError ? (
        <>
          {invite !== null ? (
            <form className="trip-form" onSubmit={submitInvite}>
              <h2>Join the trip</h2>
              <label>
                Your name
                <input
                  name="displayName"
                  required
                  maxLength={40}
                  autoComplete="nickname"
                />
              </label>
              <div className="trip-actions">
                <button className="trip-primary" disabled={submitting}>
                  Join trip
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setInvite(null);
                    setError('');
                    rememberTrip(selectedId);
                  }}>
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
          {invite === null && showSetup ? (
            <>
              <TripSetup onSubmit={submitSetup} disabled={submitting} />
              {trip ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => chooseTrip(trip.id)}>
                  Back to trip
                </button>
              ) : null}
            </>
          ) : null}
          {invite === null && !showSetup && trip ? (
            <>
              {trips.length > 1 ? (
                <label className="trip-picker">
                  Trip
                  <select
                    value={trip.id}
                    onChange={event => chooseTrip(event.currentTarget.value)}>
                    {trips.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <TripTimetable key={trip.id} trip={trip} userId={userId} />
            </>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
