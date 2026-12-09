const slotMs = 15 * 60 * 1000;

function tripFormatter(timeZone: string) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

function readClock(formatter: Intl.DateTimeFormat, now: Date) {
  const parts = formatter.formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return {
    day: `${values.year}-${values.month}-${values.day}`,
    slot: Math.floor((Number(values.hour) * 60 + Number(values.minute)) / 15),
  };
}

export function tripClock(timeZone: string, now = new Date()) {
  return readClock(tripFormatter(timeZone), now);
}

export function skippedSlots(day: string, timeZone: string) {
  const midnight = Date.parse(`${day}T00:00:00Z`);
  const formatter = tripFormatter(timeZone);
  function wallTime(utc: number) {
    const clock = readClock(formatter, new Date(utc));
    return Date.parse(`${clock.day}T00:00:00Z`) + clock.slot * slotMs;
  }

  // This UTC window covers the whole local day, including the extreme time zones.
  const before = midnight - 60 * slotMs;
  const after = midnight + 156 * slotMs;
  const beforeOffset = wallTime(before) - before;
  const afterOffset = wallTime(after) - after;
  const skipped = new Set<number>();
  if (beforeOffset !== afterOffset) {
    for (let slot = 0; slot < 96; slot++) {
      const wall = midnight + slot * slotMs;
      if (
        wallTime(wall - beforeOffset) !== wall &&
        wallTime(wall - afterOffset) !== wall
      ) {
        skipped.add(slot);
      }
    }
  }
  return skipped;
}

export function slotTime(slot: number) {
  const hour = String(Math.floor(slot / 4)).padStart(2, '0');
  const minute = String((slot % 4) * 15).padStart(2, '0');
  return `${hour}:${minute}`;
}

export function shiftDay(day: string, offset: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
