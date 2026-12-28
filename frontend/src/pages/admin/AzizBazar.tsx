import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import AdminLayout from '@/components/admin/AdminLayout';
import AdminPageHeader from '@/components/admin/AdminPageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { azCall, importInBatches, type AzBrowse } from '@/lib/azizbazar';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

export default function AdminAzizBazar() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [inStock, setInStock] = useState(false);
  const [publish, setPublish] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<null | { done: number; total: number }>(null);
  const [failed, setFailed] = useState<{ id: string; error: string }[]>([]);
  const [categories, setCategories] = useState<AzBrowse['categories']>([]);
  useEffect(() => { const t = setTimeout(() => { setSearch(text.trim()); setPage(1); }, 400); return () => clearTimeout(t); }, [text]);

  const filter = { search, category: category === 'all' ? '' : category, in_stock: inStock };
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['azizbazar', 'browse', page, filter],
    queryFn: () => azCall<AzBrowse>('browse', { ...filter, page, per_page: 40, with_categories: categories.length === 0 }),
    placeholderData: keepPreviousData,
  });
  useEffect(() => { if (data?.categories.length) setCategories(data.categories); }, [data]);

  const items = data?.items ?? [];
  const allOnPage = items.length > 0 && items.every((i) => picked.has(i.id));
  const toggle = (ids: string[], on: boolean) => setPicked((p) => { const n = new Set(p); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });
  const busy = progress !== null;

  const run = async (ids: string[]) => {
    setFailed([]);
    setProgress({ done: 0, total: ids.length });
    try {
      const r = await importInBatches(ids, publish, (done) => setProgress({ done, total: ids.length }));
      setFailed(r.failed);
      toast.success(`${r.created} imported, ${r.updated} updated${r.failed.length ? `, ${r.failed.length} failed` : ''}`);
      setPicked(new Set());
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setProgress(null);
      void qc.invalidateQueries({ queryKey: ['azizbazar'] });
    }
  };

  /** Every product that matches the current filter, all pages. */
  const importAll = async () => {
    if (!window.confirm(`Import all ${data?.meta.total ?? ''} matching products${publish ? ' and publish them' : ' as drafts'}?`)) return;
    setProgress({ done: 0, total: data?.meta.total ?? 0 });
    try {
      const ids: string[] = [];
      for (let p = 1; ; p++) {
        const res = await azCall<AzBrowse>('browse', { ...filter, page: p, per_page: 100 });
        ids.push(...res.items.map((i) => i.id));
        if (!res.meta.has_more) break;
      }
      await run(ids);
    } catch (e) {
      toast.error(errText(e));
      setProgress(null);
    }
  };

  return (
    <AdminLayout>
      <AdminPageHeader title="Aziz Bazar Products" description="Bring Aziz Bazar reseller products into your shop. Stock and prices then stay in sync by themselves." />
      {error ? (
        <Card><CardContent className="space-y-3 p-4"><p className="text-sm text-destructive">{errText(error)}</p>
          <Button asChild variant="outline"><Link to="/admin/settings?tab=azizbazar">Open Aziz Bazar API settings</Link></Button></CardContent></Card>
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-end gap-3 p-4">
              <div className="min-w-48 flex-1 space-y-1.5"><Label htmlFor="az-search">Search name or SKU</Label><Input id="az-search" value={text} onChange={(e) => setText(e.target.value)} /></div>
              <div className="w-56 space-y-1.5"><Label>Category</Label>
                <Select value={category} onValueChange={(v) => { setCategory(v); setPage(1); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="all">All categories</SelectItem>{categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name} ({c.count})</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2 pb-2"><Switch id="az-stock" checked={inStock} onCheckedChange={(v) => { setInStock(v); setPage(1); }} /><Label htmlFor="az-stock">In stock only</Label></div>
              <div className="flex items-center gap-2 pb-2"><Switch id="az-publish" checked={publish} onCheckedChange={setPublish} /><Label htmlFor="az-publish">Publish on import</Label></div>
            </CardContent>
          </Card>
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={busy || picked.size === 0} onClick={() => void run([...picked])}>Import selected ({picked.size})</Button>
            <Button variant="outline" disabled={busy || !data?.meta.total} onClick={() => void importAll()}>Import all {data?.meta.total ?? ''}</Button>
            {progress && <span role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{progress.done} of {progress.total} done. Keep this page open.</span>}
          </div>
          {failed.length > 0 && <ul className="text-sm text-destructive">{failed.slice(0, 10).map((f) => <li key={f.id}>{items.find((i) => i.id === f.id)?.name ?? f.id}: {f.error}</li>)}</ul>}
          {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : (
            <Card>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead className="w-10"><Checkbox aria-label="Select this page" checked={allOnPage} onCheckedChange={(v) => toggle(items.map((i) => i.id), v === true)} /></TableHead>
                    <TableHead>Product</TableHead><TableHead className="text-right">Your cost</TableHead><TableHead className="text-right">Sell price</TableHead><TableHead className="text-right">Stock</TableHead><TableHead>In your shop</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {items.length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No products found</TableCell></TableRow>}
                    {items.map((i) => (
                      <TableRow key={i.id}>
                        <TableCell><Checkbox aria-label={`Select ${i.name}`} checked={picked.has(i.id)} onCheckedChange={(v) => toggle([i.id], v === true)} /></TableCell>
                        <TableCell><div className="flex min-w-56 items-center gap-3">
                          {i.image && <img src={i.image} alt="" loading="lazy" className="h-12 w-12 rounded border object-cover" />}
                          <div><p className="font-medium">{i.name}</p><p className="text-xs text-muted-foreground">{i.sku}{i.variants > 0 && ` · ${i.variants} variants`}</p></div>
                        </div></TableCell>
                        <TableCell className="text-right">৳{i.cost}</TableCell>
                        <TableCell className="text-right">৳{i.price ?? i.sell_price}</TableCell>
                        <TableCell className="text-right">{!i.in_stock ? <Badge variant="destructive">Sold out</Badge> : i.stock ?? 'Available'}</TableCell>
                        <TableCell>{i.product_id ? <Link to={`/admin/products/${i.product_id}/edit`} className="text-primary hover:underline">{i.published ? 'Published' : 'Draft'}</Link> : <span className="text-muted-foreground">Not imported</span>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
          <div className="flex items-center justify-end gap-2 text-sm">
            <Button variant="outline" size="sm" disabled={page <= 1 || isFetching} onClick={() => setPage(page - 1)}>Previous</Button>
            <span>Page {page} of {data?.meta.total_pages || 1}</span>
            <Button variant="outline" size="sm" disabled={!data?.meta.has_more || isFetching} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </>
      )}
    </AdminLayout>
  );
}
