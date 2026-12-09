import React, {FormEvent, RefObject, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {getSupabaseClient} from '../components/supabaseConfig';
import {errorMessage} from './serviceError';

const publicKey = process.env.VITE_WEB_PUSH_PUBLIC_KEY;
const supported =
  typeof window !== 'undefined' &&
  'Notification' in window &&
  'PushManager' in window &&
  'serviceWorker' in navigator;

type Preferences = {
  booking_reminders: boolean;
  evening_reminders: boolean;
};

const defaults = {booking_reminders: true, evening_reminders: true};
const offerKey = 'shitwise.reminder-offer-shown';
let offerShown = false;

function showFirstOffer() {
  const installed =
    (navigator as Navigator & {standalone?: boolean}).standalone ||
    window.matchMedia('(display-mode: standalone)').matches;
  if (!installed || offerShown || Notification.permission !== 'default') {
    return false;
  }
  try {
    if (window.localStorage.getItem(offerKey)) {
      return false;
    }
    window.localStorage.setItem(offerKey, 'true');
  } catch {
    // Keep the offer one-time for this session when storage is unavailable.
  }
  offerShown = true;
  return true;
}

function applicationServerKey(key: string) {
  const padded = key.padEnd(Math.ceil(key.length / 4) * 4, '=');
  return Uint8Array.from(
    atob(padded.replace(/-/g, '+').replace(/_/g, '/')),
    byte => byte.charCodeAt(0),
  );
}

async function workerRegistration() {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () =>
            reject(
              new Error(
                'The app is still getting ready. Reload and try again.',
              ),
            ),
          8000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

function ReminderSettings({
  serverKey,
  onEnabled,
}: {
  serverKey: string;
  onEnabled: () => void;
}) {
  const [preferences, setPreferences] = useState<Preferences>(defaults);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [subscription, setSubscription] = useState<PushSubscription | null>(
    null,
  );
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const wantsReminders =
    preferences.booking_reminders || preferences.evening_reminders;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const worker = await workerRegistration();
        const existing = await worker.pushManager.getSubscription();
        if (active) {
          setRegistration(worker);
          setSubscription(existing);
        }
        if (existing && active) {
          const {data, error: failure} = await getSupabaseClient()
            .rpc('get_push_preferences', {p_endpoint: existing.endpoint})
            .maybeSingle<Preferences>();
          if (failure) {
            throw failure;
          }
          if (active && data) {
            setConfigured(true);
            setPreferences(data);
          }
        }
      } catch (failure) {
        if (active) {
          setError(errorMessage(failure));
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
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!registration || saving) {
      return;
    }
    setError('');
    setStatus('');
    setSaving(true);
    try {
      if (wantsReminders && Notification.permission === 'denied') {
        throw new Error('Notifications are blocked.');
      }
      let device = subscription;
      if (!device && wantsReminders) {
        // Call subscribe directly from the submit gesture so Safari can prompt.
        device = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey(serverKey),
        });
        setSubscription(device);
      }
      if (device) {
        const {keys} = device.toJSON();
        const {error: failure} = await getSupabaseClient().rpc(
          'save_push_subscription',
          {
            p_endpoint: device.endpoint,
            p_p256dh: keys?.p256dh,
            p_auth_key: keys?.auth,
            p_booking_reminders: preferences.booking_reminders,
            p_evening_reminders: preferences.evening_reminders,
          },
        );
        if (failure) {
          throw failure;
        }
      }
      setConfigured(true);
      setStatus(
        wantsReminders
          ? 'Reminders saved for this device.'
          : 'Reminders are off on this device.',
      );
      if (wantsReminders) {
        onEnabled();
      }
    } catch (failure) {
      setError(
        wantsReminders && Notification.permission === 'denied'
          ? 'Allow notifications for Shitwise in your browser or device settings, then try again.'
          : errorMessage(failure),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="trip-reminders-form"
      onSubmit={save}
      aria-busy={loading || saving}>
      <fieldset disabled={loading || saving}>
        <legend>Choose reminders for this device</legend>
        <label>
          <input
            type="checkbox"
            checked={preferences.booking_reminders}
            onChange={event =>
              setPreferences({
                ...preferences,
                booking_reminders: event.target.checked,
              })
            }
          />
          5 minutes before my shittapointment
        </label>
        <label>
          <input
            type="checkbox"
            checked={preferences.evening_reminders}
            onChange={event =>
              setPreferences({
                ...preferences,
                evening_reminders: event.target.checked,
              })
            }
          />
          At 8 pm if I still need to book for the next morning
        </label>
      </fieldset>
      <button
        disabled={
          !registration || loading || saving || (!configured && !wantsReminders)
        }>
        {configured ? 'Save reminders' : 'Enable reminders'}
      </button>
      {status ? <p role="status">{status}</p> : null}
      {error ? (
        <p role="alert" className="trip-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export default function TripReminders({
  userId,
  offerOnOpen,
  offerTarget,
  tripHeading,
}: {
  userId: string;
  offerOnOpen?: boolean;
  offerTarget?: RefObject<HTMLDivElement>;
  tripHeading?: RefObject<HTMLHeadingElement>;
}) {
  const [firstOffer, setFirstOffer] = useState(false);
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const summary = useRef<HTMLElement>(null);

  useEffect(() => {
    if (offerOnOpen && publicKey && supported && showFirstOffer()) {
      setFirstOffer(true);
      setOpen(true);
      setOpened(true);
    }
  }, [offerOnOpen]);

  if (!publicKey) {
    return null;
  }

  function closePanel() {
    setFirstOffer(false);
    setOpen(false);
    if (firstOffer && offerTarget?.current && tripHeading?.current) {
      tripHeading.current.focus({preventScroll: true});
    } else {
      summary.current?.focus();
    }
  }

  const menu = (
    <details
      className="trip-reminders"
      open={open}
      onToggle={event => {
        const nextOpen = event.currentTarget.open;
        setOpen(nextOpen);
        if (nextOpen) {
          setOpened(true);
        } else if (firstOffer) {
          closePanel();
        }
      }}>
      <summary ref={summary}>Reminders</summary>
      {!supported ? (
        <p>
          On iPhone, add Shitwise to your Home Screen and open it there to
          enable reminders. On other devices, use a browser that supports
          notifications.
        </p>
      ) : opened ? (
        <>
          {firstOffer ? (
            <div className="trip-reminders-offer">
              <strong>Enable reminders?</strong>
              <button type="button" onClick={closePanel}>
                Not now
              </button>
            </div>
          ) : null}
          <ReminderSettings
            key={userId}
            serverKey={publicKey}
            onEnabled={closePanel}
          />
        </>
      ) : null}
    </details>
  );
  return firstOffer && offerTarget?.current
    ? createPortal(menu, offerTarget.current)
    : menu;
}
