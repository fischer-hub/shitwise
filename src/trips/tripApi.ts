import {getSupabaseClient} from '../components/supabaseConfig';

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

export async function savedUser() {
  const {data, error} = await getSupabaseClient().auth.getSession();
  if (error) {
    throw error;
  }
  return data.session?.user;
}

export async function ensureGuest() {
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

export async function displayNameFor(
  trip: string,
  user: string,
  signal: AbortSignal,
) {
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
