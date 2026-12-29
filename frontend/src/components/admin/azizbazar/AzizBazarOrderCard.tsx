import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { AZ_STAGE, azCall, type AzOrderView } from '@/lib/azizbazar';
import { errText, Money, useAzSend } from './AzSend';

/** Send this order's Aziz Bazar items to Aziz Bazar and follow them. Renders nothing for other orders. */
export default function AzizBazarOrderCard({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  const key = ['azizbazar', 'order', orderId];
  const { data } = useQuery({ queryKey: key, queryFn: () => azCall<AzOrderView>('order', { order_id: orderId }), retry: false });
  const [message, setMessage] = useState('');
  const [acting, setBusy] = useState(false);
  const azSend = useAzSend(orderId);
  const busy = acting || azSend.busy;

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
        {sent?.self_booked && <p className="rounded-md border p-2">Your courier booking · Parcel ID <strong>{sent.parcel_id}</strong>. Aziz Bazar packs and hands it over; update and collect through your courier.</p>}
        {sent?.money && <Money money={sent.money} />}
        {sent?.cancel_requested && sent.stage !== 'cancelled' && <p className="text-amber-700">Cancellation requested. Aziz Bazar's team will decide.</p>}
        {sent?.error && <p className="text-destructive">{sent.error}</p>}
        {sent?.notes.length ? <ul className="space-y-1 rounded-md border p-2">{sent.notes.map((n, i) => <li key={i}><strong>{n.from === 'aziz_bazar' ? 'Aziz Bazar' : 'You'}:</strong> {n.text}</li>)}</ul> : null}
        <div className="flex flex-wrap gap-2">
          {canSend && data.has_items && <Button size="sm" disabled={busy} onClick={azSend.start}>{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Send to Aziz Bazar</Button>}
          {sent && <Button size="sm" variant="outline" disabled={busy} onClick={() => void act(() => azCall('order_refresh', { order_id: orderId }))}>Refresh status</Button>}
          {open_ && !sent.unconfirmed && !sent.cancel_requested && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => { if (window.confirm(sent.self_booked ? 'Cancel this order at Aziz Bazar? Your courier booking is not cancelled; cancel it with your courier. Money comes back to prepaid only if the parcel has not been handed over.' : data.mixed ? 'Cancel this order at Aziz Bazar?' : 'Cancel this order at Aziz Bazar? The shop order is also marked Cancelled.')) void act(async () => { const r = await azCall<AzOrderView>('order_cancel', { order_id: orderId }); toast.success(r.result === 'cancelled' ? 'Cancelled at Aziz Bazar' : 'Cancellation requested'); }); }}>Cancel there</Button>
          )}
        </div>
        {open_ && !sent.unconfirmed && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { await azCall('order_note', { order_id: orderId, text: message }); setMessage(''); toast.success('Message sent'); }); }}>
            <Input aria-label="Message to Aziz Bazar" placeholder="Message Aziz Bazar about this order" value={message} onChange={(e) => setMessage(e.target.value)} />
            <Button type="submit" size="sm" variant="outline" disabled={busy || !message.trim()}>Send</Button>
          </form>
        )}
      </CardContent>

      {azSend.dialog}
    </Card>
  );
}
