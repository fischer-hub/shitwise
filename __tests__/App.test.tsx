import {expect, it, jest} from '@jest/globals';
import React from 'react';
import {Pressable, Text} from 'react-native';
import DatePicker from 'react-native-date-picker';
import renderer, {act} from 'react-test-renderer';
import App from '../App';
import {nextBooking} from '../src/bookings';
import {getSupabaseClient} from '../src/components/supabaseConfig';

jest.mock('react-native-date-picker', () => 'DatePicker');
jest.mock('../src/components/supabaseConfig', () => ({
  isSupabaseConfigured: () => true,
  getSupabaseClient: jest.fn(),
}));

const title = (node: renderer.ReactTestInstance) => node.props.children;
const at = (hours: number) => new Date(Date.now() + hours * 3_600_000);
const booking = (dateBegin: Date, name: string) => ({
  dateBegin,
  dateEnd: new Date(+dateBegin + 3_600_000),
  name,
});
const row = ({dateBegin, dateEnd, name}: ReturnType<typeof booking>) => ({
  begin: dateBegin.toISOString(),
  end: dateEnd.toISOString(),
  name,
});

it('picks the earliest upcoming booking from unsorted input', () => {
  const past = booking(at(-1), 'Past');
  const earliest = booking(at(2), 'Earliest');
  const later = booking(at(4), 'Later');

  expect(nextBooking([later, past, earliest])).toEqual(earliest);
  expect(nextBooking([past])).toBeUndefined();
  expect(nextBooking([])).toBeUndefined();
});

it('loads saved bookings at startup and keeps a failed save available for retry', async () => {
  const earliest = booking(at(2), 'First upcoming');
  const later = booking(at(4), 'Later booking');
  const past = booking(at(-1), 'Past booking');
  const newBooking = booking(at(1), 'bARBS');
  const rows = [past, earliest, later].map(row);
  const read = jest.fn(async () => ({data: rows.slice(), error: null}));
  const insert = jest
    .fn<
      (
        saved: ReturnType<typeof row>,
      ) => Promise<{error: {message: string} | null}>
    >()
    .mockResolvedValueOnce({error: {message: 'Permission denied.'}})
    .mockImplementationOnce(async saved => {
      rows.push(saved);
      return {error: null};
    });
  jest.mocked(getSupabaseClient).mockReturnValue({
    from: jest.fn(() => ({
      select: () => ({order: () => ({abortSignal: read})}),
      insert,
    })),
  } as unknown as ReturnType<typeof getSupabaseClient>);

  let app!: renderer.ReactTestRenderer;
  await act(async () => {
    app = renderer.create(<App />);
  });

  try {
    const texts = () => app.root.findAllByType(Text).map(title);
    const press = (label: string) =>
      app.root
        .findAllByType(Pressable)
        .find(node =>
          node.findAllByType(Text).some(text => title(text) === label),
        )!
        .props.onPress();

    expect(read).toHaveBeenCalledTimes(1);
    expect(texts()).toContain('Next shitter is: First upcoming!');
    expect(texts()).toContain('Past booking');

    act(() => press('+'));
    act(() => {
      const [beginPicker, endPicker] = app.root.findAllByType(DatePicker);
      beginPicker.props.onConfirm(newBooking.dateBegin);
      endPicker.props.onConfirm(newBooking.dateEnd);
    });
    await act(async () => {
      await press('Confirm');
    });

    expect(texts()).toContain('Could not save booking. Permission denied.');
    expect(texts()).toContain('Next shitter is: First upcoming!');
    expect(read).toHaveBeenCalledTimes(1);

    await act(async () => {
      await press('Confirm');
    });
    expect(insert).toHaveBeenNthCalledWith(2, row(newBooking));
    expect(texts()).toContain('Next shitter is: bARBS!');
    expect(texts()).not.toContain('Confirm');

    await act(async () => {
      app.unmount();
    });
    await act(async () => {
      app = renderer.create(<App />);
    });
    expect(texts()).toContain('Next shitter is: bARBS!');
  } finally {
    act(() => app.unmount());
  }
});
