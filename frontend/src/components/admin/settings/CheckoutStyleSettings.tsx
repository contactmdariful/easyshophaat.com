import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { useCheckoutStyle, type CheckoutStyle } from '@/hooks/useCheckoutStyle';
import { SITE_SETTINGS_QUERY_KEY } from '@/hooks/useSiteSettingsAll';

const OPTIONS: { value: CheckoutStyle; title: string; text: string }[] = [
  { value: 'popup', title: 'Popup', text: 'The order form opens over the page the customer is on.' },
  { value: 'page', title: 'Full page', text: 'The order form opens on its own page (/checkout).' },
];

export default function CheckoutStyleSettings() {
  const qc = useQueryClient();
  const { data: style, isLoading } = useCheckoutStyle();
  const save = useMutation({
    mutationFn: async (next: CheckoutStyle) => {
      const value = { style: next } as unknown as Json;
      const { data: existing, error: readError } = await supabase.from('site_settings').select('id').eq('key', 'checkout_config').maybeSingle();
      if (readError) throw readError;
      const { error } = existing
        ? await supabase.from('site_settings').update({ value }).eq('key', 'checkout_config')
        : await supabase.from('site_settings').insert({ key: 'checkout_config', value });
      if (error) throw error;
    },
    onSuccess: () => { toast.success('Saved'); return qc.invalidateQueries({ queryKey: SITE_SETTINGS_QUERY_KEY }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not save'),
  });

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>Checkout style</CardTitle>
        <CardDescription>How customers place an order. Landing pages keep their own built-in form.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {OPTIONS.map((o) => (
          <button key={o.value} type="button" aria-pressed={style === o.value} disabled={isLoading || save.isPending} onClick={() => save.mutate(o.value)}
            className={`rounded-xl border-2 p-4 text-left transition-colors ${style === o.value ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'}`}>
            <span className="block font-semibold">{o.title}</span>
            <span className="block text-sm text-muted-foreground">{o.text}</span>
          </button>
        ))}
      </CardContent>
    </Card>
  );
}
