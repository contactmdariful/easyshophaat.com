import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { AZ_STAGE, azCall, type AzOrderView, type AzPreview } from '@/lib/azizbazar';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const MONEY: [string, string][] = [['customer_pays', 'Customer pays'], ['your_cost', 'Your cost'], ['delivery', 'Delivery'], ['packaging', 'Packaging'], ['your_profit', 'Your profit'], ['prepaid_reserved', 'Held from prepaid']];

function Money({ money }: { money: Record<string, unknown> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
      {MONEY.filter(([k]) => typeof money[k] === 'number').map(([k, label]) => (
        <div key={k} className="flex justify-between gap-2"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">৳{money[k] as number}</dd></div>
      ))}
    </dl>
  );
}

/** Send this order's Aziz Bazar items to Aziz Bazar and follow them. Renders nothing for other orders. */
export default function AzizBazarOrderCard({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const key = ['azizbazar', 'order', orderId];
  const { data } = useQuery({ queryKey: key, queryFn: () => azCall<AzOrderView>('order', { order_id: orderId }), retry: false });
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<AzPreview | null>(null);
  const [amount, setAmount] = useState('');
  const [paid, setPaid] = useState('');
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  if (!data || (!data.has_items && !data.sent)) return null;
  const sent = data.sent;
  const canSend = !sent || sent.unconfirmed || sent.stage === 'cancelled';
  const open_ = sent && !['delivered', 'returned', 'cancelled'].includes(sent.stage ?? '');

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast.error(errText(e)); } finally {
      setBusy(false);
      void qc.invalidateQueries({ queryKey: key });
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

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg"><Send className="h-4 w-4" />Aziz Bazar
          {sent && <Badge variant={sent.stage === 'cancelled' || sent.unconfirmed ? 'destructive' : 'secondary'}>{sent.unconfirmed ? 'Not confirmed' : AZ_STAGE[sent.stage ?? ''] ?? sent.stage}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <ul>{data.lines.map((l, i) => <li key={i}>{l.name} × {l.quantity}</li>)}</ul>
        {data.mixed && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-900">This order also has your own products. They travel as a separate parcel, so check that the customer is not charged delivery twice. Update this order's status yourself.</p>}
        {sent?.number && <p><strong>{sent.number}</strong>{sent.courier && ` · ${sent.courier}`}{sent.tracking_code && ` · Tracking ${sent.tracking_code}`}</p>}
        {sent?.money && <Money money={sent.money} />}
        {sent?.cancel_requested && sent.stage !== 'cancelled' && <p className="text-amber-700">Cancellation requested. Aziz Bazar's team will decide.</p>}
        {sent?.error && <p className="text-destructive">{sent.error}</p>}
        {sent?.notes.length ? <ul className="space-y-1 rounded-md border p-2">{sent.notes.map((n, i) => <li key={i}><strong>{n.from === 'aziz_bazar' ? 'Aziz Bazar' : 'You'}:</strong> {n.text}</li>)}</ul> : null}
        <div className="flex flex-wrap gap-2">
          {canSend && data.has_items && <Button size="sm" disabled={busy} onClick={() => void check(true)}>{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Send to Aziz Bazar</Button>}
          {sent && <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => azCall('order_refresh', { order_id: orderId }))}>Refresh status</Button>}
          {open_ && !sent.unconfirmed && !sent.cancel_requested && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => { if (window.confirm(data.mixed ? 'Cancel this order at Aziz Bazar?' : 'Cancel this order at Aziz Bazar? The shop order is also marked Cancelled.')) void act(async () => { const r = await azCall<AzOrderView>('order_cancel', { order_id: orderId }); toast.success(r.result === 'cancelled' ? 'Cancelled at Aziz Bazar' : 'Cancellation requested'); }); }}>Cancel there</Button>
          )}
        </div>
        {open_ && !sent.unconfirmed && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { await azCall('order_note', { order_id: orderId, text: message }); setMessage(''); toast.success('Message sent'); }); }}>
            <Input aria-label="Message to Aziz Bazar" placeholder="Message Aziz Bazar about this order" value={message} onChange={(e) => setMessage(e.target.value)} />
            <Button type="submit" size="sm" variant="outline" disabled={busy || !message.trim()}>Send</Button>
          </form>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Send to Aziz Bazar</DialogTitle>
            <DialogDescription>Aziz Bazar calls the customer, ships the parcel and collects the money.</DialogDescription>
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
    </Card>
  );
}
