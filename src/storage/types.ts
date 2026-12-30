import type {Bill, NewBill, NewSettlement, Settlement} from '../bills/split';
import type {Booking} from '../bookings';

export type StorageBackendName = 'supabase' | 'sqlite';

/**
 * Everything the app persists goes through this interface, so the concrete
 * backend (remote Supabase or on-device SQLite) can be swapped in config.ts.
 */
export interface StorageBackend {
  readonly name: StorageBackendName;

  getShittapointments(signal?: AbortSignal): Promise<Booking[]>;
  addShittapointment(entry: Booking): Promise<void>;

  getBills(): Promise<Bill[]>;
  addBill(bill: NewBill): Promise<Bill>;
  deleteBill(id: string): Promise<void>;

  getSettlements(): Promise<Settlement[]>;
  addSettlement(settlement: NewSettlement): Promise<Settlement>;
}

export const generateId = (): string =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
