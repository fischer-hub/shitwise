import React, {useEffect, useState} from 'react';
import {RatingForm} from './BathroomReviews';
import {
  declineVisitRatingPrompt,
  nextVisitRatingPrompt,
  saveVisitRating,
  VisitRatingBooking,
  VisitRatingPrompt,
} from './ratingApi';
import {errorMessage} from './serviceError';
import {slotTime} from './tripTime';

const dateLabel = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

export default function StartupRatingPrompt({
  visible,
  rated,
  onSaved,
}: {
  visible: boolean;
  rated: VisitRatingBooking | undefined;
  onSaved: () => void;
}) {
  const [prompt, setPrompt] = useState<VisitRatingPrompt | null>();
  const [editing, setEditing] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const request = new AbortController();
    nextVisitRatingPrompt(request.signal)
      .then(booking => {
        if (!request.signal.aborted) {
          setPrompt(booking);
        }
      })
      .catch(() => {
        // An unavailable prompt never blocks the timetable or trip setup.
      });
    return () => request.abort();
  }, []);

  if (!visible) {
    return null;
  }

  if (
    !prompt ||
    (rated?.bathroom_id === prompt.bathroom_id &&
      rated.booking_date === prompt.booking_date &&
      rated.slot === prompt.slot)
  ) {
    return notice ? <p role="status">{notice}</p> : null;
  }

  const booking = prompt;
  async function decline() {
    setError('');
    setDeclining(true);
    try {
      await declineVisitRatingPrompt(booking);
      setPrompt(null);
      setNotice('You can still rate this shittapointment under Ratings.');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setDeclining(false);
    }
  }

  return (
    <section
      className="trip-startup-rating"
      aria-labelledby="startup-rating-title">
      <h2 id="startup-rating-title">Rate your shittapointment</h2>
      <p>
        {booking.trip_name} · {booking.bathroom_name} ·{' '}
        {dateLabel.format(new Date(`${booking.booking_date}T00:00:00Z`))} at{' '}
        {slotTime(booking.slot)}
      </p>
      {editing ? (
        <RatingForm
          label="Your rating"
          onCancel={() => setEditing(false)}
          onSave={async entry => {
            await saveVisitRating(
              booking.bathroom_id,
              booking.booking_date,
              booking.slot,
              entry,
            );
            setPrompt(null);
            setNotice('Rating saved.');
            onSaved();
          }}
        />
      ) : (
        <>
          <div className="trip-startup-rating-actions">
            <button
              type="button"
              className="trip-primary"
              disabled={declining}
              onClick={() => setEditing(true)}>
              Rate shittapointment
            </button>
            <button type="button" disabled={declining} onClick={decline}>
              {declining ? 'Saving…' : 'Decline'}
            </button>
          </div>
          {error ? (
            <p role="alert" className="trip-error">
              {error}
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
