import {expect, it, jest} from '@jest/globals';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import TripTimetable from '../src/trips/TripTimetable';
import {changeSlot, listBathrooms, listSlots} from '../src/trips/tripApi';
import type {Trip} from '../src/trips/tripApi';

jest.mock('../src/trips/tripApi', () => ({
  changeSlot: jest.fn(),
  listBathrooms: jest.fn(),
  listSlots: jest.fn(),
  errorMessage: (error: Error) => error.message,
}));

it('refreshes after a booking conflict and allows the time in the other bathroom', async () => {
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const trip: Trip = {
    id: 'trip',
    host_id: 'organizer',
    name: 'Two bathrooms',
    starts_on: tomorrow,
    ends_on: tomorrow,
    time_zone: 'UTC',
  };
  jest.mocked(listBathrooms).mockResolvedValue([
    {id: 'up', name: 'Upstairs'},
    {id: 'down', name: 'Downstairs'},
  ]);
  jest
    .mocked(listSlots)
    .mockResolvedValueOnce([])
    .mockResolvedValue([
      {
        bathroom_id: 'up',
        slot: 32,
        user_id: 'organizer',
        guest: {display_name: 'Organizer'},
      },
    ]);
  jest
    .mocked(changeSlot)
    .mockRejectedValueOnce(
      new Error('Someone already booked that slot. Pick another time.'),
    )
    .mockResolvedValueOnce(undefined);

  let view!: renderer.ReactTestRenderer;
  await act(async () => {
    view = renderer.create(<TripTimetable trip={trip} userId="guest" />);
  });

  try {
    const button = (label: string) =>
      view.root
        .findAllByType('button')
        .find(
          item =>
            item.props['aria-label'] === label || item.children.includes(label),
        )!;

    await act(async () => {
      await button('Book 08:00').props.onClick();
    });
    expect(view.root.findByProps({role: 'alert'}).children).toContain(
      'Someone already booked that slot. Pick another time.',
    );
    expect(button('08:00 booked by Organizer').props.disabled).toBe(true);

    act(() => button('Downstairs').props.onClick());
    expect(button('Book 08:00').props.disabled).toBe(false);
    await act(async () => {
      await button('Book 08:00').props.onClick();
    });
    expect(changeSlot).toHaveBeenNthCalledWith(1, 'up', tomorrow, 32, false);
    expect(changeSlot).toHaveBeenNthCalledWith(2, 'down', tomorrow, 32, false);
    expect(view.root.findByProps({role: 'status'}).children).toContain(
      'Booked Downstairs at 08:00.',
    );
  } finally {
    act(() => view.unmount());
  }
});
