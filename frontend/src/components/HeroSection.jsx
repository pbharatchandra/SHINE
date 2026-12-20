import React, { useState, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import SafeImage from './SafeImage.jsx';

const ASSETS = {
  hero: '/src/assets/images/hero_campaign_brunch_1797663401997.jpg',
  denim: '/src/assets/images/product_women_denim_1797663402184.jpg',
  hoodie: '/src/assets/images/product_men_hoodie_1797663400264.jpg',
  ring: '/src/assets/images/product_silver_ring_1797663402426.jpg',
  dress: '/src/assets/images/product_women_dress_1797663401370.jpg',
  loafers: '/src/assets/images/product_black_loafers_1797663401511.jpg',
};

const LEFT_BANNERS = [
  { title: 'SZN Must-Haves', query: 'TRENDING', image: ASSETS.denim, bg: 'from-neutral-900/75 via-neutral-900/40 to-transparent', style: { objectPosition: '50% 25%' } },
  { title: 'New Arrivals', query: 'NEW', image: ASSETS.dress, bg: 'from-neutral-900/75 via-neutral-900/40 to-transparent', style: { objectPosition: '50% 22%' } },
  { title: 'Best Sellers', query: 'BESTSELLER', image: ASSETS.hoodie, bg: 'from-neutral-900/75 via-neutral-900/40 to-transparent', style: { objectPosition: '50% 24%' } },
];

const RIGHT_BANNERS = [
  { title: 'SHINE Atelier', query: 'Atelier', image: ASSETS.dress, bg: 'from-neutral-900/75 via-neutral-900/40 to-transparent', style: { objectPosition: '50% 34%', filter: 'contrast(1.06)' } },
  { title: 'Global Chic', query: 'Linen', image: ASSETS.hero, bg: 'from-neutral-900/75 via-neutral-900/40 to-transparent', style: { objectPosition: '60% 24%' } },
  { title: 'Street Archive', query: 'Streetwear', image: ASSETS.loafers, bg: 'from-neutral-900/75 via-neutral-900/40 to-transparent', style: { objectPosition: '50% 55%' } },
];

const CATEGORY_TILES = [
  { label: 'Women', query: 'Women', image: ASSETS.dress, style: { objectPosition: '50% 20%' } },
  { label: 'Dresses', query: 'Dress', image: ASSETS.dress, style: { objectPosition: '50% 42%' } },
  { label: 'Tops & Shirts', query: 'Tops', image: ASSETS.hero, style: { objectPosition: '41% 25%' } },
  { label: 'Jeans & Jeggings', query: 'Jeans', image: ASSETS.denim, style: { objectPosition: '50% 58%' } },
  { label: 'T-shirts', query: 'T-Shirt', image: ASSETS.hero, style: { objectPosition: '41% 26%', filter: 'saturate(0.85)' } },
  { label: 'Jewellery', query: 'Jewellery', image: ASSETS.ring, style: { objectPosition: '50% 50%' } },
  { label: 'Loafers', query: 'Loafers', image: ASSETS.loafers, style: { objectPosition: '50% 52%' } },
  { label: 'Bags', query: 'Bag', image: ASSETS.dress, style: { objectPosition: '66% 52%', transform: 'scale(1.65)' } },
  { label: 'Men', query: 'Men', image: ASSETS.hoodie, style: { objectPosition: '50% 20%' } },
  { label: 'Hoodies', query: 'Hoodie', image: ASSETS.hoodie, style: { objectPosition: '50% 34%' } },
  { label: 'Men Jeans', query: 'Straight Denim', image: ASSETS.hoodie, style: { objectPosition: '50% 68%' } },
  { label: 'Blazers', query: 'Blazer', image: ASSETS.hero, style: { objectPosition: '41% 32%', transform: 'scale(1.25)' } },
  { label: 'Shirts', query: 'Resort Shirt', image: ASSETS.hero, style: { objectPosition: '62% 28%', transform: 'scale(1.2)' } },
  { label: 'Cargo Pants', query: 'Cargo', image: ASSETS.hero, style: { objectPosition: '41% 66%', transform: 'scale(1.3)' } },
  { label: 'Trousers', query: 'Trousers', image: ASSETS.hero, style: { objectPosition: '62% 70%', transform: 'scale(1.3)' } },
  { label: 'Sneakers', query: 'Sneakers', image: ASSETS.denim, style: { objectPosition: '55% 92%', transform: 'scale(1.4)' } },
];

export default function HeroSection() {
  const { meta, coupons, openCategory, openSearch, notify } = useStore();
  const topCoupon = coupons?.find((c) => !c.usedByUser) || coupons?.[0] || null;
  const slides = meta.heroSlides?.length
    ? meta.heroSlides
    : [
        {
          id: 'default',
          eyebrow: 'NEW SEASON DROP',
          headline: 'FLAT 25% OFF',
          subline: 'Brunch Worthy Styles · Contemporary Street & Linen',
          couponCode: 'SGZ2112',
          cta: 'Shop Now',
          targetQuery: 'Women',
          image: ASSETS.hero,
        },
      ];

  const [slideIdx, setSlideIdx] = useState(0);
  const carouselRef = useRef(null);

  useEffect(() => {
    const id = setInterval(() => {
      setSlideIdx((i) => (i + 1) % slides.length);
    }, 5200);
    return () => clearInterval(id);
  }, [slides.length]);

  const activeSlide = slides[slideIdx % slides.length];

  const copyCoupon = (code) => {
    if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {});
    notify(`Coupon code ${code} copied — apply it in your bag`, 'success');
  };

  const scrollCats = (dir) => {
    if (!carouselRef.current) return;
    carouselRef.current.scrollBy({ left: dir * 340, behavior: 'smooth' });
  };

  const handleTileClick = (tile) => {
    if (['Women', 'Men', 'Jewellery'].includes(tile.query)) {
      openCategory(tile.query);
    } else {
      openSearch(tile.query);
    }
  };

  return (
    <section className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 pt-3 md:pt-5 pb-4 md:pb-8">
      {/* 3-Column Asymmetric Hero Grid (desktop/tablet hero; compact on mobile) */}
      <div className="hidden md:grid grid-cols-1 lg:grid-cols-[220px_1fr_220px] xl:grid-cols-[248px_1fr_248px] gap-3.5 items-stretch">
        {/* Left Side Banners */}
        <div className="hidden lg:flex flex-col gap-3.5">
          {LEFT_BANNERS.map((b) => (
            <button
              key={b.title}
              onClick={() => openSearch(b.query)}
              className="group relative flex-1 min-h-[104px] rounded-md overflow-hidden bg-neutral-100 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950"
            >
              <SafeImage
                src={b.image}
                alt={b.title}
                width={500}
                className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                style={b.style}
              />
              <div className={`absolute inset-0 bg-gradient-to-r ${b.bg}`} />
              <span className="relative z-10 px-4 h-full flex items-center text-[13px] font-bold text-white tracking-tight">
                {b.title}
              </span>
            </button>
          ))}
        </div>

        {/* Center Main Campaign Carousel */}
        <div className="relative min-h-[290px] sm:min-h-[340px] lg:min-h-[360px] rounded-md overflow-hidden bg-neutral-950 group">
          <SafeImage
            key={activeSlide.id}
            src={activeSlide.image}
            alt={activeSlide.headline}
            loading="eager"
            width={1400}
            srcSetWidths={[800, 1200, 1600]}
            sizes="(max-width: 1024px) 100vw, 65vw"
            className="absolute inset-0 w-full h-full object-cover object-center transition-all duration-700"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/45 to-black/15" />

          <div className="relative z-10 h-full min-h-[290px] sm:min-h-[340px] lg:min-h-[360px] px-7 sm:px-12 py-8 flex flex-col justify-center max-w-xl">
            <p className="text-[11px] font-semibold tracking-[0.2em] uppercase text-neutral-300 mb-2">
              {activeSlide.eyebrow}
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white tracking-tight leading-[1.05] text-balance">
              {activeSlide.headline}
            </h1>
            <p className="mt-2.5 text-sm sm:text-[15px] text-neutral-200 max-w-md leading-relaxed">
              {activeSlide.subline}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                onClick={() => openSearch(activeSlide.targetQuery)}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-white text-neutral-950 text-xs font-bold uppercase tracking-wider hover:bg-neutral-100 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                <span>{activeSlide.cta}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              {activeSlide.couponCode && (
                <button
                  onClick={() => copyCoupon(activeSlide.couponCode)}
                  className="px-4 py-2.5 border border-white/60 bg-black/35 backdrop-blur-sm text-white text-xs font-semibold tracking-wider hover:bg-black/55 transition-colors whitespace-nowrap shrink-0"
                >
                  Use Code: <span className="font-mono font-bold">{activeSlide.couponCode}</span>
                </button>
              )}
            </div>
            <p className="mt-3 text-[11px] text-neutral-300/80">*T&amp;C Apply · Free shipping above ₹799</p>
          </div>

          {/* Prev / Next Arrows */}
          <button
            onClick={() => setSlideIdx((i) => (i - 1 + slides.length) % slides.length)}
            aria-label="Previous slide"
            className="absolute left-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/85 text-neutral-950 flex items-center justify-center shadow hover:bg-white transition-all opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => setSlideIdx((i) => (i + 1) % slides.length)}
            aria-label="Next slide"
            className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/85 text-neutral-950 flex items-center justify-center shadow hover:bg-white transition-all opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {/* Dots */}
          <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5">
            {slides.map((s, idx) => (
              <button
                key={s.id}
                onClick={() => setSlideIdx(idx)}
                aria-label={`Slide ${idx + 1}`}
                className={`h-1.5 rounded-full transition-all ${
                  idx === slideIdx ? 'w-6 bg-white' : 'w-1.5 bg-white/50 hover:bg-white/80'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Right Side Banners */}
        <div className="hidden lg:flex flex-col gap-3.5">
          {RIGHT_BANNERS.map((b) => (
            <button
              key={b.title}
              onClick={() => openSearch(b.query)}
              className="group relative flex-1 min-h-[104px] rounded-md overflow-hidden bg-neutral-100 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950"
            >
              <SafeImage
                src={b.image}
                alt={b.title}
                width={500}
                className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                style={b.style}
              />
              <div className={`absolute inset-0 bg-gradient-to-r ${b.bg}`} />
              <span className="relative z-10 px-4 h-full flex items-center text-[13px] font-bold text-white tracking-tight">
                {b.title}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Category Thumbnail Grid Carousel (2 rows) */}
      <div className="relative mt-2 md:mt-8 px-0 sm:px-6">
        <button
          onClick={() => scrollCats(-1)}
          aria-label="Scroll categories left"
          className="hidden sm:flex absolute left-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white border border-neutral-200 shadow-sm items-center justify-center text-neutral-700 hover:text-neutral-950 hover:border-neutral-400 transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div
          ref={carouselRef}
          className="grid grid-rows-2 grid-flow-col auto-cols-[minmax(80px,1fr)] sm:auto-cols-[minmax(122px,1fr)] gap-x-3 sm:gap-x-4 gap-y-4 sm:gap-y-5 overflow-x-auto no-scrollbar scroll-smooth py-1"
        >
          {CATEGORY_TILES.map((tile) => (
            <button
              key={tile.label}
              onClick={() => handleTileClick(tile)}
              className="group flex flex-col items-center gap-1.5 sm:gap-2 text-center focus-visible:outline-none"
            >
              <div className="w-[70px] h-[70px] sm:w-[86px] sm:h-[86px] rounded-2xl sm:rounded-xl overflow-hidden bg-neutral-100 ring-1 ring-neutral-200/60 group-hover:ring-neutral-950 group-hover:-translate-y-0.5 transition-all duration-200">
                <SafeImage
                  src={tile.image}
                  alt={tile.label}
                  width={240}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  style={tile.style}
                />
              </div>
              <span className="text-[11px] sm:text-[12px] font-medium text-neutral-800 group-hover:text-neutral-950 leading-tight max-w-[82px] sm:max-w-[100px] truncate">
                {tile.label}
              </span>
            </button>
          ))}
        </div>

        <button
          onClick={() => scrollCats(1)}
          aria-label="Scroll categories right"
          className="hidden sm:flex absolute right-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white border border-neutral-200 shadow-sm items-center justify-center text-neutral-700 hover:text-neutral-950 hover:border-neutral-400 transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Mobile Live Offer Banner (matching reference screenshot) */}
      {topCoupon && (
        <button
          type="button"
          onClick={() => copyCoupon(topCoupon.code)}
          className="md:hidden mt-4 w-full flex items-center justify-between gap-3 bg-[#c8f53a] text-neutral-950 px-3.5 py-2.5 rounded-lg text-left active:scale-[0.99] transition-transform"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="px-1.5 py-0.5 rounded bg-white text-[9px] font-extrabold uppercase tracking-wider text-neutral-950">
                Offer
              </span>
              <span className="font-display text-[13px] font-extrabold leading-tight truncate">
                {topCoupon.discountPercent}% OFF
                {topCoupon.maxDiscount ? ` (up to ₹${topCoupon.maxDiscount})` : ''}
              </span>
            </div>
            <p className="text-[10px] font-semibold text-neutral-800 mt-0.5 truncate">
              {topCoupon.minCartValue ? `Min order ₹${topCoupon.minCartValue} · Tap to copy` : 'Tap to copy coupon'}
            </p>
          </div>
          <div className="shrink-0 pl-3 border-l border-dashed border-neutral-950/35 text-center">
            <p className="text-[9px] font-bold uppercase tracking-wide text-neutral-800">Use Code</p>
            <p className="mt-0.5 px-2.5 py-0.5 rounded-full bg-neutral-950 text-white font-mono text-[11px] font-extrabold">
              {topCoupon.code}
            </p>
          </div>
        </button>
      )}
    </section>
  );
}
