import {beforeEach, expect, it, jest} from '@jest/globals';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import TripTimetable from '../src/trips/TripTimetable';
import {
  changeSlot,
  listBathrooms,
  listSlots,
  listTripBookings,
  nextShittapointment,
} from '../src/trips/tripApi';
import type {Trip} from '../src/trips/tripApi';
import {skippedSlots} from '../src/trips/tripTime';
import {
  listBathroomRatings,
  listVisitRatings,
  saveBathroomRating,
  saveVisitRating,
} from '../src/trips/ratingApi';

jest.mock('../src/trips/ratingApi', () => ({
  listBathroomRatings: jest.fn(),
  listVisitRatings: jest.fn(),
  saveBathroomRating: jest.fn(),
  saveVisitRating: jest.fn(),
}));

jest.mock('../src/trips/tripApi', () => ({
  changeSlot: jest.fn(),
  listBathrooms: jest.fn(),
  listSlots: jest.fn(),
  listTripBookings: jest.fn(),
  nextShittapointment: jest.fn(),
  errorMessage: (error: Error) => error.message,
}));

beforeEach(() => {
  jest.mocked(nextShittapointment).mockResolvedValue(null);
  jest.mocked(listTripBookings).mockResolvedValue([]);
});

it('shows the next personal booking across bathrooms and opens its day and slot', async () => {
  jest.useFakeTimers({now: new Date('2026-12-09T08:18:00Z')});
  const trip: Trip = {
    id: 'trip',
    host_id: 'organizer',
    name: 'Two bathrooms',
    starts_on: '2026-12-09',
    ends_on: '2026-12-10',
    time_zone: 'UTC',
  };
  jest.mocked(listBathrooms).mockResolvedValue([
    {id: 'up', name: 'Upstairs'},
    {id: 'down', name: 'Downstairs'},
  ]);
  jest.mocked(nextShittapointment).mockResolvedValue({
    booking_date: '2026-12-10',
    bathroom_id: 'down',
    slot: 32,
  });
  jest.mocked(listSlots).mockImplementation(async (_trip, date) =>
    date === '2026-12-10'
      ? [
          {
            bathroom_id: 'down',
            slot: 32,
            user_id: 'guest',
            guest: {display_name: 'Guest'},
          },
        ]
      : [],
  );
  let view: renderer.ReactTestRenderer | undefined;
  try {
    await act(async () => {
      view = renderer.create(<TripTimetable trip={trip} userId="guest" />);
    });
    const card = view!.root.findByProps({className: 'trip-next-own'});
    const time = card.findByType('time');
    expect(time.children).toContain('08:00');
    expect(time.props.dateTime).toBe('2026-12-10T08:00');
    expect(card.findByProps({role: 'status'}).children).toContain(
      ' · Downstairs',
    );
    await act(async () => card.findByType('button').props.onClick());
    expect(listSlots).toHaveBeenLastCalledWith(
      'trip',
      '2026-12-10',
      expect.anything(),
    );
    expect(
      view!.root.findByProps({'aria-label': 'Your shittapointment'}),
    ).toBeDefined();
  } finally {
    if (view) {
      act(() => view!.unmount());
    }
    jest.useRealTimers();
  }
});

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
            item.props['aria-label'] === label ||
            item.children.includes(label) ||
            item
              .findAllByType('span')
              .some(child => child.children.includes(label)),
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
    expect(
      view.root.findAllByProps({role: 'status'}).flatMap(node => node.children),
    ).not.toContain('Booked Downstairs at 08:00.');
  } finally {
    act(() => view.unmount());
  }
});

it('rates a completed visit and saves a separate overall bathroom rating after the trip', async () => {
  const yesterday = new Date(Date.now() - 86_400_000)
    .toISOString()
    .slice(0, 10);
  const trip: Trip = {
    id: 'finished',
    host_id: 'organizer',
    name: 'Finished trip',
    starts_on: yesterday,
    ends_on: yesterday,
    time_zone: 'UTC',
  };
  jest.mocked(listBathrooms).mockResolvedValue([{id: 'up', name: 'Upstairs'}]);
  jest.mocked(listSlots).mockResolvedValue([
    {
      bathroom_id: 'up',
      slot: 32,
      user_id: 'guest',
      guest: {display_name: 'Guest'},
    },
    {
      bathroom_id: 'up',
      slot: 33,
      user_id: 'organizer',
      guest: {display_name: 'Host'},
    },
  ]);
  jest.mocked(listVisitRatings).mockResolvedValue([]);
  jest.mocked(listBathroomRatings).mockResolvedValue([]);
  jest
    .mocked(saveVisitRating)
    .mockRejectedValueOnce(new Error('Please try again.'))
    .mockResolvedValueOnce(undefined);
  jest.mocked(saveBathroomRating).mockResolvedValue(undefined);

  let view!: renderer.ReactTestRenderer;
  await act(async () => {
    view = renderer.create(<TripTimetable trip={trip} userId="guest" />);
  });

  try {
    const sections = view.root.findAllByType('section');
    const archived = view.root.findByProps({className: 'trip-past-timetable'});
    expect(archived.props.open).toBeUndefined();
    expect(
      view.root.findAllByProps({className: 'trip-next-guest'}),
    ).toHaveLength(0);
    expect(archived.findByType('summary').children).toContain('View timetable');
    expect(
      sections.find(
        section => section.props['aria-label'] === 'Overall bathroom ratings',
      ),
    ).toBeDefined();
    const pageNodes = view.root.findAll(node => typeof node.type === 'string');
    expect(pageNodes.indexOf(archived)).toBeGreaterThan(
      pageNodes.indexOf(
        view.root.findByProps({'aria-label': 'Overall bathroom ratings'}),
      ),
    );
    expect(
      view.root.findAllByProps({
        'aria-label': 'Rate your 08:15 shittapointment',
      }),
    ).toHaveLength(0);
    act(() =>
      view.root
        .findByProps({'aria-label': 'Rate your 08:00 shittapointment'})
        .props.onClick(),
    );
    const submit = () =>
      view.root.findByType('form').props.onSubmit({preventDefault() {}});
    expect(
      view.root.findByProps({className: 'trip-primary'}).props.disabled,
    ).toBe(true);
    act(() =>
      view.root.findByProps({'aria-label': '5 stars'}).props.onChange(),
    );
    act(() =>
      view.root
        .findByType('textarea')
        .props.onChange({currentTarget: {value: '  Clean  '}}),
    );
    await act(async () => {
      await submit();
    });
    expect(view.root.findByProps({role: 'alert'}).children).toContain(
      'Please try again.',
    );
    expect(view.root.findByType('textarea').props.value).toBe('  Clean  ');
    await act(async () => {
      await submit();
    });
    expect(saveVisitRating).toHaveBeenLastCalledWith('up', yesterday, 32, {
      rating: 5,
      comment: 'Clean',
    });
    expect(
      view.root.findByProps({'aria-label': 'Edit your 08:00 shittapointment'}),
    ).toBeDefined();

    const bathroomButton = view.root
      .findAllByType('button')
      .find(button => button.children.includes('Rate bathroom'))!;
    act(() => bathroomButton.props.onClick());
    act(() =>
      view.root.findByProps({'aria-label': '4 stars'}).props.onChange(),
    );
    await act(async () => {
      await submit();
    });
    expect(saveBathroomRating).toHaveBeenCalledWith('up', {
      rating: 4,
      comment: null,
    });
  } finally {
    act(() => view.unmount());
  }
});

it('hides rating actions for a future booking and a trip in progress', async () => {
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const trip: Trip = {
    id: 'active',
    host_id: 'organizer',
    name: 'Active trip',
    starts_on: tomorrow,
    ends_on: tomorrow,
    time_zone: 'UTC',
  };
  jest.mocked(listBathrooms).mockResolvedValue([{id: 'up', name: 'Upstairs'}]);
  jest.mocked(listSlots).mockResolvedValue([
    {
      bathroom_id: 'up',
      slot: 32,
      user_id: 'guest',
      guest: {display_name: 'Guest'},
    },
  ]);
  let view!: renderer.ReactTestRenderer;
  await act(async () => {
    view = renderer.create(<TripTimetable trip={trip} userId="guest" />);
  });

  try {
    expect(
      view.root.findAllByProps({'aria-label': 'Shittapointment ratings'}),
    ).toHaveLength(0);
    expect(
      view.root.findAllByProps({'aria-label': 'Overall bathroom ratings'}),
    ).toHaveLength(0);
  } finally {
    act(() => view.unmount());
  }
});

it('starts at the current hour, shows each bathroom’s next free slot, and keeps cancellation separate', async () => {
  jest.useFakeTimers({now: new Date('2026-12-09T08:18:00Z')});
  jest.mocked(listBathrooms).mockResolvedValue([
    {id: 'up', name: 'Upstairs'},
    {id: 'down', name: 'Downstairs'},
  ]);
  jest.mocked(listSlots).mockResolvedValue([
    {
      bathroom_id: 'up',
      slot: 34,
      user_id: 'guest',
      guest: {display_name: 'Guest'},
    },
    {
      bathroom_id: 'up',
      slot: 35,
      user_id: 'guest',
      guest: {display_name: 'Guest'},
    },
    {
      bathroom_id: 'up',
      slot: 32,
      user_id: 'guest',
      guest: {display_name: 'Guest'},
    },
  ]);
  jest.mocked(listVisitRatings).mockResolvedValue([]);
  jest.mocked(changeSlot).mockClear().mockResolvedValue(undefined);
  const trip: Trip = {
    id: 'today',
    host_id: 'organizer',
    name: 'Two bathrooms today',
    starts_on: '2026-12-09',
    ends_on: '2026-12-09',
    time_zone: 'UTC',
  };
  let view!: renderer.ReactTestRenderer;
  try {
    await act(async () => {
      view = renderer.create(<TripTimetable trip={trip} userId="guest" />);
    });
    const textButton = (text: string) =>
      view.root
        .findAllByType('button')
        .find(button => button.children.includes(text))!;
    const slots = () => view.root.findAllByType('time');
    const nextFree = view.root
      .findByProps({'aria-label': 'Bathrooms'})
      .findAllByType('small');
    expect(nextFree.map(node => node.children[0])).toEqual([
      'Next free 09:00',
      'Next free 08:30',
    ]);
    const upNext = view.root.findByProps({className: 'trip-next-guest'});
    expect(upNext.findByType('p').children).toContain('You · 08:30');
    expect(slots()[0].props.dateTime).toBe('08:30');
    const dayToggle = upNext.findByType('button');
    expect(dayToggle.children).toContain('Show full day');
    act(() => dayToggle.props.onClick());
    expect(slots()[0].props.dateTime).toBe('00:00');
    act(() => textButton('Show from now').props.onClick());
    expect(slots()[0].props.dateTime).toBe('08:30');
    const nodes = view.root.findAll(node => typeof node.type === 'string');
    expect(
      nodes.indexOf(
        view.root.findByProps({'aria-label': 'Shittapointment ratings'}),
      ),
    ).toBeGreaterThan(
      nodes.indexOf(
        view.root.findByProps({'aria-label': 'Time slots for Upstairs'}),
      ),
    );

    act(() =>
      view.root
        .findByProps({'aria-label': 'View your 08:45 shittapointment'})
        .props.onClick(),
    );
    expect(changeSlot).not.toHaveBeenCalled();
    const detail = view.root.findByProps({
      'aria-label': 'Your shittapointment',
    });
    expect(
      detail.findAllByType('div').some(node => node.children.includes('08:45')),
    ).toBe(true);
    await act(async () => {
      await textButton('Cancel shittapointment').props.onClick();
    });
    expect(changeSlot).toHaveBeenCalledWith('up', '2026-12-09', 35, true);
  } finally {
    if (view) {
      act(() => view.unmount());
    }
    jest.useRealTimers();
  }
});

it('excludes the skipped hour when local clocks spring forward', () => {
  expect([...skippedSlots('2027-03-28', 'Europe/Berlin')]).toEqual([
    8, 9, 10, 11,
  ]);
  expect(skippedSlots('2027-03-29', 'Europe/Berlin').size).toBe(0);
  expect(skippedSlots('2027-10-31', 'Europe/Berlin').size).toBe(0);
});
