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
import TripBills from './TripBills';
import ThemeToggle from './ThemeToggle';
import StartupRatingPrompt from './StartupRatingPrompt';
import type {VisitRatingBooking} from './ratingApi';
import {tripClock} from './tripTime';
import {errorMessage, unavailable} from './serviceError';
import {
  groupTrips,
  readTripHistory,
  storeTripHistory,
  TripHistory,
} from './tripHistory';
import './trips.css';

const tripDateLabel = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

const invitationUuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

function inviteFromUrl(url = new URL(window.location.href)) {
  return (
    new URLSearchParams(url.hash.slice(1)).get('invite') ??
    url.searchParams.get('invite')
  );
}

function parseInvitation(value: string) {
  let token = value.trim();
  if (/^https?:\/\//i.test(token)) {
    try {
      token = inviteFromUrl(new URL(token))?.trim() ?? '';
    } catch {
      return null;
    }
  }
  return invitationUuid.test(token) ? token.toLowerCase() : null;
}

function tripAddress(id: string | null) {
  const url = new URL(window.location.href);
  url.searchParams.delete('invite');
  if (url.searchParams.get('trip') !== id) {
    url.searchParams.delete('day');
  }
  if (id) {
    url.searchParams.set('trip', id);
  } else {
    url.searchParams.delete('trip');
  }
  url.searchParams.delete('view');
  url.hash = '';
  return url;
}

type AppView = 'trip' | 'trips' | 'ratings' | 'bills';

const topViews = [
  {id: 'trips', label: 'Trips'},
  {id: 'ratings', label: 'Ratings'},
  {id: 'bills', label: 'Bills'},
] as const;

function viewAddress(view: AppView, tripId: string | null) {
  const url = tripAddress(tripId);
  if (view !== 'trip') {
    url.searchParams.set('view', view);
  }
  return url;
}

function viewFromUrl(): AppView {
  const view = new URLSearchParams(window.location.search).get('view');
  if (view === 'trips' || view === 'upcoming' || view === 'past') {
    return 'trips';
  }
  return view === 'ratings' || view === 'bills' ? view : 'trip';
}

function followLink(
  event: React.MouseEvent<HTMLAnchorElement>,
  navigate: () => void,
) {
  if (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  ) {
    event.preventDefault();
    navigate();
  }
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
  onBack,
  onJoin,
  disabled,
  displayName,
  error,
  headingRef,
}: {
  onSubmit: (data: FormData) => void;
  onBack?: () => void;
  onJoin: () => void;
  disabled: boolean;
  displayName: string;
  error: string;
  headingRef: React.RefObject<HTMLHeadingElement>;
}) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [start, setStart] = useState(() => tripClock(timezone).day);
  const [end, setEnd] = useState(start);
  const [rooms, setRooms] = useState([1]);
  const [roomError, setRoomError] = useState<{id: number; message: string}>();
  const nextRoom = useRef(2);
  const form = useRef<HTMLFormElement>(null);
  const focusRoom = useRef<number>();

  useEffect(() => {
    if (focusRoom.current !== undefined) {
      form.current
        ?.querySelector<HTMLInputElement>(`#bathroom-${focusRoom.current}`)
        ?.focus();
      focusRoom.current = undefined;
    }
  }, [rooms]);

  return (
    <form
      ref={form}
      className="trip-form"
      aria-labelledby="trip-setup-title"
      onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const names = new Set<string>();
        const entries = data.getAll('bathrooms');
        for (const [index, entry] of entries.entries()) {
          const name = String(entry).trim().toLowerCase();
          if (!name || names.has(name)) {
            const id = rooms[index];
            setRoomError({
              id,
              message: name
                ? 'Use a different name for each bathroom.'
                : 'Enter a bathroom name.',
            });
            form.current
              ?.querySelector<HTMLInputElement>(`#bathroom-${id}`)
              ?.focus();
            return;
          }
          names.add(name);
        }
        onSubmit(data);
      }}>
      <div className="trip-form-fields">
        <h2 id="trip-setup-title" tabIndex={-1} ref={headingRef}>
          Create a trip
        </h2>
        <label>
          Trip name
          <input name="name" required maxLength={80} />
        </label>
        <DisplayNameInput remembered={displayName} />
      </div>
      <fieldset className="trip-form-section">
        <legend>Schedule</legend>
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
      </fieldset>
      <fieldset className="trip-form-section" disabled={disabled}>
        <legend>Bathrooms</legend>
        {rooms.map((id, index) => (
          <div className="trip-bathroom-field" key={id}>
            <label>
              Bathroom {index + 1} name
              <input
                id={`bathroom-${id}`}
                name="bathrooms"
                defaultValue={id === 1 ? 'Bathroom 1' : ''}
                required
                maxLength={40}
                aria-invalid={roomError?.id === id || undefined}
                aria-describedby={
                  roomError?.id === id ? 'bathroom-error' : undefined
                }
                onChange={() => setRoomError(undefined)}
              />
            </label>
            {rooms.length > 1 ? (
              <button
                type="button"
                aria-label={`Remove bathroom ${index + 1}`}
                onClick={() => {
                  focusRoom.current = rooms[index + 1] ?? rooms[index - 1];
                  setRoomError(undefined);
                  setRooms(rooms.filter(room => room !== id));
                }}>
                Remove
              </button>
            ) : null}
          </div>
        ))}
        {roomError ? (
          <p id="bathroom-error" className="trip-error" role="alert">
            {roomError.message}
          </p>
        ) : null}
        {rooms.length < 10 ? (
          <button
            type="button"
            className="trip-add-bathroom"
            onClick={() => {
              const id = nextRoom.current++;
              focusRoom.current = id;
              setRooms([...rooms, id]);
            }}>
            Add bathroom
          </button>
        ) : (
          <p>Maximum of 10 bathrooms.</p>
        )}
      </fieldset>
      <div className="trip-form-fields">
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
      </div>
      {error ? (
        <p role="alert" className="trip-error">
          {error}
        </p>
      ) : null}
      <div className="trip-form-actions">
        {onBack ? (
          <button type="button" disabled={disabled} onClick={onBack}>
            Cancel
          </button>
        ) : (
          <button type="button" disabled={disabled} onClick={onJoin}>
            Join trip
          </button>
        )}
        <button className="trip-primary" disabled={disabled}>
          {disabled ? 'Creating trip…' : 'Create trip'}
        </button>
      </div>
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
  available,
  view,
}: {
  trips: Trip[];
  selectedId: string | null;
  chooseTrip: (id: string) => void;
  available: boolean;
  view: AppView;
}) {
  const {upcoming, past} = groupTrips(trips);
  const groups = [
    {label: 'Current and upcoming trips', trips: upcoming},
    {label: 'Past trips', trips: past},
  ];
  return (
    <div className="trip-directory">
      {groups.map(group => (
        <section key={group.label} aria-label={group.label}>
          <h3>{group.label}</h3>
          {group.trips.length === 0 ? (
            <p>
              {group.label === 'Past trips'
                ? 'No past trips yet.'
                : 'No current or upcoming trips.'}
            </p>
          ) : (
            <ul>
              {group.trips.map(item => (
                <li key={item.id}>
                  <a
                    className="trip-list-link"
                    aria-current={item.id === selectedId ? 'true' : undefined}
                    href={
                      available
                        ? tripAddress(item.id).href
                        : viewAddress(view, item.id).href
                    }
                    onClick={event =>
                      followLink(event, () => chooseTrip(item.id))
                    }>
                    {item.name}
                    <small>
                      <time dateTime={item.starts_on}>
                        {tripDateLabel.format(
                          new Date(`${item.starts_on}T00:00:00Z`),
                        )}
                      </time>
                      {item.ends_on === item.starts_on ? (
                        ''
                      ) : (
                        <>
                          {' '}
                          –{' '}
                          <time dateTime={item.ends_on}>
                            {tripDateLabel.format(
                              new Date(`${item.ends_on}T00:00:00Z`),
                            )}
                          </time>
                        </>
                      )}
                    </small>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

export default function TripApp() {
  const [history, setHistory] = useState(readTripHistory);
  const [invite, setInvite] = useState(() => inviteFromUrl());
  const [userId, setUserId] = useState('');
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState(viewFromUrl);
  const [loading, setLoading] = useState(true);
  const [startupError, setStartupError] = useState('');
  const [loadVersion, setLoadVersion] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [ratedBooking, setRatedBooking] = useState<VisitRatingBooking>();
  const [ratingsVersion, setRatingsVersion] = useState(0);
  const pending = useRef(false);
  const navigationVersion = useRef(0);
  const content = useRef<HTMLElement>(null);
  const setupHeading = useRef<HTMLHeadingElement>(null);
  const newTrip = useRef<HTMLButtonElement>(null);
  const returnToNewTrip = useRef(false);
  const focusScreen = useRef(false);

  useEffect(() => storeTripHistory(history), [history]);

  useEffect(() => {
    if (creating) {
      setupHeading.current?.focus();
    } else if (returnToNewTrip.current) {
      returnToNewTrip.current = false;
      newTrip.current?.focus();
    }
  }, [creating]);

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
  const directoryVisible =
    !creating &&
    invite === null &&
    (view === 'trips' || (view === 'trip' && showingSavedTrips));
  const ratingsVisible = !creating && invite === null && view === 'ratings';
  const billsVisible = !creating && invite === null && view === 'bills';
  const showSetup =
    creating ||
    (!directoryVisible &&
      !ratingsVisible &&
      !billsVisible &&
      (!trip || !canOpenTrip));
  const requestedTrip = new URLSearchParams(window.location.search);

  useEffect(() => {
    function restoreScreen() {
      navigationVersion.current += 1;
      const requested = new URLSearchParams(window.location.search).get('trip');
      focusScreen.current = true;
      scrollToTop();
      setInvite(inviteFromUrl());
      setView(viewFromUrl());
      setCreating(false);
      setError('');
      setHistory(previous =>
        previous.trips.some(item => item.id === requested)
          ? {...previous, selectedId: requested}
          : previous,
      );
    }
    window.addEventListener?.('popstate', restoreScreen);
    window.addEventListener?.('hashchange', restoreScreen);
    return () => {
      window.removeEventListener?.('popstate', restoreScreen);
      window.removeEventListener?.('hashchange', restoreScreen);
    };
  }, []);

  useEffect(() => {
    if (focusScreen.current) {
      const heading = content.current?.querySelector<HTMLElement>(
        invite !== null
          ? '#trip-join-title'
          : directoryVisible
          ? '#trip-directory-title'
          : ratingsVisible
          ? '#trip-ratings-title'
          : billsVisible
          ? '#trip-bills-title'
          : showSetup
          ? '#trip-setup-title'
          : '#trip-screen-title',
      );
      if (heading) {
        focusScreen.current = false;
        heading.focus();
      }
    }
  }, [
    view,
    directoryVisible,
    ratingsVisible,
    billsVisible,
    trip?.id,
    canOpenTrip,
    creating,
    invite,
    loading,
    showSetup,
  ]);

  function scrollToTop() {
    if (content.current) {
      content.current.scrollTop = 0;
    }
  }

  function openJoin() {
    scrollToTop();
    focusScreen.current = true;
    setError('');
    setInvite('');
  }

  function closeJoin() {
    scrollToTop();
    focusScreen.current = true;
    setError('');
    setInvite(null);
    if (inviteFromUrl() !== null) {
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      const fragment = new URLSearchParams(url.hash.slice(1));
      if (fragment.has('invite')) {
        fragment.delete('invite');
        url.hash = fragment.toString();
      }
      window.history.replaceState(null, '', url);
    }
  }

  function chooseTrip(id: string) {
    scrollToTop();
    setHistory(previous => ({...previous, selectedId: id}));
    setCreating(false);
    setError('');
    if (canOpenTrip && invite === null) {
      focusScreen.current = true;
      setView('trip');
      window.history.pushState(null, '', tripAddress(id));
    } else if (invite === null) {
      window.history.replaceState(null, '', viewAddress(view, id));
    }
  }

  function openView(next: AppView) {
    if (next === view && !creating) {
      return;
    }
    if (trip && view === 'trip') {
      window.history.replaceState(null, '', viewAddress(view, trip.id));
    }
    scrollToTop();
    focusScreen.current = true;
    setView(next);
    setCreating(false);
    setError('');
    if (next !== view) {
      window.history.pushState(null, '', viewAddress(next, trip?.id ?? null));
    }
  }

  async function submit(name: string, action: () => Promise<string>) {
    if (pending.current) {
      return;
    }
    pending.current = true;
    const version = navigationVersion.current;
    setError('');
    setSubmitting(true);
    try {
      const session = await ensureGuest();
      const id = await action();
      const openJoinedTrip = version === navigationVersion.current;
      if (openJoinedTrip) {
        scrollToTop();
        setInvite(null);
        setCreating(false);
        setView('trip');
        focusScreen.current = true;
        window.history.replaceState(null, '', tripAddress(id));
      }
      setHistory(previous => ({
        ...previous,
        userId: session.id,
        displayName: name,
        selectedId: openJoinedTrip ? id : previous.selectedId,
        trips: previous.userId === session.id ? previous.trips : [],
      }));
      try {
        const available = await listTrips();
        setUserId(session.id);
        setHistory(previous =>
          replaceTrips(previous, session.id, available, null),
        );
      } catch (failure) {
        setUserId('');
        setStartupError(errorMessage(failure));
      }
    } catch (failure) {
      if (unavailable(failure)) {
        setUserId('');
        setStartupError(errorMessage(failure));
      } else if (version === navigationVersion.current) {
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
        bathrooms: form.getAll('bathrooms').map(room => String(room).trim()),
      }),
    );
  }

  function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const token = parseInvitation(String(form.get('invitation') ?? ''));
    if (!token) {
      setError('Enter a valid invitation link or UUID.');
      return;
    }
    const name = String(form.get('displayName') ?? '').trim();
    if (!name) {
      setError('Enter your name.');
      return;
    }
    submit(name, () => joinTrip(token, name));
  }

  return (
    <div className="trip-app trip-shell">
      <header className="trip-app-header">
        <div className="trip-app-header-inner">
          <a
            className="trip-skip-link"
            href="#trip-main"
            onClick={event => {
              event.preventDefault();
              content.current?.focus();
            }}>
            Skip to content
          </a>
          {invite === null ? (
            <a
              className="trip-brand-link"
              href={viewAddress('trip', trip?.id ?? null).href}
              onClick={event => followLink(event, () => openView('trip'))}>
              <TripBrand />
            </a>
          ) : (
            <TripBrand />
          )}
          <div className="trip-header-actions">
            {invite === null ? (
              <nav className="trip-top-nav" aria-label="Trip navigation">
                {topViews.map(item => (
                  <a
                    key={item.id}
                    className="trip-header-link"
                    aria-current={view === item.id ? 'page' : undefined}
                    href={viewAddress(item.id, trip?.id ?? null).href}
                    onClick={event =>
                      followLink(event, () => openView(item.id))
                    }>
                    {item.label}
                  </a>
                ))}
              </nav>
            ) : null}
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main
        id="trip-main"
        className="trip-app-scroll"
        ref={content}
        tabIndex={0}>
        <div className="trip-app-content">
          {canOpenTrip && history.trips.length > 0 && invite === null ? (
            <StartupRatingPrompt
              key={userId}
              visible={!creating}
              rated={ratedBooking}
              onSaved={() => setRatingsVersion(version => version + 1)}
            />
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
          {directoryVisible && !loading ? (
            <section aria-labelledby="trip-directory-title">
              <div className="trip-directory-heading">
                <h2 id="trip-directory-title" tabIndex={-1}>
                  Trips
                </h2>
                {!startupError ? (
                  <div className="trip-top-nav">
                    <button type="button" onClick={openJoin}>
                      Join trip
                    </button>
                    <button
                      className="trip-primary"
                      type="button"
                      ref={newTrip}
                      onClick={() => {
                        scrollToTop();
                        setError('');
                        setCreating(true);
                      }}>
                      New trip
                    </button>
                  </div>
                ) : null}
              </div>
              <TripDirectory
                trips={history.trips}
                selectedId={history.selectedId}
                chooseTrip={chooseTrip}
                available={canOpenTrip}
                view={view}
              />
            </section>
          ) : null}
          {!loading && !startupError && invite !== null ? (
            <form
              className="trip-form"
              aria-labelledby="trip-join-title"
              onSubmit={submitInvite}>
              <div className="trip-form-fields">
                <h2 id="trip-join-title" tabIndex={-1}>
                  Join the trip
                </h2>
                <label>
                  Invitation link or UUID
                  <input
                    key={invite}
                    name="invitation"
                    defaultValue={invite}
                    required
                    autoCapitalize="none"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={submitting}
                  />
                </label>
                <DisplayNameInput remembered={history.displayName} />
              </div>
              {error ? (
                <p role="alert" className="trip-error">
                  {error}
                </p>
              ) : null}
              <div className="trip-form-actions">
                <button type="button" disabled={submitting} onClick={closeJoin}>
                  Cancel
                </button>
                <button className="trip-primary" disabled={submitting}>
                  {submitting ? 'Joining trip…' : 'Join trip'}
                </button>
              </div>
            </form>
          ) : null}
          {!loading && !startupError && invite === null && showSetup ? (
            <TripSetup
              onSubmit={submitSetup}
              onJoin={openJoin}
              onBack={
                creating
                  ? () => {
                      returnToNewTrip.current = true;
                      setError('');
                      setCreating(false);
                      scrollToTop();
                    }
                  : undefined
              }
              disabled={submitting}
              displayName={history.displayName}
              error={error}
              headingRef={setupHeading}
            />
          ) : null}
          {ratingsVisible && !loading ? (
            <section aria-labelledby="trip-ratings-title">
              <div className="trip-directory-heading">
                <h2 id="trip-ratings-title" tabIndex={-1}>
                  Ratings
                </h2>
                {canOpenTrip && trip ? (
                  <a
                    className="trip-header-link"
                    href={tripAddress(trip.id).href}
                    onClick={event =>
                      followLink(event, () => chooseTrip(trip.id))
                    }>
                    Back to timetable
                  </a>
                ) : null}
              </div>
              {canOpenTrip && trip ? (
                <>
                  <label className="trip-ratings-picker">
                    Trip
                    <select
                      value={trip.id}
                      onChange={event => {
                        const id = event.currentTarget.value;
                        setHistory(previous => ({...previous, selectedId: id}));
                        window.history.replaceState(
                          null,
                          '',
                          viewAddress('ratings', id),
                        );
                      }}>
                      {history.trips.map(item => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <TripTimetable
                    key={trip.id}
                    trip={trip}
                    userId={userId}
                    ratingsOnly
                    ratingsVersion={ratingsVersion}
                    onVisitRated={setRatedBooking}
                  />
                </>
              ) : !startupError ? (
                <p>Join or create a trip to see its ratings.</p>
              ) : null}
            </section>
          ) : null}
          {billsVisible && !loading ? (
            <section aria-labelledby="trip-bills-title">
              <div className="trip-directory-heading">
                <h2 id="trip-bills-title" tabIndex={-1}>
                  Bills
                </h2>
                {canOpenTrip && trip ? (
                  <a
                    className="trip-header-link"
                    href={tripAddress(trip.id).href}
                    onClick={event =>
                      followLink(event, () => chooseTrip(trip.id))
                    }>
                    Back to timetable
                  </a>
                ) : null}
              </div>
              {canOpenTrip && trip ? (
                <>
                  <label className="trip-ratings-picker">
                    Trip
                    <select
                      value={trip.id}
                      onChange={event => {
                        const id = event.currentTarget.value;
                        setHistory(previous => ({...previous, selectedId: id}));
                        window.history.replaceState(
                          null,
                          '',
                          viewAddress('bills', id),
                        );
                      }}>
                      {history.trips.map(item => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <TripBills key={trip.id} trip={trip} userId={userId} />
                </>
              ) : !startupError ? (
                <p>Join or create a trip to split bills with your group.</p>
              ) : null}
            </section>
          ) : null}
          {canOpenTrip &&
          invite === null &&
          !creating &&
          !billsVisible &&
          !ratingsVisible &&
          !directoryVisible &&
          trip ? (
            <TripTimetable
              key={trip.id}
              trip={trip}
              userId={userId}
              ratingsVersion={ratingsVersion}
              onVisitRated={setRatedBooking}
              initialDay={
                requestedTrip.get('trip') === trip.id
                  ? requestedTrip.get('day') ?? undefined
                  : undefined
              }
            />
          ) : null}
        </div>
      </main>
    </div>
  );
}
