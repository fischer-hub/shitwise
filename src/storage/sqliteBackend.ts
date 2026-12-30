import type {SQLiteDatabase} from 'react-native-sqlite-storage';
import type {
  Bill,
  BillSplit,
  NewBill,
  NewSettlement,
  Settlement,
  SplitType,
} from '../bills/split';
import type {Booking} from '../bookings';
import {generateId, StorageBackend} from './types';

const DB_NAME = 'shitwise.db';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS shittapointments (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     begin TEXT NOT NULL,
     "end" TEXT NOT NULL,
     name TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS bills (
     id TEXT PRIMARY KEY,
     description TEXT NOT NULL,
     amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
     paid_by TEXT NOT NULL,
     split_type TEXT NOT NULL,
     splits TEXT NOT NULL,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS settlements (
     id TEXT PRIMARY KEY,
     from_name TEXT NOT NULL,
     to_name TEXT NOT NULL,
     amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
     created_at TEXT NOT NULL
   )`,
];

let dbPromise: Promise<SQLiteDatabase> | null = null;

const getDb = (): Promise<SQLiteDatabase> => {
  if (!dbPromise) {
    dbPromise = (async () => {
      // Required lazily so the native module is only touched when this backend is used.
      const SQLite = require('react-native-sqlite-storage');
      SQLite.enablePromise(true);
      const db: SQLiteDatabase = await SQLite.openDatabase({
        name: DB_NAME,
        location: 'default',
      });
      for (const statement of SCHEMA) {
        await db.executeSql(statement);
      }
      return db;
    })();
    dbPromise.catch(() => {
      dbPromise = null; // allow retry after a failed open
    });
  }
  return dbPromise;
};

const query = async (sql: string, params: any[] = []): Promise<any[]> => {
  const db = await getDb();
  const [result] = await db.executeSql(sql, params);
  const rows: any[] = [];
  for (let i = 0; i < result.rows.length; i++) {
    rows.push(result.rows.item(i));
  }
  return rows;
};

/** Local on-device backend. */
export const sqliteBackend: StorageBackend = {
  name: 'sqlite',

  async getShittapointments() {
    const rows = await query(
      'SELECT begin, "end", name FROM shittapointments ORDER BY begin',
    );
    return rows.map(
      (row): Booking => ({
        dateBegin: new Date(row.begin),
        dateEnd: new Date(row.end),
        name: row.name,
      }),
    );
  },

  async addShittapointment(entry) {
    await query(
      'INSERT INTO shittapointments (begin, "end", name) VALUES (?, ?, ?)',
      [entry.dateBegin.toISOString(), entry.dateEnd.toISOString(), entry.name],
    );
  },

  async getBills() {
    const rows = await query('SELECT * FROM bills ORDER BY created_at DESC');
    return rows.map(
      (row): Bill => ({
        id: row.id,
        description: row.description,
        amountCents: row.amount_cents,
        paidBy: row.paid_by,
        splitType: row.split_type as SplitType,
        splits: JSON.parse(row.splits) as BillSplit[],
        createdAt: new Date(row.created_at),
      }),
    );
  },

  async addBill(bill: NewBill) {
    const full: Bill = {...bill, id: generateId(), createdAt: new Date()};
    await query(
      'INSERT INTO bills (id, description, amount_cents, paid_by, split_type, splits, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        full.id,
        full.description,
        full.amountCents,
        full.paidBy,
        full.splitType,
        JSON.stringify(full.splits),
        full.createdAt.toISOString(),
      ],
    );
    return full;
  },

  async deleteBill(id) {
    await query('DELETE FROM bills WHERE id = ?', [id]);
  },

  async getSettlements() {
    const rows = await query(
      'SELECT * FROM settlements ORDER BY created_at DESC',
    );
    return rows.map(
      (row): Settlement => ({
        id: row.id,
        from: row.from_name,
        to: row.to_name,
        amountCents: row.amount_cents,
        createdAt: new Date(row.created_at),
      }),
    );
  },

  async addSettlement(settlement: NewSettlement) {
    const full: Settlement = {
      ...settlement,
      id: generateId(),
      createdAt: new Date(),
    };
    await query(
      'INSERT INTO settlements (id, from_name, to_name, amount_cents, created_at) VALUES (?, ?, ?, ?, ?)',
      [
        full.id,
        full.from,
        full.to,
        full.amountCents,
        full.createdAt.toISOString(),
      ],
    );
    return full;
  },
};
