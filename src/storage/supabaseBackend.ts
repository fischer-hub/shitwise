import {getSupabaseClient} from '../components/supabaseConfig';
import type {Booking} from '../bookings';
import type {
  Bill,
  BillSplit,
  NewBill,
  NewSettlement,
  Settlement,
  SplitType,
} from '../bills/split';
import {generateId, StorageBackend} from './types';

const check = (error: {message: string} | null) => {
  if (error) {
    throw new Error(error.message);
  }
};

const rowToBill = (row: any): Bill => ({
  id: row.id,
  description: row.description,
  amountCents: row.amount_cents,
  paidBy: row.paid_by,
  splitType: row.split_type as SplitType,
  splits: (typeof row.splits === 'string'
    ? JSON.parse(row.splits)
    : row.splits) as BillSplit[],
  createdAt: new Date(row.created_at),
});

const rowToSettlement = (row: any): Settlement => ({
  id: row.id,
  from: row.from_name,
  to: row.to_name,
  amountCents: row.amount_cents,
  createdAt: new Date(row.created_at),
});

/** Remote backend. Table definitions: supabase/migrations/*_bills.sql */
export const supabaseBackend: StorageBackend = {
  name: 'supabase',

  async getShittapointments(signal) {
    let request = getSupabaseClient()
      .from('shittapointments')
      .select('begin,end,name')
      .order('begin');
    if (signal) {
      request = request.abortSignal(signal);
    }
    const {data, error} = await request;
    check(error);
    return (data ?? []).flatMap((row: any): Booking[] => {
      if (
        typeof row.begin !== 'string' ||
        typeof row.end !== 'string' ||
        typeof row.name !== 'string'
      ) {
        return [];
      }
      const dateBegin = new Date(row.begin);
      const dateEnd = new Date(row.end);
      return Number.isFinite(+dateBegin) && Number.isFinite(+dateEnd)
        ? [{dateBegin, dateEnd, name: row.name}]
        : [];
    });
  },

  async addShittapointment(entry) {
    const {error} = await getSupabaseClient().from('shittapointments').insert({
      begin: entry.dateBegin.toISOString(),
      end: entry.dateEnd.toISOString(),
      name: entry.name,
    });
    check(error);
  },

  async getBills() {
    const {data, error} = await getSupabaseClient()
      .from('bills')
      .select('*')
      .order('created_at', {ascending: false});
    check(error);
    return (data ?? []).map(rowToBill);
  },

  async addBill(bill: NewBill) {
    const full: Bill = {...bill, id: generateId(), createdAt: new Date()};
    const {error} = await getSupabaseClient().from('bills').insert({
      id: full.id,
      description: full.description,
      amount_cents: full.amountCents,
      paid_by: full.paidBy,
      split_type: full.splitType,
      splits: full.splits,
      created_at: full.createdAt.toISOString(),
    });
    check(error);
    return full;
  },

  async deleteBill(id) {
    const {error} = await getSupabaseClient()
      .from('bills')
      .delete()
      .eq('id', id);
    check(error);
  },

  async getSettlements() {
    const {data, error} = await getSupabaseClient()
      .from('settlements')
      .select('*')
      .order('created_at', {ascending: false});
    check(error);
    return (data ?? []).map(rowToSettlement);
  },

  async addSettlement(settlement: NewSettlement) {
    const full: Settlement = {
      ...settlement,
      id: generateId(),
      createdAt: new Date(),
    };
    const {error} = await getSupabaseClient().from('settlements').insert({
      id: full.id,
      from_name: full.from,
      to_name: full.to,
      amount_cents: full.amountCents,
      created_at: full.createdAt.toISOString(),
    });
    check(error);
    return full;
  },
};
