import React, { useState, useEffect } from 'react';
import { X, Minus, Plus, Trash2, ShoppingBag, Tag, AlertCircle, ChevronRight } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api } from '../utils/api.js';
import { getColorVariant } from '../utils/variants.js';
import SafeImage from './SafeImage.jsx';

export default function CartDrawer() {
  const {
    customer,
    products,
    cartOpen,
    setCartOpen,
    cart,
    cartSubtotal,
    cartDiscount,
    cartShipping,
    cartTotal,
    cartCheckingStock,
    cartReady,
    validateCartStock,
    appliedCoupon,
    setAppliedCoupon,
    updateCartQty,
    removeFromCart,
    proceedToCheckout,
    refreshCoupons,
    notify,
    openCategory,
    navigateTo,
  } = useStore();

  const [couponInput, setCouponInput] = useState('');
  const [validating, setValidating] = useState(false);
  const [defaultAddress, setDefaultAddress] = useState(null);

  useEffect(() => {
    if (!cartOpen || !customer?.id) {
      setDefaultAddress(null);
      return;
    }
    api
      .getAddresses(customer.id)
      .then((res) => {
        const list = res.addresses || [];
        setDefaultAddress(list.find((a) => a.isDefault) || list[0] || null);
      })
      .catch(() => setDefaultAddress(null));
  }, [cartOpen, customer?.id]);

  // Check live stock every time the bag opens (once DB cart hydration finishes)
  useEffect(() => {
    if (cartOpen && cartReady && cart.length > 0) {
      validateCartStock(null, { silent: true });
    }
  }, [cartOpen, cartReady]);

  if (!cartOpen) return null;

  const getItemStockMeta = (item) => {
    if (item.unavailable) return { available: 0, outOfStock: true, insufficient: false };
    const liveProduct = products.find((p) => p.id === item.productId);
    const liveVariant = liveProduct ? getColorVariant(liveProduct, item.color) : null;
    const available = liveProduct
      ? Math.max(0, Number(liveVariant ? liveVariant.stockCount : liveProduct.stockCount || 0))
      : Math.max(0, Number(item.availableStock ?? item.maxStock ?? 0));
    const outOfStock = available <= 0;
    const insufficient = !outOfStock && item.qty > available;
    return { available, outOfStock, insufficient };
  };

  const stockIssuesCount = cart.filter((it) => {
    const s = getItemStockMeta(it);
    return s.outOfStock || s.insufficient;
  }).length;

  const remainingForFreeShip = Math.max(0, 799 - (cartSubtotal - cartDiscount));

  const applyCoupon = async (e) => {
    e.preventDefault();
    if (!couponInput.trim()) return;
    setValidating(true);
    try {
      const res = await api.validateCoupon(couponInput.trim(), cartSubtotal, customer?.id);
      setAppliedCoupon(res.coupon);
      setCouponInput('');
      notify(`Applied ${res.coupon.code} — saved ₹${res.discount}!`, 'success', 'cart');
    } catch (err) {
      if (err.status === 409) refreshCoupons(customer?.id);
      notify(err.message, 'error', 'error');
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="fixed inset-0 bottom-[58px] md:bottom-0 z-[65] md:z-[90]">
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity"
        onClick={() => setCartOpen(false)}
      />
      <aside className="absolute right-0 top-0 bottom-0 w-full md:max-w-md bg-white shadow-2xl flex flex-col animate-shine-drawer">
        {/* Header */}
        <div className="px-4 md:px-5 pt-3.5 pb-3 border-b border-neutral-200 relative">
          <div className="flex items-center justify-center md:justify-between">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 hidden md:block" />
              <h2 className="font-display text-[15px] md:text-sm font-bold text-neutral-950">
                <span className="md:hidden">Cart</span>
                <span className="hidden md:inline">Shopping Bag</span>
              </h2>
              <span className="text-xs text-neutral-500 tabular-nums">({cart.reduce((a, b) => a + b.qty, 0)})</span>
            </div>
            <button
              onClick={() => setCartOpen(false)}
              aria-label="Close bag"
              className="absolute right-3 md:static p-1.5 text-neutral-700 hover:text-neutral-950"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {customer && defaultAddress && (
            <button
              type="button"
              onClick={() => {
                setCartOpen(false);
                navigateTo('account', { accountTab: 'addresses' });
              }}
              className="md:hidden mt-1 w-full flex items-center justify-center gap-0.5 text-[11px] text-neutral-600 hover:text-neutral-950 truncate"
            >
              <span className="truncate">
                {defaultAddress.name} | {defaultAddress.pincode}, {defaultAddress.city}
              </span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
        </div>

        {/* Free shipping indicator */}
        {cart.length > 0 && (
          <div className="px-5 py-2.5 bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-700">
            {remainingForFreeShip === 0 ? (
              <span className="font-medium text-emerald-700">You unlocked Free Shipping on this order.</span>
            ) : (
              <span>
                Add <strong className="tabular-nums text-neutral-950">₹{remainingForFreeShip}</strong> more for Free Shipping.
              </span>
            )}
          </div>
        )}

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {!customer ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-16">
              <ShoppingBag className="w-10 h-10 text-neutral-300 stroke-[1.4] mb-3" />
              <p className="font-display text-sm font-bold text-neutral-900">Sign in to use your bag</p>
              <p className="text-xs text-neutral-500 mt-1 mb-5">Log in to save items to your bag and check out securely.</p>
              <button
                onClick={() => {
                  setCartOpen(false);
                  navigateTo('customer-login');
                }}
                className="px-6 py-2.5 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800"
              >
                Sign In
              </button>
            </div>
          ) : cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-14">
              <div className="flex items-center gap-4">
                <ShoppingBag className="w-11 h-11 text-neutral-300 stroke-[1.3]" />
                <div className="text-left">
                  <p className="font-display text-[15px] font-bold text-neutral-950">Your cart is empty</p>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    You can{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setCartOpen(false);
                        navigateTo('categories');
                      }}
                      className="text-blue-600 font-semibold hover:underline md:hidden"
                    >
                      Shop by Category
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCartOpen(false);
                        openCategory('All');
                      }}
                      className="text-blue-600 font-semibold hover:underline hidden md:inline"
                    >
                      Shop by Category
                    </button>
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setCartOpen(false);
                  openCategory('All');
                }}
                className="hidden md:inline-flex mt-6 px-6 py-2.5 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800"
              >
                Start Shopping
              </button>
            </div>
          ) : (
            cart.map((item) => {
              const { available, outOfStock, insufficient } = getItemStockMeta(item);
              const lowStock = !outOfStock && !insufficient && available > 0 && available < 5;
              return (
                <div
                  key={`${item.productId}-${item.size}-${item.color}`}
                  className={`flex gap-3.5 pb-4 border-b border-neutral-100 last:border-0 ${
                    outOfStock || insufficient ? 'opacity-90' : ''
                  }`}
                >
                  <div className="relative w-20 h-24 bg-neutral-100 shrink-0 overflow-hidden">
                    <SafeImage
                      src={item.image}
                      alt={item.name}
                      width={200}
                      className={`w-full h-full object-cover ${outOfStock ? 'grayscale opacity-60' : ''}`}
                      style={item.imageStyle}
                    />
                    {outOfStock && (
                      <div className="absolute inset-0 bg-black/45 flex items-center justify-center px-1">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-white text-center leading-tight">
                          Out of Stock
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-neutral-900 line-clamp-2">{item.name}</p>
                        <button
                          onClick={() => removeFromCart(item.productId, item.size, item.color)}
                          aria-label="Remove item"
                          className="text-neutral-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-[11px] text-neutral-500 mt-0.5">
                        {item.color} · Size {item.size}
                      </p>

                      {outOfStock && (
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold" style={{ color: '#FB2C36' }}>
                          <span>{item.unavailable ? 'No longer available' : 'Out of stock'}</span>
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.productId, item.size, item.color)}
                            className="underline text-[10px] hover:opacity-80 shrink-0"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                      {insufficient && (
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold" style={{ color: '#FB2C36' }}>
                          <span>Hurry, Only {available} left!</span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.productId, item.size, item.color, available)}
                            className="underline text-[10px] hover:opacity-80 shrink-0"
                          >
                            Set to {available}
                          </button>
                        </div>
                      )}
                      {lowStock && (
                        <p className="mt-1 text-[11px] font-semibold" style={{ color: '#FB2C36' }}>
                          Hurry, Only {available} left!
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <div className="inline-flex items-center border border-neutral-300">
                        <button
                          onClick={() => updateCartQty(item.productId, item.size, item.color, item.qty - 1)}
                          className="w-6 h-6 flex items-center justify-center hover:bg-neutral-100"
                          aria-label="Decrease qty"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-7 text-center text-[11px] font-semibold tabular-nums">{item.qty}</span>
                        <button
                          disabled={outOfStock || item.qty >= available}
                          onClick={() => updateCartQty(item.productId, item.size, item.color, item.qty + 1)}
                          className="w-6 h-6 flex items-center justify-center hover:bg-neutral-100 disabled:opacity-35 disabled:cursor-not-allowed"
                          aria-label="Increase qty"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <span className={`text-xs font-bold tabular-nums ${outOfStock ? 'text-neutral-400 line-through' : 'text-orange-600'}`}>
                        ₹{(item.price * item.qty).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Totals & Checkout CTA */}
        {cart.length > 0 && (
          <div className="px-5 py-4 border-t border-neutral-200 bg-white space-y-3">
            {/* Coupon Box */}
            {appliedCoupon ? (
              <div className="flex items-center justify-between px-3 py-2 bg-emerald-50 border border-emerald-200 text-xs">
                <span className="flex items-center gap-1.5 text-emerald-800 font-medium">
                  <Tag className="w-3.5 h-3.5" />
                  <span className="font-mono font-bold">{appliedCoupon.code}</span> applied (−₹{cartDiscount})
                  <span className="text-[10px] font-normal text-emerald-700">· 1/account</span>
                </span>
                <button onClick={() => setAppliedCoupon(null)} className="text-[11px] underline text-emerald-900">
                  Remove
                </button>
              </div>
            ) : (
              <form onSubmit={applyCoupon} className="flex gap-2">
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Promo code (try SGZ2112)"
                  className="flex-1 h-9 px-3 border border-neutral-300 text-xs font-mono focus:outline-none focus:border-neutral-950"
                />
                <button
                  type="submit"
                  disabled={validating}
                  className="px-4 h-9 border border-neutral-950 text-xs font-semibold hover:bg-neutral-950 hover:text-white transition-colors"
                >
                  Apply
                </button>
              </form>
            )}

            <div className="space-y-1.5 text-xs pt-1">
              <div className="flex justify-between text-neutral-600">
                <span>Subtotal</span>
                <span className="tabular-nums">₹{cartSubtotal.toLocaleString('en-IN')}</span>
              </div>
              {cartDiscount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Coupon Discount</span>
                  <span className="tabular-nums">−₹{cartDiscount.toLocaleString('en-IN')}</span>
                </div>
              )}
              <div className="flex justify-between text-neutral-600">
                <span>Shipping</span>
                <span className="tabular-nums">{cartShipping === 0 ? 'Free' : `₹${cartShipping}`}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-neutral-950 pt-2 border-t border-neutral-200">
                <span>Total</span>
                <span className="tabular-nums">₹{cartTotal.toLocaleString('en-IN')}</span>
              </div>
            </div>

            {stockIssuesCount > 0 && (
              <div className="flex items-start gap-2 px-3 py-2 border border-red-200 bg-red-50 text-[11px]" style={{ color: '#FB2C36' }}>
                <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span className="font-medium">
                  Remove out-of-stock items or adjust quantity before proceeding to checkout.
                </span>
              </div>
            )}

            <button
              onClick={proceedToCheckout}
              disabled={cartCheckingStock || stockIssuesCount > 0}
              className="w-full h-11 bg-neutral-950 text-white text-xs font-bold uppercase tracking-wider hover:bg-neutral-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              {cartCheckingStock
                ? 'Checking Stock...'
                : stockIssuesCount > 0
                  ? 'Update Out-of-Stock Items'
                  : 'Proceed to Checkout'}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
