import {backendKind} from '../backendConfig';
import {getSupabaseClient} from '../components/supabaseConfig';
import * as server from './serverApi';

const usingServer = () => backendKind() === 'sqlite';

export type Rating = {rating: number; comment: string | null};

export type VisitRating = Rating & {slot: number};

export type BathroomRating = Rating & {
  user_id: string;
  guest: {display_name: string};
};

export type VisitRatingBooking = {
  bathroom_id: string;
  booking_date: string;
  slot: number;
};

export type VisitRatingPrompt = VisitRatingBooking & {
  bathroom_name: string;
  trip_name: string;
};

export async function nextVisitRatingPrompt(signal: AbortSignal) {
  if (usingServer()) {
    const {prompt} = await server.api<{prompt: VisitRatingPrompt | null}>(
      '/rating-prompt',
      {signal},
    );
    return prompt;
  }
  const {data, error, status} = await getSupabaseClient()
    .rpc('next_visit_rating_prompt', {}, {get: true})
    .abortSignal(signal)
    .maybeSingle<VisitRatingPrompt>();
  if (error) {
    throw {...error, status};
  }
  return data;
}

export async function declineVisitRatingPrompt(booking: VisitRatingBooking) {
  if (usingServer()) {
    await server.api('/rating-prompt/decline', {
      method: 'POST',
      body: {
        bathroom: booking.bathroom_id,
        day: booking.booking_date,
        slot: booking.slot,
      },
    });
    return;
  }
  const {error, status} = await getSupabaseClient().rpc(
    'decline_visit_rating_prompt',
    {
      p_bathroom: booking.bathroom_id,
      p_date: booking.booking_date,
      p_slot: booking.slot,
    },
  );
  if (error) {
    throw {...error, status};
  }
}

export async function listVisitRatings(
  bathroom: string,
  day: string,
  signal: AbortSignal,
) {
  if (usingServer()) {
    return server.api<VisitRating[]>(
      `/bathrooms/${bathroom}/visit-ratings${server.query({day})}`,
      {signal},
    );
  }
  const {data, error, status} = await getSupabaseClient()
    .from('visit_ratings')
    .select('slot,rating,comment')
    .eq('bathroom_id', bathroom)
    .eq('booking_date', day)
    .abortSignal(signal)
    .returns<VisitRating[]>();
  if (error) {
    throw {...error, status};
  }
  return data;
}

export async function listBathroomRatings(
  bathroom: string,
  signal: AbortSignal,
) {
  if (usingServer()) {
    return server.api<BathroomRating[]>(`/bathrooms/${bathroom}/ratings`, {
      signal,
    });
  }
  const {data, error, status} = await getSupabaseClient()
    .from('bathroom_ratings')
    .select('user_id,rating,comment,guest:trip_members!inner(display_name)')
    .eq('bathroom_id', bathroom)
    .abortSignal(signal)
    .returns<BathroomRating[]>();
  if (error) {
    throw {...error, status};
  }
  return data;
}

export async function saveVisitRating(
  bathroom: string,
  day: string,
  slot: number,
  entry: Rating,
) {
  if (usingServer()) {
    await server.api('/visit-ratings', {
      method: 'POST',
      body: {bathroom, day, slot, ...entry},
    });
    return;
  }
  const {error, status} = await getSupabaseClient().rpc('save_visit_rating', {
    p_bathroom: bathroom,
    p_date: day,
    p_slot: slot,
    p_rating: entry.rating,
    p_comment: entry.comment,
  });
  if (error) {
    throw {...error, status};
  }
}

export async function saveBathroomRating(bathroom: string, entry: Rating) {
  if (usingServer()) {
    await server.api('/bathroom-ratings', {
      method: 'POST',
      body: {bathroom, ...entry},
    });
    return;
  }
  const {error, status} = await getSupabaseClient().rpc(
    'save_bathroom_rating',
    {
      p_bathroom: bathroom,
      p_rating: entry.rating,
      p_comment: entry.comment,
    },
  );
  if (error) {
    throw {...error, status};
  }
}
