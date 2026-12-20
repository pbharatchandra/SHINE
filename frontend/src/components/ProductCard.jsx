import React, { useState, useRef } from 'react';
import { Heart, ShoppingCart, Star, Copy, Play } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import SafeImage from './SafeImage.jsx';
import { resolveMediaUrl } from '../utils/api.js';
import { getPriceRange } from '../utils/variants.js';
import { optimizeCloudinaryUrl, optimizeCloudinaryVideoUrl } from '../utils/imageCompression.js';

function detectMediaType(url, explicitType) {
  if (explicitType) return explicitType;
  if (!url) return '';
  const clean = url.split('?')[0].toLowerCase();
  if (clean.endsWith('.mp4') || clean.endsWith('.webm') || clean.endsWith('.mov') || url.startsWith('data:video/')) {
    return 'video';
  }
  if (clean.endsWith('.gif') || url.startsWith('data:image/gif')) {
    return 'gif';
  }
  return 'gif';
}

export default function ProductCard({ product }) {
  const { wishlistIds, toggleWishlist, addToCart, openProduct, openSearch } = useStore();
  const [hovered, setHovered] = useState(false);
  const videoRef = useRef(null);

  const isWishlisted = wishlistIds.includes(product.id);
  const cover = product.images?.[0] || {};
  const outOfStock = Number(product.stockCount) <= 0;
  const priceRange = getPriceRange(product);
  const displayPrice = Number(priceRange.minPrice || product.price || 0);
  const defaultMrp = Number(priceRange.defaultVariant?.mrp ?? product.mrp ?? displayPrice);
  const colorCount = Array.isArray(product.colors) ? product.colors.length : 0;

  const rawPreviewUrl = resolveMediaUrl(product.previewMediaUrl || '');
  const previewType = detectMediaType(rawPreviewUrl, product.previewMediaType);
  const previewUrl =
    previewType === 'video'
      ? optimizeCloudinaryVideoUrl(rawPreviewUrl, { width: 640 })
      : optimizeCloudinaryUrl(rawPreviewUrl, { width: 600 });
  const hasHoverMedia = Boolean(previewUrl);

  const handleEnter = () => {
    setHovered(true);
    if (previewType === 'video' && videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {});
    }
  };

  const handleLeave = () => {
    setHovered(false);
    if (previewType === 'video' && videoRef.current) {
      videoRef.current.pause();
    }
  };

  return (
    <article
      data-cursor-theme={isWishlisted ? 'liked' : undefined}
      className="group flex flex-col bg-white transition-transform duration-200 hover:-translate-y-0.5"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      {/* Portrait Product Image + Hover GIF / Video Preview */}
      <div className="relative aspect-[3/4] w-full overflow-hidden bg-neutral-100">
        <button
          onClick={() => openProduct(product.id)}
          className="block w-full h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950"
          aria-label={`View ${product.name}`}
        >
          <SafeImage
            src={cover.url}
            alt={product.name}
            width={600}
            srcSetWidths={[360, 600, 900]}
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
            style={cover.style}
          />

          {/* Hover Video / GIF Layer */}
          {hasHoverMedia && previewType === 'video' && (
            <video
              ref={videoRef}
              src={previewUrl}
              muted
              loop
              playsInline
              preload="metadata"
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 pointer-events-none ${
                hovered ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {hasHoverMedia && previewType === 'gif' && hovered && (
            <img
              src={previewUrl}
              alt={`${product.name} preview`}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover animate-shine-fade pointer-events-none"
            />
          )}
        </button>

        {/* Quiet Hover-Play Affordance Icon when product has GIF/Video */}
        {hasHoverMedia && !outOfStock && (
          <div
            className={`absolute top-2.5 left-2.5 w-7 h-7 rounded-full bg-black/55 backdrop-blur-[2px] text-white flex items-center justify-center pointer-events-none transition-opacity duration-200 ${
              hovered ? 'opacity-0' : 'opacity-100'
            }`}
            title="Hover to play preview"
          >
            <Play className="w-3 h-3 fill-white ml-0.5" />
          </div>
        )}

        {outOfStock && (
          <div className="absolute inset-0 bg-white/60 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
            <span className="px-3 py-1 bg-neutral-950 text-white text-[11px] font-semibold tracking-wider uppercase">
              Out of Stock
            </span>
          </div>
        )}

        {/* Quick Similar Icon (bottom-left) */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            openSearch(product.subcategory || product.category);
          }}
          title="View similar items"
          aria-label={`Find similar to ${product.name}`}
          className="absolute bottom-2.5 left-2.5 w-8 h-8 rounded-full bg-white/95 text-neutral-800 border border-neutral-200/80 shadow-sm flex items-center justify-center hover:bg-white hover:text-neutral-950 transition-colors"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>

        {/* Wishlist Heart (bottom-right) */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleWishlist(product.id);
          }}
          title={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
          aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
          className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 border border-neutral-200/80 shadow-sm flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
        >
          <Heart
            className={`w-4 h-4 transition-colors ${
              isWishlisted ? 'fill-red-500 text-red-500' : 'text-neutral-700'
            }`}
          />
        </button>
      </div>

      {/* Product Info */}
      <div className="pt-2.5 flex flex-col flex-1">
        <button
          onClick={() => openProduct(product.id)}
          className="text-left text-[13px] font-medium text-neutral-900 hover:underline truncate"
          title={product.name}
        >
          {product.name}
        </button>

        {/* Star Rating + Count */}
        <div className="mt-1 flex items-center gap-1">
          <div className="flex items-center gap-0.5" aria-label={`Rated ${product.rating} out of 5`}>
            {[1, 2, 3, 4, 5].map((s) => (
              <Star
                key={s}
                className={`w-3 h-3 ${
                  s <= Math.round(product.rating || 4.5)
                    ? 'fill-amber-400 text-amber-400'
                    : 'text-neutral-200 fill-neutral-200'
                }`}
              />
            ))}
          </div>
          <span className="text-[11px] text-neutral-500 tabular-nums">({product.reviewsCount || 0})</span>
          {colorCount > 1 && (
            <span className="text-[11px] text-neutral-400 tabular-nums">· {colorCount} colors</span>
          )}
        </div>

        {/* Price + Quick Add to Cart Button */}
        <div className="mt-1.5 flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-[14px] font-bold text-orange-600 tabular-nums">
              {priceRange.hasRange && (
                <span className="text-[11px] font-normal text-neutral-500 mr-1">from</span>
              )}
              ₹{displayPrice.toLocaleString('en-IN')}
            </span>
            {!priceRange.hasRange && defaultMrp > displayPrice && (
              <span className="text-[11px] text-neutral-400 line-through tabular-nums truncate">
                ₹{defaultMrp.toLocaleString('en-IN')}
              </span>
            )}
          </div>

          <button
            disabled={outOfStock}
            onClick={(e) => {
              e.stopPropagation();
              addToCart(product, { qty: 1 });
            }}
            title={outOfStock ? 'Out of stock' : 'Quick add to bag'}
            aria-label={`Add ${product.name} to bag`}
            className="h-7 px-2.5 rounded-full border border-neutral-300 text-neutral-800 hover:border-neutral-950 hover:bg-neutral-950 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors shrink-0"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}
