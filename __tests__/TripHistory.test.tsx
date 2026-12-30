import {expect, it, jest} from '@jest/globals';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import TripApp from '../src/trips/TripApp';
import {displayNameFor, listTrips, savedUser} from '../src/trips/tripApi';
import type {Trip} from '../src/trips/tripApi';
import {readTripHistory} from '../src/trips/tripHistory';
import {errorMessage, unavailable} from '../src/trips/serviceError';

jest.mock('../src/trips/trips.css', () => ({}));
jest.mock('../src/trips/TripBills', () => () => null);
jest.mock('../src/trips/TripTimetable', () => {
  const {createElement} = jest.requireActual<typeof React>('react');
  return {
    __esModule: true,
    default: ({trip}: {trip: Trip}) => createElement('TripTimetable', {trip}),
  };
});
jest.mock('../src/trips/tripApi', () => ({
  listTrips: jest.fn(),
  savedUser: jest.fn(),
  displayNameFor: jest.fn(),
}));

const dayAt = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const current: Trip = {
  id: 'current',
  host_id: 'user',
  name: 'Spring weekend',
  starts_on: dayAt(-2),
  ends_on: dayAt(0),
  time_zone: 'UTC',
};
const past: Trip = {
  id: 'past',
  host_id: 'user',
  name: 'Lisbon trip',
  starts_on: dayAt(-10),
  ends_on: dayAt(-6),
  time_zone: 'UTC',
};

function setupBrowser() {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const storage = new Map<string, string>();
  let url = new URL('http://127.0.0.1:5184/');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      get location() {
        return url;
      },
      history: {
        replaceState: (_state: unknown, _title: string, address: URL) => {
          url = new URL(address);
        },
        pushState: (_state: unknown, _title: string, address: URL) => {
          url = new URL(address);
        },
      },
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
    },
  });
  return () => {
    if (descriptor) {
      Object.defineProperty(globalThis, 'window', descriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  };
}

it('remembers the name and last trip and shows past trips during a database outage', async () => {
  const restore = setupBrowser();
  jest
    .mocked(savedUser)
    .mockResolvedValue({id: 'user'} as Awaited<ReturnType<typeof savedUser>>);
  jest
    .mocked(listTrips)
    .mockResolvedValueOnce([current, past])
    .mockRejectedValueOnce({status: 503, message: 'Project paused'})
    .mockResolvedValueOnce([current, past]);
  jest.mocked(displayNameFor).mockResolvedValue('Alex');
  let view!: renderer.ReactTestRenderer;
  try {
    await act(async () => {
      view = renderer.create(<TripApp />);
    });
    const timetable = () =>
      view.root.findAll(node => String(node.type) === 'TripTimetable');
    const button = (label: string) =>
      view.root
        .findAllByType('button')
        .find(node => node.children.includes(label))!;

    expect(timetable()[0].props.trip.id).toBe('current');
    expect(view.root.findAllByProps({'aria-label': 'Past trips'})).toHaveLength(
      0,
    );
    const link = (label: string) =>
      view.root.findAllByType('a').find(node => node.children.includes(label))!;
    const clickLink = (label: string) =>
      act(() => link(label).props.onClick({button: 0, preventDefault() {}}));
    expect(readTripHistory().displayName).toBe('Alex');
    clickLink('Trips');
    expect(timetable()).toHaveLength(0);
    expect(window.location.search).toContain('view=trips');
    act(() => button('New trip').props.onClick());
    expect(view.root.findByProps({name: 'displayName'}).props.value).toBe(
      'Alex',
    );
    const password = view.root.findByProps({name: 'creationPassword'});
    expect(password.props.type).toBe('password');
    expect(password.props.required).toBe(true);
    expect(password.props.value ?? password.props.defaultValue).toBeUndefined();
    act(() => button('Cancel').props.onClick());
    expect(view.root.findByProps({'aria-label': 'Past trips'})).toBeDefined();
    clickLink('Lisbon trip');
    expect(view.root.findAllByProps({'aria-label': 'Past trips'})).toHaveLength(
      0,
    );
    expect(timetable()[0].props.trip.id).toBe('past');
    expect(readTripHistory().selectedId).toBe('past');

    act(() => view.unmount());
    window.history.replaceState(null, '', 'http://127.0.0.1:5184/');
    await act(async () => {
      view = renderer.create(<TripApp />);
    });
    expect(view.root.findByProps({role: 'alert'}).children).toContain(
      errorMessage({status: 503, message: 'Project paused'}),
    );
    expect(link('Lisbon trip').props['aria-current']).toBe('true');
    expect(link('Spring weekend')).toBeDefined();
    expect(timetable()).toHaveLength(0);
    expect(readTripHistory().trips).toHaveLength(2);

    await act(async () => button('Retry').props.onClick());
    expect(timetable()[0].props.trip.id).toBe('past');
    expect(view.root.findAllByProps({role: 'alert'})).toHaveLength(0);
  } finally {
    if (view) {
      act(() => view.unmount());
    }
    restore();
  }
});

it('recognizes database outages and preserves ordinary access errors', () => {
  expect(unavailable({status: 503})).toBe(true);
  expect(unavailable({message: 'Project suspended due to inactivity'})).toBe(
    true,
  );
  expect(unavailable({code: 'PGRST000'})).toBe(true);
  expect(
    unavailable({message: 'NetworkError when attempting to fetch resource.'}),
  ).toBe(true);
  expect(errorMessage({status: 403, message: 'Join the trip first.'})).toBe(
    'Join the trip first.',
  );
});
