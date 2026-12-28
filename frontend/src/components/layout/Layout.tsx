import { ReactNode, Suspense, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '@/contexts/CartContext';
import { useCheckoutStyle } from '@/hooks/useCheckoutStyle';
import Header from './Header';
import Footer from './Footer';
import IdleMount from '@/components/common/IdleMount';
import { lazyWithRetry } from '@/lib/lazyWithRetry';

// Non-critical UI — lazy chunk + idle-mounted so they don't block first paint.
const MobileBottomNav = lazyWithRetry(() => import('./MobileBottomNav'));
const WhatsAppFloatingButton = lazyWithRetry(() => import('@/components/common/WhatsAppFloatingButton'));
const ScrollToTopButton = lazyWithRetry(() => import('@/components/common/ScrollToTopButton'));
const CheckoutModal = lazyWithRetry(() => import('@/components/checkout/CheckoutModal'));

interface LayoutProps {
  children: ReactNode;
  hideMobileNav?: boolean;
  /** Phones: leave room under the footer for a fixed bar (the product page's order bar). */
  reserveBottomBar?: boolean;
}

const Layout = ({ children, hideMobileNav = false, reserveBottomBar = false }: LayoutProps) => {
  const { isCheckoutOpen, setCheckoutOpen } = useCart();
  const { data: checkoutStyle } = useCheckoutStyle();
  const navigate = useNavigate();
  const asPage = checkoutStyle === 'page';
  // "Full page" checkout: every "order" button still just asks for the checkout; here it becomes a visit to /checkout.
  useEffect(() => {
    if (!asPage || !isCheckoutOpen) return;
    setCheckoutOpen(false);
    navigate('/checkout');
  }, [asPage, isCheckoutOpen, setCheckoutOpen, navigate]);

  return (
    <div className={`flex min-h-screen flex-col bg-background ${reserveBottomBar ? 'pb-24 lg:pb-0' : ''}`}>
      <Header />
      {/* No custom pull-to-refresh: the phone browser's own pull-down reload works (owner, Dec 2026). */}
      <main className={`flex-1 lg:pb-0 ${hideMobileNav ? 'pb-0' : 'pb-28'}`}>
          {children}
        </main>
      <Footer />
      <IdleMount>
        <Suspense fallback={null}>
          {!hideMobileNav && <MobileBottomNav />}
          <WhatsAppFloatingButton />
          <ScrollToTopButton />
          {!asPage && <CheckoutModal />}
        </Suspense>
      </IdleMount>
    </div>
  );
};

export default Layout;

