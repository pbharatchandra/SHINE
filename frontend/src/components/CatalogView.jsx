import React, { useState, useEffect, useMemo } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal, X, RotateCcw } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api } from '../utils/api.js';
import ProductCard from './ProductCard.jsx';

const FILTER_GROUPS = [
  { key: 'category', label: 'Category' },
  { key: 'gender', label: 'Gender' },
  { key: 'price', label: 'Price' },
  { key: 'brand', label: 'Brands' },
  { key: 'occasion', label: 'Occasion' },
  { key: 'discount', label: 'Discount' },
  { key: 'color', label: 'Colors' },
  { key: 'size', label: 'Size & Fit' },
  { key: 'tag', label: 'Tags' },
  { key: 'rating', label: 'Rating' },
];

const PRICE_BUCKETS = [
  { id: 'under500', label: 'Below Rs.500', min: 0, max: 500 },
  { id: '500to1000', label: 'Rs.500–1000', min: 500, max: 1000 },
  { id: 'over1000', label: 'Above Rs.1000', min: 1000, max: 99999 },
];

export default function CatalogView() {
  const {
    catalogParams,
    setCatalogParams,
    products: allProducts,
    brands: savedBrands = [],
    refreshBrands,
    navigateTo,
  } = useStore();

  const [filtered, setFiltered] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState('recommended');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [selectedGender, setSelectedGender] = useState([]);
  const [selectedBrands, setSelectedBrands] = useState(() =>
    catalogParams.brand ? [catalogParams.brand] : []
  );
  const [selectedOccasions, setSelectedOccasions] = useState([]);
  const [selectedColors, setSelectedColors] = useState([]);
  const [selectedSizes, setSelectedSizes] = useState([]);
  const [selectedTags, setSelectedTags] = useState([]);
  const [selectedPriceId, setSelectedPriceId] = useState('');
  const [minDiscount, setMinDiscount] = useState('');
  const [minRating, setMinRating] = useState('');

  const [openAccordions, setOpenAccordions] = useState({
    category: false,
    gender: true,
    price: true,
    brand: true,
    occasion: false,
    discount: false,
    color: false,
    size: false,
    tag: true,
    rating: false,
  });

  // Always pull the latest brand registry when entering the filter page
  useEffect(() => {
    if (typeof refreshBrands === 'function') {
      refreshBrands();
    }
  }, [refreshBrands]);

  // Sync brand filter when navigated from a Product Detail Page brand link
  useEffect(() => {
    if (catalogParams.brand) {
      setSelectedBrands([catalogParams.brand]);
      setOpenAccordions((prev) => ({ ...prev, brand: true }));
    }
  }, [catalogParams.brand]);

  // Derive available facet counts from live catalog
  const facets = useMemo(() => {
    const countMap = (extractor) => {
      const m = {};
      allProducts.forEach((p) => {
        const vals = extractor(p);
        (Array.isArray(vals) ? vals : [vals]).filter(Boolean).forEach((v) => {
          m[v] = (m[v] || 0) + 1;
        });
      });
      return Object.entries(m).sort((a, b) => b[1] - a[1]);
    };
    const brandMap = new Map();
    savedBrands.forEach((b) => {
      const label = String(b || '').trim();
      if (!label) return;
      const key = label.toLowerCase();
      if (!brandMap.has(key)) brandMap.set(key, { label, count: 0 });
    });
    allProducts.forEach((p) => {
      const label = String(p.brand || '').trim();
      if (!label) return;
      const key = label.toLowerCase();
      if (brandMap.has(key)) {
        brandMap.get(key).count += 1;
      } else {
        brandMap.set(key, { label, count: 1 });
      }
    });
    const mergedBrands = Array.from(brandMap.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .map((entry) => [entry.label, entry.count]);

    return {
      categories: countMap((p) => p.category),
      genders: countMap((p) => p.gender),
      brands: mergedBrands,
      occasions: countMap((p) => p.occasion),
      colors: countMap((p) => p.colors || []),
      sizes: countMap((p) => p.sizes || []),
      tags: countMap((p) => p.tags || []),
    };
  }, [allProducts, savedBrands]);

  useEffect(() => {
    let alive = true;
    async function load() {
      setLoading(true);
      try {
        const bucket = PRICE_BUCKETS.find((b) => b.id === selectedPriceId);
        const res = await api.getProducts({
          q: catalogParams.q || '',
          category: catalogParams.category || 'All',
          gender: selectedGender.join(','),
          brand: selectedBrands.join(','),
          occasion: selectedOccasions.join(','),
          color: selectedColors.join(','),
          size: selectedSizes.join(','),
          tag: selectedTags.join(','),
          minPrice: bucket ? bucket.min : '',
          maxPrice: bucket ? bucket.max : '',
          discount: minDiscount,
          rating: minRating,
          sort,
        });
        if (alive) setFiltered(res.products || []);
      } catch (err) {
        console.error(err);
      } finally {
        if (alive) setLoading(false);
      }
    }
    load();
    return () => { alive = false; };
  }, [
    catalogParams.q,
    catalogParams.category,
    selectedGender,
    selectedBrands,
    selectedOccasions,
    selectedColors,
    selectedSizes,
    selectedTags,
    selectedPriceId,
    minDiscount,
    minRating,
    sort,
    allProducts,
  ]);

  const toggleArr = (arr, setArr, val) => {
    setArr(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  };

  const resetAllFilters = () => {
    setSelectedGender([]);
    setSelectedBrands([]);
    setSelectedOccasions([]);
    setSelectedColors([]);
    setSelectedSizes([]);
    setSelectedTags([]);
    setSelectedPriceId('');
    setMinDiscount('');
    setMinRating('');
    setSort('recommended');
    setCatalogParams({ q: '', category: 'All', brand: '' });
  };

  const hasActiveFilters =
    selectedGender.length ||
    selectedBrands.length ||
    selectedOccasions.length ||
    selectedColors.length ||
    selectedSizes.length ||
    selectedTags.length ||
    selectedPriceId ||
    minDiscount ||
    minRating ||
    catalogParams.q;

  const toggleAccordion = (key) => {
    setOpenAccordions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderFilterContent = (key) => {
    switch (key) {
      case 'category':
        return (
          <div className="space-y-1.5 text-xs">
            <button
              onClick={() => setCatalogParams({ ...catalogParams, category: 'All' })}
              className={`block w-full text-left py-0.5 ${catalogParams.category === 'All' ? 'font-bold text-neutral-950' : 'text-neutral-600 hover:text-neutral-950'}`}
            >
              All ({allProducts.length})
            </button>
            {facets.categories.map(([cat, cnt]) => (
              <button
                key={cat}
                onClick={() => setCatalogParams({ ...catalogParams, category: cat })}
                className={`block w-full text-left py-0.5 ${catalogParams.category === cat ? 'font-bold text-neutral-950' : 'text-neutral-600 hover:text-neutral-950'}`}
              >
                {cat} <span className="text-neutral-400 tabular-nums">({cnt})</span>
              </button>
            ))}
          </div>
        );
      case 'gender':
        return (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            {facets.genders.map(([g, cnt]) => (
              <label key={g} className="flex items-center gap-2 min-w-0 cursor-pointer text-neutral-700 hover:text-neutral-950">
                <input
                  type="checkbox"
                  checked={selectedGender.includes(g)}
                  onChange={() => toggleArr(selectedGender, setSelectedGender, g)}
                  className="w-3.5 h-3.5 shrink-0 m-0 accent-neutral-950"
                />
                <span className="truncate leading-tight">
                  {g} <span className="text-neutral-400 tabular-nums">({cnt})</span>
                </span>
              </label>
            ))}
          </div>
        );
      case 'price':
        return (
          <div className="space-y-2 text-xs">
            {PRICE_BUCKETS.map((b) => (
              <label key={b.id} className="flex items-center gap-2 cursor-pointer text-neutral-700 hover:text-neutral-950">
                <input
                  type="radio"
                  name="priceBucket"
                  checked={selectedPriceId === b.id}
                  onChange={() => setSelectedPriceId(selectedPriceId === b.id ? '' : b.id)}
                  onClick={() => selectedPriceId === b.id && setSelectedPriceId('')}
                  className="w-3.5 h-3.5 shrink-0 m-0 accent-neutral-950"
                />
                <span className="leading-tight">{b.label}</span>
              </label>
            ))}
          </div>
        );
      case 'brand':
        return (
          <div className="space-y-2 text-xs">
            {facets.brands.length === 0 ? (
              <p className="text-[11px] text-neutral-400">No brands available yet.</p>
            ) : (
              facets.brands.map(([b, cnt]) => (
                <label key={b} className="flex items-center gap-2 min-w-0 cursor-pointer text-neutral-700 hover:text-neutral-950">
                  <input
                    type="checkbox"
                    checked={selectedBrands.some((sb) => sb.toLowerCase() === b.toLowerCase())}
                    onChange={() =>
                      setSelectedBrands((prev) =>
                        prev.some((sb) => sb.toLowerCase() === b.toLowerCase())
                          ? prev.filter((sb) => sb.toLowerCase() !== b.toLowerCase())
                          : [...prev, b]
                      )
                    }
                    className="w-3.5 h-3.5 shrink-0 m-0 accent-neutral-950"
                  />
                  <span className="truncate leading-tight">
                    {b} <span className="text-neutral-400 tabular-nums">({cnt})</span>
                  </span>
                </label>
              ))
            )}
          </div>
        );
      case 'occasion':
        return (
          <div className="space-y-2 text-xs">
            {facets.occasions.map(([o, cnt]) => (
              <label key={o} className="flex items-center gap-2 min-w-0 cursor-pointer text-neutral-700 hover:text-neutral-950">
                <input
                  type="checkbox"
                  checked={selectedOccasions.includes(o)}
                  onChange={() => toggleArr(selectedOccasions, setSelectedOccasions, o)}
                  className="w-3.5 h-3.5 shrink-0 m-0 accent-neutral-950"
                />
                <span className="truncate leading-tight">
                  {o} <span className="text-neutral-400 tabular-nums">({cnt})</span>
                </span>
              </label>
            ))}
          </div>
        );
      case 'discount':
        return (
          <div className="space-y-2 text-xs">
            {[20, 40, 45].map((d) => (
              <label key={d} className="flex items-center gap-2 cursor-pointer text-neutral-700 hover:text-neutral-950">
                <input
                  type="radio"
                  name="discount"
                  checked={minDiscount === String(d)}
                  onChange={() => setMinDiscount(String(d))}
                  className="w-3.5 h-3.5 shrink-0 m-0 accent-neutral-950"
                />
                <span className="leading-tight">{d}% &amp; above</span>
              </label>
            ))}
          </div>
        );
      case 'color':
        return (
          <div className="flex flex-wrap gap-1.5 text-xs">
            {facets.colors.map(([c]) => (
              <button
                key={c}
                onClick={() => toggleArr(selectedColors, setSelectedColors, c)}
                className={`px-2.5 py-1 border text-[11px] transition-colors ${
                  selectedColors.includes(c)
                    ? 'border-neutral-950 bg-neutral-950 text-white'
                    : 'border-neutral-200 text-neutral-700 hover:border-neutral-500'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        );
      case 'size':
        return (
          <div className="flex flex-wrap gap-1.5 text-xs">
            {facets.sizes.map(([s]) => (
              <button
                key={s}
                onClick={() => toggleArr(selectedSizes, setSelectedSizes, s)}
                className={`px-2.5 py-1 border text-[11px] transition-colors ${
                  selectedSizes.includes(s)
                    ? 'border-neutral-950 bg-neutral-950 text-white'
                    : 'border-neutral-200 text-neutral-700 hover:border-neutral-500'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        );
      case 'tag':
        return (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-[11px]">
            {facets.tags.map(([t, cnt]) => (
              <label key={t} className="flex items-start gap-2 min-w-0 cursor-pointer text-neutral-700 hover:text-neutral-950">
                <input
                  type="checkbox"
                  checked={selectedTags.includes(t)}
                  onChange={() => toggleArr(selectedTags, setSelectedTags, t)}
                  className="w-3.5 h-3.5 shrink-0 mt-[1px] m-0 accent-neutral-950"
                />
                <span className="min-w-0 leading-tight break-words">
                  {t} <span className="text-neutral-400 tabular-nums whitespace-nowrap">({cnt})</span>
                </span>
              </label>
            ))}
          </div>
        );
      case 'rating':
        return (
          <div className="space-y-2 text-xs">
            {[4.5, 4.0].map((r) => (
              <label key={r} className="flex items-center gap-2 cursor-pointer text-neutral-700 hover:text-neutral-950">
                <input
                  type="radio"
                  name="rating"
                  checked={minRating === String(r)}
                  onChange={() => setMinRating(String(r))}
                  className="w-3.5 h-3.5 shrink-0 m-0 accent-neutral-950"
                />
                <span className="leading-tight">{r} stars &amp; above</span>
              </label>
            ))}
          </div>
        );
      default:
        return null;
    }
  };

  const sidebarBody = (
    <div>
      <div className="flex items-center justify-between pb-3 border-b border-neutral-200">
        <h3 className="font-display text-sm font-bold text-neutral-950">Filters</h3>
        {hasActiveFilters && (
          <button
            onClick={resetAllFilters}
            className="text-[11px] font-medium text-neutral-500 hover:text-neutral-950 flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        )}
      </div>
      <div className="divide-y divide-neutral-200/80">
        {FILTER_GROUPS.map((grp) => (
          <div key={grp.key} className="py-3">
            <button
              onClick={() => toggleAccordion(grp.key)}
              className="w-full flex items-center justify-between gap-2 text-left text-[13px] font-semibold text-neutral-900 hover:text-neutral-700"
            >
              <span>{grp.label}</span>
              {openAccordions[grp.key] ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0 text-neutral-500" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-neutral-500" />
              )}
            </button>
            {openAccordions[grp.key] && <div className="mt-3">{renderFilterContent(grp.key)}</div>}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-6">
      {/* Breadcrumb / Search heading */}
      <div className="text-xs text-neutral-500 mb-5 flex items-center gap-1.5">
        <button onClick={() => navigateTo('home')} className="hover:text-neutral-950">
          Home
        </button>
        <span>/</span>
        {catalogParams.q ? (
          <span>
            Search results for <strong className="text-neutral-950">“{catalogParams.q}”</strong>
          </span>
        ) : (
          <span className="font-semibold text-neutral-950">{catalogParams.category || 'All'}</span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-8">
        {/* Desktop Filters Sidebar */}
        <aside className="hidden lg:block sticky top-32 self-start max-h-[calc(100vh-140px)] overflow-y-auto pr-3 shine-thin-scroll">
          {sidebarBody}
        </aside>

        {/* Main Results Area */}
        <div>
          {/* Sort Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-5">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setMobileFiltersOpen(true)}
                className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 border border-neutral-300 text-xs font-medium text-neutral-800"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Filters
              </button>

              <div className="flex items-center gap-2 border border-neutral-200 px-3 py-1.5 bg-white">
                <span className="text-xs text-neutral-500">Sort by</span>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                  className="text-xs font-semibold text-neutral-950 bg-transparent focus:outline-none cursor-pointer"
                >
                  <option value="recommended">Recommended</option>
                  <option value="newest">Newest</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="rating">Top Rated</option>
                </select>
              </div>
            </div>

            <p className="text-xs text-neutral-500 tabular-nums">
              {filtered.length} {filtered.length === 1 ? 'item' : 'items'}
            </p>
          </div>

          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-x-4 gap-y-8">
              {[...Array(10)].map((_, i) => (
                <div key={i} className="animate-pulse">
                  <div className="aspect-[3/4] bg-neutral-100" />
                  <div className="mt-2.5 h-3 bg-neutral-100 w-4/5" />
                  <div className="mt-1.5 h-3 bg-neutral-100 w-1/2" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-20 text-center border border-neutral-200 bg-neutral-50/50">
              <p className="font-display text-base font-bold text-neutral-900">
                {selectedBrands.length > 0 && filtered.length === 0
                  ? `No products found for ${selectedBrands.join(', ')}`
                  : 'No matching products found'}
              </p>
              <p className="text-xs text-neutral-500 mt-1 mb-5">
                {selectedBrands.length > 0
                  ? 'Try clearing your brand filter or picking another brand from the sidebar.'
                  : 'Try clearing a few filters or searching another keyword.'}
              </p>
              <button
                onClick={resetAllFilters}
                className="px-6 py-2 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800 transition-colors"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-x-4 gap-y-8 animate-shine-fade">
              {filtered.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-[90] lg:hidden">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={() => setMobileFiltersOpen(false)} />
          <div className="absolute right-0 top-0 bottom-0 w-80 max-w-[90vw] bg-white p-5 overflow-y-auto shadow-2xl animate-shine-drawer">
            <div className="flex items-center justify-between mb-4">
              <span className="font-display text-sm font-bold">Filter Catalog</span>
              <button onClick={() => setMobileFiltersOpen(false)} aria-label="Close filters">
                <X className="w-5 h-5" />
              </button>
            </div>
            {sidebarBody}
            <button
              onClick={() => setMobileFiltersOpen(false)}
              className="mt-5 w-full py-2.5 bg-neutral-950 text-white text-xs font-semibold"
            >
              Show {filtered.length} Results
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
