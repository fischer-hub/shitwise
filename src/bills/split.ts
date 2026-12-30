/**
 * Pure bill-splitting logic (Splitwise style). All money is handled in integer
 * cents so that splits always add up exactly to the bill total.
 */

export type SplitType = 'equal' | 'exact' | 'percent' | 'shares' | 'adjustment';

export const SPLIT_TYPES: {type: SplitType; label: string; hint: string}[] = [
  {type: 'equal', label: '=', hint: 'Split equally'},
  {type: 'exact', label: '1.23', hint: 'Split by exact amounts'},
  {type: 'percent', label: '%', hint: 'Split by percentages'},
  {type: 'shares', label: 'Shares', hint: 'Split by shares'},
  {type: 'adjustment', label: '+/-', hint: 'Split by adjustment'},
];

/**
 * What the user typed for one participant. Meaning of `value` depends on the
 * split type:
 *  - equal:      ignored
 *  - exact:      amount in currency units (e.g. 12.50)
 *  - percent:    percentage (e.g. 25 for 25%)
 *  - shares:     number of shares (e.g. 2)
 *  - adjustment: extra amount in currency units on top of the equal part (may be negative)
 */
export interface SplitInput {
  participant: string;
  value: number;
}

export interface BillSplit extends SplitInput {
  /** what this participant owes for the bill, in cents */
  amountCents: number;
}

export interface Bill {
  id: string;
  description: string;
  amountCents: number;
  paidBy: string;
  splitType: SplitType;
  splits: BillSplit[];
  createdAt: Date;
}

export type NewBill = Omit<Bill, 'id' | 'createdAt'>;

export interface Settlement {
  id: string;
  from: string;
  to: string;
  amountCents: number;
  createdAt: Date;
}

export type NewSettlement = Omit<Settlement, 'id' | 'createdAt'>;

export type SplitResult =
  | {ok: true; splits: BillSplit[]}
  | {ok: false; error: string};

const EPSILON = 1e-6;

export const toCents = (amount: number): number => Math.round(amount * 100);

export const formatCents = (cents: number, currency = '€'): string => {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(
    2,
    '0',
  )} ${currency}`;
};

/** Parses user input such as "12,50" or "12.5". Returns NaN for invalid input. */
export const parseNumber = (text: string): number => {
  const normalized = text.trim().replace(',', '.');
  if (
    normalized === '' ||
    !/^[-+]?\d*\.?\d*$/.test(normalized) ||
    normalized === '.'
  ) {
    return NaN;
  }
  return Number(normalized);
};

/**
 * Distributes `totalCents` proportionally to `weights` using the largest
 * remainder method, so the result always sums to `totalCents`.
 * Ties are broken by order, which keeps the result deterministic.
 */
export const allocate = (totalCents: number, weights: number[]): number[] => {
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0 || weightSum <= 0) {
    return weights.map(() => 0);
  }
  const raw = weights.map(w => (totalCents * w) / weightSum);
  const result = raw.map(r => Math.floor(r));
  let remainder = totalCents - result.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({i, frac: r - Math.floor(r)}))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; remainder > 0; k = (k + 1) % order.length, remainder--) {
    result[order[k].i]++;
  }
  return result;
};

const fail = (error: string): SplitResult => ({ok: false, error});

export const computeSplit = (
  totalCents: number,
  type: SplitType,
  inputs: SplitInput[],
): SplitResult => {
  if (!Number.isInteger(totalCents) || totalCents <= 0) {
    return fail('Enter an amount greater than 0.');
  }
  if (inputs.length === 0) {
    return fail('Select at least one person.');
  }
  const names = inputs.map(i => i.participant);
  if (new Set(names).size !== names.length) {
    return fail('Each person can only appear once.');
  }
  if (
    type !== 'equal' &&
    type !== 'adjustment' &&
    inputs.some(i => !Number.isFinite(i.value))
  ) {
    return fail('Fill in a valid number for everyone.');
  }

  const withAmounts = (amounts: number[]): SplitResult => ({
    ok: true,
    splits: inputs.map((input, idx) => ({
      participant: input.participant,
      value: type === 'equal' ? 1 : input.value,
      amountCents: amounts[idx],
    })),
  });

  switch (type) {
    case 'equal':
      return withAmounts(
        allocate(
          totalCents,
          inputs.map(() => 1),
        ),
      );

    case 'exact': {
      if (inputs.some(i => i.value < 0)) {
        return fail('Amounts cannot be negative.');
      }
      const amounts = inputs.map(i => toCents(i.value));
      const diff = totalCents - amounts.reduce((a, b) => a + b, 0);
      if (diff !== 0) {
        return fail(
          diff > 0
            ? `${formatCents(diff)} left to assign.`
            : `${formatCents(-diff)} over the total.`,
        );
      }
      return withAmounts(amounts);
    }

    case 'percent': {
      if (inputs.some(i => i.value < 0)) {
        return fail('Percentages cannot be negative.');
      }
      const sum = inputs.reduce((a, i) => a + i.value, 0);
      if (Math.abs(sum - 100) > 0.001) {
        const left = Math.round((100 - sum) * 100) / 100;
        return fail(
          left > 0 ? `${left}% left to assign.` : `${-left}% over 100%.`,
        );
      }
      return withAmounts(
        allocate(
          totalCents,
          inputs.map(i => i.value),
        ),
      );
    }

    case 'shares': {
      if (inputs.some(i => i.value < 0)) {
        return fail('Shares cannot be negative.');
      }
      if (inputs.reduce((a, i) => a + i.value, 0) <= EPSILON) {
        return fail('Assign at least one share.');
      }
      return withAmounts(
        allocate(
          totalCents,
          inputs.map(i => i.value),
        ),
      );
    }

    case 'adjustment': {
      // Empty adjustment fields count as 0.
      const adjustments = inputs.map(i =>
        Number.isFinite(i.value) ? toCents(i.value) : 0,
      );
      const rest = totalCents - adjustments.reduce((a, b) => a + b, 0);
      if (rest < 0) {
        return fail(`Adjustments exceed the total by ${formatCents(-rest)}.`);
      }
      const base = allocate(
        rest,
        inputs.map(() => 1),
      );
      const amounts = base.map((b, idx) => b + adjustments[idx]);
      if (amounts.some(a => a < 0)) {
        return fail('Nobody can owe a negative amount.');
      }
      return {
        ok: true,
        splits: inputs.map((input, idx) => ({
          participant: input.participant,
          value: Number.isFinite(input.value) ? input.value : 0,
          amountCents: amounts[idx],
        })),
      };
    }
  }
};

/**
 * Net balance per person in cents. Positive = others owe them money,
 * negative = they owe money.
 */
export const computeBalances = (
  bills: Bill[],
  settlements: Settlement[] = [],
): Map<string, number> => {
  const balances = new Map<string, number>();
  const add = (name: string, cents: number) =>
    balances.set(name, (balances.get(name) ?? 0) + cents);

  for (const bill of bills) {
    add(bill.paidBy, bill.amountCents);
    for (const split of bill.splits) {
      add(split.participant, -split.amountCents);
    }
  }
  for (const s of settlements) {
    // `from` paid `to` back: from's debt shrinks, to's credit shrinks.
    add(s.from, s.amountCents);
    add(s.to, -s.amountCents);
  }
  return balances;
};

export interface Transfer {
  from: string;
  to: string;
  amountCents: number;
}

/**
 * "Simplify debts": turns net balances into a small list of payments that
 * settles everybody, by repeatedly matching the largest debtor with the
 * largest creditor.
 */
export const simplifyDebts = (balances: Map<string, number>): Transfer[] => {
  const creditors: {name: string; cents: number}[] = [];
  const debtors: {name: string; cents: number}[] = [];
  balances.forEach((cents, name) => {
    if (cents > 0) {
      creditors.push({name, cents});
    } else if (cents < 0) {
      debtors.push({name, cents: -cents});
    }
  });
  const byAmount = (
    a: {name: string; cents: number},
    b: {name: string; cents: number},
  ) => b.cents - a.cents || a.name.localeCompare(b.name);

  const transfers: Transfer[] = [];
  while (creditors.length > 0 && debtors.length > 0) {
    creditors.sort(byAmount);
    debtors.sort(byAmount);
    const c = creditors[0];
    const d = debtors[0];
    const amount = Math.min(c.cents, d.cents);
    transfers.push({from: d.name, to: c.name, amountCents: amount});
    c.cents -= amount;
    d.cents -= amount;
    if (c.cents === 0) {
      creditors.shift();
    }
    if (d.cents === 0) {
      debtors.shift();
    }
  }
  return transfers;
};
