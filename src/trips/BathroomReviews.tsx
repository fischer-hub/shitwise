import React, {FormEvent, useEffect, useState} from 'react';
import {
  BathroomRating,
  listBathroomRatings,
  listVisitRatings,
  Rating,
  saveBathroomRating,
  saveVisitRating,
  VisitRating,
  VisitRatingBooking,
} from './ratingApi';
import {Bathroom, SlotBooking} from './tripApi';
import {errorMessage} from './serviceError';
import {slotTime} from './tripTime';

type RatingTarget = {kind: 'visit'; slot: number} | {kind: 'bathroom'};
const stars = [1, 2, 3, 4, 5];

export function RatingForm({
  label,
  value,
  onSave,
  onCancel,
}: {
  label: string;
  value?: Rating;
  onSave: (value: Rating) => Promise<void>;
  onCancel: () => void;
}) {
  const [rating, setRating] = useState(value?.rating ?? 0);
  const [comment, setComment] = useState(value?.comment ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rating || saving) {
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({rating, comment: comment.trim() || null});
    } catch (failure) {
      setError(errorMessage(failure));
      setSaving(false);
    }
  }

  return (
    <form
      className="trip-form review-form"
      aria-label={label}
      onSubmit={submit}>
      <fieldset disabled={saving}>
        <legend>{label}</legend>
        <div className="review-stars">
          {stars.map(star => (
            <label
              key={star}
              className={star <= rating ? 'review-star-filled' : undefined}>
              <input
                type="radio"
                name="rating"
                aria-label={star === 1 ? '1 star' : `${star} stars`}
                required
                checked={rating === star}
                onChange={() => setRating(star)}
              />
              <span aria-hidden="true">★</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        Comment (optional)
        <textarea
          rows={2}
          maxLength={500}
          value={comment}
          disabled={saving}
          onChange={event => setComment(event.currentTarget.value)}
        />
      </label>
      {error ? (
        <p role="alert" className="trip-error">
          {error}
        </p>
      ) : null}
      <div className="trip-actions">
        <button className="trip-primary" disabled={saving || !rating}>
          {saving ? 'Saving…' : 'Save rating'}
        </button>
        <button type="button" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function RatingText({entry}: {entry: Rating}) {
  return (
    <span>
      <span className="review-star-filled" aria-hidden="true">
        {'★'.repeat(entry.rating)}
      </span>
      <span className="review-sr-only">{entry.rating} out of 5 stars</span>
      {entry.comment ? (
        <span className="review-comment">{entry.comment}</span>
      ) : null}
    </span>
  );
}

export default function BathroomReviews({
  bathroom,
  day,
  userId,
  visits,
  tripEnded,
  onVisitRated,
}: {
  bathroom: Bathroom;
  day: string;
  userId: string;
  visits: SlotBooking[];
  tripEnded: boolean;
  onVisitRated?: (booking: VisitRatingBooking) => void;
}) {
  const [visitRatings, setVisitRatings] = useState<VisitRating[]>([]);
  const [bathroomRatings, setBathroomRatings] = useState<BathroomRating[]>([]);
  const [target, setTarget] = useState<RatingTarget>();
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState('');
  const [notice, setNotice] = useState('');
  const hasVisits = visits.length > 0;
  const bathroomId = bathroom.id;

  useEffect(() => {
    const request = new AbortController();
    async function load() {
      setLoading(true);
      setReadError('');
      try {
        const [visitEntries, bathroomEntries] = await Promise.all([
          hasVisits ? listVisitRatings(bathroomId, day, request.signal) : [],
          tripEnded ? listBathroomRatings(bathroomId, request.signal) : [],
        ]);
        if (!request.signal.aborted) {
          setVisitRatings(visitEntries);
          setBathroomRatings(bathroomEntries);
        }
      } catch (error) {
        if (!request.signal.aborted) {
          setReadError(errorMessage(error));
        }
      } finally {
        if (!request.signal.aborted) {
          setLoading(false);
        }
      }
    }
    load();
    return () => request.abort();
  }, [bathroomId, day, hasVisits, tripEnded]);

  const selectedVisit = target?.kind === 'visit' ? target.slot : undefined;
  const ownBathroomRating = bathroomRatings.find(
    rating => rating.user_id === userId,
  );
  const visitBySlot = new Map(
    visitRatings.map(rating => [rating.slot, rating]),
  );

  async function submit(targetRating: RatingTarget, rating: Rating) {
    if (targetRating.kind === 'visit') {
      await saveVisitRating(bathroomId, day, targetRating.slot, rating);
      setVisitRatings(current => [
        ...current.filter(entry => entry.slot !== targetRating.slot),
        {...rating, slot: targetRating.slot},
      ]);
      onVisitRated?.({
        bathroom_id: bathroomId,
        booking_date: day,
        slot: targetRating.slot,
      });
    } else {
      await saveBathroomRating(bathroomId, rating);
      setBathroomRatings(current => [
        ...current.filter(entry => entry.user_id !== userId),
        {...rating, user_id: userId, guest: {display_name: 'You'}},
      ]);
    }
    setTarget(undefined);
    setNotice('Rating saved.');
  }

  function edit(next: RatingTarget) {
    setNotice('');
    setTarget(next);
  }

  if (loading) {
    return <p role="status">Loading ratings…</p>;
  }
  if (readError) {
    return (
      <p role="alert" className="trip-error">
        Could not load ratings. {readError}
      </p>
    );
  }

  const visibleVisits = visits
    .filter(visit => visit.user_id === userId || visitBySlot.has(visit.slot))
    .sort((a, b) => a.slot - b.slot);

  return (
    <>
      {tripEnded ? (
        <section className="trip-reviews" aria-label="Overall bathroom ratings">
          <h3>{bathroom.name} ratings</h3>
          {bathroomRatings.length ? (
            <ul>
              {bathroomRatings.map(entry => (
                <li key={entry.user_id}>
                  <strong>
                    {entry.user_id === userId
                      ? 'You'
                      : entry.guest.display_name}
                  </strong>{' '}
                  <RatingText entry={entry} />
                </li>
              ))}
            </ul>
          ) : null}
          {target?.kind === 'bathroom' ? (
            <RatingForm
              label={`Rate ${bathroom.name} overall`}
              value={ownBathroomRating}
              onSave={value => submit({kind: 'bathroom'}, value)}
              onCancel={() => setTarget(undefined)}
            />
          ) : (
            <button
              type="button"
              disabled={Boolean(target)}
              onClick={() => edit({kind: 'bathroom'})}>
              {ownBathroomRating ? 'Edit bathroom rating' : 'Rate bathroom'}
            </button>
          )}
        </section>
      ) : null}
      {visibleVisits.length ? (
        <section className="trip-reviews" aria-label="Shittapointment ratings">
          <h3>Shittapointment ratings</h3>
          <ul>
            {visibleVisits.map(visit => {
              const rating = visitBySlot.get(visit.slot);
              const mine = visit.user_id === userId;
              const time = slotTime(visit.slot);
              return (
                <li key={visit.slot}>
                  <strong>
                    {time} · {mine ? 'You' : visit.guest.display_name}
                  </strong>{' '}
                  {rating ? <RatingText entry={rating} /> : null}
                  {mine && selectedVisit === visit.slot ? (
                    <RatingForm
                      label={`Rate your ${time} shittapointment`}
                      value={rating}
                      onSave={value =>
                        submit({kind: 'visit', slot: visit.slot}, value)
                      }
                      onCancel={() => setTarget(undefined)}
                    />
                  ) : null}
                  {mine && selectedVisit !== visit.slot ? (
                    <button
                      type="button"
                      aria-label={`${
                        rating ? 'Edit' : 'Rate'
                      } your ${time} shittapointment`}
                      disabled={Boolean(target)}
                      onClick={() => edit({kind: 'visit', slot: visit.slot})}>
                      {rating ? 'Edit rating' : 'Rate shittapointment'}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
    </>
  );
}
