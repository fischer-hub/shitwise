import {shiftDay, skippedSlots, tripClock} from '../src/trips/tripTime.ts';

export {shiftDay, skippedSlots, tripClock};

const slotMs = 15 * 60 * 1000;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    dayPattern.test(value) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
  );
}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 64) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-GB', {timeZone: value});
    return true;
  } catch {
    return false;
  }
}

/** Compares a local (day, slot) with "now" in the trip's time zone. */
export function slotStarted(
  day: string,
  slot: number,
  timeZone: string,
  now = new Date(),
) {
  const clock = tripClock(timeZone, now);
  return day < clock.day || (day === clock.day && slot <= clock.slot);
}

/** True once the 15-minute slot has fully ended in the trip's time zone. */
export function slotEnded(
  day: string,
  slot: number,
  timeZone: string,
  now = new Date(),
) {
  const clock = tripClock(timeZone, now);
  return day < clock.day || (day === clock.day && slot + 1 <= clock.slot);
}

/** UTC instant (ms) at which a local wall-clock slot starts. */
export function slotInstant(day: string, slot: number, timeZone: string) {
  const wall = Date.parse(`${day}T00:00:00Z`) + slot * slotMs;
  let guess = wall;
  for (let i = 0; i < 3; i++) {
    const clock = tripClock(timeZone, new Date(guess));
    const seen = Date.parse(`${clock.day}T00:00:00Z`) + clock.slot * slotMs;
    // tripClock rounds to slots; add the minutes of the guess within the slot.
    const offset = seen + (guess % slotMs) - guess;
    guess = wall - offset;
  }
  return guess;
}

/** Local wall-clock minutes since midnight in the trip's time zone. */
export function localMinutes(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const value = (type: string) =>
    Number(parts.find(part => part.type === type)?.value);
  return value('hour') * 60 + value('minute');
}
