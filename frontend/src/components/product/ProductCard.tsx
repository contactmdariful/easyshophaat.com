import { memo, useState, useCallback, useRef, useMemo } from 'react';
import { isOfferLive } from '@/lib/productOffers';
import { useFreeDelivery } from '@/hooks/useSettings';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { getOptimizedImageUrl, getImageSrcSet } from '@/lib/imageUtils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useCart } from '@/contexts/CartContext';
import { ProductWithDetails } from '@/types/database';
import SizeSelectionModal from './SizeSelectionModal';
import WishlistButton from './WishlistButton';
import { fromPrice, hasOwnPrices, pickVariant } from '@/lib/variantOptions';
import ProductOfferBadges from './ProductOfferBadges';
import { CircleCheck, Star, Cpu } from 'lucide-react';
import { toast } from 'sonner';
import type { ProductRating } from '@/hooks/useProductRatings';
import {
  prefetchProductDetailChunk,
  prefetchProductBySlug,
  prefetchImage,
} from '@/lib/prefetch';

interface ProductCardProps {
  product: ProductWithDetails;
  ratingData?: ProductRating;
  priority?: boolean;
  /** One full-width "Add to Cart" button only (product page "more products" grid). */
  cartOnly?: boolean;
}

const ProductCard = ({ product, ratingData, priority = false, cartOnly = false }: ProductCardProps) => {
  const freeDelivery = useFreeDelivery(product.free_shipping);
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState<'buy' | 'cart'>('buy');
  const [hoveredColor, setHoveredColor] = useState<string | null>(null);
  const { t } = useLanguage();
  const { addItem, setCheckoutOpen } = useCart();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Prefetch product detail chunk + query + LCP image on hover / touchstart.
  // By the time the user clicks the card, the target page renders instantly.
  const prefetchedRef = useRef(false);
  const handlePrefetch = useCallback(() => {
    if (prefetchedRef.current) return;
    prefetchedRef.current = true;
    prefetchProductDetailChunk();
    prefetchProductBySlug(queryClient, product.slug);
    prefetchImage(product.images?.[0]?.image_url);
  }, [queryClient, product.slug, product.images]);

  const name = product.name_en;
  const mainImage = product.images?.[0]?.image_url;
  // Packs with their own prices show "from ৳X" and no single discount.
  const ownPrices = hasOwnPrices(product.variants || []);
  const comparePrice = product.compare_price ?? 0;
  const hasDiscount = !ownPrices && comparePrice > product.price;
  const discountPercent = hasDiscount
    ? Math.round(((comparePrice - product.price) / comparePrice) * 100)
    : 0;

  const shownPrice = ownPrices ? fromPrice(product.price, product.variants || []) : product.price;
  const totalStock = (product.variants || []).reduce((acc, v) => acc + v.stock, 0);

  // Extract unique in-stock colors with their variant image
  const MAX_SWATCHES = 5;
  const uniqueColors = useMemo(() => {
    const variants = product.variants || [];
    const inStock = variants.filter(v => v.stock > 0 && v.color_id && v.color);
    const seen = new Set<string>();
    const colors: Array<{ name: string; hex: string; imageUrl?: string | null }> = [];
    for (const v of inStock) {
      if (!v.color || seen.has(v.color.name)) continue;
      seen.add(v.color.name);
      colors.push({ name: v.color.name, hex: v.color.hex_code, imageUrl: v.image_url });
    }
    return colors;
  }, [product.variants]);
  const extraColors = Math.max(0, uniqueColors.length - MAX_SWATCHES);
  const visibleColors = uniqueColors.slice(0, MAX_SWATCHES);

  // Determine display image (hover override or default)
  const displayImage = hoveredColor
    ? (uniqueColors.find(c => c.name === hoveredColor)?.imageUrl || mainImage)
    : mainImage;

  const canSkipModal = (): { skip: boolean; color?: string; size?: string } => {
    const variants = product.variants || [];
    if (variants.length === 0) return { skip: true };
    const inStock = variants.filter(v => v.stock > 0);
    if (inStock.length === 0) return { skip: true };
    // Sizes / packs: only one thing to buy skips the dialog, otherwise the customer picks.
    if (inStock.some(v => v.size)) {
      return inStock.length === 1 ? { skip: true, color: inStock[0].color?.name, size: inStock[0].size?.name } : { skip: false };
    }
    const hasColors = inStock.some(v => v.color_id);
    if (!hasColors) return { skip: true };
    const uniqueColors = [...new Set(inStock.flatMap(v => v.color ? [v.color.name] : []))];
    if (uniqueColors.length === 1) return { skip: true, color: uniqueColors[0] };
    return { skip: false };
  };

  const directAdd = (color?: string, mode: 'buy' | 'cart' = 'buy', size?: string) => {
    const colorData = color ? product.variants?.find(v => v.color?.name === color)?.color : null;
    const own = size && ownPrices ? pickVariant(product.variants || [], size, color) : null;
    addItem({
      productId: product.id,
      productName: product.name_en,
      price: own?.price && own.price > 0 ? own.price : product.price,
      comparePrice: own?.price && own.price > 0 ? own.compare_price ?? undefined : product.compare_price,
      size,
      color,
      colorHex: colorData?.hex_code,
      quantity: 1,
      imageUrl: mainImage,
    });
    if (mode === 'buy') {
      setCheckoutOpen(true);
    } else {
      toast.success('Added to cart!');
    }
  };

  const handleAddToCart = () => {
    const { skip, color, size } = canSkipModal();
    if (skip) { directAdd(color, 'cart', size); return; }
    setModalMode('cart'); setShowModal(true);
  };

  const handleBuyNow = () => {
    const { skip, color, size } = canSkipModal();
    if (skip) { directAdd(color, 'buy', size); return; }
    setModalMode('buy'); setShowModal(true);
  };

  const handleModalSelect = (size: string, quantity: number, color?: string, price?: number, compare?: number | null) => {
    const colorData = color ? product.variants?.find(v => v.color?.name === color)?.color : null;
    addItem({
      productId: product.id,
      productName: product.name_en,
      price: price ?? product.price,
      comparePrice: price !== undefined && price !== product.price ? compare ?? undefined : product.compare_price,
      size: size === 'Default' ? undefined : size,
      color,
      colorHex: colorData?.hex_code,
      quantity,
      imageUrl: mainImage,
    });
    setShowModal(false);
    if (modalMode === 'buy') {
      setCheckoutOpen(true);
    } else {
      toast.success('Added to cart!');
    }
  };

  return (
    <>
      <div
        className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card p-2 transition-shadow hover:shadow-lg sm:p-3"
        onMouseEnter={handlePrefetch}
        onTouchStart={handlePrefetch}
        onFocus={handlePrefetch}
      >
        {/* Image — 3:4 portrait */}
        <div
          className="relative aspect-square overflow-hidden rounded-xl cursor-pointer bg-muted/40"
          onClick={() => navigate(`/product/${product.slug}`)}
        >
          {displayImage ? (
            <img
              src={getOptimizedImageUrl(displayImage, 400)}
              srcSet={getImageSrcSet(displayImage, [200, 400, 800]) || undefined}
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
              alt={name}
              className="w-full h-full object-cover transition-all duration-300 group-hover:scale-110"
              loading={priority ? 'eager' : 'lazy'}
              fetchPriority="auto"
              decoding="async"
              width={400}
              height={400}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-muted to-muted/60">
              <Cpu className="h-12 w-12 text-muted-foreground/15" />
            </div>
          )}

          {product.is_featured ? (
            <span className="absolute left-2 top-2 rounded-full bg-red-700 px-2.5 py-1 text-[11px] font-bold text-white sm:text-xs">Best Seller</span>
          ) : (
            <ProductOfferBadges
              compact
              discountPercent={0}
              freeShipping={freeDelivery}
              limitedOffer={!!hasDiscount && isOfferLive((product as { offer_ends_at?: string | null }).offer_ends_at)}
            />
          )}

          {ratingData && ratingData.averageRating > 0 && (
            <div className="absolute bottom-2 left-2 flex items-center gap-1 bg-foreground/70 text-white text-xs font-semibold px-2 py-1 rounded-full">
              <Star className="h-3 w-3 fill-accent text-accent" />
              {ratingData.averageRating.toFixed(1)}
            </div>
          )}

          {totalStock === 0 && (
            <div className="absolute inset-0 bg-background/80 flex items-center justify-center">
              <span className="text-muted-foreground font-semibold text-sm bg-background px-4 py-2 border border-border rounded-full">
                {t('product.outOfStock')}
              </span>
            </div>
          )}
        </div>

        <WishlistButton productId={product.id} className="absolute right-4 top-4 sm:right-5 sm:top-5" />

        {/* Info section */}
        <div className="flex flex-1 flex-col gap-1 pt-2.5">
          <h3
            className="truncate text-sm font-semibold leading-snug cursor-pointer hover:text-primary transition-colors text-foreground sm:text-[15px]"
            title={name}
            onClick={() => navigate(`/product/${product.slug}`)}
          >
            {name}
          </h3>

          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xl font-extrabold text-foreground sm:text-2xl">
              {t('common.taka')}{Math.round(shownPrice).toLocaleString('en-US')}
            </span>
            {hasDiscount && (
              <span className="text-sm text-muted-foreground line-through">
                {t('common.taka')}{Math.round(product.compare_price!).toLocaleString('en-US')}
              </span>
            )}
          </div>
          <div className="flex min-h-5 items-center gap-1.5 text-[13px] font-semibold text-emerald-700">
            {hasDiscount && (<><CircleCheck className="h-3.5 w-3.5" aria-hidden="true" />Save {t('common.taka')}{Math.round(product.compare_price! - product.price).toLocaleString('en-US')}</>)}
          </div>

          {/* Color swatches */}
          {visibleColors.length > 0 && (
            <div className="flex items-center gap-2 pt-1">
              {visibleColors.map((color) => {
                const isActive = hoveredColor === color.name;
                return (
                  <button
                    key={color.name}
                    type="button"
                    title={color.name}
                    onMouseEnter={() => setHoveredColor(color.name)}
                    onMouseLeave={() => setHoveredColor(null)}
                    onClick={(e) => { e.stopPropagation(); setHoveredColor(color.name); }}
                    className={`w-8 h-8 rounded-lg overflow-hidden border-2 transition-all duration-300 shrink-0 ${
                      isActive
                        ? 'border-primary ring-2 ring-primary/30 scale-125 shadow-md'
                        : 'border-border/60 hover:border-primary/50 hover:scale-110'
                    }`}
                  >
                    {color.imageUrl ? (
                      <img
                        src={getOptimizedImageUrl(color.imageUrl, 64)}
                        alt={color.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <span
                        className="block w-full h-full"
                        style={{ backgroundColor: color.hex || '#ccc' }}
                      />
                    )}
                  </button>
                );
              })}
              {extraColors > 0 && (
                <span className="text-[10px] text-muted-foreground font-semibold bg-muted rounded-full w-7 h-7 flex items-center justify-center">+{extraColors}</span>
              )}
            </div>
          )}

          {/* Side by side when the card is wide enough for both labels, stacked otherwise. */}
          <div className="mt-auto grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-1.5 pt-2 sm:gap-2">
            {!cartOnly && <Button
              onClick={handleBuyNow}
              size="sm"
              className="h-10 min-w-0 rounded-lg px-2 text-[13px] font-bold sm:h-11 sm:text-sm"
              disabled={totalStock === 0}
            >
              <span className="truncate">Buy Now</span>
            </Button>}
            <Button
              onClick={handleAddToCart}
              size="sm"
              variant="outline"
              className="h-10 min-w-0 rounded-lg border-[1.5px] border-primary px-2 text-[13px] font-bold text-primary hover:bg-primary/5 hover:text-primary sm:h-11 sm:text-sm"
              disabled={totalStock === 0}
            >
              <span className="truncate">Add to Cart</span>
            </Button>
          </div>
        </div>
      </div>

      {showModal && <SizeSelectionModal
        open={showModal}
        onOpenChange={setShowModal}
        variants={product.variants || []}
        onSelect={handleModalSelect}
        productName={name}
        productPrice={product.price}
        productImage={mainImage}
      />}
    </>
  );
};

// Wrap in memo — ProductGrid rerenders on every parent update (hover state,
// filter changes) but a card's props are stable per product/rating. Prevents
// hundreds of unnecessary re-renders on shop pages with large grids.
export default memo(ProductCard);
