import {expect, it, jest} from '@jest/globals';
import React from 'react';
import renderer, {act} from 'react-test-renderer';

const mockRpc = jest.fn();
jest.mock('../src/components/supabaseConfig', () => ({
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => ({rpc: mockRpc}),
}));

it('offers reminders once, asks for push only on submit, and persists preferences', async () => {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/test';
  const subscription = {
    endpoint,
    toJSON: () => ({keys: {p256dh: 'public-device-key', auth: 'auth-key'}}),
  };
  const getSubscription = jest
    .fn<() => Promise<typeof subscription | null>>()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(null)
    .mockResolvedValue(subscription);
  const subscribe = jest
    .fn<() => Promise<typeof subscription>>()
    .mockResolvedValue(subscription);
  const stored = new Map<string, string>();
  const browser = {
    window: {
      Notification: {},
      PushManager: {},
      matchMedia: () => ({matches: true}),
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
      },
    },
    Notification: {permission: 'default'},
    navigator: {
      serviceWorker: {
        ready: Promise.resolve({pushManager: {getSubscription, subscribe}}),
      },
    },
  };
  const globals = Object.entries(browser).map(([name, value]) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {value, configurable: true});
    return {name, original};
  });
  const originalKey = process.env.VITE_WEB_PUSH_PUBLIC_KEY;
  process.env.VITE_WEB_PUSH_PUBLIC_KEY = 'BA';
  const {default: TripReminders} = require('../src/trips/TripReminders');
  let view: renderer.ReactTestRenderer | undefined;

  try {
    await act(async () => {
      view = renderer.create(<TripReminders userId="guest" offerOnOpen />);
    });
    const details = () => view!.root.findByType('details');
    const inputs = () => view!.root.findAllByType('input');
    const open = () =>
      act(async () => details().props.onToggle({currentTarget: {open: true}}));
    const submit = () =>
      act(async () =>
        view!.root.findByType('form').props.onSubmit({preventDefault() {}}),
      );

    expect(details().props.open).toBe(true);
    expect(stored.get('shitwise.reminder-offer-shown')).toBe('true');
    expect(subscribe).not.toHaveBeenCalled();
    const notNow = view!.root
      .findAllByType('button')
      .find(button => button.children.includes('Not now'))!;
    act(() => notNow.props.onClick());
    expect(details().props.open).toBe(false);
    act(() => view!.unmount());
    await act(async () => {
      view = renderer.create(<TripReminders userId="guest" offerOnOpen />);
    });
    expect(details().props.open).toBe(false);

    await open();
    expect(subscribe).not.toHaveBeenCalled();
    act(() => inputs()[1].props.onChange({target: {checked: false}}));
    mockRpc.mockReturnValueOnce(
      Promise.resolve({error: {message: 'Could not save.'}}),
    );
    await submit();
    expect(details().props.open).toBe(true);
    mockRpc.mockReturnValueOnce(Promise.resolve({error: null}));
    await submit();
    expect(details().props.open).toBe(false);
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenLastCalledWith('save_push_subscription', {
      p_endpoint: endpoint,
      p_auth_key: 'auth-key',
      p_p256dh: 'public-device-key',
      p_booking_reminders: true,
      p_evening_reminders: false,
    });

    act(() => view!.unmount());
    mockRpc.mockReturnValueOnce({
      maybeSingle: () =>
        Promise.resolve({
          data: {booking_reminders: true, evening_reminders: false},
        }),
    });
    await act(async () => {
      view = renderer.create(<TripReminders userId="guest" />);
    });
    await open();
    expect(inputs().map(input => input.props.checked)).toEqual([true, false]);
    act(() => inputs()[0].props.onChange({target: {checked: false}}));
    mockRpc.mockReturnValueOnce(Promise.resolve({error: null}));
    await submit();
    expect(mockRpc).toHaveBeenLastCalledWith(
      'save_push_subscription',
      expect.objectContaining({
        p_booking_reminders: false,
        p_evening_reminders: false,
      }),
    );
  } finally {
    if (view) {
      act(() => view!.unmount());
    }
    for (const {name, original} of globals) {
      if (original) {
        Object.defineProperty(globalThis, name, original);
      } else {
        Reflect.deleteProperty(globalThis, name);
      }
    }
    if (originalKey === undefined) {
      delete process.env.VITE_WEB_PUSH_PUBLIC_KEY;
    } else {
      process.env.VITE_WEB_PUSH_PUBLIC_KEY = originalKey;
    }
  }
});
