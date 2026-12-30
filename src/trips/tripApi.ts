import {backendKind} from '../backendConfig';
import type {Bill, BillSplit, Settlement, SplitType} from '../bills/split';
import {getSupabaseClient} from '../components/supabaseConfig';
import * as server from './serverApi';

export type Trip = {
  id: string;
  host_id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  time_zone: string;
};

export type Bathroom = {
  id: string;
  name: string;
};

export type SlotBooking = {
  bathroom_id: string;
  slot: number;
  user_id: string;
  guest: {display_name: string};
};
export type TripBooking = SlotBooking & {booking_date: string};

export type TripSetup = {
  name: string;
  startsOn: string;
  endsOn: string;
  timeZone: string;
  displayName: string;
  bathrooms: string[];
  creationPassword: string;
};

export type TripMember = {user_id: string; display_name: string};

export type PushPreferences = {
  booking_reminders: boolean;
  evening_reminders: boolean;
};

export type PushDevice = PushPreferences & {
  endpoint: string;
  p256dh: string | undefined;
  auth_key: string | undefined;
};

/** Splits are entered as values; the backend stores the computed amounts. */
export type NewTripBill = {
  description: string;
  amountCents: number;
  paidBy: string;
  splitType: SplitType;
  splits: BillSplit[];
};

export type Receipt = {type: string; name: string};
export type TripBill = Bill & {receipt: Receipt | null};
export type TripLedger = {bills: TripBill[]; settlements: Settlement[]};

const receiptBucket = 'receipts';

const usingServer = () => backendKind() === 'sqlite';

export async function savedUser(): Promise<{id: string} | undefined> {
  if (usingServer()) {
    return server.savedUser();
  }
  const {data, error} = await getSupabaseClient().auth.getSession();
  if (error) {
    throw error;
  }
  return data.session?.user;
}

export async function ensureGuest(): Promise<{id: string}> {
  if (usingServer()) {
    return server.ensureGuest();
  }
  const existing = await savedUser();
  if (existing) {
    return existing;
  }

  const {data, error} = await getSupabaseClient().auth.signInAnonymously();
  if (error || !data.user) {
    throw new Error(error?.message ?? 'Could not start your guest session.');
  }
  return data.user;
}

export async function listTrips(signal?: AbortSignal): Promise<Trip[]> {
  if (usingServer()) {
    return server.api<Trip[]>('/trips', {signal});
  }
  const request = getSupabaseClient()
    .from('trips')
    .select('id,host_id,name,starts_on,ends_on,time_zone')
    .order('starts_on', {ascending: false});
  if (signal) {
    request.abortSignal(signal);
  }
  const {data, error, status} = await request.returns<Trip[]>();
  if (error) {
    throw {...error, status};
  }
  return data;
}

export async function listMembers(
  trip: string,
  signal?: AbortSignal,
): Promise<TripMember[]> {
  if (usingServer()) {
    return server.api<TripMember[]>(`/trips/${trip}/members`, {signal});
  }
  const request = getSupabaseClient()
    .from('trip_members')
    .select('user_id,display_name')
    .eq('trip_id', trip)
    .order('display_name');
  if (signal) {
    request.abortSignal(signal);
  }
  const {data, error, status} = await request.returns<TripMember[]>();
  if (error) {
    throw {...error, status};
  }
  return data;
}

export async function displayNameFor(
  trip: string,
  user: string,
  signal: AbortSignal,
) {
  if (usingServer()) {
    const members = await listMembers(trip, signal);
    return members.find(member => member.user_id === user)?.display_name;
  }
  const {data} = await getSupabaseClient()
    .from('trip_members')
    .select('display_name')
    .eq('trip_id', trip)
    .eq('user_id', user)
    .abortSignal(signal)
    .maybeSingle()
    .returns<{display_name: string}>();
  return data?.display_name;
}

export async function createTrip(setup: TripSetup): Promise<string> {
  if (usingServer()) {
    const {id} = await server.api<{id: string}>('/trips', {
      method: 'POST',
      body: setup,
    });
    return id;
  }
  const {data, error, status} = await getSupabaseClient()
    .rpc('create_trip', {
      p_name: setup.name,
      p_starts_on: setup.startsOn,
      p_ends_on: setup.endsOn,
      p_time_zone: setup.timeZone,
      p_display_name: setup.displayName,
      p_bathrooms: setup.bathrooms,
      p_creation_password: setup.creationPassword,
    })
    .returns<string>();
  if (error) {
    throw {...error, status};
  }
  if (!data) {
    throw new Error('Trip setup did not return a trip.');
  }
  return data;
}

export async function joinTrip(
  token: string,
  displayName: string,
): Promise<string> {
  if (usingServer()) {
    const {id} = await server.api<{id: string}>('/join', {
      method: 'POST',
      body: {token, displayName},
    });
    return id;
  }
  const {data, error, status} = await getSupabaseClient()
    .rpc('join_trip', {
      p_token: token,
      p_display_name: displayName,
    })
    .returns<string>();
  if (error) {
    throw {...error, status};
  }
  if (!data) {
    throw new Error('The invite did not return a trip.');
  }
  return data;
}

export async function inviteFor(trip: string): Promise<string | null> {
  if (usingServer()) {
    const {token} = await server.api<{token: string | null}>(
      `/trips/${trip}/invite`,
    );
    return token;
  }
  const {data, error, status} = await getSupabaseClient()
    .rpc('get_trip_invite', {
      p_trip: trip,
    })
    .returns<string | null>();
  if (error) {
    throw {...error, status};
  }
  return data;
}

export async function listBathrooms(
  trip: string,
  signal: AbortSignal,
): Promise<Bathroom[]> {
  if (usingServer()) {
    return server.api<Bathroom[]>(`/trips/${trip}/bathrooms`, {signal});
  }
  const {data, error, status} = await getSupabaseClient()
    .from('bathrooms')
    .select('id,name')
    .eq('trip_id', trip)
    .order('position')
    .abortSignal(signal)
    .returns<Bathroom[]>();
  if (error) {
    throw {...error, status};
  }
  return data;
}

export async function listSlots(
  trip: string,
  day: string,
  signal: AbortSignal,
): Promise<SlotBooking[]> {
  if (usingServer()) {
    return server.api<SlotBooking[]>(
      `/trips/${trip}/bookings${server.query({day})}`,
      {signal},
    );
  }
  const {data, error, status} = await getSupabaseClient()
    .from('trip_bookings')
    .select('bathroom_id,slot,user_id,guest:trip_members!inner(display_name)')
    .eq('trip_id', trip)
    .eq('booking_date', day)
    .abortSignal(signal)
    .returns<SlotBooking[]>();
  if (error) {
    throw {...error, status};
  }
  return data;
}

export async function listTripBookings(trip: string, signal: AbortSignal) {
  if (usingServer()) {
    return server.api<TripBooking[]>(`/trips/${trip}/bookings`, {signal});
  }
  const bookings: TripBooking[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const {data, error, status} = await getSupabaseClient()
      .from('trip_bookings')
      .select(
        'booking_date,bathroom_id,slot,user_id,guest:trip_members!inner(display_name)',
      )
      .eq('trip_id', trip)
      .order('booking_date')
      .order('slot')
      .order('bathroom_id')
      .range(offset, offset + pageSize - 1)
      .abortSignal(signal)
      .returns<TripBooking[]>();
    if (error) {
      throw {...error, status};
    }
    bookings.push(...data);
    if (data.length < pageSize) {
      return bookings;
    }
  }
}

export async function nextShittapointment(
  trip: Trip,
  userId: string,
  today: string,
  slot: number,
  signal: AbortSignal,
) {
  if (usingServer()) {
    const {next} = await server.api<{
      next: {booking_date: string; bathroom_id: string; slot: number} | null;
    }>(`/trips/${trip.id}/next${server.query({today, slot})}`, {signal});
    return next;
  }
  const {data, error, status} = await getSupabaseClient()
    .from('trip_bookings')
    .select('booking_date,bathroom_id,slot')
    .eq('trip_id', trip.id)
    .eq('user_id', userId)
    .gte('booking_date', trip.starts_on)
    .lte('booking_date', trip.ends_on)
    .or(
      `and(booking_date.eq.${today},slot.gt.${slot}),booking_date.gt.${today}`,
    )
    .order('booking_date')
    .order('slot')
    .order('bathroom_id')
    .limit(1)
    .abortSignal(signal)
    .maybeSingle<{booking_date: string; bathroom_id: string; slot: number}>();
  if (error) {
    throw {...error, status};
  }
  return data;
}

export async function changeSlot(
  bathroom: string,
  day: string,
  slot: number,
  cancel: boolean,
) {
  if (usingServer()) {
    await server.api('/slots', {
      method: cancel ? 'DELETE' : 'POST',
      body: {bathroom, day, slot},
    });
    return;
  }
  const {error, status} = await getSupabaseClient().rpc(
    cancel ? 'cancel_trip_slot' : 'book_trip_slot',
    {
      p_bathroom: bathroom,
      p_date: day,
      p_slot: slot,
    },
  );
  if (error?.code === '23505') {
    throw new Error('Someone already booked that slot. Pick another time.');
  }
  if (error) {
    throw {...error, status};
  }
}

export async function getPushPreferences(
  endpoint: string,
): Promise<PushPreferences | null> {
  if (usingServer()) {
    const {preferences} = await server.api<{
      preferences: PushPreferences | null;
    }>(`/push${server.query({endpoint})}`);
    return preferences;
  }
  const {data, error} = await getSupabaseClient()
    .rpc('get_push_preferences', {p_endpoint: endpoint})
    .maybeSingle<PushPreferences>();
  if (error) {
    throw error;
  }
  return data;
}

export async function savePushSubscription(device: PushDevice) {
  if (usingServer()) {
    await server.api('/push', {method: 'POST', body: device});
    return;
  }
  const {error} = await getSupabaseClient().rpc('save_push_subscription', {
    p_endpoint: device.endpoint,
    p_p256dh: device.p256dh,
    p_auth_key: device.auth_key,
    p_booking_reminders: device.booking_reminders,
    p_evening_reminders: device.evening_reminders,
  });
  if (error) {
    throw error;
  }
}

type BillRow = {
  id: string;
  description: string;
  amount_cents: number;
  paid_by: string;
  split_type: SplitType;
  splits: BillSplit[];
  created_at: string;
  receipt_type: string | null;
  receipt_name: string | null;
};

type SettlementRow = {
  id: string;
  from_user: string;
  to_user: string;
  amount_cents: number;
  created_at: string;
};

const toBill = (row: BillRow): TripBill => ({
  id: row.id,
  description: row.description,
  amountCents: row.amount_cents,
  paidBy: row.paid_by,
  splitType: row.split_type,
  splits: row.splits,
  createdAt: new Date(row.created_at),
  receipt: row.receipt_type
    ? {type: row.receipt_type, name: row.receipt_name ?? 'receipt'}
    : null,
});

const toSettlement = (row: SettlementRow): Settlement => ({
  id: row.id,
  from: row.from_user,
  to: row.to_user,
  amountCents: row.amount_cents,
  createdAt: new Date(row.created_at),
});

/** Bills and settlements of a trip; participants are trip member user ids. */
export async function listLedger(
  trip: string,
  signal?: AbortSignal,
): Promise<TripLedger> {
  if (usingServer()) {
    const ledger = await server.api<{
      bills: BillRow[];
      settlements: SettlementRow[];
    }>(`/trips/${trip}/bills`, {signal});
    return {
      bills: ledger.bills.map(toBill),
      settlements: ledger.settlements.map(toSettlement),
    };
  }
  const client = getSupabaseClient();
  const bills = client
    .from('trip_bills')
    .select(
      'id,description,amount_cents,paid_by,split_type,splits,created_at,receipt_type,receipt_name',
    )
    .eq('trip_id', trip)
    .order('created_at', {ascending: false});
  const settlements = client
    .from('trip_settlements')
    .select('id,from_user,to_user,amount_cents,created_at')
    .eq('trip_id', trip)
    .order('created_at', {ascending: false});
  if (signal) {
    bills.abortSignal(signal);
    settlements.abortSignal(signal);
  }
  const [billResult, settlementResult] = await Promise.all([
    bills.returns<BillRow[]>(),
    settlements.returns<SettlementRow[]>(),
  ]);
  for (const result of [billResult, settlementResult]) {
    if (result.error) {
      throw {...result.error, status: result.status};
    }
  }
  return {
    bills: (billResult.data ?? []).map(toBill),
    settlements: (settlementResult.data ?? []).map(toSettlement),
  };
}

/** Adds a bill and returns its id. */
export async function addBill(
  trip: string,
  bill: NewTripBill,
): Promise<string> {
  if (usingServer()) {
    const {id} = await server.api<{id: string}>(`/trips/${trip}/bills`, {
      method: 'POST',
      body: bill,
    });
    return id;
  }
  const {data, error, status} = await getSupabaseClient()
    .rpc('add_trip_bill', {
      p_trip: trip,
      p_description: bill.description,
      p_amount_cents: bill.amountCents,
      p_paid_by: bill.paidBy,
      p_split_type: bill.splitType,
      p_splits: bill.splits,
    })
    .returns<string>();
  if (error) {
    throw {...error, status};
  }
  if (!data) {
    throw new Error('Saving the bill did not return it.');
  }
  return data;
}

export async function updateBill(trip: string, id: string, bill: NewTripBill) {
  if (usingServer()) {
    await server.api(`/trips/${trip}/bills/${id}`, {method: 'PUT', body: bill});
    return;
  }
  const {error, status} = await getSupabaseClient().rpc('update_trip_bill', {
    p_bill: id,
    p_description: bill.description,
    p_amount_cents: bill.amountCents,
    p_paid_by: bill.paidBy,
    p_split_type: bill.splitType,
    p_splits: bill.splits,
  });
  if (error) {
    throw {...error, status};
  }
}

export async function deleteBill(trip: string, bill: string) {
  if (usingServer()) {
    await server.api(`/trips/${trip}/bills/${bill}`, {method: 'DELETE'});
    return;
  }
  // The stored file is not removed with the row, so delete it first.
  await getSupabaseClient()
    .storage.from(receiptBucket)
    .remove([`${trip}/${bill}`]);
  const {error, status} = await getSupabaseClient().rpc('delete_trip_bill', {
    p_bill: bill,
  });
  if (error) {
    throw {...error, status};
  }
}

/** Attaches (or replaces) the receipt photo/PDF of a bill. */
export async function uploadReceipt(
  trip: string,
  bill: string,
  file: Blob,
  name: string,
) {
  if (usingServer()) {
    await server.upload(`/trips/${trip}/bills/${bill}/receipt`, file, name);
    return;
  }
  const client = getSupabaseClient();
  const path = `${trip}/${bill}`;
  const stored = await client.storage
    .from(receiptBucket)
    .upload(path, file, {upsert: true, contentType: file.type});
  if (stored.error) {
    throw stored.error;
  }
  const {error, status} = await client.rpc('set_trip_bill_receipt', {
    p_bill: bill,
    p_path: path,
    p_type: file.type,
    p_name: name,
  });
  if (error) {
    throw {...error, status};
  }
}

export async function removeReceipt(trip: string, bill: string) {
  if (usingServer()) {
    await server.api(`/trips/${trip}/bills/${bill}/receipt`, {
      method: 'DELETE',
    });
    return;
  }
  const client = getSupabaseClient();
  const {error, status} = await client.rpc('set_trip_bill_receipt', {
    p_bill: bill,
    p_path: null,
    p_type: null,
    p_name: null,
  });
  if (error) {
    throw {...error, status};
  }
  await client.storage.from(receiptBucket).remove([`${trip}/${bill}`]);
}

/** The receipt file; served only to trip members, so fetched with the session. */
export async function fetchReceipt(trip: string, bill: TripBill) {
  const blob = usingServer()
    ? await server.download(`/trips/${trip}/bills/${bill.id}/receipt`)
    : await (async () => {
        const {data, error} = await getSupabaseClient()
          .storage.from(receiptBucket)
          .download(`${trip}/${bill.id}`);
        if (error) {
          throw error;
        }
        return data;
      })();
  // Use the validated type, not whatever the response claims.
  return new Blob([blob], {type: bill.receipt?.type ?? blob.type});
}

export async function addSettlement(
  trip: string,
  settlement: {from: string; to: string; amountCents: number},
) {
  if (usingServer()) {
    await server.api(`/trips/${trip}/settlements`, {
      method: 'POST',
      body: settlement,
    });
    return;
  }
  const {error, status} = await getSupabaseClient().rpc('add_trip_settlement', {
    p_trip: trip,
    p_from: settlement.from,
    p_to: settlement.to,
    p_amount_cents: settlement.amountCents,
  });
  if (error) {
    throw {...error, status};
  }
}

export async function deleteSettlement(trip: string, settlement: string) {
  if (usingServer()) {
    await server.api(`/trips/${trip}/settlements/${settlement}`, {
      method: 'DELETE',
    });
    return;
  }
  const {error, status} = await getSupabaseClient().rpc(
    'delete_trip_settlement',
    {p_settlement: settlement},
  );
  if (error) {
    throw {...error, status};
  }
}
