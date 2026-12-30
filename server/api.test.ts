import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createApi, HttpError} from './api.ts';
import {openDatabase} from './db.ts';
import {claimReminders} from './reminders.ts';
import {shiftDay, slotInstant, tripClock} from './time.ts';

const password = 'correct horse battery staple';

function setup() {
  const db = openDatabase(':memory:');
  const api = createApi(db, {tripCreationPassword: password});
  const as = (token?: string) => (method: string, path: string, body?: any) => {
    const url = new URL(path, 'http://x');
    return api.handle({
      method,
      path: url.pathname.split('/').filter(Boolean),
      query: url.searchParams,
      body,
      headers: token ? {authorization: `Bearer ${token}`} : {},
    }) as any;
  };
  const guest = () => {
    const session = as()('POST', '/session');
    return {id: session.user.id as string, call: as(session.token)};
  };
  return {db, api, as, guest};
}

const fails = (work: () => unknown, status: number, message?: RegExp) => {
  assert.throws(work, (failure: unknown) => {
    assert.ok(failure instanceof HttpError);
    assert.equal(failure.status, status);
    if (message) {
      assert.match(failure.message, message);
    }
    return true;
  });
};

function trip(call: ReturnType<ReturnType<typeof setup>['guest']>['call']) {
  const today = tripClock('Europe/Berlin').day;
  return call('POST', '/trips', {
    name: 'Ski week',
    startsOn: today,
    endsOn: shiftDay(today, 3),
    timeZone: 'Europe/Berlin',
    displayName: 'Alex',
    bathrooms: ['Upstairs', 'Downstairs'],
    creationPassword: password,
  }).id as string;
}

test('sessions require a valid bearer token', () => {
  const {as, guest} = setup();
  fails(() => as()('GET', '/trips'), 401);
  fails(() => as('not-a-real-token-at-all-123')('GET', '/trips'), 401);
  const alex = guest();
  assert.deepEqual(alex.call('GET', '/session'), {user: {id: alex.id}});
  assert.deepEqual(alex.call('GET', '/trips'), []);
});

test('trip creation is password protected and validated', () => {
  const {guest, db} = setup();
  const alex = guest();
  const body = {
    name: 'Trip',
    startsOn: '2030-01-01',
    endsOn: '2030-01-03',
    timeZone: 'Europe/Berlin',
    displayName: 'Alex',
    bathrooms: ['A'],
  };
  fails(
    () => alex.call('POST', '/trips', {...body, creationPassword: 'nope'}),
    403,
    /incorrect/,
  );
  fails(
    () =>
      alex.call('POST', '/trips', {
        ...body,
        creationPassword: password,
        bathrooms: ['A', 'a'],
      }),
    400,
    /distinct/,
  );
  fails(
    () =>
      alex.call('POST', '/trips', {
        ...body,
        creationPassword: password,
        endsOn: '2030-03-01',
      }),
    400,
    /1 to 31/,
  );
  fails(
    () =>
      alex.call('POST', '/trips', {
        ...body,
        creationPassword: password,
        timeZone: 'Mars/Base',
      }),
    400,
    /time zone/,
  );
  const disabled = createApi(db, {});
  const call = (method: string, path: string, data?: any, token?: string) =>
    disabled.handle({
      method,
      path: path.split('/').filter(Boolean),
      query: new URLSearchParams(),
      body: data,
      headers: token ? {authorization: `Bearer ${token}`} : {},
    }) as any;
  const {token} = call('POST', '/session');
  fails(
    () => call('POST', '/trips', {...body, creationPassword: password}, token),
    403,
    /organizer password/,
  );
});

test('guests join by invite and only members see a trip', () => {
  const {guest} = setup();
  const alex = guest();
  const sam = guest();
  const id = trip(alex.call);
  fails(() => sam.call('GET', `/trips/${id}/bathrooms`), 404);
  const {token} = alex.call('GET', `/trips/${id}/invite`);
  assert.ok(token);
  assert.equal(sam.call('POST', '/join', {token, displayName: 'Sam'}).id, id);
  assert.equal(sam.call('GET', `/trips/${id}/invite`).token, null);
  assert.deepEqual(
    sam.call('GET', `/trips/${id}/members`).map((m: any) => m.display_name),
    ['Alex', 'Sam'],
  );
  fails(
    () =>
      sam.call('POST', '/join', {
        token: crypto.randomUUID(),
        displayName: 'Sam',
      }),
    400,
  );
});

test('booking follows the trip rules', () => {
  const {guest} = setup();
  const alex = guest();
  const sam = guest();
  const id = trip(alex.call);
  sam.call('POST', '/join', {
    token: alex.call('GET', `/trips/${id}/invite`).token,
    displayName: 'Sam',
  });
  const [room] = alex.call('GET', `/trips/${id}/bathrooms`);
  const tomorrow = shiftDay(tripClock('Europe/Berlin').day, 1);

  alex.call('POST', '/slots', {bathroom: room.id, day: tomorrow, slot: 30});
  fails(
    () =>
      sam.call('POST', '/slots', {bathroom: room.id, day: tomorrow, slot: 30}),
    409,
    /already booked/,
  );
  fails(
    () =>
      sam.call('POST', '/slots', {
        bathroom: room.id,
        day: '2000-01-01',
        slot: 30,
      }),
    400,
  );
  fails(
    () =>
      sam.call('DELETE', '/slots', {
        bathroom: room.id,
        day: tomorrow,
        slot: 30,
      }),
    403,
  );

  const slots = sam.call('GET', `/trips/${id}/bookings?day=${tomorrow}`);
  assert.deepEqual(slots, [
    {
      bathroom_id: room.id,
      slot: 30,
      user_id: alex.id,
      guest: {display_name: 'Alex'},
    },
  ]);
  assert.equal(
    alex.call('GET', `/trips/${id}/next?today=${tomorrow}&slot=0`).next.slot,
    30,
  );
  alex.call('DELETE', '/slots', {bathroom: room.id, day: tomorrow, slot: 30});
  assert.deepEqual(alex.call('GET', `/trips/${id}/bookings`), []);
});

test('bills are split on the server and balances settle', () => {
  const {guest} = setup();
  const alex = guest();
  const sam = guest();
  const id = trip(alex.call);
  sam.call('POST', '/join', {
    token: alex.call('GET', `/trips/${id}/invite`).token,
    displayName: 'Sam',
  });

  // Client-provided amounts are ignored: the server recomputes 25/75.
  alex.call('POST', `/trips/${id}/bills`, {
    description: 'Dinner',
    amountCents: 4000,
    paidBy: alex.id,
    splitType: 'percent',
    splits: [
      {participant: alex.id, value: 25, amountCents: 0},
      {participant: sam.id, value: 75, amountCents: 0},
    ],
  });
  fails(
    () =>
      alex.call('POST', `/trips/${id}/bills`, {
        description: 'Bad',
        amountCents: 1000,
        paidBy: alex.id,
        splitType: 'percent',
        splits: [{participant: alex.id, value: 50}],
      }),
    400,
    /50% left/,
  );
  fails(
    () =>
      alex.call('POST', `/trips/${id}/bills`, {
        description: 'Outsider',
        amountCents: 1000,
        paidBy: alex.id,
        splitType: 'equal',
        splits: [{participant: 'someone-else', value: 1}],
      }),
    400,
  );

  let ledger = sam.call('GET', `/trips/${id}/bills`);
  assert.equal(ledger.bills.length, 1);
  assert.deepEqual(
    ledger.bills[0].splits.map((s: any) => s.amountCents),
    [1000, 3000],
  );

  sam.call('POST', `/trips/${id}/settlements`, {
    from: sam.id,
    to: alex.id,
    amountCents: 3000,
  });
  fails(
    () =>
      sam.call('POST', `/trips/${id}/settlements`, {
        from: sam.id,
        to: sam.id,
        amountCents: 1,
      }),
    400,
  );
  ledger = sam.call('GET', `/trips/${id}/bills`);
  assert.equal(ledger.settlements.length, 1);

  sam.call('DELETE', `/trips/${id}/bills/${ledger.bills[0].id}`);
  sam.call('DELETE', `/trips/${id}/settlements/${ledger.settlements[0].id}`);
  assert.deepEqual(sam.call('GET', `/trips/${id}/bills`), {
    bills: [],
    settlements: [],
  });
});

test('push subscriptions belong to one guest and booking reminders are claimed once', () => {
  const {guest, db} = setup();
  const alex = guest();
  const sam = guest();
  const id = trip(alex.call);
  const device = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    p256dh: 'A'.repeat(87),
    auth_key: 'B'.repeat(22),
    booking_reminders: true,
    evening_reminders: false,
  };
  alex.call('POST', '/push', device);
  fails(() => sam.call('POST', '/push', device), 403);
  fails(
    () =>
      alex.call('POST', '/push', {
        ...device,
        endpoint: 'https://evil.example/x',
      }),
    400,
  );
  assert.deepEqual(
    alex.call('GET', `/push?endpoint=${encodeURIComponent(device.endpoint)}`),
    {
      preferences: {booking_reminders: true, evening_reminders: false},
    },
  );

  const [room] = alex.call('GET', `/trips/${id}/bathrooms`);
  const tomorrow = shiftDay(tripClock('Europe/Berlin').day, 1);
  alex.call('POST', '/slots', {bathroom: room.id, day: tomorrow, slot: 40});
  // 10:00 Berlin tomorrow; check 3 minutes before.
  const startsAt = slotInstant(tomorrow, 40, 'Europe/Berlin');
  const reminders = claimReminders(db, new Date(startsAt - 3 * 60_000));
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].kind, 'booking');
  assert.equal(claimReminders(db, new Date(startsAt - 2 * 60_000)).length, 0);
});
