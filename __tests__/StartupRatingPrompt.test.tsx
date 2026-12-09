import {beforeEach, expect, it, jest} from '@jest/globals';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import StartupRatingPrompt from '../src/trips/StartupRatingPrompt';
import {
  declineVisitRatingPrompt,
  nextVisitRatingPrompt,
  saveVisitRating,
} from '../src/trips/ratingApi';

jest.mock('../src/trips/ratingApi', () => ({
  declineVisitRatingPrompt: jest.fn(),
  nextVisitRatingPrompt: jest.fn(),
  saveVisitRating: jest.fn(),
}));

const booking = {
  bathroom_id: 'room',
  booking_date: '2026-12-08',
  slot: 32,
  bathroom_name: 'Upstairs',
  trip_name: 'Weekend trip',
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(nextVisitRatingPrompt).mockResolvedValue(booking);
});

it('declines the prompt once and keeps the later ratings option clear', async () => {
  jest.mocked(declineVisitRatingPrompt).mockResolvedValue(undefined);
  let view!: renderer.ReactTestRenderer;
  await act(async () => {
    view = renderer.create(
      <StartupRatingPrompt visible rated={undefined} onSaved={jest.fn()} />,
    );
  });
  const button = view.root
    .findAllByType('button')
    .find(item => item.children.includes('Decline'))!;
  await act(async () => button.props.onClick());
  expect(declineVisitRatingPrompt).toHaveBeenCalledWith(booking);
  expect(nextVisitRatingPrompt).toHaveBeenCalledTimes(1);
  expect(view.root.findByProps({role: 'status'}).children).toContain(
    'You can still rate this shittapointment under Ratings.',
  );
  act(() => view.unmount());
});

it('uses the existing star and comment form to rate the prompted booking', async () => {
  jest.mocked(saveVisitRating).mockResolvedValue(undefined);
  const onSaved = jest.fn();
  let view!: renderer.ReactTestRenderer;
  await act(async () => {
    view = renderer.create(
      <StartupRatingPrompt visible rated={undefined} onSaved={onSaved} />,
    );
  });
  const button = view.root
    .findAllByType('button')
    .find(item => item.children.includes('Rate shittapointment'))!;
  act(() => button.props.onClick());
  act(() => view.root.findByProps({'aria-label': '4 stars'}).props.onChange());
  act(() =>
    view.root
      .findByType('textarea')
      .props.onChange({currentTarget: {value: ' Clean '}}),
  );
  await act(async () =>
    view.root.findByType('form').props.onSubmit({preventDefault() {}}),
  );
  expect(saveVisitRating).toHaveBeenCalledWith('room', '2026-12-08', 32, {
    rating: 4,
    comment: 'Clean',
  });
  expect(onSaved).toHaveBeenCalledTimes(1);
  act(() => view.unmount());
});
