import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { azCall, type AzOrderView, type AzPreview } from '@/lib/azizbazar';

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
  const extra = () => ({ order_id: orderId, amount, customer_paid: paid, notes });
  const check = (first: boolean) => act(async () => {
    const r = await azCall<AzPreview>('order_preview', first ? { order_id: orderId } : extra());
    setPreview(r); setAmount(String(r.amount)); setPaid(String(r.customer_paid)); setDirty(false); setOpen(true);
  });
  const send = () => act(async () => {
    const r = await azCall<AzOrderView>('order_send', extra());
    toast.success(`Sent to Aziz Bazar: ${r.sent?.number ?? ''}`);
    setOpen(false);
  });

  const dialog = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Send to Aziz Bazar</DialogTitle>
          <DialogDescription>Aziz Bazar calls the customer, ships the parcel with its own booking and collects the money. Do not use this for a parcel you have already booked yourself.</DialogDescription>
        </DialogHeader>
        {preview && (
          <div className="space-y-3 text-sm">
            {preview.mixed && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-900">Only the Aziz Bazar items are sent. Aziz Bazar adds its delivery charge on top of the item amount below.</p>}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label htmlFor="az-amount">{preview.amount_type === 'customer_total' ? 'Total the customer pays (with delivery)' : 'Item amount (without delivery)'}</Label>
                <Input id="az-amount" type="number" min={0} value={amount} onChange={(e) => { setAmount(e.target.value); setDirty(true); }} /></div>
              <div className="space-y-1.5"><Label htmlFor="az-paid">Already paid to you</Label>
                <Input id="az-paid" type="number" min={0} value={paid} onChange={(e) => { setPaid(e.target.value); setDirty(true); }} /></div>
            </div>
            <div className="space-y-1.5"><Label htmlFor="az-notes">Delivery instructions (optional)</Label><Textarea id="az-notes" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            {preview.preview?.money && <Money money={preview.preview.money} />}
            {[...preview.errors, ...(preview.preview?.problems ?? []).map((p) => p.message)].map((m) => <p key={m} className="text-destructive">{m}</p>)}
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
