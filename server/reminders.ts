import type {Database} from './db.ts';
import {
  localMinutes,
  shiftDay,
  skippedSlots,
  slotInstant,
  tripClock,
} from './time.ts';

/**
 * SQLite port of claim_trip_reminders + the send-trip-reminders edge function:
 * booking reminders 5 minutes ahead, and an evening nudge (20:00–21:00 local)
 * when you have no morning booking tomorrow but a free morning slot exists.
 */

export type VapidConfig = {
  subject: string;
  publicKey: string;
  privateKey: string;
};

type Reminder = {
  endpoint: string;
  p256dh: string;
  auth_key: string;
  event_key: string;
  kind: 'booking' | 'evening';
  trip_id: string;
  day: string;
};

const minute = 60_000;
const pushHost =
  /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;

export function claimReminders(db: Database, now = new Date()): Reminder[] {
  const nowMs = now.getTime();
  const all = (sql: string, ...params: any[]) =>
    db.prepare(sql).all(...params) as Record<string, any>[];

  db.prepare('DELETE FROM push_deliveries WHERE claimed_at < ?').run(
    nowMs - 14 * 24 * 60 * minute,
  );

  const utcDay = now.toISOString().slice(0, 10);
  const trips = all(
    'SELECT id, starts_on, ends_on, time_zone FROM trips WHERE starts_on <= ? AND ends_on >= ?',
    shiftDay(utcDay, 2),
    shiftDay(utcDay, -1),
  );

  const due: Omit<Reminder, 'p256dh' | 'auth_key'>[] = [];
  for (const trip of trips) {
    const today = tripClock(trip.time_zone, now).day;
    const tomorrow = shiftDay(today, 1);

    for (const booking of all(
      `SELECT b.bathroom_id, b.booking_date, b.slot, s.endpoint
       FROM trip_bookings b
       JOIN push_subscriptions s ON s.user_id = b.user_id AND s.booking_reminders = 1
       WHERE b.trip_id = ? AND b.booking_date BETWEEN ? AND ?`,
      trip.id,
      today,
      tomorrow,
    )) {
      const startsAt = slotInstant(
        booking.booking_date,
        booking.slot,
        trip.time_zone,
      );
      if (startsAt > nowMs && startsAt <= nowMs + 5 * minute) {
        due.push({
          endpoint: booking.endpoint,
          kind: 'booking',
          trip_id: trip.id,
          day: booking.booking_date,
          event_key: `booking:${booking.bathroom_id}:${booking.booking_date}:${booking.slot}`,
        });
      }
    }

    const minutes = localMinutes(trip.time_zone, now);
    if (
      minutes >= 20 * 60 &&
      minutes < 21 * 60 &&
      tomorrow >= trip.starts_on &&
      tomorrow <= trip.ends_on
    ) {
      const skipped = skippedSlots(tomorrow, trip.time_zone);
      const taken = new Set(
        all(
          'SELECT bathroom_id, slot FROM trip_bookings WHERE trip_id = ? AND booking_date = ?',
          trip.id,
          tomorrow,
        ).map(row => `${row.bathroom_id}:${row.slot}`),
      );
      const freeMorning = all(
        'SELECT id FROM bathrooms WHERE trip_id = ?',
        trip.id,
      ).some(room => {
        for (let slot = 24; slot < 48; slot++) {
          if (!skipped.has(slot) && !taken.has(`${room.id}:${slot}`)) {
            return true;
          }
        }
        return false;
      });
      if (freeMorning) {
        for (const member of all(
          `SELECT s.endpoint FROM trip_members m
           JOIN push_subscriptions s ON s.user_id = m.user_id AND s.evening_reminders = 1
           WHERE m.trip_id = ? AND NOT EXISTS (
             SELECT 1 FROM trip_bookings b WHERE b.trip_id = m.trip_id AND b.user_id = m.user_id
               AND b.booking_date = ? AND b.slot >= 24 AND b.slot < 48)`,
          trip.id,
          tomorrow,
        )) {
          due.push({
            endpoint: member.endpoint,
            kind: 'evening',
            trip_id: trip.id,
            day: tomorrow,
            event_key: `evening:${trip.id}:${tomorrow}`,
          });
        }
      }
    }
  }

  const delivery = db.prepare(
    'SELECT finished, attempts, claimed_at FROM push_deliveries WHERE endpoint = ? AND event_key = ?',
  );
  const claim = db.prepare(
    `INSERT INTO push_deliveries (endpoint, event_key, claimed_at) VALUES (?, ?, ?)
     ON CONFLICT (endpoint, event_key) DO UPDATE
     SET claimed_at = excluded.claimed_at, attempts = attempts + 1`,
  );
  const subscription = db.prepare(
    'SELECT p256dh, auth_key FROM push_subscriptions WHERE endpoint = ?',
  );

  const claimed: Reminder[] = [];
  for (const item of due.slice(0, 100)) {
    const previous = delivery.get(item.endpoint, item.event_key) as
      | {finished: number; attempts: number; claimed_at: number}
      | undefined;
    if (
      previous &&
      (previous.finished ||
        previous.attempts >= 3 ||
        previous.claimed_at > nowMs - 2 * minute)
    ) {
      continue;
    }
    claim.run(item.endpoint, item.event_key, nowMs);
    const keys = subscription.get(item.endpoint) as
      | {p256dh: string; auth_key: string}
      | undefined;
    if (keys) {
      claimed.push({...item, ...keys});
    }
  }
  return claimed;
}

export async function startReminders(db: Database, vapid: VapidConfig) {
  let webPush: any;
  try {
    // Optional dependency: only needed when reminders are enabled.
    // @ts-ignore -- resolved at runtime
    ({default: webPush} = await import('web-push'));
  } catch {
    console.warn(
      'Push reminders need the web-push package: npm install --legacy-peer-deps web-push@3.6.7',
    );
    return undefined;
  }
  webPush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  async function deliver(reminder: Reminder) {
    const url = new URL(reminder.endpoint);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !pushHost.test(url.hostname)
    ) {
      return;
    }
    try {
      await webPush.sendNotification(
        {
          endpoint: reminder.endpoint,
          keys: {p256dh: reminder.p256dh, auth: reminder.auth_key},
        },
        JSON.stringify({
          kind: reminder.kind,
          trip: reminder.trip_id,
          day: reminder.day,
          tag: reminder.event_key,
        }),
        {
          TTL: reminder.kind === 'booking' ? 60 : 900,
          urgency: reminder.kind === 'booking' ? 'high' : 'normal',
          timeout: 5000,
        },
      );
      db.prepare(
        'UPDATE push_deliveries SET finished = 1 WHERE endpoint = ? AND event_key = ?',
      ).run(reminder.endpoint, reminder.event_key);
    } catch (failure) {
      const status = (failure as {statusCode?: number}).statusCode;
      if (status === 404 || status === 410) {
        db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(
          reminder.endpoint,
        );
      } else {
        console.error('Push delivery failed.', status ?? 'network error');
      }
    }
  }

  let running = false;
  async function tick() {
    if (running) {
      return;
    }
    running = true;
    try {
      const reminders = claimReminders(db);
      for (let offset = 0; offset < reminders.length; offset += 20) {
        await Promise.allSettled(
          reminders.slice(offset, offset + 20).map(deliver),
        );
      }
    } catch (failure) {
      console.error('Reminder run failed.', failure);
    } finally {
      running = false;
    }
  }
  tick();
  return setInterval(tick, minute);
}
