import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import ProductCard from './ProductCard.jsx';

export default function TrendingSection() {
  const { products, openCategory } = useStore();
  const [expanded, setExpanded] = useState(false);

  const trending = products.filter((p) => p.trending);
  const shown = expanded ? products : trending.slice(0, 10);

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 pt-4 pb-14">
      <div className="text-center mb-7">
        <h2 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-neutral-950">
          Trending Now
        </h2>
      </div>

      {shown.length === 0 ? (
        <div className="py-12 text-center text-sm text-neutral-500">
          No trending items available right now.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-4 gap-y-8">
          {shown.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}

      <div className="mt-10 flex justify-center">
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
