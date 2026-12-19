import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from '../utils/api.js';
import { playChime } from '../utils/sound.js';

const StoreContext = createContext(null);

const LS_CART = 'shine_cart_v1';
const LS_WISHLIST = 'shine_wishlist_v1';
const LS_RECENT = 'shine_recent_v1';
const LS_CUSTOMER = 'shine_customer_v1';
const LS_SELLER = 'shine_seller_v1';
const LS_MUTED = 'shine_muted_v1';

function readLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function StoreProvider({ children }) {
  const [booting, setBooting] = useState(true);
  const [routeLoading, setRouteLoading] = useState(false);

  // Navigation view state (strict components architecture, no router dependency bloat)
  const [view, setView] = useState('home'); // 'home' | 'catalog' | 'product' | 'checkout' | 'customer-login' | 'seller-login' | 'account' | 'seller'
  const [accountTab, setAccountTab] = useState('profile');
  const [selectedProductId, setSelectedProductId] = useState(null);
  const [catalogParams, setCatalogParams] = useState({ q: '', category: 'All' });
  const [pendingCheckoutAfterLogin, setPendingCheckoutAfterLogin] = useState(false);

  // Catalog & meta
  const [meta, setMeta] = useState({ heroSlides: [], razorpayMode: 'simulated_test', razorpayKeyId: null });
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [coupons, setCoupons] = useState([]);

  // User sessions (guest shopping supported!)
  const [customer, setCustomer] = useState(() => readLS(LS_CUSTOMER, null));
  const [seller, setSeller] = useState(() => readLS(LS_SELLER, null));

  // Persistent cart, wishlist, recently viewed
  const [cart, setCart] = useState(() => readLS(LS_CART, []));
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [wishlistIds, setWishlistIds] = useState(() => readLS(LS_WISHLIST, ['prod-2']));
  const [recentlyViewedIds, setRecentlyViewedIds] = useState(() => readLS(LS_RECENT, ['prod-1', 'prod-4']));

  // Drawers, modals, audio & toasts
  const [cartOpen, setCartOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [soundMuted, setSoundMuted] = useState(() => readLS(LS_MUTED, false));
  const [toasts, setToasts] = useState([]);
  const [lastConfirmedOrder, setLastConfirmedOrder] = useState(null);

  useEffect(() => {
    try { localStorage.setItem(LS_CART, JSON.stringify(cart)); } catch {}
  }, [cart]);

  useEffect(() => {
    try { localStorage.setItem(LS_WISHLIST, JSON.stringify(wishlistIds)); } catch {}
  }, [wishlistIds]);

  useEffect(() => {
    try { localStorage.setItem(LS_RECENT, JSON.stringify(recentlyViewedIds)); } catch {}
  }, [recentlyViewedIds]);

  useEffect(() => {
    try { localStorage.setItem(LS_CUSTOMER, JSON.stringify(customer)); } catch {}
  }, [customer]);

  useEffect(() => {
    try { localStorage.setItem(LS_SELLER, JSON.stringify(seller)); } catch {}
  }, [seller]);

  useEffect(() => {
    try { localStorage.setItem(LS_MUTED, JSON.stringify(soundMuted)); } catch {}
  }, [soundMuted]);

  const notify = useCallback((message, type = 'info', sound = null) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    if (sound) playChime(sound, soundMuted);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, [soundMuted]);

  const refreshProducts = useCallback(async () => {
    try {
      const data = await api.getProducts();
      setProducts(data.products || []);
    } catch (err) {
      console.error('Failed to load products:', err);
    }
  }, []);

  const refreshCustomerProfile = useCallback(async (userId) => {
    const id = userId || customer?.id;
    if (!id) return;
    try {
      const data = await api.getProfile(id);
      if (data.user) setCustomer(data.user);
    } catch {}
  }, [customer?.id]);

  // Initial load with blurred SHINE logo overlay
  useEffect(() => {
    let alive = true;
    async function bootstrap() {
      try {
        const [metaRes, catRes, prodRes, coupRes] = await Promise.all([
          api.getMeta(),
          api.getCategories(),
          api.getProducts(),
          api.getCoupons(),
        ]);
        if (!alive) return;
        setMeta(metaRes);
        setCategories(catRes.categories || []);
        setProducts(prodRes.products || []);
        setCoupons(coupRes.coupons || []);
      } catch (err) {
        console.error('Bootstrap error:', err);
      } finally {
        setTimeout(() => {
          if (alive) setBooting(false);
        }, 900);
      }
    }
    bootstrap();
    return () => { alive = false; };
  }, []);

  const navigateTo = useCallback((nextView, opts = {}) => {
    setRouteLoading(false);
    if (opts.catalogParams) setCatalogParams(opts.catalogParams);
    if (opts.productId) {
      setSelectedProductId(opts.productId);
      setRecentlyViewedIds((prev) => [opts.productId, ...prev.filter((id) => id !== opts.productId)].slice(0, 10));
    }
    if (opts.accountTab) setAccountTab(opts.accountTab);
    setView(nextView);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openCategory = useCallback((category) => {
    navigateTo('catalog', { catalogParams: { q: '', category } });
  }, [navigateTo]);

  const openSearch = useCallback((q) => {
    navigateTo('catalog', { catalogParams: { q: q || '', category: 'All' } });
  }, [navigateTo]);

  const openProduct = useCallback((productId) => {
    navigateTo('product', { productId });
  }, [navigateTo]);

  // Cart helpers
  const addToCart = useCallback((product, { size, color, qty = 1, openDrawer = false } = {}) => {
    if (!product) return;
    if (product.stockCount <= 0) {
      notify('This item is currently out of stock.', 'error', 'error');
      return;
    }
    const chosenSize = size || product.sizes?.[0] || 'ONE SIZE';
    const chosenColor = color || product.selectedColorDefault || product.colors?.[0] || 'Standard';

    setCart((prev) => {
      const idx = prev.findIndex(
        (it) => it.productId === product.id && it.size === chosenSize && it.color === chosenColor
      );
      if (idx > -1) {
        const nextQty = Math.min(product.stockCount, prev[idx].qty + qty);
        const updated = [...prev];
        updated[idx] = { ...updated[idx], qty: nextQty, price: product.price, maxStock: product.stockCount };
        return updated;
      }
      return [
        ...prev,
        {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          image: product.images?.[0]?.url || '',
          imageStyle: product.images?.[0]?.style || {},
          size: chosenSize,
          color: chosenColor,
          price: product.price,
          mrp: product.mrp,
          qty: Math.min(qty, product.stockCount),
          maxStock: product.stockCount,
        },
      ];
    });
    notify(`Added to bag · ${product.name}`, 'success', 'cart');
    if (openDrawer) setCartOpen(true);
  }, [notify]);

  const updateCartQty = useCallback((productId, size, color, nextQty) => {
    setCart((prev) => {
      if (nextQty <= 0) {
        return prev.filter((it) => !(it.productId === productId && it.size === size && it.color === color));
      }
      return prev.map((it) => {
        if (it.productId === productId && it.size === size && it.color === color) {
          const liveProduct = products.find((p) => p.id === productId);
          const cap = liveProduct ? liveProduct.stockCount : it.maxStock || 20;
          return { ...it, qty: Math.min(nextQty, Math.max(1, cap)) };
        }
        return it;
      });
    });
  }, [products]);

  const removeFromCart = useCallback((productId, size, color) => {
    setCart((prev) =>
      prev.filter((it) => !(it.productId === productId && it.size === size && it.color === color))
    );
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setAppliedCoupon(null);
  }, []);

  // Wishlist helper
  const toggleWishlist = useCallback((productId) => {
    setWishlistIds((prev) => {
      const exists = prev.includes(productId);
      if (exists) {
        notify('Removed from wishlist', 'info');
        return prev.filter((id) => id !== productId);
      }
      notify('Saved to wishlist', 'success', 'wishlist');
      return [productId, ...prev];
    });
  }, [notify]);

  // Checkout gate: guests can shop freely, OTP sign-in prompted ONLY at checkout!
  const proceedToCheckout = useCallback(() => {
    setCartOpen(false);
    if (!cart.length) {
      notify('Your shopping bag is empty.', 'error', 'error');
      return;
    }
    if (!customer) {
      setPendingCheckoutAfterLogin(true);
      navigateTo('customer-login');
      notify('Please sign in with OTP to complete checkout.', 'info');
      return;
    }
    navigateTo('checkout');
  }, [cart.length, customer, navigateTo, notify]);

  const cartCount = cart.reduce((acc, it) => acc + it.qty, 0);
  const cartSubtotal = cart.reduce((acc, it) => acc + it.price * it.qty, 0);
  const cartDiscount = appliedCoupon
    ? Math.min(Math.round((cartSubtotal * appliedCoupon.discountPercent) / 100), appliedCoupon.maxDiscount)
    : 0;
  const cartShipping = cartSubtotal === 0 ? 0 : cartSubtotal - cartDiscount >= 799 ? 0 : 49;
  const cartTotal = Math.max(0, cartSubtotal - cartDiscount + cartShipping);

  const value = {
    booting,
    setBooting,
    routeLoading,
    setRouteLoading,
    view,
    accountTab,
    setAccountTab,
    selectedProductId,
    catalogParams,
    setCatalogParams,
    pendingCheckoutAfterLogin,
    setPendingCheckoutAfterLogin,
    meta,
    categories,
    products,
    coupons,
    customer,
    setCustomer,
    seller,
    setSeller,
    cart,
    cartCount,
    cartSubtotal,
    cartDiscount,
    cartShipping,
    cartTotal,
    appliedCoupon,
    setAppliedCoupon,
    wishlistIds,
    recentlyViewedIds,
    cartOpen,
    setCartOpen,
    chatOpen,
    setChatOpen,
    soundMuted,
    setSoundMuted,
    toasts,
    lastConfirmedOrder,
    setLastConfirmedOrder,
    notify,
    refreshProducts,
    refreshCustomerProfile,
    navigateTo,
    openCategory,
    openSearch,
    openProduct,
    addToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    toggleWishlist,
    proceedToCheckout,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
