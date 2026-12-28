import { Suspense, useRef } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import Layout from '@/components/layout/Layout';
import SEOHead from '@/components/common/SEOHead';
import { Button } from '@/components/ui/button';
import { useCart } from '@/contexts/CartContext';
import { useCheckoutStyle } from '@/hooks/useCheckoutStyle';
import { lazyWithRetry } from '@/lib/lazyWithRetry';

const CheckoutModal = lazyWithRetry(() => import('@/components/checkout/CheckoutModal'));
const spinner = <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

/** /checkout: the order form on its own page when Settings → Checkout says so; otherwise the cart, as before. */
export default function CheckoutRoute() {
  const { data: style, isLoading } = useCheckoutStyle();
  const { items } = useCart();
  // The cart empties the moment an order is placed, just before the success page opens: keep the form mounted.
  const hadItems = useRef(false);
  if (items.length > 0) hadItems.current = true;

  if (isLoading) return <Layout hideMobileNav>{spinner}</Layout>;
  if (style !== 'page') return <Navigate to="/cart" replace />;
  return (
    <Layout hideMobileNav>
      <SEOHead title="Checkout" description="Checkout" canonicalPath="/checkout" noindex />
      <div className="container mx-auto max-w-5xl px-3 py-5 sm:px-6 md:py-8">
        <h1 className="mb-4 font-bangla text-2xl font-bold md:text-3xl">অর্ডার কনফার্ম করুন</h1>
        {!hadItems.current && items.length === 0 ? (
          <div className="rounded-2xl border bg-card p-10 text-center font-bangla">
            <p className="mb-4 text-muted-foreground">আপনার কার্ট খালি।</p>
            <Button asChild><Link to="/shop">কেনাকাটা করুন</Link></Button>
          </div>
        ) : (
          <Suspense fallback={spinner}><CheckoutModal inline fullPage inlineActive /></Suspense>
        )}
      </div>
    </Layout>
  );
}
