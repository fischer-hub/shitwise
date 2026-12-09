import {getSupabaseClient} from './components/supabaseConfig';

export type Booking = {
  dateBegin: Date;
  dateEnd: Date;
  name: string;
};

export type BookingNavigation = {
  navigate: (screen: 'ShitListEntryScreen', params: {entry: Booking}) => void;
};

type BookingRow = {
  begin: unknown;
  end: unknown;
  name: unknown;
};

const bookingColumns = 'begin,end,name';

function toBooking(row: BookingRow): Booking | undefined {
  if (
    typeof row.begin !== 'string' ||
    typeof row.end !== 'string' ||
    typeof row.name !== 'string'
  ) {
    return undefined;
  }
  const dateBegin = new Date(row.begin);
  const dateEnd = new Date(row.end);
  if (!Number.isFinite(+dateBegin) || !Number.isFinite(+dateEnd)) {
    return undefined;
  }
  return {dateBegin, dateEnd, name: row.name};
}

export async function loadBookings(signal: AbortSignal): Promise<Booking[]> {
  const {data, error} = await getSupabaseClient()
    .from('shittapointments')
    .select(bookingColumns)
    .order('begin')
    .abortSignal(signal);

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).flatMap(row => {
    const booking = toBooking(row);
    return booking ? [booking] : [];
  });
}

export async function saveBooking(booking: Booking): Promise<void> {
  const {error} = await getSupabaseClient().from('shittapointments').insert({
    begin: booking.dateBegin.toISOString(),
    end: booking.dateEnd.toISOString(),
    name: booking.name,
  });

  if (error) {
    throw new Error(error.message);
  }
}

export function nextBooking(
  bookings: Booking[],
  now = Date.now(),
): Booking | undefined {
  let next: Booking | undefined;
  for (const booking of bookings) {
    const starts = booking.dateBegin.getTime();
    if (starts >= now && (!next || starts < next.dateBegin.getTime())) {
      next = booking;
    }
  }
  return next;
}
