import React, { useMemo, useState } from 'react';
import { LayoutGrid, ShoppingCart } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { getPriceRange } from '../utils/variants.js';
import SafeImage from './SafeImage.jsx';

export default function MobileCategoriesView() {
  const { categories, products, openCategory, openSearch, openProduct, addToCart } = useStore();
  const [topTab, setTopTab] = useState('All');

  // Build left rail sections from live categories + curated edits
  const sections = useMemo(() => {
    const list = [
      { id: 'new-in', label: 'New In', mode: 'new' },
      { id: 'trending', label: 'Trends', mode: 'trending' },
    ];
    const filteredCats =
      topTab === 'All'
        ? categories
        : categories.filter((c) => c.slug === topTab || c.name === topTab);

    filteredCats.forEach((cat) => {
      if (Array.isArray(cat.groups) && cat.groups.length > 0) {
        cat.groups.forEach((grp, idx) => {
          list.push({
            id: `${cat.id}-${idx}`,
            label: `${cat.name} ${grp.title}`.trim(),
            shortLabel: grp.title || cat.name,
            categorySlug: cat.slug,
            categoryName: cat.name,
            items: grp.items || [],
            mode: 'group',
          });
        });
      } else {
        list.push({
          id: cat.id,
          label: cat.name,
          shortLabel: cat.name,
          categorySlug: cat.slug,
          categoryName: cat.name,
          items: [],
          mode: 'group',
        });
      }
    });
    return list;
  }, [categories, topTab]);

  const [activeSectionId, setActiveSectionId] = useState('new-in');

  const activeSection =
    sections.find((s) => s.id === activeSectionId) || sections[0];

  // Tiles shown in the 3-column right pane
  const displayTiles = useMemo(() => {
    if (!activeSection) return [];
    if (activeSection.mode === 'group' && activeSection.items?.length > 0) {
      return activeSection.items;
    }
    const baseCats =
      topTab === 'All'
        ? categories
        : categories.filter((c) => c.slug === topTab || c.name === topTab);
    const merged = [{ name: 'View all', query: topTab === 'All' ? 'All' : topTab, isViewAll: true }];
    baseCats.forEach((cat) => {
      (cat.groups || []).forEach((grp) => {
        (grp.items || []).forEach((it) => {
          if (it.name !== 'View all' && !merged.some((m) => m.name === it.name)) {
            merged.push({ ...it, catSlug: cat.slug });
          }
        });
      });
    });
    return merged.slice(0, 9);
  }, [activeSection, categories, topTab]);

  const recommended = useMemo(() => {
    let pool = products;
    if (activeSection?.mode === 'new') {
      pool = products.filter((p) => p.isNew || p.trending);
    } else if (activeSection?.mode === 'trending') {
      pool = products.filter((p) => p.trending);
    } else if (activeSection?.categoryName) {
      pool = products.filter(
        (p) =>
          String(p.category || '').toLowerCase() ===
            String(activeSection.categoryName).toLowerCase() ||
          String(p.gender || '').toLowerCase() ===
            String(activeSection.categoryName).toLowerCase()
      );
    } else if (topTab !== 'All') {
      pool = products.filter(
        (p) =>
          String(p.category || '').toLowerCase() === String(topTab).toLowerCase() ||
          String(p.gender || '').toLowerCase() === String(topTab).toLowerCase()
      );
    }
    if (!pool.length) pool = products;
    return pool.slice(0, 6);
  }, [products, activeSection, topTab]);

  const handleTileClick = (tile) => {
    if (tile.isViewAll || tile.name === 'View all') {
      if (activeSection?.categorySlug) {
        openCategory(activeSection.categorySlug);
      } else {
        openCategory(topTab === 'All' ? 'All' : topTab);
      }
      return;
    }
    openSearch(tile.query || tile.name);
  };

  return (
    <div className="bg-white min-h-[calc(100vh-110px)] flex flex-col">
      {/* Top Horizontal Category Tabs */}
      <div className="border-b border-neutral-200 px-3 overflow-x-auto no-scrollbar bg-white sticky top-[56px] z-30">
        <div className="flex items-center gap-5 h-10 text-[13px] shrink-0">
          {['All', ...categories.map((c) => c.slug)].map((slug) => {
            const label =
              slug === 'All'
                ? 'All'
                : categories.find((c) => c.slug === slug)?.name || slug;
            const active = topTab === slug;
            return (
              <button
                key={slug}
                type="button"
                onClick={() => {
                  setTopTab(slug);
                  setActiveSectionId('new-in');
                }}
                className={`whitespace-nowrap shrink-0 h-10 border-b-2 transition-colors ${
                  active
                    ? 'border-neutral-950 text-neutral-950 font-bold'
                    : 'border-transparent text-neutral-600 font-medium'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Two-Pane Browser */}
      <div className="flex flex-1 min-h-0">
        {/* Left Vertical Rail */}
        <aside className="w-[106px] sm:w-[130px] shrink-0 bg-neutral-100/80 border-r border-neutral-100 overflow-y-auto pb-20">
          {sections.map((sec) => {
            const active = activeSection?.id === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSectionId(sec.id)}
                className={`w-full text-left px-3 py-3.5 text-[12px] leading-snug transition-colors relative ${
                  active
                    ? 'bg-white text-neutral-950 font-bold'
                    : 'text-neutral-600 font-medium'
                }`}
              >
                {active && (
                  <span className="absolute left-0 top-2 bottom-2 w-[3px] bg-neutral-950" />
                )}
                <span className="line-clamp-2">{sec.shortLabel || sec.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Right Content Pane */}
        <div className="flex-1 min-w-0 px-3.5 py-4 overflow-y-auto pb-24 space-y-6">
          <div>
            <h2 className="font-display text-[13px] font-bold text-neutral-950 mb-3">
              {activeSection?.label || 'Explore Categories'}
            </h2>
            <div className="grid grid-cols-3 gap-x-2.5 gap-y-4">
              {displayTiles.map((tile) => (
                <button
                  key={tile.name}
                  type="button"
                  onClick={() => handleTileClick(tile)}
                  className="flex flex-col items-center gap-1.5 text-center"
                >
                  <div className="w-full aspect-square rounded-2xl overflow-hidden bg-neutral-100 flex items-center justify-center">
                    {tile.isViewAll || tile.name === 'View all' ? (
                      <LayoutGrid className="w-6 h-6 text-neutral-800 stroke-[1.7]" />
                    ) : (
                      <SafeImage
                        src={tile.image}
                        alt={tile.name}
                        width={200}
                        className="w-full h-full object-cover"
                        style={tile.imageStyle}
                      />
                    )}
                  </div>
                  <span className="text-[11px] leading-tight text-neutral-700 font-medium line-clamp-2">
                    {tile.name}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Recommended Products Grid */}
          <div>
            <h3 className="font-display text-[13px] font-bold text-neutral-950 mb-3">
              Recommended
            </h3>
            <div className="grid grid-cols-2 gap-3">
              {recommended.map((p) => {
                const pr = getPriceRange(p);
                return (
                  <div key={p.id} className="min-w-0">
                    <div
                      onClick={() => openProduct(p.id)}
                      className="relative aspect-[3/4] rounded-lg overflow-hidden bg-neutral-100 cursor-pointer"
                    >
                      <SafeImage
                        src={p.images?.[0]?.url}
                        alt={p.name}
                        width={360}
                        className="w-full h-full object-cover"
                        style={p.images?.[0]?.style}
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          addToCart(p, { qty: 1 });
                        }}
                        aria-label={`Add ${p.name} to bag`}
                        className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-white/95 shadow-sm flex items-center justify-center text-neutral-900 active:scale-95 transition-transform"
                      >
                        <ShoppingCart className="w-3.5 h-3.5 stroke-[2]" />
                      </button>
                    </div>
                    <p
                      onClick={() => openProduct(p.id)}
                      className="mt-1.5 text-[11px] text-neutral-800 truncate cursor-pointer"
                    >
                      {p.name}
                    </p>
                    <p className="text-[13px] font-bold text-orange-600 tabular-nums leading-snug">
                      ₹{Number(pr.minPrice || p.price).toLocaleString('en-IN')}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
