import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, Copy, FileText, MessageCircle, ShoppingBag, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import Confetti from '@/components/common/Confetti';
import { supabase } from '@/integrations/supabase/client';
import { getOptimizedImageUrl } from '@/lib/imageUtils';
import { cn, getPublicOrigin } from '@/lib/utils';
import AfterOrderOffer, { type AddedToOrder } from './AfterOrderOffer';

interface OrderItem {
  productId?: string;
  productName: string;
  size: string;
  quantity: number;
  price: number;
}

interface OrderSuccessViewProps {
  orderNumber: string;
  orderId?: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  items?: OrderItem[];
  subtotal?: number;
  shippingCost?: number;
  total?: number;
  shippingZone?: 'inside_dhaka' | 'outside_dhaka';
}

const OrderSuccessView = ({
  orderNumber,
  orderId,
  customerName,
  customerPhone,
  customerAddress,
  items: initialItems = [],
  subtotal: initialSubtotal = 0,
  shippingCost = 0,
  total: initialTotal = 0,
  shippingZone = 'inside_dhaka'
}: OrderSuccessViewProps) => {
  // Products added from the "একই ডেলিভারিতে" offer change what this page shows.
  const [extra, setExtra] = useState<{ items: OrderItem[]; subtotal: number; total: number } | null>(null);
  const items = extra ? [...initialItems, ...extra.items] : initialItems;
  const subtotal = extra?.subtotal ?? initialSubtotal;
  const total = extra?.total ?? initialTotal;
  const onAdded = (r: AddedToOrder) => setExtra((x) => ({
    items: [...(x?.items || []), { productName: r.productName, size: '', quantity: 1, price: r.unitPrice }],
    subtotal: r.subtotal, total: r.total,
  }));
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const [more, setMore] = useState(false); // phones: delivery details and next steps are folded
  const productIds = items.map((i) => i.productId).filter((id): id is string => !!id);
  const { data: photos } = useQuery({
    queryKey: ['order-success-photos', productIds.join()],
    queryFn: async () => {
      const { data } = await supabase.from('products').select('id,images:product_images(image_url,sort_order)').in('id', productIds);
      const rows = (data ?? []) as unknown as { id: string; images: { image_url: string; sort_order: number | null }[] }[];
      return Object.fromEntries(rows.map((p) => [p.id, [...(p.images ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))[0]?.image_url]));
    },
    enabled: productIds.length > 0,
  });

  const estimatedDelivery = shippingZone === 'inside_dhaka' ? '১-২ দিন' : '২-৪ দিন';

  const handleCopyOrderNumber = () => {
    navigator.clipboard.writeText(orderNumber);
    setCopied(true);
    toast.success('কপি হয়েছে!');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleWhatsAppShare = () => {
    const message = `আমার অর্ডার নম্বর: ${orderNumber}। আমার অর্ডার সম্পর্কে জানতে চাই।`;
    window.location.assign(`https://wa.me/?text=${encodeURIComponent(message)}`); // no pop-ups in in-app browsers
  };

  const openInvoice = () => window.location.assign(`${getPublicOrigin()}/invoice/${encodeURIComponent(orderNumber)}${orderId ? `?k=${encodeURIComponent(orderId)}` : ''}`);
  const details = [['নাম', customerName], ['ফোন', customerPhone], ['ঠিকানা', customerAddress]].filter((d): d is [string, string] => !!d[1]);
  const steps = ['কল করে অর্ডার নিশ্চিত করব', 'কুরিয়ারে পাঠানো হবে', 'পণ্য হাতে পেয়ে টাকা দিন'];
  const outline = 'h-11 gap-2 border-primary text-primary md:flex-1';

  return (
    <>
      <Confetti duration={3000} pieceCount={60} />

      <div className="container mx-auto max-w-5xl px-3 py-3 font-bangla md:px-4 md:py-6">
        <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
          <header className="flex flex-col items-center gap-2 bg-secondary px-4 py-4 text-center text-secondary-foreground md:flex-row md:gap-4 md:px-6 md:text-left">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-green-600 text-white md:h-[52px] md:w-[52px]"><Check className="h-7 w-7" strokeWidth={3} /></span>
            <div className="flex-1">
              <h1 className="text-lg font-bold md:text-2xl">অর্ডার সফলভাবে গৃহীত হয়েছে!</h1>
              <p className="text-sm opacity-85">ধন্যবাদ। আমরা শীঘ্রই আপনাকে কল করব।</p>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-background px-3.5 py-2 text-foreground">
              <div className="text-left">
                <p className="text-xs text-muted-foreground">অর্ডার নম্বর</p>
                <p className="text-2xl font-extrabold leading-tight text-primary">{orderNumber}</p>
              </div>
              <button type="button" onClick={handleCopyOrderNumber} className="flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-sm text-primary">
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? 'কপি হয়েছে' : 'কপি'}
              </button>
            </div>
          </header>

          <div className="grid md:grid-cols-[1.25fr_1fr]">
            <div className="space-y-4 px-4 pt-3 md:px-6 md:py-5">
              <div className="flex items-center gap-3 rounded-xl bg-green-50 px-3.5 py-2.5 text-green-800 dark:bg-green-950/40 dark:text-green-300">
                <Truck className="h-5 w-5 shrink-0" />
                <p className="text-sm">আনুমানিক ডেলিভারি: <strong className="text-base">{estimatedDelivery}</strong></p>
              </div>
              <button type="button" aria-expanded={more} onClick={() => setMore((m) => !m)} className="flex w-full items-center justify-between text-sm font-bold md:hidden">
                ডেলিভারি তথ্য ও পরের ধাপ<ChevronDown className={cn('h-4 w-4 transition-transform', more && 'rotate-180')} />
              </button>
              <div className={cn('space-y-4 md:block', more ? 'block' : 'hidden')}>
                {details.length > 0 && (
                  <div>
                    <h2 className="mb-1.5 text-sm font-bold">ডেলিভারি তথ্য</h2>
                    <dl className="text-sm leading-7">
                      {details.map(([label, value]) => (
                        <div key={label} className="flex gap-2.5"><dt className="w-14 shrink-0 text-muted-foreground">{label}</dt><dd className="min-w-0 break-words font-semibold">{value}</dd></div>
                      ))}
                    </dl>
                  </div>
                )}
                <div>
                  <h2 className="mb-2 text-sm font-bold">এরপর কী হবে?</h2>
                  <ol className="flex flex-col gap-2 md:flex-row">
                    {steps.map((step, i) => (
                      <li key={step} className="flex flex-1 items-center gap-2 rounded-lg bg-muted px-2.5 py-2 text-[13px] leading-snug">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{['১', '২', '৩'][i]}</span>{step}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>

            <div className="px-4 py-3 md:border-l md:border-border md:bg-muted/30 md:px-6 md:py-5">
              {items.length > 0 ? (
                <>
                  <h2 className="mb-2.5 text-sm font-bold">অর্ডার সারাংশ</h2>
                  <ul className="max-h-56 space-y-2.5 overflow-y-auto">
                    {items.map((item, index) => {
                      const photo = item.productId ? photos?.[item.productId] : undefined;
                      return (
                        <li key={index} className="flex items-center gap-2.5">
                          {photo ? <img src={getOptimizedImageUrl(photo, 120)} alt="" width={44} height={44} className="h-11 w-11 shrink-0 rounded-md border object-cover" />
                            : <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-muted"><ShoppingBag className="h-4 w-4 text-muted-foreground" /></span>}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold">{item.productName}</p>
                            <p className="text-xs text-muted-foreground">{item.size ? `সাইজ: ${item.size} × ` : '× '}{item.quantity}</p>
                          </div>
                          <strong className="shrink-0 text-sm">৳{(item.price * item.quantity).toLocaleString()}</strong>
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : null}
              <div className="mt-2.5 space-y-1 text-sm">
                {subtotal > 0 && <div className="flex justify-between"><span>সাবটোটাল</span><span>৳{subtotal.toLocaleString()}</span></div>}
                {subtotal > 0 && <div className="flex justify-between"><span>ডেলিভারি চার্জ</span><span>৳{shippingCost.toLocaleString()}</span></div>}
                <div className="flex justify-between border-t border-border pt-1.5 text-xl font-extrabold"><span>মোট</span><span className="text-primary">৳{total.toLocaleString()}</span></div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 border-t border-border p-3 md:flex md:px-6 md:py-3.5">
            <Button onClick={() => navigate(`/track-order?order=${encodeURIComponent(orderNumber)}`)} className="col-span-2 h-11 gap-2 md:flex-[1.3]"><Truck className="h-4 w-4" />অর্ডার ট্র্যাক করুন</Button>
            <Button variant="outline" onClick={openInvoice} className={outline}><FileText className="h-4 w-4" />ইনভয়েস</Button>
            <Button variant="outline" onClick={handleWhatsAppShare} className={outline}><MessageCircle className="h-4 w-4" />WhatsApp</Button>
            <Button variant="outline" onClick={() => navigate('/shop')} className={cn(outline, 'col-span-2')}><ShoppingBag className="h-4 w-4" />আরও কেনাকাটা</Button>
          </div>
        </section>

        {orderId && (
          <div className="mt-4 empty:hidden">
            <AfterOrderOffer orderId={orderId} onAdded={onAdded}
              productIds={initialItems.map((i) => i.productId).filter((id): id is string => !!id)} />
          </div>
        )}
      </div>
    </>
  );
};

export default OrderSuccessView;
