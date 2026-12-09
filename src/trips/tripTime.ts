export function tripClock(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return {
    day: `${values.year}-${values.month}-${values.day}`,
    slot: Math.floor((Number(values.hour) * 60 + Number(values.minute)) / 15),
  };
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
