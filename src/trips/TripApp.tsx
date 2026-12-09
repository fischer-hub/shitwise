import React, {FormEvent, useEffect, useRef, useState} from 'react';
import TripBrand from './TripBrand';
import {
  createTrip,
  ensureGuest,
  displayNameFor,
  joinTrip,
  listTrips,
  savedUser,
  Trip,
} from './tripApi';
import TripTimetable from './TripTimetable';
import {tripClock} from './tripTime';
import {errorMessage, unavailable} from './serviceError';
import {
  groupTrips,
  readTripHistory,
  storeTripHistory,
  TripHistory,
} from './tripHistory';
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

function DisplayNameInput({remembered}: {remembered: string}) {
  const [draft, setDraft] = useState<string>();
  return (
    <label>
      Your name
      <input
        name="displayName"
        required
        maxLength={40}
        autoComplete="nickname"
        value={draft ?? remembered}
        onChange={event => setDraft(event.currentTarget.value)}
      />
    </label>
  );
}

function TripSetup({
  onSubmit,
  disabled,
  displayName,
}: {
  onSubmit: (data: FormData) => void;
  disabled: boolean;
  displayName: string;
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
      <DisplayNameInput remembered={displayName} />
      <label>
        Trip creation password
        <input
          name="creationPassword"
          type="password"
          autoComplete="off"
          maxLength={72}
          required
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

function replaceTrips(
  history: TripHistory,
  userId: string,
  trips: Trip[],
  requested: string | null,
) {
  const {upcoming} = groupTrips(trips);
  const current = upcoming.find(
    item => item.starts_on <= tripClock(item.time_zone).day,
  );
  const preferred =
    trips.find(item => item.id === requested) ??
    trips.find(item => item.id === history.selectedId) ??
    current ??
    upcoming[upcoming.length - 1] ??
    trips[0];
  return {...history, userId, trips, selectedId: preferred?.id ?? null};
}

function TripDirectory({
  trips,
  selectedId,
  chooseTrip,
}: {
  trips: Trip[];
  selectedId: string | null;
  chooseTrip: (id: string) => void;
}) {
  const {upcoming, past} = groupTrips(trips);
  const groups = [
    {label: 'Current and upcoming trips', trips: upcoming},
    {label: 'Past trips', trips: past},
  ];
  return (
    <nav className="trip-directory" aria-label="Your trips">
      {groups
        .filter(group => group.trips.length)
        .map(group => (
          <section key={group.label} aria-label={group.label}>
            <h2>{group.label}</h2>
            <ul>
              {group.trips.map(item => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={item.id === selectedId ? 'true' : undefined}
                    onClick={() => chooseTrip(item.id)}>
                    {item.name}
                    <small>
                      {item.starts_on}
                      {item.ends_on === item.starts_on
                        ? ''
                        : ` to ${item.ends_on}`}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </nav>
  );
}

export default function TripApp() {
  const [history, setHistory] = useState(readTripHistory);
  const [invite, setInvite] = useState(inviteFromUrl);
  const [userId, setUserId] = useState('');
  const [creating, setCreating] = useState(false);
  const [pickingTrip, setPickingTrip] = useState(false);
  const [loading, setLoading] = useState(true);
  const [startupError, setStartupError] = useState('');
  const [loadVersion, setLoadVersion] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  useEffect(() => storeTripHistory(history), [history]);

  useEffect(() => {
    const request = new AbortController();
    let connectingUserId: string | undefined;
    function fail(failure: unknown) {
      setUserId('');
      setStartupError(errorMessage(failure));
      setLoading(false);
      if (connectingUserId) {
        setHistory(previous =>
          previous.userId && previous.userId !== connectingUserId
            ? {...previous, userId: null, trips: [], selectedId: null}
            : previous,
        );
      }
    }
    const timer = setTimeout(() => {
      request.abort();
      fail({message: 'Connection timed out'});
    }, 12_000);

    async function load() {
      try {
        const session = await savedUser();
        if (request.signal.aborted || !session) {
          return;
        }
        connectingUserId = session.id;
        const available = await listTrips(request.signal);
        if (request.signal.aborted) {
          return;
        }
        const requested = new URLSearchParams(window.location.search).get(
          'trip',
        );
        setUserId(session.id);
        setHistory(previous =>
          replaceTrips(previous, session.id, available, requested),
        );

        if (available.length) {
          const recent =
            available.find(item => item.id === requested) ?? available[0];
          displayNameFor(recent.id, session.id, request.signal)
            .then(name => {
              if (name && !request.signal.aborted) {
                setHistory(previous =>
                  previous.displayName || previous.userId !== session.id
                    ? previous
                    : {...previous, displayName: name},
                );
              }
            })
            .catch(() => {});
        }
      } catch (failure) {
        if (!request.signal.aborted) {
          fail(failure);
        }
      } finally {
        clearTimeout(timer);
        if (!request.signal.aborted) {
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [loadVersion]);

  const trip = history.trips.find(item => item.id === history.selectedId);
  const canOpenTrip = Boolean(
    userId && userId === history.userId && !loading && !startupError,
  );
  const showingSavedTrips =
    history.trips.length > 0 && !canOpenTrip && !loading;
  const showSetup = creating || !trip || !canOpenTrip;

  function chooseTrip(id: string) {
    setHistory(previous => ({...previous, selectedId: id}));
    setCreating(false);
    setPickingTrip(false);
    setError('');
    if (invite === null) {
      rememberTrip(id);
    }
  }

  async function submit(name: string, action: () => Promise<string>) {
    if (pending.current) {
      return;
    }
    pending.current = true;
    setError('');
    setSubmitting(true);
    try {
      const session = await ensureGuest();
      const id = await action();
      setInvite(null);
      setCreating(false);
      rememberTrip(id);
      setHistory(previous => ({
        ...previous,
        userId: session.id,
        displayName: name,
        selectedId: id,
        trips: previous.userId === session.id ? previous.trips : [],
      }));
      try {
        const available = await listTrips();
        setUserId(session.id);
        setHistory(previous =>
          replaceTrips(previous, session.id, available, id),
        );
      } catch (failure) {
        setUserId('');
        setStartupError(errorMessage(failure));
      }
    } catch (failure) {
      if (unavailable(failure)) {
        setUserId('');
        setStartupError(errorMessage(failure));
      } else {
        setError(errorMessage(failure));
      }
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  function submitSetup(form: FormData) {
    const value = (name: string) => String(form.get(name) ?? '').trim();
    const name = value('displayName');
    submit(name, () =>
      createTrip({
        name: value('name'),
        startsOn: value('start'),
        endsOn: value('end'),
        timeZone: value('timezone'),
        displayName: name,
        creationPassword: String(form.get('creationPassword') ?? ''),
        bathrooms: value('bathrooms')
          .split('\n')
          .map(room => room.trim())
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
    submit(name, () => joinTrip(invite, name));
  }

  return (
    <main className="trip-app">
      <header className="trip-app-header">
        <TripBrand />
        {canOpenTrip && trip && !creating && invite === null ? (
          <button
            type="button"
            onClick={() => {
              setError('');
              setPickingTrip(false);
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
      {showingSavedTrips ? (
        <p>
          These trips are saved on this device. Shittapointments and ratings
          require an active connection and guest session.
        </p>
      ) : null}
      {!canOpenTrip &&
      !creating &&
      (invite === null || showingSavedTrips) &&
      history.trips.length ? (
        <TripDirectory
          trips={history.trips}
          selectedId={history.selectedId}
          chooseTrip={chooseTrip}
        />
      ) : null}
      {!loading && !startupError && invite !== null ? (
        <form className="trip-form" onSubmit={submitInvite}>
          <h2>Join the trip</h2>
          <DisplayNameInput remembered={history.displayName} />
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
                rememberTrip(history.selectedId);
              }}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
      {!loading && !startupError && invite === null && showSetup ? (
        <>
          <TripSetup
            onSubmit={submitSetup}
            disabled={submitting}
            displayName={history.displayName}
          />
          {canOpenTrip && trip ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => chooseTrip(trip.id)}>
              Back to trip
            </button>
          ) : null}
        </>
      ) : null}
      {canOpenTrip && invite === null && !creating && trip ? (
        <TripTimetable
          key={trip.id}
          trip={trip}
          userId={userId}
          tripHeading={
            history.trips.length > 1 ? (
              <div className="trip-switcher">
                <h2>
                  <button
                    type="button"
                    className="trip-switcher-toggle"
                    aria-label={`Switch trip, currently ${trip.name}`}
                    aria-expanded={pickingTrip}
                    aria-controls="trip-switcher-options"
                    onClick={() => setPickingTrip(value => !value)}>
                    {trip.name} <span aria-hidden="true">⌄</span>
                  </button>
                </h2>
                <div id="trip-switcher-options" hidden={!pickingTrip}>
                  {pickingTrip ? (
                    <TripDirectory
                      trips={history.trips}
                      selectedId={history.selectedId}
                      chooseTrip={chooseTrip}
                    />
                  ) : null}
                </div>
              </div>
            ) : undefined
          }
        />
      ) : null}
    </main>
  );
}
