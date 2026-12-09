import {expect, it} from '@jest/globals';
import {summarizeBookings} from '../src/trips/TripRecap';
import type {TripBooking} from '../src/trips/tripApi';

function booking(
  name: string,
  room: string,
  date: string,
  slot: number,
): TripBooking {
  return {
    booking_date: date,
    bathroom_id: room,
    slot,
    user_id: name,
    guest: {display_name: name},
  };
}

it('keeps ties and groups only consecutive bookings by the same guest and bathroom', () => {
  const firstDay = '2026-12-01';
  const secondDay = '2026-12-02';
  const result = summarizeBookings([
    booking('Maya', 'upstairs', secondDay, 0),
    booking('Maya', 'upstairs', firstDay, 95),
    booking('Maya', 'downstairs', secondDay, 1),
    booking('Alex', 'upstairs', firstDay, 0),
    booking('Alex', 'upstairs', firstDay, 1),
    booking('Alex', 'downstairs', firstDay, 2),
  ]);

  expect(result).toEqual({
    most: 3,
    mostNames: ['Alex', 'Maya'],
    longest: 2,
    longestNames: ['Alex', 'Maya'],
    earliestSlot: 0,
    earliestNames: ['Alex', 'Maya'],
    busiest: [
      {hour: 0, count: 5},
      {hour: 23, count: 1},
    ],
  });
});
