import { lazy, Suspense, useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCart } from '@/contexts/CartContext';

// The cart panel (Radix Popover + floating-ui, ~20 KB) loads on the first tap or hover of the cart
// button, not with every page: the first screen of an ad landing page does not need it.
const loadPanel = () => import('./CartPopoverPanel');
const CartPopoverPanel = lazy(loadPanel);

const CartPopover = () => {
  const { getItemCount } = useCart();
  const [wanted, setWanted] = useState<false | 'warm' | 'open'>(false);
  const itemCount = getItemCount();

  const button = (
    <Button variant="ghost" size="icon" className="relative h-11 w-11 hover:text-primary [&_svg]:size-[22px]" aria-label="Cart"
      onPointerEnter={() => { void loadPanel(); if (!wanted) setWanted('warm'); }}
      onClick={() => setWanted('open')}>
      <ShoppingCart />
      <span className={`absolute right-0 top-0.5 h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-primary-foreground ${itemCount > 0 ? 'flex' : 'hidden'}`}>
          {itemCount > 99 ? '99+' : itemCount}
        </span>
    </Button>
  );

  if (!wanted) return button;
  return (
    <Suspense fallback={button}>
      <CartPopoverPanel defaultOpen={wanted === 'open'} />
    </Suspense>
  );
};

export default CartPopover;
