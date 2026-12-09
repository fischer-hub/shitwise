/* global self */

const reminderMessages = {
  booking: 'Your shittapointment starts in about 5 minutes.',
  evening: 'Book a shittapointment for tomorrow morning.',
};

self.addEventListener('push', event => {
  let reminder;
  try {
    reminder = event.data?.json();
  } catch {
    return;
  }
  if (reminder?.kind !== 'booking' && reminder?.kind !== 'evening') {
    return;
  }

  event.waitUntil(
    self.registration.showNotification('Shitwise', {
      body: reminderMessages[reminder.kind],
      icon: new URL('icon-192.png', self.registration.scope).href,
      tag: reminder.tag,
      data: {trip: reminder.trip, day: reminder.day},
    }),
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(self.registration.scope);
  const {trip, day} = event.notification.data ?? {};
  if (
    typeof trip === 'string' &&
    /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(trip)
  ) {
    url.searchParams.set('trip', trip);
    if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
      url.searchParams.set('day', day);
    }
  }
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const matching = clients.find(client => client.url === url.href);
      return matching ? matching.focus() : self.clients.openWindow(url.href);
    })(),
  );
});
