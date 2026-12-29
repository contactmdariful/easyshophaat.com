import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invokeFunction } from '@/lib/teamFunction';

export type PriceMode = 'suggested' | 'retail' | 'markup_percent' | 'markup_fixed';
export interface AzRules { price_mode: PriceMode; price_value: number; auto_new: boolean }
export interface AzStatus {
  has_key: boolean; key_hint: string | null; error: string | null;
  me: null | { business_name?: string; plan?: { name?: string; premium?: boolean; renews_or_ends_at?: string }; balances?: { prepaid?: number; pending_profit?: number; withdrawable?: number; credit_available?: number } };
  rules: AzRules;
  webhook: { url: string; connected: boolean; last_event_at: string | null };
  imported: number; open_orders: number;
  last_sync: null | { at: string; products: number; orders: number; errors: string[] };
}
export interface AzCatalogItem {
  id: string; name: string; sku: string; image: string | null; cost: number | null; sell_price: number; stock: number | null; in_stock: boolean;
  variants: number; product_id: string | null; price: number | null; published: boolean | null;
}
export interface AzBrowse { items: AzCatalogItem[]; meta: { page?: number; total?: number; total_pages?: number; has_more?: boolean }; categories: { id: string; name: string; count: number }[] }
export interface AzImportResult { created: number; updated: number; failed: { id: string; error: string }[] }
export interface AzOrderView {
  has_items: boolean; mixed: boolean; lines: { name: string; quantity: number; total: number }[];
  result?: string;
  sent: null | {
    number: string | null; stage: string | null; unconfirmed: boolean; courier: string | null; tracking_code: string | null; error: string | null;
    cancel_requested: boolean; external_id: string; self_booked?: boolean; parcel_id?: string | null;
    money: null | Partial<Record<'customer_pays' | 'items' | 'delivery' | 'your_cost' | 'packaging' | 'your_profit' | 'prepaid_reserved', number>>;
    notes: { from?: string; text?: string; created_at?: string }[];
  };
}
export interface AzPreview {
  mode?: AzMode; courier?: AzParcel; booked?: boolean; couriers?: string[];
  mixed: boolean; amount: number; amount_type: 'customer_total' | 'sale_amount'; customer_paid: number; errors: string[];
  preview: null | { can_place: boolean; problems: { code: string; message: string }[]; money?: Record<string, number | boolean> };
  risk: null | { level?: string; aziz_bazar?: { orders: number; delivered: number; returned: number }; couriers?: { total: number; delivered: number; success_rate: number } };
}

export const azCall = <T,>(action: string, extra: Record<string, unknown> = {}) => invokeFunction<T>('azizbazar', { action, ...extra });

export type AzListState = { state: 'send' | 'sent' | 'closed'; booked?: boolean; number: string | null; stage: string | null };
export type AzMode = 'aziz' | 'own';
export interface AzParcel { provider: string; consignment_id: string; tracking_code: string }

/** Aziz Bazar state of the orders on screen. Orders without an Aziz Bazar item are left out. */
export function useAzListState(ids: string[]) {
  return useQuery({
    queryKey: ['azizbazar', 'list', ids.join()],
    queryFn: async () => (await azCall<{ orders?: Record<string, AzListState> }>('list', { order_ids: ids }))?.orders ?? {},
    enabled: ids.length > 0,
    retry: false,
    staleTime: 30_000,
    placeholderData: (previous: Record<string, AzListState> | undefined) => previous,
  });
}

export const IMPORT_BATCH = 5;

export function useAzStatus() {
  return useQuery({ queryKey: ['azizbazar', 'status'], queryFn: () => azCall<AzStatus>('status') });
}

export function useAzAction<T>(action: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (extra: Record<string, unknown> = {}) => azCall<T>(action, extra),
    onSettled: () => qc.invalidateQueries({ queryKey: ['azizbazar'] }),
  });
}

export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Sends ids in small batches (photos are copied on the server) and reports progress after each. */
export async function importInBatches(ids: string[], publish: boolean, onProgress: (done: number) => void, send = azCall<AzImportResult>): Promise<AzImportResult> {
  const total: AzImportResult = { created: 0, updated: 0, failed: [] };
  let done = 0;
  for (const part of chunk(ids, IMPORT_BATCH)) {
    const r = await send('import', { ids: part, publish });
    total.created += r.created;
    total.updated += r.updated;
    total.failed.push(...r.failed);
    done += part.length;
    onProgress(done);
  }
  return total;
}

export const AZ_STAGE: Record<string, string> = {
  pending_confirmation: 'Waiting for Aziz Bazar to call', on_hold: 'On hold', confirmed: 'Confirmed', ready_to_ship: 'Packed',
  pickup_pending: 'Waiting for courier pickup', in_transit: 'With the courier', delivery_pending: 'Delivery will be retried',
  delivered: 'Delivered', return_in_transit: 'Coming back', returned: 'Returned', cancelled: 'Cancelled',
};
