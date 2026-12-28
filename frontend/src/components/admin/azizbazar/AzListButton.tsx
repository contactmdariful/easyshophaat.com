import { Loader2, Send } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AZ_STAGE, type AzListState } from '@/lib/azizbazar';
import { useAzSend } from './AzSend';

const WHY = { booked: 'Aziz Bazar item · courier already booked', closed: 'Aziz Bazar item · status does not allow sending' };

/** "Send to Aziz Bazar" in the orders list, so staff need not open the order. */
export default function AzListButton({ orderId, info }: { orderId: string; info?: AzListState }) {
  if (!info) return null;
  if (info.state === 'sent') return <Badge variant="secondary" className="mt-1.5" title={AZ_STAGE[info.stage ?? ''] ?? undefined}>Sent to Aziz · {info.number}</Badge>;
  if (info.state !== 'send') return <div className="mt-1.5 max-w-[11rem] text-xs text-muted-foreground">{WHY[info.state]}</div>;
  return <SendButton orderId={orderId} />;
}

function SendButton({ orderId }: { orderId: string }) {
  const { start, busy, dialog } = useAzSend(orderId);
  return (
    <>
      <Button size="sm" variant="outline" disabled={busy} onClick={start} className="mt-1.5 h-7 gap-1 whitespace-nowrap border-primary px-2 text-xs text-primary">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}Send to Aziz Bazar
      </Button>
      {dialog}
    </>
  );
}
