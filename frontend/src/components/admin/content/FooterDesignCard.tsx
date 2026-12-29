import { useEffect, useRef, useState } from 'react';
import { Loader2, RotateCcw, Save, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PUBLIC_IMAGE_CACHE_CONTROL } from '@/lib/publicImageCache';
import { prepareImageUpload } from '@/lib/prepareImageUpload';
import { DEFAULT_FOOTER_DESIGN, parseFooterDesign, type FooterDesign } from '@/lib/footerDesign';
import { useFooterSettings, useUpdateFooterSettings } from '@/hooks/useFooterSettings';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

const TOGGLES: [keyof FooterDesign, string][] = [
  ['showSocial', 'Social links'], ['showContact', 'Contact cards'], ['showPayment', 'Payment methods'],
];

/** What the footer shows: sections, the optional payment image and the cookie link. Colours follow the site theme. */
export default function FooterDesignCard() {
  const { data: settings, isLoading, isLoadingError } = useFooterSettings();
  const update = useUpdateFooterSettings();
  const [d, setD] = useState<FooterDesign>(DEFAULT_FOOTER_DESIGN);
  const [img, setImg] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (settings) { setD(parseFooterDesign(settings.design)); setImg(settings.payment_image_url || ''); }
  }, [settings]);

  const set = <K extends keyof FooterDesign>(k: K, v: FooterDesign[K]) => setD((p) => ({ ...p, [k]: v }));

  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) { toast.error('Please choose an image file'); return; }
    if (f.size > 3 * 1024 * 1024) { toast.error('Maximum file size is 3MB'); return; }
    setBusy(true);
    try {
      const prepared = await prepareImageUpload(f);
      const path = `footer/payments-${Date.now()}.webp`;
      const { error } = await supabase.storage.from('branding').upload(path, prepared, { upsert: true, cacheControl: PUBLIC_IMAGE_CACHE_CONTROL, contentType: 'image/webp' });
      if (error) throw error;
      setImg(supabase.storage.from('branding').getPublicUrl(path).data.publicUrl);
      toast.success('Image uploaded. Press Save to publish it.');
    } catch (e: any) { toast.error(e?.message || 'Upload failed'); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  };

  const save = async () => {
    // Saving the untouched defaults would replace the stored footer design.
    if (isLoadingError) { toast.error('Saved footer design could not be loaded. Reload the page first.'); return; }
    try { await update.mutateAsync({ design: JSON.stringify(d), payment_image_url: img || null }); toast.success('Footer design saved'); }
    catch { toast.error('Failed to save'); }
  };

  if (isLoading) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Footer Design</CardTitle>
        <CardDescription>What to show and the payment methods. Colours follow Settings → Theme. The footer updates after you save.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        <div className="space-y-4">
          <h3 className="font-medium">Payment image (optional)</h3>
          {img && <img src={img} alt="Payment methods" style={{ height: Math.min(d.payImgH, 40) }} className="w-auto max-w-full rounded border bg-white object-contain p-1" />}
          <div className="flex flex-wrap items-center gap-2">
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />
            <Button type="button" variant="outline" disabled={busy} onClick={() => file.current?.click()}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}Upload image
            </Button>
            {img && <Button type="button" variant="ghost" onClick={() => setImg('')}><RotateCcw className="mr-2 h-4 w-4" />Remove image</Button>}
          </div>
          <Input value={img} onChange={(e) => setImg(e.target.value)} placeholder="Or paste an image link (empty = show the names)" />
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label>Image height on desktop: {d.payImgH}px</Label>
              <input type="range" min={24} max={120} value={d.payImgH} onChange={(e) => set('payImgH', +e.target.value)} className="w-full" /></div>
            <div className="space-y-2"><Label>Image height on mobile: {d.payImgHM}px</Label>
              <input type="range" min={16} max={80} value={d.payImgHM} onChange={(e) => set('payImgHM', +e.target.value)} className="w-full" /></div>
          </div>
        </div>

        <div className="space-y-4">
          <h3 className="font-medium">Show / hide</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {TOGGLES.map(([k, label]) => (
              <label key={k} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
                <span>{label}</span><Switch checked={d[k] as boolean} onCheckedChange={(v) => set(k, v as never)} />
              </label>
            ))}
          </div>
          <div className="space-y-2 sm:max-w-sm">
            <Label>Cookie / ad preferences link text</Label>
            <Input value={d.cookieLabel} onChange={(e) => set('cookieLabel', e.target.value)} placeholder="Leave empty to hide the link" />
            <p className="text-xs text-muted-foreground">Shown next to the copyright line. It opens the advertising preferences page.</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button onClick={save} disabled={update.isPending}><Save className="mr-2 h-4 w-4" />Save design</Button>
          <Button type="button" variant="outline" onClick={() => { setD(DEFAULT_FOOTER_DESIGN); setImg(''); }}><RotateCcw className="mr-2 h-4 w-4" />Reset to default design</Button>
        </div>
      </CardContent>
    </Card>
  );
}
