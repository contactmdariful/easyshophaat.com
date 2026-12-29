import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight } from 'lucide-react';
import type { CategoryTreeNode } from '@/hooks/useCategoryTree';
import { cn } from '@/lib/utils';

const SHADOW = '[filter:drop-shadow(0_6px_14px_rgba(0,0,0,0.13))_drop-shadow(0_0_1px_rgba(0,0,0,0.25))]';

/**
 * The desktop "Categories" menu: a compact list that scrolls on short screens, with an arrow up to
 * the button. Subcategories open beside their row, outside the scrolling box so they are not cut off.
 */
export default function CategoryDropdown({ categories, onNavigate }: { categories: CategoryTreeNode[]; onNavigate: () => void }) {
  const [open, setOpen] = useState<{ id: string; top: number; arrow: number; maxHeight: number } | null>(null);
  const [maxHeight, setMaxHeight] = useState<number>();
  // Measured, because the announcement bar and the sticky header move where the menu starts.
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (el) setMaxHeight(Math.max(220, window.innerHeight - el.getBoundingClientRect().top - 16));
  }, []);

  const show = (cat: CategoryTreeNode, row: HTMLElement) => {
    if (!cat.children.length) { setOpen(null); return; }
    const panel = row.closest<HTMLElement>('[data-category-panel]');
    if (!panel) return;
    const panelTop = panel.getBoundingClientRect().top;
    const r = row.getBoundingClientRect();
    const height = Math.min(cat.children.length * 36 + 52, window.innerHeight - 16);
    const top = Math.max(8, Math.min(r.top - 10, window.innerHeight - height - 8));
    setOpen({ id: cat.id, top: top - panelTop, arrow: r.top + r.height / 2 - top - 9, maxHeight: window.innerHeight - top - 8 });
  };

  const sub = categories.find((c) => c.id === open?.id);

  return (
    <div ref={measure} data-category-panel className="absolute left-0 top-[calc(50%+29px)] z-50 w-[264px] text-sm">
      {/* Keeps the menu open while the pointer crosses the gap under the button. */}
      <span aria-hidden className="absolute inset-x-0 -top-3 h-3" />
      <div className={cn('relative', SHADOW)}>
        <span aria-hidden className="absolute -top-2 left-[52px] h-0 w-0 border-x-[9px] border-b-[9px] border-x-transparent border-b-card" />
        <div style={{ maxHeight }} className="flex flex-col overflow-hidden rounded-lg bg-card animate-in fade-in slide-in-from-top-1 duration-150">
          <ul onScroll={() => setOpen(null)} className="min-h-0 overflow-y-auto overscroll-contain py-1.5 [scrollbar-width:thin]">
            {categories.map((cat) => (
              <li key={cat.id}>
                <Link
                  to={`/category/${cat.slug}`}
                  onMouseEnter={(e) => show(cat, e.currentTarget)}
                  onFocus={(e) => show(cat, e.currentTarget)}
                  onClick={onNavigate}
                  aria-expanded={cat.children.length ? open?.id === cat.id : undefined}
                  className={cn(
                    'flex min-h-[38px] items-center justify-between gap-2 px-4 py-2 text-foreground hover:bg-primary/10 hover:text-primary focus-visible:bg-primary/10',
                    open?.id === cat.id && 'bg-primary/10 font-semibold text-primary',
                  )}
                >
                  <span>{cat.name_en}</span>
                  {cat.children.length > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />}
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/shop" onClick={onNavigate} onMouseEnter={() => setOpen(null)} className="flex h-[42px] shrink-0 items-center justify-between border-t border-border px-4 font-semibold text-primary hover:bg-primary/10">
            View all products <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {sub && open && (
        <div className="absolute left-full w-[230px] pl-[10px]" style={{ top: open.top }}>
          <div className={cn('relative', SHADOW)}>
            <span aria-hidden style={{ top: open.arrow }} className="absolute -left-2 h-0 w-0 border-y-[9px] border-r-[9px] border-y-transparent border-r-card" />
            <div style={{ maxHeight: open.maxHeight }} className="overflow-y-auto rounded-lg bg-card pb-1.5">
              <Link to={`/category/${sub.slug}`} onClick={onNavigate} className="mb-1 flex min-h-10 items-center border-b border-border px-4 py-2 text-[13px] font-bold text-foreground hover:text-primary">
                {sub.name_en}
              </Link>
              {sub.children.map((child) => (
                <Link key={child.id} to={`/category/${child.slug}`} onClick={onNavigate} className="flex min-h-9 items-center px-4 py-1.5 text-foreground hover:bg-primary/10 hover:text-primary">
                  {child.name_en}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
