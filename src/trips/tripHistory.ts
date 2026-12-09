import type {Trip} from './tripApi';
import {tripClock} from './tripTime';

function localDay(timeZone: string, now: Date) {
  try {
    return tripClock(timeZone, now).day;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export type TripHistory = {
  userId: string | null;
  displayName: string;
  selectedId: string | null;
  trips: Trip[];
};

const historyKey = 'shitwise.tripHistory.v1';

const emptyHistory: TripHistory = {
  userId: null,
  displayName: '',
  selectedId: null,
  trips: [],
};

export function readTripHistory(): TripHistory {
  try {
    const saved = JSON.parse(window.localStorage.getItem(historyKey) ?? 'null');
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.trips)) {
      return emptyHistory;
    }
    return {
      userId: typeof saved.userId === 'string' ? saved.userId : null,
      displayName:
        typeof saved.displayName === 'string' ? saved.displayName : '',
      selectedId:
        typeof saved.selectedId === 'string' ? saved.selectedId : null,
      trips: saved.trips.filter(
        (trip: Trip | null) =>
          trip &&
          typeof trip.id === 'string' &&
          typeof trip.name === 'string' &&
          typeof trip.starts_on === 'string' &&
          typeof trip.ends_on === 'string' &&
          typeof trip.time_zone === 'string',
      ),
    };
  } catch {
    return emptyHistory;
  }
}

export function storeTripHistory(history: TripHistory) {
  try {
    window.localStorage.setItem(historyKey, JSON.stringify(history));
  } catch {
    // The app can still use the current session when storage is unavailable.
  }
}

export function groupTrips(trips: Trip[]) {
  const upcoming: Trip[] = [];
  const past: Trip[] = [];
  const now = new Date();
  for (const trip of trips) {
    const day = localDay(trip.time_zone, now);
    (day > trip.ends_on ? past : upcoming).push(trip);
  }
  return {upcoming, past};
}
