import React, {FormEvent, useEffect, useMemo, useState} from 'react';
import {
  computeBalances,
  computeSplit,
  formatCents,
  parseNumber,
  simplifyDebts,
  SPLIT_TYPES,
  SplitType,
  toCents,
} from '../bills/split';
import {errorMessage} from './serviceError';
import {
  addBill,
  addSettlement,
  deleteBill,
  deleteSettlement,
  listLedger,
  listMembers,
  Trip,
  TripLedger,
  TripMember,
} from './tripApi';
import './bills.css';

const unit: Record<SplitType, string> = {
  equal: '',
  exact: '€',
  percent: '%',
  shares: 'shares',
  adjustment: '± €',
};

const dateLabel = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function BillForm({
  members,
  userId,
  onSave,
}: {
  members: TripMember[];
  userId: string;
  onSave: (bill: Parameters<typeof addBill>[1]) => Promise<void>;
}) {
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState(userId);
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [included, setIncluded] = useState(() =>
    members.map(member => member.user_id),
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const totalCents = toCents(parseNumber(amount));
  const participants = members.filter(member =>
    included.includes(member.user_id),
  );
  const result = useMemo(
    () =>
      computeSplit(
        totalCents,
        splitType,
        participants.map(member => ({
          participant: member.user_id,
          value: parseNumber(values[member.user_id] ?? ''),
        })),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [totalCents, splitType, included, values, members],
  );

  function chooseSplit(type: SplitType) {
    setSplitType(type);
    setValues(
      type === 'shares'
        ? Object.fromEntries(members.map(member => [member.user_id, '1']))
        : {},
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!description.trim()) {
      setError('What was this bill for?');
      return;
    }
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaving(true);
    try {
      await onSave({
        description: description.trim(),
        amountCents: totalCents,
        paidBy,
        splitType,
        splits: result.splits,
      });
      setDescription('');
      setAmount('');
      setValues(
        splitType === 'shares'
          ? Object.fromEntries(members.map(member => [member.user_id, '1']))
          : {},
      );
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  const share = (user: string) =>
    result.ok
      ? result.splits.find(split => split.participant === user)?.amountCents
      : undefined;

  return (
    <form className="trip-form bills-form" onSubmit={submit}>
      <div className="trip-form-fields">
        <h3>Add a bill</h3>
        <label>
          Description
          <input
            value={description}
            maxLength={120}
            placeholder="Groceries, toilet paper, …"
            onChange={event => setDescription(event.currentTarget.value)}
            disabled={saving}
          />
        </label>
        <div className="bills-row">
          <label>
            Amount (€)
            <input
              value={amount}
              inputMode="decimal"
              placeholder="0.00"
              onChange={event => setAmount(event.currentTarget.value)}
              disabled={saving}
            />
          </label>
          <label>
            Paid by
            <select
              value={paidBy}
              onChange={event => setPaidBy(event.currentTarget.value)}
              disabled={saving}>
              {members.map(member => (
                <option key={member.user_id} value={member.user_id}>
                  {member.user_id === userId ? 'You' : member.display_name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="trip-form-section">
          <legend>Split</legend>
          <div className="bills-split-types">
            {SPLIT_TYPES.map(option => (
              <button
                key={option.type}
                type="button"
                title={option.hint}
                aria-label={option.hint}
                aria-pressed={splitType === option.type}
                onClick={() => chooseSplit(option.type)}
                disabled={saving}>
                {option.label}
              </button>
            ))}
          </div>
          <p className="bills-hint">
            {SPLIT_TYPES.find(option => option.type === splitType)?.hint}
          </p>
          <ul className="bills-participants">
            {members.map(member => {
              const on = included.includes(member.user_id);
              const amountFor = share(member.user_id);
              return (
                <li key={member.user_id}>
                  <label className="bills-person">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        setIncluded(previous =>
                          on
                            ? previous.filter(id => id !== member.user_id)
                            : [...previous, member.user_id],
                        )
                      }
                      disabled={saving}
                    />
                    {member.user_id === userId ? 'You' : member.display_name}
                  </label>
                  {on && splitType !== 'equal' ? (
                    <label className="bills-value">
                      <span className="review-sr-only">
                        {SPLIT_TYPES.find(o => o.type === splitType)?.hint} for{' '}
                        {member.display_name}
                      </span>
                      <input
                        value={values[member.user_id] ?? ''}
                        inputMode="decimal"
                        placeholder={splitType === 'adjustment' ? '0' : ''}
                        onChange={event => {
                          const value = event.currentTarget.value;
                          setValues(previous => ({
                            ...previous,
                            [member.user_id]: value,
                          }));
                        }}
                        disabled={saving}
                      />
                      <span aria-hidden="true">{unit[splitType]}</span>
                    </label>
                  ) : null}
                  <span className="bills-share">
                    {on && amountFor !== undefined
                      ? formatCents(amountFor)
                      : ''}
                  </span>
                </li>
              );
            })}
          </ul>
          {!result.ok && totalCents > 0 ? (
            <p className="bills-hint">{result.error}</p>
          ) : null}
        </fieldset>
      </div>
      {error ? (
        <p role="alert" className="trip-error">
          {error}
        </p>
      ) : null}
      <div className="trip-form-actions">
        <button className="trip-primary" disabled={saving}>
          {saving ? 'Saving bill…' : 'Save bill'}
        </button>
      </div>
    </form>
  );
}

export default function TripBills({
  trip,
  userId,
}: {
  trip: Trip;
  userId: string;
}) {
  const [members, setMembers] = useState<TripMember[]>();
  const [ledger, setLedger] = useState<TripLedger>({
    bills: [],
    settlements: [],
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    Promise.all([
      listMembers(trip.id, request.signal),
      listLedger(trip.id, request.signal),
    ])
      .then(([people, entries]) => {
        setMembers(people);
        setLedger(entries);
        setError('');
      })
      .catch(failure => {
        if (!request.signal.aborted) {
          setError(errorMessage(failure));
        }
      });
    return () => request.abort();
  }, [trip.id, version]);

  const names = useMemo(
    () =>
      new Map(
        (members ?? []).map(member => [
          member.user_id,
          member.user_id === userId ? 'You' : member.display_name,
        ]),
      ),
    [members, userId],
  );
  const name = (user: string) => names.get(user) ?? 'Former guest';
  const balances = useMemo(
    () => computeBalances(ledger.bills, ledger.settlements),
    [ledger],
  );
  const transfers = useMemo(() => simplifyDebts(balances), [balances]);

  async function change(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
      setVersion(value => value + 1);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  if (!members) {
    return error ? (
      <p role="alert" className="trip-error">
        {error}
      </p>
    ) : (
      <p role="status">Loading bills…</p>
    );
  }

  const history = [
    ...ledger.bills.map(bill => ({
      kind: 'bill' as const,
      at: bill.createdAt,
      bill,
    })),
    ...ledger.settlements.map(settlement => ({
      kind: 'settlement' as const,
      at: settlement.createdAt,
      settlement,
    })),
  ].sort((a, b) => +b.at - +a.at);

  return (
    <div className="bills">
      {error ? (
        <p role="alert" className="trip-error">
          {error}
        </p>
      ) : null}
      <section aria-labelledby="bills-balances-title" className="bills-card">
        <h3 id="bills-balances-title">Balances</h3>
        <ul className="bills-balances">
          {members.map(member => {
            const cents = balances.get(member.user_id) ?? 0;
            return (
              <li key={member.user_id}>
                <span>{name(member.user_id)}</span>
                <span
                  className={
                    cents > 0 ? 'bills-plus' : cents < 0 ? 'bills-minus' : ''
                  }>
                  {cents > 0
                    ? `gets back ${formatCents(cents)}`
                    : cents < 0
                    ? `owes ${formatCents(-cents)}`
                    : 'settled up'}
                </span>
              </li>
            );
          })}
        </ul>
        {transfers.length ? (
          <>
            <h4>Settle up</h4>
            <ul className="bills-transfers">
              {transfers.map(transfer => (
                <li key={`${transfer.from}:${transfer.to}`}>
                  <span>
                    {name(transfer.from)} → {name(transfer.to)}:{' '}
                    <strong>{formatCents(transfer.amountCents)}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      change(() => addSettlement(trip.id, transfer))
                    }>
                    Record payment
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>

      <BillForm
        key={members.map(member => member.user_id).join()}
        members={members}
        userId={userId}
        onSave={async bill => {
          await addBill(trip.id, bill);
          setVersion(value => value + 1);
        }}
      />

      <section aria-labelledby="bills-history-title" className="bills-card">
        <h3 id="bills-history-title">History</h3>
        {history.length ? (
          <ul className="bills-history">
            {history.map(entry =>
              entry.kind === 'bill' ? (
                <li key={entry.bill.id}>
                  <div>
                    <strong>{entry.bill.description}</strong>{' '}
                    {formatCents(entry.bill.amountCents)}
                    <br />
                    <small>
                      {name(entry.bill.paidBy)} paid ·{' '}
                      {
                        SPLIT_TYPES.find(o => o.type === entry.bill.splitType)
                          ?.hint
                      }{' '}
                      · {dateLabel.format(entry.at)}
                    </small>
                    <details>
                      <summary>Split</summary>
                      <ul>
                        {entry.bill.splits.map(split => (
                          <li key={split.participant}>
                            {name(split.participant)}:{' '}
                            {formatCents(split.amountCents)}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Delete ${entry.bill.description}`}
                    onClick={() => {
                      if (
                        window.confirm(`Delete “${entry.bill.description}”?`)
                      ) {
                        change(() => deleteBill(trip.id, entry.bill.id));
                      }
                    }}>
                    Delete
                  </button>
                </li>
              ) : (
                <li key={entry.settlement.id}>
                  <div>
                    {name(entry.settlement.from)} paid{' '}
                    {name(entry.settlement.to)}{' '}
                    {formatCents(entry.settlement.amountCents)}
                    <br />
                    <small>Payment · {dateLabel.format(entry.at)}</small>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label="Delete payment"
                    onClick={() =>
                      change(() =>
                        deleteSettlement(trip.id, entry.settlement.id),
                      )
                    }>
                    Delete
                  </button>
                </li>
              ),
            )}
          </ul>
        ) : (
          <p>No bills yet.</p>
        )}
      </section>
    </div>
  );
}
