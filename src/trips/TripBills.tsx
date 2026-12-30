import React, {FormEvent, useEffect, useMemo, useRef, useState} from 'react';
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
import {prepareReceipt, receiptAccept} from './receipt';
import {errorMessage} from './serviceError';
import {
  addBill,
  addSettlement,
  deleteBill,
  deleteSettlement,
  fetchReceipt,
  listLedger,
  listMembers,
  NewTripBill,
  removeReceipt,
  Trip,
  TripBill,
  TripLedger,
  TripMember,
  updateBill,
  uploadReceipt,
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

type ReceiptChange = {file: File | null; remove: boolean};

/** What was typed per person, back from a saved split (for editing). */
function initialValues(bill: TripBill): Record<string, string> {
  if (bill.splitType === 'equal') {
    return {};
  }
  return Object.fromEntries(
    bill.splits.map(split => [split.participant, String(split.value)]),
  );
}

function BillForm({
  members,
  userId,
  bill,
  onSave,
  onCancel,
}: {
  members: TripMember[];
  userId: string;
  /** The bill being edited; a new bill when absent. */
  bill?: TripBill;
  onSave: (bill: NewTripBill, receipt: ReceiptChange) => Promise<void>;
  onCancel?: () => void;
}) {
  const [description, setDescription] = useState(bill?.description ?? '');
  const [amount, setAmount] = useState(
    bill ? (bill.amountCents / 100).toFixed(2) : '',
  );
  const [paidBy, setPaidBy] = useState(bill?.paidBy ?? userId);
  const [splitType, setSplitType] = useState<SplitType>(
    bill?.splitType ?? 'equal',
  );
  const [included, setIncluded] = useState(() =>
    bill
      ? bill.splits.map(split => split.participant)
      : members.map(member => member.user_id),
  );
  const [values, setValues] = useState<Record<string, string>>(() =>
    bill ? initialValues(bill) : {},
  );
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [removeCurrent, setRemoveCurrent] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (bill) {
      heading.current?.scrollIntoView?.({block: 'start', behavior: 'smooth'});
      heading.current?.focus();
    }
  }, [bill]);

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
      await onSave(
        {
          description: description.trim(),
          amountCents: totalCents,
          paidBy,
          splitType,
          splits: result.splits,
        },
        {file: receiptFile, remove: removeCurrent},
      );
      setDescription('');
      setAmount('');
      setReceiptFile(null);
      if (fileInput.current) {
        fileInput.current.value = '';
      }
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
        <h3 tabIndex={-1} ref={heading}>
          {bill ? `Edit “${bill.description}”` : 'Add a bill'}
        </h3>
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
        <div className="bills-receipt-field">
          <label>
            Receipt (photo or PDF, optional)
            <input
              ref={fileInput}
              type="file"
              accept={receiptAccept}
              onChange={event => {
                setReceiptFile(event.currentTarget.files?.[0] ?? null);
                setRemoveCurrent(false);
              }}
              disabled={saving}
            />
          </label>
          {bill?.receipt && !receiptFile ? (
            <label className="bills-person">
              <input
                type="checkbox"
                checked={removeCurrent}
                onChange={event =>
                  setRemoveCurrent(event.currentTarget.checked)
                }
                disabled={saving}
              />
              Remove the attached receipt ({bill.receipt.name})
            </label>
          ) : null}
          {bill?.receipt && receiptFile ? (
            <p className="bills-hint">
              Replaces the attached receipt ({bill.receipt.name}).
            </p>
          ) : null}
        </div>
      </div>
      {error ? (
        <p role="alert" className="trip-error">
          {error}
        </p>
      ) : null}
      <div className="trip-form-actions">
        {onCancel ? (
          <button type="button" disabled={saving} onClick={onCancel}>
            Cancel
          </button>
        ) : null}
        <button className="trip-primary" disabled={saving}>
          {saving ? 'Saving bill…' : bill ? 'Save changes' : 'Save bill'}
        </button>
      </div>
    </form>
  );
}

/** Inline preview: the file needs the session, so it can't be a plain link. */
function ReceiptPreview({trip, bill}: {trip: string; bill: TripBill}) {
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    fetchReceipt(trip, bill)
      .then(blob => {
        objectUrl = URL.createObjectURL(blob);
        if (active) {
          setUrl(objectUrl);
        } else {
          URL.revokeObjectURL(objectUrl);
        }
      })
      .catch(failure => active && setError(errorMessage(failure)));
    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [trip, bill]);

  if (error) {
    return (
      <p role="alert" className="trip-error">
        {error}
      </p>
    );
  }
  if (!url || !bill.receipt) {
    return <p role="status">Loading receipt…</p>;
  }
  const pdf = bill.receipt.type === 'application/pdf';
  return (
    <div className="bills-receipt-preview">
      {pdf ? (
        <object data={url} type="application/pdf" aria-label="Receipt">
          <p>This browser can't show PDFs here.</p>
        </object>
      ) : (
        <img src={url} alt={`Receipt for ${bill.description}`} />
      )}
      <a
        href={url}
        download={bill.receipt.name}
        target="_blank"
        rel="noreferrer">
        Open {bill.receipt.name}
      </a>
    </div>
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
  const [editing, setEditing] = useState<TripBill>();
  const [viewing, setViewing] = useState<string>();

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
        key={`${editing?.id ?? 'new'}:${members
          .map(member => member.user_id)
          .join()}`}
        members={members}
        userId={userId}
        bill={editing}
        onCancel={editing ? () => setEditing(undefined) : undefined}
        onSave={async (bill, receipt) => {
          // Check the file before saving, so a bad file doesn't leave a
          // half-saved bill behind.
          const prepared = receipt.file
            ? await prepareReceipt(receipt.file)
            : undefined;
          const id = editing
            ? (await updateBill(trip.id, editing.id, bill), editing.id)
            : await addBill(trip.id, bill);
          setEditing(undefined);
          setVersion(value => value + 1);
          try {
            if (prepared) {
              await uploadReceipt(trip.id, id, prepared.file, prepared.name);
            } else if (receipt.remove) {
              await removeReceipt(trip.id, id);
            }
          } catch (failure) {
            setError(
              `The bill was saved, but its receipt could not be ${
                prepared ? 'uploaded' : 'removed'
              }: ${errorMessage(failure)} Use Edit to try again.`,
            );
          }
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
                  <div className="bills-item-actions">
                    {entry.bill.receipt ? (
                      <button
                        type="button"
                        aria-expanded={viewing === entry.bill.id}
                        onClick={() =>
                          setViewing(current =>
                            current === entry.bill.id
                              ? undefined
                              : entry.bill.id,
                          )
                        }>
                        Receipt
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Edit ${entry.bill.description}`}
                      onClick={() => setEditing(entry.bill)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Delete ${entry.bill.description}`}
                      onClick={() => {
                        if (
                          window.confirm(`Delete “${entry.bill.description}”?`)
                        ) {
                          if (editing?.id === entry.bill.id) {
                            setEditing(undefined);
                          }
                          change(() => deleteBill(trip.id, entry.bill.id));
                        }
                      }}>
                      Delete
                    </button>
                  </div>
                  {viewing === entry.bill.id && entry.bill.receipt ? (
                    <ReceiptPreview trip={trip.id} bill={entry.bill} />
                  ) : null}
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
