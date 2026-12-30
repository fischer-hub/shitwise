import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {IncomingMessage} from 'node:http';
import {computeSplit, SPLIT_TYPES} from '../src/bills/split.ts';
import type {SplitType} from '../src/bills/split.ts';
import {transaction} from './db.ts';
import type {Database} from './db.ts';
import {
  isDay,
  isTimeZone,
  shiftDay,
  skippedSlots,
  slotEnded,
  slotInstant,
  slotStarted,
  tripClock,
} from './time.ts';

/**
 * The SQLite implementation of everything the Supabase migrations provide
 * (tables + RLS + RPCs). Rules and messages match supabase/migrations so the
 * app behaves the same on either backend.
 */

export class HttpError extends Error {
  status: number;
  code: string | undefined;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const forbidden = (message: string) => new HttpError(403, message, '42501');
const invalid = (message: string) => new HttpError(400, message, '22023');

export type Config = {
  /** Plain-text organizer password; trip creation is disabled when unset. */
  tripCreationPassword?: string;
  /** Where receipt files are stored; receipts are disabled when unset. */
  receiptsDir?: string;
};

export const receiptMaxBytes = 10 * 1024 * 1024;

/**
 * Receipt type from the file's first bytes (never the client's claim), so
 * nothing that a browser would run (HTML, SVG, scripts) can be stored.
 */
export function receiptType(data: Buffer): string | undefined {
  const ascii = (start: number, end: number) =>
    data.subarray(start, end).toString('latin1');
  if (ascii(0, 5) === '%PDF-') {
    return 'application/pdf';
  }
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return 'image/jpeg';
  }
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') {
    return 'image/png';
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (ascii(4, 8) === 'ftyp' && /^(heic|heix|mif1|msf1)$/.test(ascii(8, 12))) {
    return 'image/heic';
  }
  return undefined;
}

/** A binary response (index.ts sends it as-is instead of JSON). */
export class FileResponse {
  data: Buffer;
  type: string;
  name: string;
  constructor(data: Buffer, type: string, name: string) {
    this.data = data;
    this.type = type;
    this.name = name;
  }
}

export type Request = {
  method: string;
  path: string[];
  query: URLSearchParams;
  body: any;
  headers: IncomingMessage['headers'];
};

type Row = Record<string, any>;

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

const text = (value: unknown) =>
  typeof value === 'string' ? value.trim() : '';

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);

const isSlot = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 95;

function checkComment(rating: unknown, comment: unknown) {
  if (
    !Number.isInteger(rating) ||
    (rating as number) < 1 ||
    (rating as number) > 5 ||
    (comment != null && typeof comment !== 'string') ||
    text(comment).length > 500
  ) {
    throw invalid('Choose 1 to 5 stars and keep comments to 500 characters.');
  }
  return text(comment) || null;
}

function sameSecret(given: unknown, expected: string) {
  if (typeof given !== 'string') {
    return false;
  }
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

const pushEndpoint =
  /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\/[^\s#]+$/;

export function createApi(db: Database, config: Config) {
  const one = (sql: string, ...params: any[]) =>
    db.prepare(sql).get(...params) as Row | undefined;
  const all = (sql: string, ...params: any[]) =>
    db.prepare(sql).all(...params) as Row[];
  const run = (sql: string, ...params: any[]) => db.prepare(sql).run(...params);

  function currentUser(request: Request): string | undefined {
    const header = request.headers.authorization ?? '';
    const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(header);
    if (!match) {
      return undefined;
    }
    return one('SELECT id FROM users WHERE token_hash = ?', hashToken(match[1]))
      ?.id;
  }

  function requireUser(request: Request, message = 'Sign in first.') {
    const user = currentUser(request);
    if (!user) {
      throw new HttpError(401, message, '42501');
    }
    return user;
  }

  const isMember = (trip: string, user: string) =>
    Boolean(
      one(
        'SELECT 1 FROM trip_members WHERE trip_id = ? AND user_id = ?',
        trip,
        user,
      ),
    );

  function memberTrip(trip: string, user: string) {
    const found = isUuid(trip)
      ? one(
          `SELECT t.* FROM trips t
           JOIN trip_members m ON m.trip_id = t.id AND m.user_id = ?
           WHERE t.id = ?`,
          user,
          trip,
        )
      : undefined;
    if (!found) {
      throw new HttpError(404, 'Trip not found.', 'PGRST116');
    }
    return found;
  }

  /** Trip of a bathroom the user may access, mirroring trip_private.is_member. */
  function memberBathroom(bathroom: unknown, user: string, message: string) {
    const found = isUuid(bathroom)
      ? one(
          `SELECT t.* FROM bathrooms b
           JOIN trips t ON t.id = b.trip_id
           JOIN trip_members m ON m.trip_id = t.id AND m.user_id = ?
           WHERE b.id = ?`,
          user,
          bathroom,
        )
      : undefined;
    if (!found) {
      throw forbidden(message);
    }
    return found;
  }

  const withGuest = (row: Row) => {
    const {display_name, ...rest} = row;
    return {...rest, guest: {display_name}};
  };

  // ---- sessions ----------------------------------------------------------

  function createSession() {
    const token = randomBytes(32).toString('base64url');
    const id = randomUUID();
    run(
      'INSERT INTO users (id, token_hash, created_at) VALUES (?, ?, ?)',
      id,
      hashToken(token),
      new Date().toISOString(),
    );
    return {user: {id}, token};
  }

  // ---- trips -------------------------------------------------------------

  function createTrip(user: string, body: Row) {
    if (!config.tripCreationPassword) {
      throw forbidden(
        'Trip creation is unavailable until an organizer password is set.',
      );
    }
    if (!sameSecret(body.creationPassword, config.tripCreationPassword)) {
      // Lengths only, never the values: tells a stale server or an
      // autofilled field apart from a typo without leaking the secret.
      console.warn(
        `Trip creation refused: wrong password (received ${
          typeof body.creationPassword === 'string'
            ? body.creationPassword.length
            : 0
        } characters, expected ${config.tripCreationPassword.length}).`,
      );
      throw forbidden('The trip creation password is incorrect.');
    }
    const name = text(body.name);
    const displayName = text(body.displayName);
    const bathrooms: unknown = body.bathrooms;
    if (name.length < 1 || name.length > 80) {
      throw invalid('Name the trip with 1 to 80 characters.');
    }
    if (displayName.length < 1 || displayName.length > 40) {
      throw invalid('Enter your name (up to 40 characters).');
    }
    if (
      !Array.isArray(bathrooms) ||
      bathrooms.length < 1 ||
      bathrooms.length > 10 ||
      bathrooms.some(
        room =>
          typeof room !== 'string' ||
          room.trim().length < 1 ||
          room.trim().length > 40,
      ) ||
      new Set(bathrooms.map(room => String(room).trim().toLowerCase())).size !==
        bathrooms.length
    ) {
      throw invalid(
        'Enter 1 to 10 distinct bathroom names (up to 40 characters each).',
      );
    }
    if (!isTimeZone(body.timeZone)) {
      throw invalid('Enter a time zone such as Europe/Berlin.');
    }
    if (
      !isDay(body.startsOn) ||
      !isDay(body.endsOn) ||
      body.endsOn < body.startsOn ||
      body.endsOn > shiftDay(body.startsOn, 30)
    ) {
      throw invalid('Choose a trip spanning 1 to 31 calendar days.');
    }

    const id = randomUUID();
    transaction(db, () => {
      run(
        `INSERT INTO trips (id, host_id, name, starts_on, ends_on, time_zone, invite_token)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        id,
        user,
        name,
        body.startsOn,
        body.endsOn,
        body.timeZone,
        randomUUID(),
      );
      run(
        'INSERT INTO trip_members (trip_id, user_id, display_name) VALUES (?, ?, ?)',
        id,
        user,
        displayName,
      );
      bathrooms.forEach((room, index) =>
        run(
          'INSERT INTO bathrooms (id, trip_id, name, position) VALUES (?, ?, ?, ?)',
          randomUUID(),
          id,
          String(room).trim(),
          index + 1,
        ),
      );
    });
    return {id};
  }

  function joinTrip(user: string, body: Row) {
    const displayName = text(body.displayName);
    if (displayName.length < 1 || displayName.length > 40) {
      throw invalid('Enter your name (up to 40 characters).');
    }
    const trip = isUuid(body.token)
      ? one(
          'SELECT id, ends_on, time_zone FROM trips WHERE invite_token = ?',
          body.token.toLowerCase(),
        )
      : undefined;
    if (!trip || tripClock(trip.time_zone).day > trip.ends_on) {
      throw invalid('This invite is invalid or the trip has ended.');
    }
    run(
      `INSERT INTO trip_members (trip_id, user_id, display_name) VALUES (?, ?, ?)
       ON CONFLICT (trip_id, user_id) DO NOTHING`,
      trip.id,
      user,
      displayName,
    );
    return {id: trip.id};
  }

  // ---- bookings ----------------------------------------------------------

  function bookSlot(user: string, body: Row) {
    const trip = memberBathroom(
      body.bathroom,
      user,
      'Join the trip before booking.',
    );
    const {day, slot} = body;
    if (
      !isDay(day) ||
      day < trip.starts_on ||
      day > trip.ends_on ||
      !isSlot(slot)
    ) {
      throw invalid('Choose a slot during the trip.');
    }
    if (
      slotStarted(day, slot, trip.time_zone) ||
      skippedSlots(day, trip.time_zone).has(slot)
    ) {
      throw invalid('That time is unavailable.');
    }
    try {
      run(
        `INSERT INTO trip_bookings (trip_id, bathroom_id, user_id, booking_date, slot)
         VALUES (?, ?, ?, ?, ?)`,
        trip.id,
        body.bathroom,
        user,
        day,
        slot,
      );
    } catch (failure) {
      if (/UNIQUE|PRIMARY KEY/i.test(String((failure as Error).message))) {
        throw new HttpError(
          409,
          'Someone already booked that slot. Pick another time.',
          '23505',
        );
      }
      throw failure;
    }
  }

  function cancelSlot(user: string, body: Row) {
    const booking =
      isUuid(body.bathroom) && isDay(body.day) && isSlot(body.slot)
        ? one(
            `SELECT t.time_zone FROM trip_bookings b JOIN trips t ON t.id = b.trip_id
             WHERE b.user_id = ? AND b.bathroom_id = ? AND b.booking_date = ? AND b.slot = ?`,
            user,
            body.bathroom,
            body.day,
            body.slot,
          )
        : undefined;
    if (!booking || slotStarted(body.day, body.slot, booking.time_zone)) {
      throw forbidden('You can only cancel your own upcoming bookings.');
    }
    run(
      'DELETE FROM trip_bookings WHERE bathroom_id = ? AND booking_date = ? AND slot = ?',
      body.bathroom,
      body.day,
      body.slot,
    );
  }

  // ---- ratings -----------------------------------------------------------

  function nextRatingPrompt(user: string) {
    const candidates = all(
      `SELECT b.bathroom_id, b.booking_date, b.slot, room.name AS bathroom_name,
              t.name AS trip_name, t.time_zone
       FROM trip_bookings b
       JOIN trips t ON t.id = b.trip_id
       JOIN bathrooms room ON room.id = b.bathroom_id
       WHERE b.user_id = ?
         AND NOT EXISTS (SELECT 1 FROM visit_ratings r WHERE r.bathroom_id = b.bathroom_id
                         AND r.booking_date = b.booking_date AND r.slot = b.slot)
         AND NOT EXISTS (SELECT 1 FROM declined_visit_rating_prompts d
                         WHERE d.bathroom_id = b.bathroom_id
                         AND d.booking_date = b.booking_date AND d.slot = b.slot)`,
      user,
    )
      .filter(row => slotEnded(row.booking_date, row.slot, row.time_zone))
      .map(row => ({
        row,
        end: slotInstant(row.booking_date, row.slot + 1, row.time_zone),
      }))
      .sort(
        (a, b) =>
          b.end - a.end || a.row.bathroom_id.localeCompare(b.row.bathroom_id),
      );
    if (!candidates.length) {
      return null;
    }
    const prompt = {...candidates[0].row};
    delete prompt.time_zone;
    return prompt;
  }

  function ownEndedBooking(user: string, body: Row) {
    if (!isUuid(body.bathroom) || !isDay(body.day) || !isSlot(body.slot)) {
      return undefined;
    }
    return one(
      `SELECT b.trip_id, t.time_zone FROM trip_bookings b JOIN trips t ON t.id = b.trip_id
       WHERE b.bathroom_id = ? AND b.booking_date = ? AND b.slot = ? AND b.user_id = ?`,
      body.bathroom,
      body.day,
      body.slot,
      user,
    );
  }

  function declineRatingPrompt(user: string, body: Row) {
    const booking = ownEndedBooking(user, body);
    if (booking && slotEnded(body.day, body.slot, booking.time_zone)) {
      run(
        `INSERT INTO declined_visit_rating_prompts (bathroom_id, booking_date, slot)
         VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
        body.bathroom,
        body.day,
        body.slot,
      );
    }
  }

  function saveVisitRating(user: string, body: Row) {
    const booking = ownEndedBooking(user, body);
    if (!booking) {
      throw forbidden('You can only rate your own shittapointments.');
    }
    if (!slotEnded(body.day, body.slot, booking.time_zone)) {
      throw invalid('You can rate this shittapointment once it ends.');
    }
    const comment = checkComment(body.rating, body.comment);
    run(
      `INSERT INTO visit_ratings (trip_id, bathroom_id, booking_date, slot, user_id, rating, comment)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (bathroom_id, booking_date, slot)
       DO UPDATE SET rating = excluded.rating, comment = excluded.comment`,
      booking.trip_id,
      body.bathroom,
      body.day,
      body.slot,
      user,
      body.rating,
      comment,
    );
  }

  function saveBathroomRating(user: string, body: Row) {
    const trip = memberBathroom(
      body.bathroom,
      user,
      'Join the trip before rating a bathroom.',
    );
    if (tripClock(trip.time_zone).day <= trip.ends_on) {
      throw invalid('Overall bathroom ratings open after the trip ends.');
    }
    const comment = checkComment(body.rating, body.comment);
    run(
      `INSERT INTO bathroom_ratings (trip_id, bathroom_id, user_id, rating, comment)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (bathroom_id, user_id)
       DO UPDATE SET rating = excluded.rating, comment = excluded.comment`,
      trip.id,
      body.bathroom,
      user,
      body.rating,
      comment,
    );
  }

  // ---- push --------------------------------------------------------------

  function savePush(user: string, body: Row) {
    if (
      typeof body.endpoint !== 'string' ||
      body.endpoint.length > 2048 ||
      !pushEndpoint.test(body.endpoint) ||
      !/^[A-Za-z0-9_-]{87}$/.test(String(body.p256dh)) ||
      !/^[A-Za-z0-9_-]{22}$/.test(String(body.auth_key)) ||
      typeof body.booking_reminders !== 'boolean' ||
      typeof body.evening_reminders !== 'boolean'
    ) {
      throw invalid('This browser provided an invalid push subscription.');
    }
    const result = run(
      `INSERT INTO push_subscriptions
         (endpoint, user_id, p256dh, auth_key, booking_reminders, evening_reminders)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET
         p256dh = excluded.p256dh, auth_key = excluded.auth_key,
         booking_reminders = excluded.booking_reminders,
         evening_reminders = excluded.evening_reminders
       WHERE push_subscriptions.user_id = excluded.user_id`,
      body.endpoint,
      user,
      body.p256dh,
      body.auth_key,
      body.booking_reminders ? 1 : 0,
      body.evening_reminders ? 1 : 0,
    );
    if (result.changes === 0) {
      throw forbidden(
        'This browser’s subscription belongs to a different guest.',
      );
    }
  }

  // ---- bills -------------------------------------------------------------

  const toBillRow = (row: Row) => ({...row, splits: JSON.parse(row.splits)});

  /** Validated bill fields; amounts are recomputed, not trusted. */
  function billFields(trip: Row, body: Row) {
    const description = text(body.description);
    if (description.length < 1 || description.length > 120) {
      throw invalid('Describe the bill in 1 to 120 characters.');
    }
    const splitType = body.splitType as SplitType;
    if (!SPLIT_TYPES.some(option => option.type === splitType)) {
      throw invalid('Choose how to split the bill.');
    }
    const amountCents = body.amountCents;
    if (
      !Number.isInteger(amountCents) ||
      amountCents < 1 ||
      amountCents > 100_000_000
    ) {
      throw invalid('Enter an amount greater than 0.');
    }
    if (!isMember(trip.id, body.paidBy)) {
      throw invalid('The payer must be on the trip.');
    }
    const splits: unknown = body.splits;
    if (
      !Array.isArray(splits) ||
      splits.length < 1 ||
      splits.length > 100 ||
      splits.some(
        split =>
          typeof split?.participant !== 'string' ||
          !isMember(trip.id, split.participant),
      )
    ) {
      throw invalid('Split only between people on the trip.');
    }
    const result = computeSplit(
      amountCents,
      splitType,
      splits.map(split => ({
        participant: split.participant,
        value: typeof split.value === 'number' ? split.value : NaN,
      })),
    );
    if (!result.ok) {
      throw invalid(result.error);
    }
    return {
      description,
      amountCents,
      paidBy: body.paidBy as string,
      splitType,
      splits: JSON.stringify(result.splits),
    };
  }

  function addBill(trip: Row, user: string, body: Row) {
    const bill = billFields(trip, body);
    const id = randomUUID();
    run(
      `INSERT INTO trip_bills
         (id, trip_id, description, amount_cents, paid_by, split_type, splits, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      trip.id,
      bill.description,
      bill.amountCents,
      bill.paidBy,
      bill.splitType,
      bill.splits,
      user,
      new Date().toISOString(),
    );
    return {id};
  }

  function tripBill(trip: Row, bill: string | undefined) {
    const found = isUuid(bill)
      ? one(
          'SELECT * FROM trip_bills WHERE id = ? AND trip_id = ?',
          bill,
          trip.id,
        )
      : undefined;
    if (!found) {
      throw forbidden('That bill does not exist on your trips.');
    }
    return found;
  }

  function updateBill(trip: Row, id: string | undefined, body: Row) {
    tripBill(trip, id);
    const bill = billFields(trip, body);
    run(
      `UPDATE trip_bills SET description = ?, amount_cents = ?, paid_by = ?,
         split_type = ?, splits = ? WHERE id = ?`,
      bill.description,
      bill.amountCents,
      bill.paidBy,
      bill.splitType,
      bill.splits,
      id,
    );
    return {id};
  }

  function receiptsDir() {
    if (!config.receiptsDir) {
      throw new HttpError(501, 'Receipts are not enabled on this server.');
    }
    return config.receiptsDir;
  }

  function putReceipt(trip: Row, id: string | undefined, request: Request) {
    const bill = tripBill(trip, id);
    const data = request.body;
    if (!Buffer.isBuffer(data) || data.length === 0) {
      throw invalid('Choose a photo or PDF of the receipt.');
    }
    if (data.length > receiptMaxBytes) {
      throw new HttpError(413, 'Receipts can be up to 10 MB.');
    }
    const type = receiptType(data);
    if (!type) {
      throw invalid(
        'Receipts must be a photo (JPEG, PNG, WebP, HEIC) or a PDF.',
      );
    }
    let name = 'receipt';
    try {
      name = decodeURIComponent(String(request.headers['x-file-name'] ?? ''));
    } catch {}
    name = name.replace(/[\u0000-\u001f\\/]/g, '').slice(0, 120) || 'receipt';
    const dir = receiptsDir();
    mkdirSync(dir, {recursive: true, mode: 0o700});
    writeFileSync(join(dir, bill.id), data, {mode: 0o600});
    run(
      'UPDATE trip_bills SET receipt_type = ?, receipt_name = ? WHERE id = ?',
      type,
      name,
      bill.id,
    );
    return {type, name};
  }

  function getReceipt(trip: Row, id: string | undefined) {
    const bill = tripBill(trip, id);
    if (!bill.receipt_type) {
      throw new HttpError(404, 'This bill has no receipt.');
    }
    return new FileResponse(
      readFileSync(join(receiptsDir(), bill.id)),
      bill.receipt_type,
      bill.receipt_name ?? 'receipt',
    );
  }

  function removeReceiptFile(bill: string) {
    if (config.receiptsDir) {
      rmSync(join(config.receiptsDir, bill), {force: true});
    }
  }

  function deleteReceipt(trip: Row, id: string | undefined) {
    const bill = tripBill(trip, id);
    removeReceiptFile(bill.id);
    run(
      'UPDATE trip_bills SET receipt_type = NULL, receipt_name = NULL WHERE id = ?',
      bill.id,
    );
  }

  function addSettlement(trip: Row, user: string, body: Row) {
    const amountCents = body.amountCents;
    if (
      !Number.isInteger(amountCents) ||
      amountCents < 1 ||
      amountCents > 100_000_000
    ) {
      throw invalid('Enter an amount greater than 0.');
    }
    if (
      typeof body.from !== 'string' ||
      typeof body.to !== 'string' ||
      body.from === body.to ||
      !isMember(trip.id, body.from) ||
      !isMember(trip.id, body.to)
    ) {
      throw invalid('A payment needs two different people on the trip.');
    }
    const id = randomUUID();
    run(
      `INSERT INTO trip_settlements
         (id, trip_id, from_user, to_user, amount_cents, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      trip.id,
      body.from,
      body.to,
      amountCents,
      user,
      new Date().toISOString(),
    );
    return {id};
  }

  // ---- routing -----------------------------------------------------------

  /** Returns the JSON response body; throws HttpError for failures. */
  function handle(request: Request): unknown {
    const {method, path, query, body} = request;
    const route = `${method} /${path.join('/')}`;
    const [, second, third, fourth, fifth] = path;

    if (route === 'POST /session') {
      return createSession();
    }
    if (route === 'GET /session') {
      return {user: {id: requireUser(request)}};
    }

    const user = requireUser(request);

    if (route === 'GET /trips') {
      return all(
        `SELECT t.id, t.host_id, t.name, t.starts_on, t.ends_on, t.time_zone
         FROM trips t JOIN trip_members m ON m.trip_id = t.id AND m.user_id = ?
         ORDER BY t.starts_on DESC`,
        user,
      );
    }
    if (route === 'POST /trips') {
      return createTrip(user, body ?? {});
    }
    if (route === 'POST /join') {
      return joinTrip(user, body ?? {});
    }
    if (route === 'POST /slots') {
      bookSlot(user, body ?? {});
      return {};
    }
    if (route === 'DELETE /slots') {
      cancelSlot(user, body ?? {});
      return {};
    }
    if (route === 'GET /rating-prompt') {
      return {prompt: nextRatingPrompt(user)};
    }
    if (route === 'POST /rating-prompt/decline') {
      declineRatingPrompt(user, body ?? {});
      return {};
    }
    if (route === 'POST /visit-ratings') {
      saveVisitRating(user, body ?? {});
      return {};
    }
    if (route === 'POST /bathroom-ratings') {
      saveBathroomRating(user, body ?? {});
      return {};
    }
    if (route === 'GET /push') {
      const row = one(
        `SELECT booking_reminders, evening_reminders FROM push_subscriptions
         WHERE endpoint = ? AND user_id = ?`,
        query.get('endpoint') ?? '',
        user,
      );
      return {
        preferences: row
          ? {
              booking_reminders: Boolean(row.booking_reminders),
              evening_reminders: Boolean(row.evening_reminders),
            }
          : null,
      };
    }
    if (route === 'POST /push') {
      savePush(user, body ?? {});
      return {};
    }

    if (path[0] === 'bathrooms' && path.length === 3 && method === 'GET') {
      const trip = memberBathroom(second, user, 'Join the trip first.');
      if (third === 'visit-ratings') {
        const day = query.get('day');
        return all(
          `SELECT slot, rating, comment FROM visit_ratings
           WHERE trip_id = ? AND bathroom_id = ? AND booking_date = ?`,
          trip.id,
          second,
          day,
        );
      }
      if (third === 'ratings') {
        return all(
          `SELECT r.user_id, r.rating, r.comment, m.display_name
           FROM bathroom_ratings r
           JOIN trip_members m ON m.trip_id = r.trip_id AND m.user_id = r.user_id
           WHERE r.bathroom_id = ?`,
          second,
        ).map(withGuest);
      }
    }

    if (path[0] === 'trips' && second) {
      const trip = memberTrip(second, user);
      if (path.length > 5) {
        throw new HttpError(404, 'Not found.');
      }
      const sub = `${method} ${third ?? ''}${fourth ? '/:id' : ''}${
        fifth ? `/${fifth}` : ''
      }`;
      switch (sub) {
        case 'GET members':
          return all(
            `SELECT user_id, display_name FROM trip_members WHERE trip_id = ?
             ORDER BY display_name COLLATE NOCASE`,
            trip.id,
          );
        case 'GET invite':
          return {token: trip.host_id === user ? trip.invite_token : null};
        case 'GET bathrooms':
          return all(
            'SELECT id, name FROM bathrooms WHERE trip_id = ? ORDER BY position',
            trip.id,
          );
        case 'GET bookings': {
          const day = query.get('day');
          const rows = all(
            `SELECT b.booking_date, b.bathroom_id, b.slot, b.user_id, m.display_name
             FROM trip_bookings b
             JOIN trip_members m ON m.trip_id = b.trip_id AND m.user_id = b.user_id
             WHERE b.trip_id = ? ${day ? 'AND b.booking_date = ?' : ''}
             ORDER BY b.booking_date, b.slot, b.bathroom_id`,
            ...(day ? [trip.id, day] : [trip.id]),
          ).map(withGuest);
          return day
            ? rows.map(row => {
                const slot = {...row};
                delete slot.booking_date;
                return slot;
              })
            : rows;
        }
        case 'GET next': {
          const today = query.get('today') ?? '';
          const slot = Number(query.get('slot'));
          const next = one(
            `SELECT booking_date, bathroom_id, slot FROM trip_bookings
             WHERE trip_id = ? AND user_id = ?
               AND booking_date BETWEEN ? AND ?
               AND ((booking_date = ? AND slot > ?) OR booking_date > ?)
             ORDER BY booking_date, slot, bathroom_id LIMIT 1`,
            trip.id,
            user,
            trip.starts_on,
            trip.ends_on,
            today,
            Number.isFinite(slot) ? slot : 0,
            today,
          );
          return {next: next ?? null};
        }
        case 'GET bills':
          return {
            bills: all(
              `SELECT id, description, amount_cents, paid_by, split_type, splits,
                      created_at, receipt_type, receipt_name
               FROM trip_bills WHERE trip_id = ? ORDER BY created_at DESC`,
              trip.id,
            ).map(toBillRow),
            settlements: all(
              `SELECT id, from_user, to_user, amount_cents, created_at
               FROM trip_settlements WHERE trip_id = ? ORDER BY created_at DESC`,
              trip.id,
            ),
          };
        case 'POST bills':
          return addBill(trip, user, body ?? {});
        case 'PUT bills/:id':
          return updateBill(trip, fourth, body ?? {});
        case 'PUT bills/:id/receipt':
          return putReceipt(trip, fourth, request);
        case 'GET bills/:id/receipt':
          return getReceipt(trip, fourth);
        case 'DELETE bills/:id/receipt':
          deleteReceipt(trip, fourth);
          return {};
        case 'DELETE bills/:id': {
          const bill = tripBill(trip, fourth);
          removeReceiptFile(bill.id);
          run('DELETE FROM trip_bills WHERE id = ?', bill.id);
          return {};
        }
        case 'POST settlements':
          return addSettlement(trip, user, body ?? {});
        case 'DELETE settlements/:id':
          if (
            run(
              'DELETE FROM trip_settlements WHERE id = ? AND trip_id = ?',
              fourth,
              trip.id,
            ).changes === 0
          ) {
            throw forbidden('That payment does not exist on your trips.');
          }
          return {};
      }
    }

    throw new HttpError(404, 'Not found.');
  }

  return {handle};
}
