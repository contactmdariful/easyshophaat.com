import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { format } from '@/lib/bdDate';
import { useAzAction, useAzStatus, type AzRules, type AzStatus, type PriceMode } from '@/lib/azizbazar';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const taka = (n: number | undefined) => `৳${Number(n ?? 0).toLocaleString('en-IN')}`;
const when = (v: string) => format(new Date(v), 'dd MMM, h:mm a');

/** Aziz Bazar reseller API: the key, the price rule and instant updates. */
export default function AzizBazarSettings() {
  const { data, isLoading, error } = useAzStatus();
  const save = useAzAction<AzStatus>('save');
  const hook = useAzAction<AzStatus>('webhook');
  const sync = useAzAction<{ products: number; orders: number; errors: string[] }>('sync');
  const [key, setKey] = useState('');
  const [rules, setRules] = useState<AzRules | null>(null);
  useEffect(() => { if (data) setRules((r) => r ?? data.rules); }, [data]);

  if (error) return <p className="text-sm text-destructive">{errText(error)}</p>;
  if (isLoading || !data || !rules) return <Loader2 className="h-5 w-5 animate-spin" />;
  const markup = rules.price_mode === 'markup_percent' || rules.price_mode === 'markup_fixed';

  const run = async <T,>(p: Promise<T>, done: string) => {
    try { await p; toast.success(done); return true; } catch (e) { toast.error(errText(e)); return false; }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">API key
            {data.has_key ? <Badge variant={data.me ? 'default' : 'destructive'}>{data.me ? 'Connected' : 'Not working'}</Badge> : <Badge variant="secondary">Not set</Badge>}
          </CardTitle>
          <CardDescription>Aziz Bazar reseller panel → API &amp; integrations → Create API key (needs an active Premium plan). The key is stored encrypted and never shown again.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={async (e) => { e.preventDefault(); if (await run(save.mutateAsync({ ...rules, api_key: key }), 'API key saved')) setKey(''); }}>
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="az-key">{data.has_key ? `New key (current: ${data.key_hint})` : 'API key'}</Label>
              <Input id="az-key" type="password" autoComplete="off" placeholder="rsk_…" value={key} onChange={(e) => setKey(e.target.value)} />
            </div>
            <Button type="submit" disabled={save.isPending || !key.trim()}>{save.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Save &amp; test</Button>
            {data.has_key && <Button type="button" variant="outline" disabled={save.isPending} onClick={() => { if (window.confirm('Remove the API key? Syncing and order sending will stop.')) void run(save.mutateAsync({ remove_key: true }), 'API key removed'); }}>Remove</Button>}
          </form>
          {data.error && <p className="text-sm text-destructive">{data.error}</p>}
          {data.me && (
            <dl className="grid grid-cols-2 gap-3 rounded-md border p-3 text-sm sm:grid-cols-4">
              <div><dt className="text-muted-foreground">Business</dt><dd className="font-medium">{data.me.business_name}</dd></div>
              <div><dt className="text-muted-foreground">Plan</dt><dd className="font-medium">{data.me.plan?.name ?? '—'}</dd></div>
              <div><dt className="text-muted-foreground">Prepaid balance</dt><dd className="font-medium">{taka(data.me.balances?.prepaid)}</dd></div>
              <div><dt className="text-muted-foreground">Withdrawable</dt><dd className="font-medium">{taka(data.me.balances?.withdrawable)}</dd></div>
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Selling price</CardTitle>
          <CardDescription>Used for imported products. A price you change on a product is kept, unless it falls below Aziz Bazar's minimum.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Price rule</Label>
              <Select value={rules.price_mode} onValueChange={(v) => setRules({ ...rules, price_mode: v as PriceMode })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="suggested">Aziz Bazar's suggested price</SelectItem>
                  <SelectItem value="retail">Aziz Bazar's shop price</SelectItem>
                  <SelectItem value="markup_percent">My cost + percent</SelectItem>
                  <SelectItem value="markup_fixed">My cost + fixed amount</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {markup && (
              <div className="space-y-1.5">
                <Label htmlFor="az-markup">{rules.price_mode === 'markup_percent' ? 'Markup (%)' : 'Markup (৳)'}</Label>
                <Input id="az-markup" type="number" min={0} value={rules.price_value} onChange={(e) => setRules({ ...rules, price_value: Number(e.target.value) })} />
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Switch id="az-auto" checked={rules.auto_new} onCheckedChange={(v) => setRules({ ...rules, auto_new: v })} />
            <Label htmlFor="az-auto">Import new Aziz Bazar products automatically (as drafts)</Label>
          </div>
          <Button disabled={save.isPending} onClick={() => void run(save.mutateAsync({ ...rules }), 'Saved')}>Save</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sync</CardTitle>
          <CardDescription>Instant updates send stock and price changes within about a minute. Orders are also checked every 5 minutes and stock every 15.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>Instant updates: <strong>{data.webhook.connected ? 'On' : 'Off'}</strong>{data.webhook.last_event_at && ` · last message ${when(data.webhook.last_event_at)}`}</p>
          <p className="break-all text-muted-foreground">{data.webhook.url}</p>
          <p>{data.imported} imported product(s) · {data.open_orders} open order(s){data.last_sync && ` · last sync ${when(data.last_sync.at)}`}</p>
          {data.last_sync?.errors?.length ? <ul className="text-destructive">{data.last_sync.errors.map((e) => <li key={e}>{e}</li>)}</ul> : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!data.has_key || hook.isPending} onClick={() => void run(hook.mutateAsync({}), 'Instant updates are on')}>{data.webhook.connected ? 'Reconnect' : 'Turn on'} instant updates</Button>
            <Button variant="outline" disabled={!data.has_key || sync.isPending} onClick={() => void run(sync.mutateAsync({}), 'Sync finished')}>
              <RefreshCw className={`mr-1.5 h-4 w-4 ${sync.isPending ? 'animate-spin' : ''}`} />Sync now
            </Button>
            <Button asChild disabled={!data.has_key}><Link to="/admin/aziz-bazar">Import products</Link></Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
