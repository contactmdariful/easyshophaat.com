import { ShoppingBag, Trash2, ShoppingCart, Plus, Minus, Cpu } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { lineTotal } from '@/lib/quantityTiers';
import { useCart } from '@/contexts/CartContext';
import { getOptimizedImageUrl } from '@/lib/imageUtils';

const CartPopoverPanel = ({ defaultOpen = false }: { defaultOpen?: boolean }) => {
  const { items, removeItem, updateQuantity, getCartTotal, getItemCount, clearCart, setCheckoutOpen } = useCart();

  const [open, setOpen] = useState(defaultOpen);
  const close = () => setOpen(false);
  // The "Added to cart" notice sits where the drawer's buttons are.
  useEffect(() => { if (open) toast.dismiss(); }, [open]);
  const itemCount = getItemCount();
  const cartTotal = getCartTotal();

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="relative h-11 w-11 hover:text-primary [&_svg]:size-[22px]" aria-label="Cart">
          <ShoppingCart />
          <span className={`absolute right-0 top-0.5 h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-primary-foreground ${itemCount > 0 ? 'flex' : 'hidden'}`}>
            {itemCount > 99 ? '99+' : itemCount}
          </span>
        </Button>
      </SheetTrigger>
      <SheetContent data-cart-panel side="right" aria-describedby={undefined} className="flex w-[90%] max-w-md flex-col gap-0 p-0 sm:max-w-md">
        <div className="flex items-center justify-between border-b py-3 pl-4 pr-12">
          <SheetTitle className="flex items-center gap-2 text-lg">
            <ShoppingCart className="h-5 w-5" />
            Your Cart
            {itemCount > 0 && (
              <span className="text-muted-foreground text-sm font-normal">
                ({itemCount} items)
              </span>
            )}
          </SheetTitle>
          {items.length > 0 && (
            <Button 
              variant="ghost" 
              size="sm" 
              className="text-xs text-muted-foreground hover:text-destructive"
              onClick={clearCart}
            >
              Clear All
            </Button>
          )}
        </div>

        {items.length > 0 ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="p-4 space-y-4">
                {items.map((item) => (
                  <div key={`${item.productId}-${item.size}-${item.color || 'no-color'}`} className="flex gap-3">
                    {item.imageUrl ? (
                      <img
                        src={getOptimizedImageUrl(item.imageUrl, 128)}
                        alt={item.productName}
                        className="w-16 h-16 object-cover rounded-md border shrink-0"
                        loading="lazy"
                        decoding="async"
                        width={64}
                        height={64}
                      />
                    ) : (
                      <div className="w-16 h-16 bg-muted rounded-md border flex items-center justify-center shrink-0">
                        <Cpu className="h-6 w-6 text-muted-foreground/40" />
                      </div>
                    )}
                    
                    <div className="flex-1 min-w-0 space-y-1">
                      <h4 className="font-medium text-sm line-clamp-1">{item.productName}</h4>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        {item.size && <span>Variant: {item.size}</span>}
                        {item.color && (
                          <span className="flex items-center gap-1">
                            <span
                              className="w-3 h-3 rounded-full border"
                              style={{ backgroundColor: item.colorHex || '#ccc' }}
                            />
                            {item.color}
                          </span>
                        )}
                      </div>
                      
                      <div className="flex items-center gap-2">
                        <div className="flex items-center border rounded">
                          <Button variant="ghost" size="icon" className="h-6 w-6"
                            onClick={() => updateQuantity(item.productId, item.size, item.quantity - 1, item.color)}>
                            <Minus className="h-3 w-3" />
                          </Button>
                          <span className="w-6 text-center text-xs font-medium">{item.quantity}</span>
                          <Button variant="ghost" size="icon" className="h-6 w-6"
                            onClick={() => updateQuantity(item.productId, item.size, item.quantity + 1, item.color)}>
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                        <span className="text-sm font-semibold text-primary">
                          ৳{lineTotal(item)}
                        </span>
                      </div>
                    </div>

                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0"
                      onClick={() => removeItem(item.productId, item.size, item.color)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 border-t bg-muted/30">
              <div className="flex justify-between items-center mb-3">
                <span className="text-sm text-muted-foreground">Subtotal</span>
                <span className="font-bold text-lg">৳{cartTotal}</span>
              </div>
              <Link to="/cart" className="block mb-2" onClick={close}>
                <Button variant="outline" className="w-full">View Cart</Button>
              </Link>
              <Button className="w-full" onClick={() => { close(); setCheckoutOpen(true); }}>
                Checkout
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <ShoppingBag className="h-12 w-12 mx-auto text-muted-foreground/50 mb-3" />
            <p className="text-muted-foreground">Your cart is empty</p>
            <Link to="/shop" onClick={close}>
              <Button variant="outline" size="sm" className="mt-4">Start Shopping</Button>
            </Link>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default CartPopoverPanel;
