import {describe, expect, it} from '@jest/globals';
import {
  Bill,
  allocate,
  computeBalances,
  computeSplit,
  parseNumber,
  simplifyDebts,
} from '../src/bills/split';

const amounts = (r: ReturnType<typeof computeSplit>) =>
  r.ok ? r.splits.map(s => s.amountCents) : r.error;

const people = (...values: number[]) =>
  values.map((value, i) => ({participant: `p${i}`, value}));

describe('allocate', () => {
  it('always sums to the total', () => {
    expect(allocate(1000, [1, 1, 1])).toEqual([334, 333, 333]);
    expect(allocate(1, [1, 1])).toEqual([1, 0]);
    expect(allocate(999, [33.33, 33.33, 33.34]).reduce((a, b) => a + b)).toBe(
      999,
    );
  });
});

describe('computeSplit', () => {
  it('splits equally with remainder cents', () => {
    expect(amounts(computeSplit(1000, 'equal', people(NaN, NaN, NaN)))).toEqual(
      [334, 333, 333],
    );
  });

  it('splits by exact amounts and validates the sum', () => {
    expect(amounts(computeSplit(1000, 'exact', people(2.5, 7.5)))).toEqual([
      250, 750,
    ]);
    expect(computeSplit(1000, 'exact', people(2.5, 7))).toEqual({
      ok: false,
      error: '0.50 € left to assign.',
    });
    expect(computeSplit(1000, 'exact', people(5, 7))).toEqual({
      ok: false,
      error: '2.00 € over the total.',
    });
  });

  it('splits by percent and requires 100%', () => {
    expect(amounts(computeSplit(2000, 'percent', people(25, 75)))).toEqual([
      500, 1500,
    ]);
    expect(
      amounts(computeSplit(100, 'percent', people(33.33, 33.33, 33.34))),
    ).toEqual([33, 33, 34]);
    expect(computeSplit(2000, 'percent', people(25, 65))).toEqual({
      ok: false,
      error: '10% left to assign.',
    });
  });

  it('splits by shares', () => {
    expect(amounts(computeSplit(900, 'shares', people(1, 2)))).toEqual([
      300, 600,
    ]);
    expect(
      amounts(computeSplit(900, 'shares', people(0, 0))).toString(),
    ).toMatch(/share/);
  });

  it('splits by adjustment', () => {
    // 30 € total, p0 had +6 € extra: remaining 24 € split equally → 18 / 12
    expect(amounts(computeSplit(3000, 'adjustment', people(6, NaN)))).toEqual([
      1800, 1200,
    ]);
    expect(amounts(computeSplit(3000, 'adjustment', people(-40, 0)))).toBe(
      'Nobody can owe a negative amount.',
    );
  });

  it('rejects bad totals and missing participants', () => {
    expect(computeSplit(0, 'equal', people(1)).ok).toBe(false);
    expect(computeSplit(NaN, 'equal', people(1)).ok).toBe(false);
    expect(computeSplit(100, 'equal', []).ok).toBe(false);
  });
});

describe('balances and settle up', () => {
  const bill = (
    paidBy: string,
    amountCents: number,
    split: Record<string, number>,
  ): Bill => ({
    id: Math.random().toString(),
    description: 'x',
    amountCents,
    paidBy,
    splitType: 'exact',
    createdAt: new Date(),
    splits: Object.entries(split).map(([participant, c]) => ({
      participant,
      value: c / 100,
      amountCents: c,
    })),
  });

  it('nets balances and simplifies debts', () => {
    const bills = [
      bill('A', 3000, {A: 1000, B: 1000, C: 1000}),
      bill('B', 1500, {B: 500, C: 1000}),
    ];
    const balances = computeBalances(bills);
    expect(Object.fromEntries(balances)).toEqual({A: 2000, B: 0, C: -2000});
    expect(simplifyDebts(balances)).toEqual([
      {from: 'C', to: 'A', amountCents: 2000},
    ]);
  });

  it('applies settlements', () => {
    const balances = computeBalances(
      [bill('A', 1000, {A: 500, B: 500})],
      [{id: '1', from: 'B', to: 'A', amountCents: 500, createdAt: new Date()}],
    );
    expect(simplifyDebts(balances)).toEqual([]);
  });
});

describe('parseNumber', () => {
  it('accepts comma decimals', () => {
    expect(parseNumber('12,50')).toBe(12.5);
    expect(parseNumber('-3')).toBe(-3);
    expect(parseNumber('')).toBeNaN();
    expect(parseNumber('abc')).toBeNaN();
  });
});
