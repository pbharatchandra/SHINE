import React, { useState, useMemo } from 'react';
import { ChevronDown, ArrowUpDown, SlidersHorizontal } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import ProductCard from './ProductCard.jsx';

export default function TrendingSection() {
  const { products, openCategory } = useStore();
  const [expanded, setExpanded] = useState(false);
  const [sortMode, setSortMode] = useState('recommended'); // 'recommended' | 'new' | 'price_asc' | 'price_desc'

  const shown = useMemo(() => {
    const base = expanded ? [...products] : products.filter((p) => p.trending);
    const list = base.length ? base : [...products];
    if (sortMode === 'new') {
      list.sort((a, b) => (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0));
    } else if (sortMode === 'price_asc') {
      list.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
    } else if (sortMode === 'price_desc') {
      list.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
    }
    return expanded ? list : list.slice(0, 10);
  }, [products, expanded, sortMode]);

  const togglePriceSort = () => {
    setSortMode((prev) => (prev === 'price_asc' ? 'price_desc' : 'price_asc'));
  };

  return (
    <section className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 pt-3 md:pt-4 pb-12 md:pb-14">
      <div className="text-center mb-3 md:mb-7">
        <h2 className="font-display text-lg sm:text-[26px] font-bold tracking-tight text-neutral-950">
          Trending Now
        </h2>
      </div>

      {/* Mobile Compact Sort & Filter Bar (matching reference screenshot) */}
      <div className="md:hidden flex items-center justify-between gap-2 pb-3 mb-3 border-b border-neutral-100 text-[12px]">
        <button
          type="button"
          onClick={() => setSortMode('recommended')}
          className={`inline-flex items-center gap-1 whitespace-nowrap ${
            sortMode === 'recommended' ? 'font-bold text-neutral-950' : 'text-neutral-600'
          }`}
        >
          Recommended
          <ChevronDown className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setSortMode('new')}
          className={`whitespace-nowrap ${
            sortMode === 'new' ? 'font-bold text-neutral-950' : 'text-neutral-600'
          }`}
        >
          New Arrivals
        </button>

        <button
          type="button"
          onClick={togglePriceSort}
          className={`inline-flex items-center gap-1 whitespace-nowrap ${
            sortMode.startsWith('price') ? 'font-bold text-neutral-950' : 'text-neutral-600'
          }`}
        >
          Price
          <ArrowUpDown className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => openCategory('All')}
          className="inline-flex items-center gap-1 whitespace-nowrap text-neutral-700 font-medium"
        >
          Filter
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </button>
      </div>

      {shown.length === 0 ? (
        <div className="py-12 text-center text-sm text-neutral-500">
          No trending items available right now.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-3 sm:gap-x-4 gap-y-6 sm:gap-y-8">
          {shown.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}

      <div className="mt-8 md:mt-10 flex justify-center">
        <button
          onClick={() => (expanded ? openCategory('All') : setExpanded(true))}
          className="inline-flex items-center gap-1.5 px-10 py-2.5 border border-neutral-300 text-xs font-semibold text-neutral-900 hover:border-neutral-950 hover:bg-neutral-50 transition-colors"
        >
          <span>{expanded ? 'Browse Full Catalog' : 'View All'}</span>
          {!expanded && <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>
    </section>
  );
}
