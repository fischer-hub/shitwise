import assert from 'node:assert/strict';
import {existsSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createApi, FileResponse, HttpError, receiptType} from './api.ts';
import {openDatabase} from './db.ts';
import {claimReminders} from './reminders.ts';
import {shiftDay, slotInstant, tripClock} from './time.ts';

const password = 'correct horse battery staple';

function setup() {
  const db = openDatabase(':memory:');
  const receiptsDir = mkdtempSync(join(tmpdir(), 'shitwise-receipts-'));
  const api = createApi(db, {tripCreationPassword: password, receiptsDir});
  const as =
    (token?: string) =>
    (method: string, path: string, body?: any, headers = {}) => {
      const url = new URL(path, 'http://x');
      return api.handle({
        method,
        path: url.pathname.split('/').filter(Boolean),
        query: url.searchParams,
        body,
        headers: {
          ...(token ? {authorization: `Bearer ${token}`} : {}),
          ...headers,
        },
      }) as any;
    };
  const guest = () => {
    const session = as()('POST', '/session');
    return {id: session.user.id as string, call: as(session.token)};
  };
  return {db, api, as, guest, receiptsDir};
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

test('bills can be edited and carry one receipt', () => {
  const {guest, receiptsDir} = setup();
  const alex = guest();
  const sam = guest();
  const outsider = guest();
  const id = trip(alex.call);
  sam.call('POST', '/join', {
    token: alex.call('GET', `/trips/${id}/invite`).token,
    displayName: 'Sam',
  });
  const bills = `/trips/${id}/bills`;
  const {id: bill} = alex.call('POST', bills, {
    description: 'Groceries',
    amountCents: 3000,
    paidBy: alex.id,
    splitType: 'equal',
    splits: [
      {participant: alex.id, value: 1},
      {participant: sam.id, value: 1},
    ],
  });

  // Any member can edit; the split is recomputed.
  sam.call('PUT', `${bills}/${bill}`, {
    description: 'Groceries + beer',
    amountCents: 4000,
    paidBy: sam.id,
    splitType: 'exact',
    splits: [
      {participant: alex.id, value: 10},
      {participant: sam.id, value: 30},
    ],
  });
  let [edited] = alex.call('GET', bills).bills;
  assert.equal(edited.description, 'Groceries + beer');
  assert.equal(edited.paid_by, sam.id);
  assert.deepEqual(
    edited.splits.map((split: any) => split.amountCents),
    [1000, 3000],
  );
  fails(
    () =>
      sam.call('PUT', `${bills}/${bill}`, {
        description: 'Bad',
        amountCents: 4000,
        paidBy: sam.id,
        splitType: 'exact',
        splits: [{participant: sam.id, value: 1}],
      }),
    400,
    /left to assign/,
  );
  fails(() => outsider.call('PUT', `${bills}/${bill}`, {}), 404);

  // Receipts: type comes from the bytes, not from the client.
  const pdf = Buffer.from('%PDF-1.7\n%fake receipt\n');
  assert.deepEqual(
    alex.call('PUT', `${bills}/${bill}/receipt`, pdf, {
      'x-file-name': encodeURIComponent('Kassenbon März.pdf'),
    }),
    {type: 'application/pdf', name: 'Kassenbon März.pdf'},
  );
  [edited] = sam.call('GET', bills).bills;
  assert.equal(edited.receipt_type, 'application/pdf');
  const file = sam.call('GET', `${bills}/${bill}/receipt`);
  assert.ok(file instanceof FileResponse);
  assert.equal(file.type, 'application/pdf');
  assert.deepEqual(file.data, pdf);
  fails(() => outsider.call('GET', `${bills}/${bill}/receipt`), 404);
  fails(
    () =>
      alex.call(
        'PUT',
        `${bills}/${bill}/receipt`,
        Buffer.from('<svg onload="alert(1)"></svg>'),
      ),
    400,
    /photo|PDF/,
  );

  alex.call('DELETE', `${bills}/${bill}/receipt`);
  fails(() => alex.call('GET', `${bills}/${bill}/receipt`), 404);
  assert.equal(existsSync(join(receiptsDir, bill)), false);

  // Deleting a bill removes its receipt file too.
  alex.call(
    'PUT',
    `${bills}/${bill}/receipt`,
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  );
  assert.equal(existsSync(join(receiptsDir, bill)), true);
  alex.call('DELETE', `${bills}/${bill}`);
  assert.equal(existsSync(join(receiptsDir, bill)), false);
});

test('receipt types are recognised from their bytes', () => {
  const bytes = (...values: number[]) => Buffer.from(values);
  assert.equal(receiptType(Buffer.from('%PDF-1.4')), 'application/pdf');
  assert.equal(receiptType(bytes(0xff, 0xd8, 0xff, 0xdb)), 'image/jpeg');
  assert.equal(
    receiptType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)),
    'image/png',
  );
  assert.equal(receiptType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
  assert.equal(receiptType(Buffer.from('\0\0\0\x18ftypheic')), 'image/heic');
  assert.equal(receiptType(Buffer.from('<html>')), undefined);
  assert.equal(receiptType(Buffer.from('GIF89a')), undefined);
});

test('older databases gain the receipt columns', async () => {
  const {DatabaseSync} = await import('node:sqlite');
  const path = join(mkdtempSync(join(tmpdir(), 'shitwise-db-')), 'old.db');
  const old = new DatabaseSync(path);
  old.exec(
    `CREATE TABLE trip_bills (id TEXT PRIMARY KEY, trip_id TEXT NOT NULL,
       description TEXT NOT NULL, amount_cents INTEGER NOT NULL, paid_by TEXT NOT NULL,
       split_type TEXT NOT NULL, splits TEXT NOT NULL, created_by TEXT NOT NULL,
       created_at TEXT NOT NULL)`,
  );
  old.close();
  const upgraded = openDatabase(path);
  const columns = (
    upgraded.prepare('PRAGMA table_info(trip_bills)').all() as {name: string}[]
  ).map(column => column.name);
  assert.ok(
    columns.includes('receipt_type') && columns.includes('receipt_name'),
  );
  upgraded.close();
});
