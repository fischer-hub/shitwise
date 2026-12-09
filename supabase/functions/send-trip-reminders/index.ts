import {timingSafeEqual} from 'node:crypto';
import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import webPush from 'npm:web-push@3.6.7';

type Reminder = {
  endpoint: string;
  p256dh: string;
  auth_key: string;
  event_key: string;
  kind: 'booking' | 'evening';
  trip_id: string;
  day: string;
};

const encoder = new TextEncoder();
const secret = encoder.encode(Deno.env.get('PUSH_CRON_SECRET') ?? '');
const pushHost =
  /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;

Deno.serve(async request => {
  const credential = encoder.encode(
    request.headers.get('x-push-cron-secret') ?? '',
  );
  if (
    secret.length < 32 ||
    credential.length !== secret.length ||
    !timingSafeEqual(credential, secret)
  ) {
    return new Response(null, {status: 401});
  }
  if (request.method !== 'POST') {
    return new Response(null, {status: 405});
  }

  const client = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    {auth: {autoRefreshToken: false, persistSession: false}},
  );
  const vapidDetails = {
    subject: Deno.env.get('WEB_PUSH_CONTACT')!,
    publicKey: Deno.env.get('WEB_PUSH_PUBLIC_KEY')!,
    privateKey: Deno.env.get('WEB_PUSH_PRIVATE_KEY')!,
  };
  webPush.setVapidDetails(
    vapidDetails.subject,
    vapidDetails.publicKey,
    vapidDetails.privateKey,
  );

  const {data, error} = await client.rpc('claim_trip_reminders');
  if (error) {
    console.error('Could not claim reminders.', error.code);
    return new Response(null, {status: 503});
  }

  async function deliver(reminder: Reminder) {
    const {endpoint, event_key, p256dh, auth_key, kind, trip_id, day} =
      reminder;
    const url = new URL(endpoint);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !pushHost.test(url.hostname)
    ) {
      throw new Error('Invalid push provider');
    }
    try {
      await webPush.sendNotification(
        {endpoint, keys: {p256dh, auth: auth_key}},
        JSON.stringify({kind, trip: trip_id, day, tag: event_key}),
        {
          TTL: kind === 'booking' ? 60 : 900,
          urgency: kind === 'booking' ? 'high' : 'normal',
          timeout: 5000,
        },
      );
    } catch (failure) {
      const status = (failure as {statusCode?: number}).statusCode;
      if (status === 404 || status === 410) {
        const {error: removeError} = await client.rpc(
          'remove_expired_push_subscription',
          {p_endpoint: endpoint},
        );
        if (!removeError) {
          return 'expired';
        }
      }
      console.error('Push delivery failed.', status ?? 'network error');
      return 'failed';
    }

    const {error: finishError} = await client.rpc('finish_trip_reminder', {
      p_endpoint: endpoint,
      p_event_key: event_key,
    });
    if (finishError) {
      console.error('Could not finish reminder.', finishError.code);
      return 'failed';
    }
    return 'sent';
  }

  const reminders = data as Reminder[];
  const totals = {sent: 0, expired: 0, failed: 0};
  for (let offset = 0; offset < reminders.length; offset += 20) {
    const results = await Promise.allSettled(
      reminders.slice(offset, offset + 20).map(deliver),
    );
    for (const result of results) {
      totals[result.status === 'fulfilled' ? result.value : 'failed']++;
    }
  }
  return Response.json(totals);
});
