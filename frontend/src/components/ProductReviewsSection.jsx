import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Star,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ThumbsUp,
  ThumbsDown,
  CheckCircle2,
  X,
  PenLine,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api } from '../utils/api.js';
import SafeImage from './SafeImage.jsx';
import WriteReviewModal from './WriteReviewModal.jsx';

const SORT_OPTIONS = [
  { id: 'helpful', label: 'Most Helpful' },
  { id: 'latest', label: 'Latest' },
  { id: 'positive', label: 'Positive' },
  { id: 'negative', label: 'Negative' },
];

function formatReviewDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

function formatRelativeTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffDays = Math.max(0, Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24)));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return '1 day ago';
  if (diffDays < 30) return `${diffDays} days ago`;
  const months = Math.floor(diffDays / 30);
  if (months < 12) return `${months} mo ago`;
  const years = Math.floor(months / 12);
  return `${years} yr${years > 1 ? 's' : ''} ago`;
}

function StarRow({ rating = 0, size = 'sm' }) {
  const cls = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  const rounded = Math.round(rating);
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`${cls} ${n <= rounded ? 'fill-neutral-950 text-neutral-950' : 'text-neutral-300'}`}
        />
      ))}
    </span>
  );
}

/**
 * 1 + 4 Bento customer photo collage matching both desktop and mobile references.
 * Clicking the "+N" tile opens the full Customer Photos Grid view.
 */
function PhotoCollage({ images = [], compact = false, onOpenGallery, onOpenPhoto }) {
  if (!images.length) return null;

  if (images.length < 5) {
    return (
      <div className={`grid gap-2 ${images.length === 1 ? 'grid-cols-1 max-w-[200px]' : images.length === 2 ? 'grid-cols-2' : 'grid-cols-3 sm:grid-cols-4'}`}>
        {images.map((img, i) => (
          <button
            key={`${img.url}-${i}`}
            type="button"
            onClick={() => onOpenPhoto(i)}
            className="aspect-square bg-neutral-100 overflow-hidden border border-neutral-200 hover:border-neutral-950 transition-colors"
          >
            <SafeImage src={img.url} alt={`Buyer photo ${i + 1}`} width={400} className="w-full h-full object-cover" style={img.style} />
          </button>
        ))}
      </div>
    );
  }

  const remaining = images.length - 5;
  const gridHeight = compact ? 'h-[196px]' : 'h-[210px] sm:h-[290px] lg:h-[320px]';

  return (
    <div className={`grid grid-cols-4 grid-rows-2 gap-1.5 sm:gap-2 ${gridHeight}`}>
      {/* Hero Left Tile */}
      <button
        type="button"
        onClick={() => onOpenPhoto(0)}
        className="col-span-2 row-span-2 bg-neutral-100 overflow-hidden border border-neutral-200 hover:border-neutral-950 transition-colors"
      >
        <SafeImage src={images[0].url} alt="Buyer photo 1" width={800} className="w-full h-full object-cover" style={images[0].style} />
      </button>

      {/* Top Middle, Top Right, Bottom Middle */}
      {[1, 2, 3].map((idx) => (
        <button
          key={`${images[idx].url}-${idx}`}
          type="button"
          onClick={() => onOpenPhoto(idx)}
          className="col-span-1 row-span-1 bg-neutral-100 overflow-hidden border border-neutral-200 hover:border-neutral-950 transition-colors"
        >
          <SafeImage
            src={images[idx].url}
            alt={`Buyer photo ${idx + 1}`}
            width={400}
            className="w-full h-full object-cover"
            style={images[idx].style}
          />
        </button>
      ))}

      {/* Bottom Right Tile — Shows +N overlay redirecting to Customer Photos Grid */}
      <button
        type="button"
        onClick={() => (remaining > 0 ? onOpenGallery() : onOpenPhoto(4))}
        aria-label={remaining > 0 ? `View all ${images.length} customer photos` : 'View buyer photo 5'}
        className="col-span-1 row-span-1 relative bg-neutral-100 overflow-hidden border border-neutral-200 hover:border-neutral-950 transition-colors group"
      >
        <SafeImage
          src={images[4].url}
          alt="More buyer photos"
          width={400}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          style={images[4].style}
        />
        {remaining > 0 && (
          <span className="absolute inset-0 bg-black/60 text-white font-display font-bold text-sm sm:text-base flex items-center justify-center tabular-nums">
            +{remaining}
          </span>
        )}
      </button>
    </div>
  );
}

export default function ProductReviewsSection({
  product,
  drawerOpen = false,
  onCloseDrawer,
  onStatsChange,
}) {
  const { customer, navigateTo, notify } = useStore();
  const [sectionOpen, setSectionOpen] = useState(true);
  const [reviewsData, setReviewsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeFeature, setActiveFeature] = useState('Overall');
  const [sortBy, setSortBy] = useState('helpful');

  // Sub-views
  const [allReviewsOpen, setAllReviewsOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState(null);
  const [writeOpen, setWriteOpen] = useState(false);

  const carouselRef = useRef(null);
  const drawerCarouselRef = useRef(null);

  const loadReviews = useCallback(
    async (opts = {}) => {
      if (!product?.id) return;
      const feat = opts.feature !== undefined ? opts.feature : activeFeature;
      const sort = opts.sort !== undefined ? opts.sort : sortBy;
      try {
        const res = await api.getProductReviews(product.id, {
          feature: feat,
          sort,
          userId: customer?.id || '',
        });
        setReviewsData(res);
        if (onStatsChange && res?.stats) onStatsChange(res.stats);
      } catch (err) {
        console.error('Failed to load reviews:', err);
      } finally {
        setLoading(false);
      }
    },
    [product?.id, activeFeature, sortBy, customer?.id, onStatsChange]
  );

  useEffect(() => {
    setLoading(true);
    setActiveFeature('Overall');
    setSortBy('helpful');
    loadReviews({ feature: 'Overall', sort: 'helpful' });
  }, [product?.id, customer?.id]);

  // Refetch whenever filter or sort changes inside All Reviews view
  useEffect(() => {
    if (!product?.id) return;
    loadReviews({ feature: activeFeature, sort: sortBy });
  }, [activeFeature, sortBy]);

  // Keyboard navigation for lightbox and overlays
  useEffect(() => {
    if (lightboxIdx === null && !allReviewsOpen && !galleryOpen && !drawerOpen) return undefined;
    const onKey = (e) => {
      const imgs = reviewsData?.allImages || [];
      if (lightboxIdx !== null) {
        if (e.key === 'Escape') setLightboxIdx(null);
        if (e.key === 'ArrowRight' && imgs.length) setLightboxIdx((i) => (i + 1) % imgs.length);
        if (e.key === 'ArrowLeft' && imgs.length) setLightboxIdx((i) => (i - 1 + imgs.length) % imgs.length);
        return;
      }
      if (e.key === 'Escape') {
        if (galleryOpen) setGalleryOpen(false);
        else if (allReviewsOpen) setAllReviewsOpen(false);
        else if (drawerOpen && onCloseDrawer) onCloseDrawer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, galleryOpen, allReviewsOpen, drawerOpen, onCloseDrawer, reviewsData?.allImages]);

  if (!product) return null;

  const stats = reviewsData?.stats || {
    avgRating: product.rating || 0,
    ratingLabel: 'New',
    totalRatings: 0,
    totalReviews: 0,
    breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
  };
  const reviews = reviewsData?.reviews || [];
  const allImages = reviewsData?.allImages || [];
  const features = reviewsData?.features || [];
  const eligibility = reviewsData?.eligibility || { canReview: false, hasOrdered: false, alreadyReviewed: false };
  const activeFeatureChips = features.filter((f) => f.count > 0);
  const displayFeatureChips = activeFeatureChips.length ? activeFeatureChips : features.slice(0, 5);
  const maxBarCount = Math.max(1, ...[5, 4, 3, 2, 1].map((s) => stats.breakdown?.[s] || 0));

  const handleWriteClick = () => {
    if (!customer) {
      notify('Please sign in with OTP to review items you have ordered.', 'info');
      navigateTo('customer-login');
      return;
    }
    if (eligibility.alreadyReviewed) {
      notify('You have already submitted a review for this product.', 'info');
      return;
    }
    if (!eligibility.hasOrdered) {
      notify('Only verified buyers who have placed an order for this item can write a review.', 'info');
      return;
    }
    setWriteOpen(true);
  };

  const handleVote = async (reviewId, type) => {
    try {
      const res = await api.voteReview(reviewId, { type, userId: customer?.id || '' });
      setReviewsData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          reviews: prev.reviews.map((r) =>
            r.id === reviewId
              ? {
                  ...r,
                  helpfulCount: res.helpfulCount,
                  notHelpfulCount: res.notHelpfulCount,
                  userVote: res.userVote,
                }
              : r
          ),
        };
      });
    } catch (err) {
      notify(err.message || 'Could not record vote.', 'error', 'error');
    }
  };

  const scrollCarousel = (ref, dir = 1) => {
    if (!ref.current) return;
    ref.current.scrollBy({ left: dir * 300, behavior: 'smooth' });
  };

  const openFilteredAllReviews = (featName = 'Overall') => {
    setActiveFeature(featName);
    if (onCloseDrawer) onCloseDrawer();
    setAllReviewsOpen(true);
  };

  const openCustomerGallery = () => {
    if (onCloseDrawer) onCloseDrawer();
    setGalleryOpen(true);
  };

  const activeLightboxImg = lightboxIdx !== null ? allImages[lightboxIdx] : null;

  // Shared preview card strip renderer for inline PDP & desktop drawer
  const renderPreviewCards = (scrollRef) => (
    <div className="relative">
      <div
        ref={scrollRef}
        className="flex gap-3 overflow-x-auto no-scrollbar pb-1 snap-x snap-mandatory"
      >
        {reviews.slice(0, 8).map((r) => (
          <div
            key={r.id}
            onClick={() => openFilteredAllReviews('Overall')}
            className="w-[260px] sm:w-[285px] shrink-0 snap-start border border-neutral-200 hover:border-neutral-950 bg-white p-4 cursor-pointer transition-colors flex flex-col justify-between gap-3"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-0.5 text-xs font-bold text-neutral-950 tabular-nums shrink-0">
                    {r.rating}
                    <Star className="w-3 h-3 fill-neutral-950 text-neutral-950" />
                  </span>
                  <span className="text-xs font-semibold text-neutral-950 truncate">{r.title}</span>
                </div>
                <span className="text-[11px] text-neutral-400 shrink-0">{formatRelativeTime(r.createdAt)}</span>
              </div>
              <p className="text-xs text-neutral-600 line-clamp-2 leading-relaxed">
                {r.comment}
              </p>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500 pt-1">
              <span className="inline-flex items-center gap-1 truncate">
                <CheckCircle2 className="w-3 h-3 text-neutral-900 shrink-0" />
                <span className="truncate">{r.authorName}</span>
              </span>
              <span className="inline-flex items-center gap-2.5 shrink-0 tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <ThumbsUp className="w-3 h-3" /> {r.helpfulCount}
                </span>
                <span className="inline-flex items-center gap-1">
                  <ThumbsDown className="w-3 h-3" /> {r.notHelpfulCount}
                </span>
              </span>
            </div>
          </div>
        ))}
      </div>
      {reviews.length > 2 && (
        <button
          type="button"
          onClick={() => scrollCarousel(scrollRef, 1)}
          aria-label="Scroll more reviews"
          className="hidden sm:flex absolute right-0 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white border border-neutral-300 shadow items-center justify-center text-neutral-950 hover:border-neutral-950 transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );

  // Shared core summary block used inline & inside drawer
  const renderSummaryBlock = (compact = false, scrollRef = carouselRef) => (
    <div className="space-y-4">
      {/* Score & CTA */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1 font-display text-2xl font-bold text-neutral-950 tabular-nums">
              {stats.totalReviews > 0 ? Number(stats.avgRating || 0).toFixed(1) : 'New'}
              {stats.totalReviews > 0 && <Star className="w-4 h-4 fill-neutral-950 text-neutral-950" />}
            </span>
            {stats.totalReviews > 0 && (
              <span className="px-2 py-0.5 bg-neutral-100 border border-neutral-300 text-[11px] font-semibold text-neutral-900">
                {stats.ratingLabel}
              </span>
            )}
          </div>
          <p className="text-xs text-neutral-500 mt-1 flex items-center gap-1">
            based on <strong className="text-neutral-900 tabular-nums">{stats.totalRatings}</strong>{' '}
            {stats.totalRatings === 1 ? 'review' : 'reviews'} by
            <CheckCircle2 className="w-3.5 h-3.5 text-neutral-900 inline shrink-0" />
            <span>Verified Buyers</span>
          </p>
        </div>

        <button
          type="button"
          onClick={handleWriteClick}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border transition-colors shrink-0 ${
            eligibility.canReview
              ? 'bg-neutral-950 text-white border-neutral-950 hover:bg-neutral-800'
              : 'bg-white text-neutral-800 border-neutral-300 hover:border-neutral-950'
          }`}
        >
          <PenLine className="w-3.5 h-3.5" />
          <span>{eligibility.alreadyReviewed ? 'Reviewed' : 'Write a Review'}</span>
        </button>
      </div>

      {/* Buyer Photo Collage (1 tall + 2x2 grid with +N link) */}
      {allImages.length > 0 && (
        <PhotoCollage
          images={allImages}
          compact={compact}
          onOpenGallery={openCustomerGallery}
          onOpenPhoto={(idx) => setLightboxIdx(idx)}
        />
      )}

      {/* Features Customers Loved */}
      {displayFeatureChips.length > 0 && (
        <div>
          {compact && (
            <p className="text-xs font-semibold text-neutral-900 mb-2">Features customers loved</p>
          )}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {displayFeatureChips.map((f) => (
              <button
                key={f.name}
                type="button"
                onClick={() => openFilteredAllReviews(f.name)}
                className="px-3 py-1.5 border border-neutral-300 bg-white text-xs font-medium text-neutral-800 hover:border-neutral-950 hover:bg-neutral-950 hover:text-white whitespace-nowrap shrink-0 transition-colors"
              >
                {f.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Horizontal Review Preview Strip */}
      {loading ? (
        <div className="py-8 text-center text-xs text-neutral-400">Loading verified reviews...</div>
      ) : reviews.length === 0 ? (
        <div className="py-8 px-4 border border-dashed border-neutral-300 text-center text-xs text-neutral-500 space-y-1.5">
          <p className="font-medium text-neutral-900">No reviews yet for this product.</p>
          <p>Placed an order? Be the first verified buyer to share photos and feedback.</p>
        </div>
      ) : (
        renderPreviewCards(scrollRef)
      )}

      {/* Full-width Show All Reviews Button */}
      {stats.totalReviews > 0 && (
        <button
          type="button"
          onClick={() => openFilteredAllReviews('Overall')}
          className="w-full h-11 border border-neutral-300 hover:border-neutral-950 bg-white text-xs font-bold text-neutral-950 flex items-center justify-center gap-1 transition-colors"
        >
          <span>Show all reviews</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );

  return (
    <>
      {/* ── A. Inline PDP "Ratings and reviews" Section (Mobile & Desktop) ── */}
      <section
        id="ratings-and-reviews"
        className="mt-12 pt-8 border-t border-neutral-200 scroll-mt-24"
      >
        <button
          type="button"
          onClick={() => setSectionOpen((o) => !o)}
          className="w-full flex items-center justify-between gap-4 mb-4 text-left"
        >
          <h2 className="font-display text-lg sm:text-xl font-bold text-neutral-950">
            Ratings and reviews
          </h2>
          <span className="w-8 h-8 border border-neutral-200 flex items-center justify-center text-neutral-700">
            {sectionOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {sectionOpen && renderSummaryBlock(false, carouselRef)}
      </section>

      {/* ── B. Desktop Side Slide-Over "Ratings and reviews" Drawer ─────────── */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-[105] bg-black/45 backdrop-blur-[1px] flex justify-end"
          onClick={onCloseDrawer}
        >
          <aside
            className="w-full max-w-[460px] h-full bg-white border-l border-neutral-200 shadow-2xl flex flex-col animate-shine-fade"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Ratings and reviews"
          >
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-3 shrink-0">
              <h2 className="font-display text-base font-bold text-neutral-950">Ratings and reviews</h2>
              <button
                type="button"
                onClick={onCloseDrawer}
                aria-label="Close ratings drawer"
                className="p-1 text-neutral-600 hover:text-neutral-950 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto shine-thin-scroll flex-1">
              {renderSummaryBlock(true, drawerCarouselRef)}
            </div>
          </aside>
        </div>
      )}

      {/* ── C. Full "All Reviews" View (Desktop & Mobile) ───────────────────── */}
      {allReviewsOpen && (
        <div
          className="fixed inset-0 z-[110] bg-white overflow-y-auto shine-thin-scroll"
          role="dialog"
          aria-modal="true"
          aria-label="All product reviews"
        >
          <div className="sticky top-0 z-20 bg-white border-b border-neutral-200">
            <div className="max-w-[1120px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setAllReviewsOpen(false)}
                  aria-label="Back to product"
                  className="p-1.5 -ml-1.5 text-neutral-900 hover:bg-neutral-100 transition-colors"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-neutral-950 leading-none">
                    All Reviews
                  </h2>
                  <p className="text-[11px] text-neutral-500 truncate mt-0.5">{product.name}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleWriteClick}
                className="px-3.5 py-2 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800 transition-colors shrink-0"
              >
                Write a Review
              </button>
            </div>
          </div>

          <div className="max-w-[1120px] mx-auto px-4 sm:px-6 py-5 space-y-6">
            {/* Feature Filter Chips */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {['Overall', ...features.map((f) => f.name)].map((name) => {
                const active = activeFeature.toLowerCase() === name.toLowerCase();
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setActiveFeature(name)}
                    className={`px-3.5 py-1.5 border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-neutral-950 text-white border-neutral-950'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-950'
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>

            {/* Rating Summary + 5★ to 1★ Histogram */}
            <div className="border-y border-neutral-200 py-6 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-6 items-center">
              <div className="flex flex-col items-center sm:items-start text-center sm:text-left sm:border-r sm:border-neutral-200 sm:pr-6">
                <p className="font-display text-3xl font-bold text-neutral-950 tabular-nums mb-1">
                  {stats.totalReviews > 0 ? Number(stats.avgRating || 0).toFixed(1) : '—'}
                </p>
                <StarRow rating={stats.avgRating} size="md" />
                <p className="text-xs text-neutral-500 mt-2 tabular-nums">
                  {stats.totalRatings} ratings and
                  <br className="hidden sm:block" /> {stats.totalReviews} reviews
                </p>
              </div>

              <div className="space-y-2 max-w-md w-full">
                {[5, 4, 3, 2, 1].map((star) => {
                  const count = stats.breakdown?.[star] || 0;
                  const pct = Math.round((count / maxBarCount) * 100);
                  return (
                    <div key={star} className="flex items-center gap-3 text-xs">
                      <span className="w-7 text-neutral-800 font-medium tabular-nums shrink-0">{star} ★</span>
                      <div className="flex-1 h-1.5 bg-neutral-200 overflow-hidden">
                        <div
                          className="h-full bg-neutral-950 transition-all duration-300"
                          style={{ width: `${count > 0 ? Math.max(4, pct) : 0}%` }}
                        />
                      </div>
                      <span className="w-8 text-right text-neutral-500 tabular-nums shrink-0">{count}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sort Chips */}
            <div className="space-y-2.5">
              <p className="text-xs font-bold text-neutral-950">User reviews sorted by</p>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {SORT_OPTIONS.map((opt) => {
                  const active = sortBy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSortBy(opt.id)}
                      className={`px-3.5 py-1.5 border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-neutral-950 text-white border-neutral-950'
                          : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-950'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Review Feed */}
            {reviews.length === 0 ? (
              <div className="py-16 text-center text-xs text-neutral-500 border border-dashed border-neutral-300">
                No reviews match &ldquo;{activeFeature}&rdquo;. Try selecting Overall.
              </div>
            ) : (
              <div className="divide-y divide-neutral-200 border-t border-neutral-200">
                {reviews.map((r) => (
                  <article key={r.id} className="py-6 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <StarRow rating={r.rating} />
                      <span className="text-xs font-bold text-neutral-950 tabular-nums">
                        {Number(r.rating).toFixed(1)}
                      </span>
                      <span className="text-neutral-300">•</span>
                      <h3 className="text-sm font-semibold text-neutral-950">{r.title}</h3>
                    </div>

                    {r.variant && (r.variant.color || r.variant.size) && (
                      <p className="text-[11px] text-neutral-500">
                        Review for:{' '}
                        {[r.variant.color ? `Color ${r.variant.color}` : '', r.variant.size ? `Size ${r.variant.size}` : '']
                          .filter(Boolean)
                          .join(' • ')}
                      </p>
                    )}

                    <p className="text-sm text-neutral-800 leading-relaxed whitespace-pre-line max-w-3xl">
                      {r.comment}
                    </p>

                    {r.images?.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {r.images.map((im, idx) => {
                          const globalIdx = allImages.findIndex(
                            (ai) => ai.reviewId === r.id && ai.url === im.url
                          );
                          return (
                            <button
                              key={`${im.url}-${idx}`}
                              type="button"
                              onClick={() => setLightboxIdx(globalIdx >= 0 ? globalIdx : 0)}
                              className="w-20 h-20 sm:w-24 sm:h-24 bg-neutral-100 border border-neutral-200 hover:border-neutral-950 overflow-hidden transition-colors"
                            >
                              <SafeImage
                                src={im.url}
                                alt={`Review photo ${idx + 1}`}
                                width={240}
                                className="w-full h-full object-cover"
                                style={im.style}
                              />
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <p className="text-xs text-neutral-500 pt-1">
                      {r.authorName}
                      {r.city ? `, ${r.city}` : ''}
                    </p>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleVote(r.id, 'helpful')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 border text-xs font-medium transition-colors tabular-nums ${
                          r.userVote === 'helpful'
                            ? 'bg-neutral-950 text-white border-neutral-950'
                            : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-950'
                        }`}
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                        <span>Helpful for {r.helpfulCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleVote(r.id, 'not_helpful')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 border text-xs font-medium transition-colors tabular-nums ${
                          r.userVote === 'not_helpful'
                            ? 'bg-neutral-950 text-white border-neutral-950'
                            : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-950'
                        }`}
                      >
                        <ThumbsDown className="w-3.5 h-3.5" />
                        <span>{r.notHelpfulCount}</span>
                      </button>
                    </div>

                    <p className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500">
                      <CheckCircle2 className="w-3.5 h-3.5 text-neutral-950 shrink-0" />
                      <span>
                        Verified Purchase{r.createdAt ? ` · ${formatReviewDate(r.createdAt)}` : ''}
                      </span>
                    </p>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── D. Full Customer Photos Grid View (triggered by "+N" tile) ──────── */}
      {galleryOpen && (
        <div
          className="fixed inset-0 z-[115] bg-white overflow-y-auto shine-thin-scroll"
          role="dialog"
          aria-modal="true"
          aria-label="Customer review photos"
        >
          <div className="sticky top-0 z-20 bg-white border-b border-neutral-200">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setGalleryOpen(false)}
                  aria-label="Back from customer photos"
                  className="p-1.5 -ml-1.5 text-neutral-900 hover:bg-neutral-100 transition-colors"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-neutral-950 leading-none">
                    Customer Photos ({allImages.length})
                  </h2>
                  <p className="text-[11px] text-neutral-500 truncate mt-0.5">{product.name}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setGalleryOpen(false);
                  setAllReviewsOpen(true);
                }}
                className="px-3.5 py-1.5 border border-neutral-300 hover:border-neutral-950 text-xs font-semibold text-neutral-950 transition-colors shrink-0"
              >
                View Reviews
              </button>
            </div>
          </div>

          <div className="max-w-[1440px] mx-auto p-2 sm:p-4 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-1.5 sm:gap-2.5">
            {allImages.map((img, idx) => (
              <button
                key={`${img.reviewId}-${img.url}-${idx}`}
                type="button"
                onClick={() => setLightboxIdx(idx)}
                className="aspect-square bg-neutral-100 border border-neutral-200 hover:border-neutral-950 overflow-hidden group transition-colors"
              >
                <SafeImage
                  src={img.url}
                  alt={`Customer photo by ${img.authorName}`}
                  width={400}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  style={img.style}
                />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── E. Photo Lightbox Viewer ────────────────────────────────────────── */}
      {activeLightboxImg && (
        <div
          className="fixed inset-0 z-[140] bg-black/90 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxIdx(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Customer photo viewer"
        >
          <button
            type="button"
            onClick={() => setLightboxIdx(null)}
            aria-label="Close photo viewer"
            className="absolute top-4 right-4 w-10 h-10 bg-white text-neutral-950 flex items-center justify-center hover:bg-neutral-200 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          {allImages.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((i) => (i - 1 + allImages.length) % allImages.length);
                }}
                aria-label="Previous photo"
                className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 w-10 h-10 bg-white text-neutral-950 flex items-center justify-center hover:bg-neutral-200 transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((i) => (i + 1) % allImages.length);
                }}
                aria-label="Next photo"
                className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 w-10 h-10 bg-white text-neutral-950 flex items-center justify-center hover:bg-neutral-200 transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          <div
            className="w-full max-w-4xl bg-white border border-neutral-800 grid grid-cols-1 md:grid-cols-[1.25fr_0.75fr] max-h-[88vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-neutral-950 flex items-center justify-center min-h-[280px] max-h-[60vh] md:max-h-[88vh] overflow-hidden">
              <SafeImage
                src={activeLightboxImg.url}
                alt={`Review by ${activeLightboxImg.authorName}`}
                width={1400}
                className="w-full h-full object-contain max-h-[60vh] md:max-h-[88vh]"
                style={activeLightboxImg.style}
              />
            </div>

            <div className="p-5 flex flex-col justify-between gap-4 overflow-y-auto bg-white">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <StarRow rating={activeLightboxImg.rating} />
                  <span className="text-[11px] text-neutral-400 tabular-nums">
                    {lightboxIdx + 1} / {allImages.length}
                  </span>
                </div>
                <h3 className="font-display text-sm font-bold text-neutral-950">
                  {activeLightboxImg.title}
                </h3>
                {activeLightboxImg.variant && (
                  <p className="text-[11px] text-neutral-500">
                    {[
                      activeLightboxImg.variant.color ? `Color ${activeLightboxImg.variant.color}` : '',
                      activeLightboxImg.variant.size ? `Size ${activeLightboxImg.variant.size}` : '',
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                )}
                <p className="text-xs text-neutral-700 leading-relaxed whitespace-pre-line">
                  {activeLightboxImg.comment}
                </p>
              </div>

              <div className="pt-3 border-t border-neutral-200 text-[11px] text-neutral-500">
                <p className="font-semibold text-neutral-950">
                  {activeLightboxImg.authorName}
                  {activeLightboxImg.city ? `, ${activeLightboxImg.city}` : ''}
                </p>
                <p className="inline-flex items-center gap-1 mt-0.5">
                  <CheckCircle2 className="w-3 h-3 text-neutral-950" />
                  Verified Purchase · {formatReviewDate(activeLightboxImg.createdAt)}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── F. Write Review Modal (Verified Buyers Only) ────────────────────── */}
      <WriteReviewModal
        open={writeOpen}
        product={product}
        eligibility={eligibility}
        cloudinaryConfigured={reviewsData?.cloudinaryConfigured ?? true}
        onClose={() => setWriteOpen(false)}
        onSubmitted={() => {
          loadReviews({ feature: 'Overall', sort: 'latest' });
          setActiveFeature('Overall');
          setSortBy('latest');
        }}
      />
    </>
  );
}
