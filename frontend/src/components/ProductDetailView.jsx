import React, { useState, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Share2,
  Truck,
  RotateCcw,
  Banknote,
  BadgeCheck,
  Minus,
  Plus,
  X,
  Play,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api, resolveMediaUrl } from '../utils/api.js';
import SafeImage from './SafeImage.jsx';
import ProductCard from './ProductCard.jsx';

export default function ProductDetailView() {
  const {
    selectedProductId,
    products,
    wishlistIds,
    toggleWishlist,
    addToCart,
    navigateTo,
    openCategory,
    notify,
  } = useStore();

  const [product, setProduct] = useState(null);
  const [recommended, setRecommended] = useState([]);
  const [imgIdx, setImgIdx] = useState(0);
  const [selectedColor, setSelectedColor] = useState('');
  const [selectedSize, setSelectedSize] = useState('');
  const [qty, setQty] = useState(1);
  const [pincode, setPincode] = useState('532312');
  const [editingPin, setEditingPin] = useState(false);
  const [descOpen, setDescOpen] = useState(true);
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    const local = products.find((p) => p.id === selectedProductId);
    if (local) {
      setProduct(local);
      setSelectedColor(local.selectedColorDefault || local.colors?.[0] || 'Standard');
      setSelectedSize(local.sizes?.[0] || 'ONE SIZE');
      setImgIdx(0);
      setQty(1);
    }
    if (selectedProductId) {
      api.getProductDetail(selectedProductId)
        .then((res) => {
          if (!alive) return;
          setProduct(res.product);
          setRecommended(res.recommended || []);
          setSelectedColor(res.product.selectedColorDefault || res.product.colors?.[0] || 'Standard');
          setSelectedSize(res.product.sizes?.[0] || 'ONE SIZE');
        })
        .catch(() => {});
    }
    return () => { alive = false; };
  }, [selectedProductId, products]);

  if (!product) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 py-20 text-center text-sm text-neutral-500">
        Loading product details...
      </div>
    );
  }

  const baseImages = product.images?.length ? product.images : [{ url: '', style: {} }];
  const previewUrl = resolveMediaUrl(product.previewMediaUrl || '');
  const detectedPreviewType =
    product.previewMediaType ||
    (previewUrl.split('?')[0].toLowerCase().match(/\.(mp4|webm|mov)$/) ? 'video' : 'gif');
  const galleryItems = previewUrl
    ? [
        ...baseImages.map((im) => ({ ...im, kind: 'image' })),
        { url: previewUrl, style: {}, kind: detectedPreviewType },
      ]
    : baseImages.map((im) => ({ ...im, kind: 'image' }));
  const activeImg = galleryItems[imgIdx % galleryItems.length];
  const isWishlisted = wishlistIds.includes(product.id);
  const outOfStock = Number(product.stockCount) <= 0;

  // Deterministic delivery estimate from pincode
  const deliveryDate = (() => {
    const d = new Date();
    const extra = pincode.startsWith('4') || pincode.startsWith('5') ? 4 : 6;
    d.setDate(d.getDate() + extra);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  })();

  const handleShare = () => {
    if (navigator.clipboard) navigator.clipboard.writeText(window.location.href).catch(() => {});
    notify('Product link copied to clipboard', 'info');
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Breadcrumb */}
      <nav className="text-xs text-neutral-500 mb-6 flex flex-wrap items-center gap-1.5">
        <button onClick={() => navigateTo('home')} className="hover:text-neutral-950">Home</button>
        <span>/</span>
        <button onClick={() => openCategory(product.category)} className="hover:text-neutral-950">{product.category}</button>
        <span>/</span>
        <span className="text-neutral-400">{product.subcategory}</span>
        <span>/</span>
        <span className="font-semibold text-neutral-950 truncate max-w-[260px]">{product.name}</span>
      </nav>

      {/* Main Split PDP Layout (matching user screenshots) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-8 lg:gap-12 items-start">
        {/* Left: Sticky Thumbnail Strip + Main Gallery */}
        <div className="grid grid-cols-1 sm:grid-cols-[72px_1fr] gap-3 lg:sticky lg:top-28">
          {/* Thumbnails */}
          <div className="flex sm:flex-col gap-2.5 order-2 sm:order-1 overflow-x-auto no-scrollbar">
            {galleryItems.map((im, i) => (
              <button
                key={i}
                onClick={() => setImgIdx(i)}
                className={`relative w-16 h-20 sm:w-full sm:h-20 shrink-0 overflow-hidden bg-neutral-100 border transition-all ${
                  i === imgIdx ? 'border-neutral-950 ring-1 ring-neutral-950' : 'border-neutral-200 hover:border-neutral-400'
                }`}
              >
                {im.kind === 'video' ? (
                  <video src={im.url} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                ) : (
                  <SafeImage src={im.url} alt={`${product.name} view ${i + 1}`} className="w-full h-full object-cover" style={im.style} />
                )}
                {im.kind !== 'image' && (
                  <span className="absolute inset-0 bg-black/30 flex items-center justify-center">
                    <Play className="w-4 h-4 text-white fill-white" />
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* Primary Image / Video Stage */}
          <div className="relative aspect-[3/4] bg-neutral-100 overflow-hidden order-1 sm:order-2 group">
            {activeImg.kind === 'video' ? (
              <video
                key={activeImg.url}
                src={activeImg.url}
                autoPlay
                muted
                loop
                playsInline
                controls
                className="w-full h-full object-cover bg-black"
              />
            ) : (
              <>
                <SafeImage
                  src={activeImg.url}
                  alt={product.name}
                  loading="eager"
                  className="w-full h-full object-cover cursor-zoom-in transition-transform duration-300"
                  style={activeImg.style}
                />
                <button
                  onClick={() => setZoomOpen(true)}
                  aria-label="Open enlarged image"
                  className="absolute inset-0 cursor-zoom-in"
                />
              </>
            )}
            {galleryItems.length > 1 && (
              <>
                <button
                  onClick={() => setImgIdx((i) => (i - 1 + galleryItems.length) % galleryItems.length)}
                  aria-label="Previous photo"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 text-neutral-900 shadow flex items-center justify-center hover:bg-white transition-all"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setImgIdx((i) => (i + 1) % galleryItems.length)}
                  aria-label="Next photo"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 text-neutral-900 shadow flex items-center justify-center hover:bg-white transition-all"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Right: Contiguous Purchase Module */}
        <div className="space-y-6">
          <div>
            <div className="flex items-start justify-between gap-4">
              <h1 className="font-display text-lg sm:text-xl font-bold text-neutral-950 leading-snug">
                {product.name}
              </h1>
              <button
                onClick={handleShare}
                title="Share product"
                aria-label="Share product"
                className="p-1.5 text-neutral-600 hover:text-neutral-950 transition-colors shrink-0"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-neutral-500 mt-1">
              Product code: <span className="font-mono">{product.sku}</span>
            </p>

            <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
              <span className="text-xl font-bold text-orange-600 tabular-nums">
                ₹{Number(product.price).toLocaleString('en-IN')}
              </span>
              {product.mrp > product.price && (
                <span className="text-sm text-neutral-400 line-through tabular-nums">
                  ₹{Number(product.mrp).toLocaleString('en-IN')}
                </span>
              )}
              <span className="text-[11px] text-neutral-500">Price inclusive of all taxes</span>
            </div>
            <p className="mt-1.5 text-xs text-neutral-600 tabular-nums">
              {outOfStock ? (
                <span className="text-red-600 font-semibold">Out of stock</span>
              ) : product.stockCount <= 12 ? (
                <span className="text-orange-700 font-medium">Only {product.stockCount} left in stock</span>
              ) : (
                <span className="text-emerald-700 font-medium">In stock · {product.stockCount} available</span>
              )}
            </p>
          </div>

          {/* Color Selector */}
          <div>
            <div className="flex items-center justify-between text-xs mb-2.5">
              <span>
                <span className="text-neutral-500">Color:</span>{' '}
                <strong className="uppercase tracking-wider text-neutral-950">{selectedColor}</strong>
              </span>
              <button onClick={() => setZoomOpen(true)} className="text-blue-600 hover:underline font-medium">
                Large Image
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {(product.colors || ['Standard']).map((c) => (
                <button
                  key={c}
                  onClick={() => setSelectedColor(c)}
                  className={`px-3 py-1.5 border text-xs font-medium transition-all ${
                    selectedColor === c
                      ? 'border-neutral-950 bg-neutral-950 text-white'
                      : 'border-neutral-300 text-neutral-800 hover:border-neutral-950'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {/* Size Selector */}
          <div>
            <div className="text-xs font-semibold text-neutral-900 mb-2.5">Size</div>
            <div className="flex flex-wrap gap-2">
              {(product.sizes || ['ONE SIZE']).map((sz) => (
                <button
                  key={sz}
                  onClick={() => setSelectedSize(sz)}
                  className={`min-w-[54px] px-3.5 py-2 rounded-full border text-xs font-semibold transition-all ${
                    selectedSize === sz
                      ? 'border-neutral-950 text-neutral-950 ring-1 ring-neutral-950'
                      : 'border-neutral-300 text-neutral-700 hover:border-neutral-800'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </div>

          {/* Quantity Stepper */}
          <div className="flex items-center gap-4">
            <span className="text-xs font-semibold text-neutral-700">QTY</span>
            <div className="inline-flex items-center border border-neutral-300">
              <button
                onClick={() => setQty((q) => Math.max(1, q - 1))}
                aria-label="Decrease quantity"
                className="w-8 h-8 flex items-center justify-center text-neutral-700 hover:bg-neutral-100"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="w-10 text-center text-xs font-semibold tabular-nums">{qty}</span>
              <button
                onClick={() => setQty((q) => Math.min(Math.max(1, product.stockCount), q + 1))}
                aria-label="Increase quantity"
                className="w-8 h-8 flex items-center justify-center text-neutral-700 hover:bg-neutral-100"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex items-center gap-3">
            <button
              disabled={outOfStock}
              onClick={() =>
                addToCart(product, { size: selectedSize, color: selectedColor, qty, openDrawer: true })
              }
              className="flex-1 h-12 bg-neutral-950 text-white text-sm font-bold hover:bg-neutral-800 active:scale-[0.99] disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            >
              {outOfStock ? 'Out of Stock' : 'Add To Cart'}
            </button>
            <button
              onClick={() => toggleWishlist(product.id)}
              aria-label="Toggle wishlist"
              className="w-12 h-12 rounded-full border border-neutral-300 flex items-center justify-center hover:border-neutral-950 transition-colors shrink-0"
            >
              <Heart className={`w-5 h-5 ${isWishlisted ? 'fill-red-500 text-red-500' : 'text-neutral-800'}`} />
            </button>
          </div>

          {/* Delivery & Return Details */}
          <div className="pt-4 border-t border-neutral-200 space-y-4">
            <h3 className="text-xs font-bold text-neutral-950">Delivery &amp; Return Details</h3>

            <div className="border border-neutral-200 px-3.5 py-2.5 flex items-center justify-between text-xs">
              {editingPin ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (/^\d{6}$/.test(pincode)) {
                      setEditingPin(false);
                      notify(`Delivery estimate updated for ${pincode}`, 'info');
                    } else {
                      notify('Enter a valid 6-digit Indian pincode', 'error', 'error');
                    }
                  }}
                  className="flex items-center gap-2 w-full"
                >
                  <input
                    type="text"
                    maxLength={6}
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
                    className="flex-1 text-xs font-mono focus:outline-none"
                    placeholder="6-digit pincode"
                    autoFocus
                  />
                  <button type="submit" className="text-blue-600 font-semibold">Check</button>
                </form>
              ) : (
                <>
                  <span>
                    <span className="text-neutral-500">Pincode</span> |{' '}
                    <strong className="font-mono text-neutral-900">{pincode}</strong>
                  </span>
                  <button onClick={() => setEditingPin(true)} className="text-blue-600 font-semibold hover:underline">
                    Change
                  </button>
                </>
              )}
            </div>

            <div className="space-y-3 text-xs text-neutral-700">
              <div className="flex items-start gap-3">
                <Truck className="w-4 h-4 mt-0.5 text-neutral-800 shrink-0" />
                <div>
                  <p className="font-semibold text-neutral-950">Expected Delivery {deliveryDate}</p>
                  <p className="text-[11px] text-neutral-500">The final delivery date will depend on the items in your bag.</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <RotateCcw className="w-4 h-4 mt-0.5 text-neutral-800 shrink-0" />
                <div>
                  <p className="font-semibold text-neutral-950">7 day Return and Exchange</p>
                  <p className="text-[11px] text-neutral-500">Instant refund status &amp; automatic stock restock on order cancellation.</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Banknote className="w-4 h-4 text-neutral-800 shrink-0" />
                <p className="font-semibold text-neutral-950">Cash on Delivery &amp; Razorpay Test Mode Available</p>
              </div>
            </div>

            {/* 3-Column Trust Strip */}
            <div className="grid grid-cols-3 bg-neutral-50 border border-neutral-100 py-4 text-center text-[11px] font-medium text-neutral-800">
              <div className="flex flex-col items-center gap-1.5 px-2">
                <BadgeCheck className="w-5 h-5 stroke-[1.6]" />
                <span>Assured Quality</span>
              </div>
              <div className="flex flex-col items-center gap-1.5 px-2 border-x border-neutral-200/70">
                <RotateCcw className="w-5 h-5 stroke-[1.6]" />
                <span>Easy Returns</span>
              </div>
              <div className="flex flex-col items-center gap-1.5 px-2">
                <Truck className="w-5 h-5 stroke-[1.6]" />
                <span>Free Shipping</span>
              </div>
            </div>
          </div>

          {/* Collapsible Description & Other Information Specs Table */}
          <div className="pt-2 border-t border-neutral-200">
            <button
              onClick={() => setDescOpen((o) => !o)}
              className="w-full py-3 flex items-center justify-between text-xs font-bold text-neutral-950"
            >
              <span>Description</span>
              <span>{descOpen ? '−' : '+'}</span>
            </button>
            {descOpen && (
              <div className="pb-4 space-y-4">
                <p className="text-xs text-neutral-600 leading-relaxed">{product.description}</p>
                <div className="border border-neutral-200 text-xs overflow-hidden">
                  <table className="w-full border-collapse">
                    <tbody>
                      {[
                        ['Occasion', product.occasion],
                        ['Fit', product.fit],
                        ['USP', product.usp],
                        ['Material Type', product.material],
                        ['Product Code', product.sku],
                      ].map(([k, v]) => (
                        <tr key={k} className="border-b border-neutral-200 last:border-0">
                          <td className="py-2 px-3 bg-neutral-50 text-neutral-600 w-2/5 font-medium">{k}</td>
                          <td className="py-2 px-3 text-neutral-900">{v || '—'}</td>
                        </tr>
                      ))}
                      <tr className="bg-neutral-100/80">
                        <td colSpan={2} className="py-1.5 px-3 font-bold text-neutral-900">Other Information</td>
                      </tr>
                      {[
                        ['MRP', `Rs. ${Number(product.mrp || product.price).toFixed(2)} inclusive of all taxes`],
                        ['Sold By', product.soldBy],
                        ['Net Qty', product.netQty || '1 N'],
                        ['Country Of Origin', product.origin || 'INDIA'],
                        ['Commodity', `${product.gender}'s ${product.subcategory}`],
                      ].map(([k, v]) => (
                        <tr key={k} className="border-t border-neutral-200">
                          <td className="py-2 px-3 bg-neutral-50 text-neutral-600 w-2/5 font-medium">{k}</td>
                          <td className="py-2 px-3 text-neutral-800">{v}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Recommended Picks */}
      {recommended.length > 0 && (
        <section className="mt-14 pt-8 border-t border-neutral-200">
          <h2 className="font-display text-lg font-bold text-neutral-950 mb-5">Recommended Picks</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {recommended.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {/* Lightbox Zoom Modal */}
      {zoomOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomOpen(false)}
        >
          <button
            onClick={() => setZoomOpen(false)}
            aria-label="Close zoom view"
            className="absolute top-5 right-5 w-10 h-10 rounded-full bg-white text-neutral-950 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="max-h-[88vh] max-w-xl w-full overflow-hidden bg-white" onClick={(e) => e.stopPropagation()}>
            <SafeImage src={activeImg.url} alt={product.name} className="w-full h-auto max-h-[85vh] object-contain" style={activeImg.style} />
          </div>
        </div>
      )}
    </div>
  );
}
