import {storage} from './storage';

export type Booking = {
  dateBegin: Date;
  dateEnd: Date;
  name: string;
};

export type BookingNavigation = {
  navigate(screen: 'ShitListEntryScreen', params: {entry: Booking}): void;
  navigate(
    screen: 'BillsScreen',
    params: {myName: string; knownNames?: string[]},
  ): void;
};

/** Loads bookings from the configured storage backend (see src/storage/config.ts). */
export function loadBookings(signal: AbortSignal): Promise<Booking[]> {
  return storage.getShittapointments(signal);
}

export function saveBooking(booking: Booking): Promise<void> {
  return storage.addShittapointment(booking);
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
