import { Heart } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useRefreshPortal, usePortal } from '@/components/account/shared';
import { portal, type PortalProduct } from '@/lib/customerPortal';
import { cn } from '@/lib/utils';

/** Heart on a product card. Signed-in customers save the product; everyone else is sent to sign in first. */
export default function WishlistButton({ productId, className }: { productId: string; className?: string }) {
  const { user, isCustomer } = useAuth();
  const navigate = useNavigate();
  const refresh = useRefreshPortal();
  const signedIn = !!user && isCustomer;
  const { data } = usePortal<{ items: PortalProduct[] }>('wishlist', {}, signedIn);
  const saved = signedIn && !!data?.items.some((p) => p.id === productId);

  const toggle = async () => {
    if (!signedIn) { navigate('/customer/login'); return; }
    try {
      await portal('wishlist-toggle', { product_id: productId });
      await refresh();
      toast.success(saved ? 'Removed from wishlist' : 'Saved to wishlist');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update wishlist');
    }
  };

  return (
    <button type="button" onClick={toggle} aria-pressed={saved} aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
      className={cn('z-10 flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-sm transition-colors hover:text-primary', className)}>
      <Heart className={cn('h-4 w-4', saved && 'fill-red-600 text-red-600')} />
    </button>
  );
}
