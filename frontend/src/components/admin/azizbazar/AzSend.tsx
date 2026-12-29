import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { azBangla } from '@/lib/azBangla';
import { azCall, type AzMode, type AzOrderView, type AzParcel, type AzPreview } from '@/lib/azizbazar';

const NO_PARCEL: AzParcel = { provider: '', consignment_id: '', tracking_code: '' };

export const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const MONEY: [string, string][] = [['customer_pays', 'Customer pays'], ['your_cost', 'Your cost'], ['delivery', 'Delivery'], ['packaging', 'Packaging'], ['your_profit', 'Your profit'], ['prepaid_reserved', 'Held from prepaid']];

export function Money({ money }: { money: Record<string, unknown> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
      {MONEY.filter(([k]) => typeof money[k] === 'number').map(([k, label]) => (
        <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">৳{money[k] as number}</dd></div>
      ))}
    </dl>
  );
}

/** The check-then-confirm window for sending one order. Render `dialog` once and call `start()` to open it. */
export function useAzSend(orderId: string) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<AzPreview | null>(null);
  const [amount, setAmount] = useState('');
  const [paid, setPaid] = useState('');
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState<AzMode>('aziz');
  const [parcel, setParcel] = useState<AzParcel>(NO_PARCEL);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast.error(errText(e)); } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ['azizbazar'] });
      void qc.invalidateQueries({ queryKey: ['admin-orders'] });
    }
  };
  const extra = () => ({ order_id: orderId, amount, customer_paid: paid, notes, mode, ...(mode === 'own' ? { courier: parcel } : {}) });
  const check = (first: boolean) => act(async () => {
    const r = await azCall<AzPreview>('order_preview', first ? { order_id: orderId } : extra());
    setPreview(r); setAmount(String(r.amount)); setPaid(String(r.customer_paid)); setMode(r.mode ?? 'aziz'); setParcel(r.courier ?? NO_PARCEL); setDirty(false); setOpen(true);
  });
  const send = () => act(async () => {
    const r = await azCall<AzOrderView>('order_send', extra());
    toast.success(`Sent to Aziz Bazar: ${r.sent?.number ?? ''}`);
    setOpen(false);
  });

  const change = (next: Partial<AzParcel>) => { setParcel((p) => ({ ...p, ...next })); setDirty(true); };
  // A parcel the shop has already booked (holding only Aziz Bazar items) can only go with that booking.
  const locked = !!preview?.booked && !preview.mixed;
  const own = mode === 'own';

  const dialog = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Send to Aziz Bazar</DialogTitle>
          <DialogDescription>{own ? 'আপনি কুরিয়ার বুক করেছেন: আজিজ বাজার পার্সেল প্যাক করে আপনার পার্সেল আইডি লাগিয়ে হ্যান্ডওভার করবে।' : 'আজিজ বাজার কাস্টমারকে কল করবে, নিজের কুরিয়ারে বুক করে পার্সেল পাঠাবে এবং টাকা তুলবে। আপনি আগে থেকে বুক করে থাকলে “I already booked my courier” বেছে নিন।'}</DialogDescription>
        </DialogHeader>
        {preview && (
          <div className="space-y-3 text-sm">
            {preview.mixed && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-900">শুধু আজিজ বাজারের পণ্যগুলো পাঠানো হবে। নিচের পণ্যের দামের সাথে আজিজ বাজার তাদের ডেলিভারি চার্জ যোগ করবে।</p>}
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="sr-only">Who books the courier</legend>
              {([['aziz', 'Aziz Bazar books the courier', 'প্রিপেইড থেকে ডেলিভারি + প্যাকেজিং আটকে রাখা হবে'], ['own', 'I already booked my courier', 'প্রিপেইড থেকে পণ্যের দাম + প্যাকেজিং কাটা হবে']] as const).map(([value, title, note]) => (
                <label key={value} className={`flex cursor-pointer gap-2 rounded-lg border p-2.5 ${mode === value ? 'border-primary bg-primary/5' : ''} ${locked && value === 'aziz' ? 'cursor-not-allowed opacity-50' : ''}`}>
                  <input type="radio" name="az-mode" className="mt-1" checked={mode === value} disabled={locked && value === 'aziz'} onChange={() => { setMode(value); setDirty(true); }} />
                  <span><span className="block font-medium">{title}</span><span className="text-xs text-muted-foreground">{note}</span></span>
                </label>
              ))}
            </fieldset>
            {own && (
              <div className="space-y-2 rounded-lg border p-2.5">
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="space-y-1.5"><Label htmlFor="az-courier">Courier</Label>
                    <Input id="az-courier" list="az-couriers" value={parcel.provider} disabled={locked && !!preview.courier?.provider} onChange={(e) => change({ provider: e.target.value })} />
                    <datalist id="az-couriers">{(preview.couriers ?? []).map((c) => <option key={c} value={c} />)}</datalist></div>
                  <div className="space-y-1.5"><Label htmlFor="az-parcel">Parcel ID</Label>
                    <Input id="az-parcel" value={parcel.consignment_id} disabled={locked} onChange={(e) => change({ consignment_id: e.target.value })} /></div>
                  <div className="space-y-1.5"><Label htmlFor="az-tracking">Tracking code</Label>
                    <Input id="az-tracking" value={parcel.tracking_code} disabled={locked} placeholder="Optional" onChange={(e) => change({ tracking_code: e.target.value })} /></div>
                </div>
                <p className="text-xs text-muted-foreground">আপনার কুরিয়ার টাকা তুলে আপনাকে দেবে, রিটার্নও আপনার কাছে আসবে। কুরিয়ার যেন আজিজ বাজার থেকে পার্সেল পিকআপ করে তা নিশ্চিত করুন। আজিজ বাজার হ্যান্ডওভার করার পর প্রিপেইডের টাকা ফেরত পাওয়া যাবে না।</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label htmlFor="az-amount">{preview.amount_type === 'customer_total' ? 'Total the customer pays (with delivery)' : 'Item amount (without delivery)'}</Label>
                <Input id="az-amount" type="number" min={0} value={amount} onChange={(e) => { setAmount(e.target.value); setDirty(true); }} /></div>
              <div className="space-y-1.5"><Label htmlFor="az-paid">Already paid to you</Label>
                <Input id="az-paid" type="number" min={0} value={paid} onChange={(e) => { setPaid(e.target.value); setDirty(true); }} /></div>
            </div>
            <div className="space-y-1.5"><Label htmlFor="az-notes">Delivery instructions (optional)</Label><Textarea id="az-notes" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            {preview.preview?.money && <Money money={preview.preview.money} />}
            {[...preview.errors, ...(preview.preview?.problems ?? []).map((p) => p.message)].map((m) => <p key={m} className="text-destructive">{azBangla(m)}</p>)}
            {preview.risk && (
              <p className="rounded-md border p-2">Customer record: <strong>{preview.risk.level ?? 'unknown'}</strong>
                {preview.risk.couriers && ` · couriers ${preview.risk.couriers.delivered}/${preview.risk.couriers.total} delivered`}
                {preview.risk.aziz_bazar && ` · Aziz Bazar ${preview.risk.aziz_bazar.delivered} delivered, ${preview.risk.aziz_bazar.returned} returned`}</p>
            )}
          </div>
        )}
        <DialogFooter className="gap-2">
          {dirty && <Button variant="outline" disabled={busy} onClick={() => void check(false)}>Check again</Button>}
          <Button disabled={busy || dirty || !preview?.preview?.can_place} onClick={() => void send()}>{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Confirm and send</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { start: () => void check(true), busy, dialog };
}
