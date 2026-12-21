import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { api, clearAuthToken } from '../utils/api.js';
import { playChime } from '../utils/sound.js';
import { getColorVariant } from '../utils/variants.js';
import { parseLocation, syncBrowserUrl } from '../utils/router.js';
import { DEFAULT_CATEGORIES, mergeCategoriesWithDefaults } from '../data/defaultCategories.js';

const StoreContext = createContext(null);

const LS_CART = 'shine_cart_v1';
const LS_WISHLIST = 'shine_wishlist_v1';
const LS_RECENT = 'shine_recent_v1';
const LEGACY_LS_CUSTOMER = 'shine_customer_v1';
const LEGACY_LS_SELLER = 'shine_seller_v1';
const LS_MUTED = 'shine_muted_v1';
const LS_TOUR_PREFIX = 'shine_tour_seen_v1:';

function readLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function slimCartItems(items) {
  return (Array.isArray(items) ? items : [])
    .filter((it) => it && it.productId)
    .map((it) => ({
      productId: it.productId,
      size: it.size || 'ONE SIZE',
      color: it.color || 'Standard',
      qty: Math.max(1, Number(it.qty || 1)),
    }));
}

function writeGuestCart(items) {
  try {
    localStorage.setItem(LS_CART, JSON.stringify(items));
  } catch {}
}

export function StoreProvider({ children }) {
  const [booting, setBooting] = useState(true);
  const [routeLoading, setRouteLoading] = useState(false);

  // Navigation view state initialized from the browser URL for refresh & deep-link support.
  const initialRoute = useRef(null);
  if (initialRoute.current === null) {
    initialRoute.current =
      typeof window !== 'undefined'
        ? parseLocation(window.location.pathname, window.location.search)
        : { view: 'home' };
  }
  const [view, setView] = useState(initialRoute.current.view || 'home');
  const [accountTab, setAccountTabState] = useState(initialRoute.current.accountTab || 'profile');
  const [sellerTab, setSellerTabState] = useState(initialRoute.current.sellerTab || 'overview');
  const [selectedProductId, setSelectedProductId] = useState(initialRoute.current.selectedProductId || null);
  const [catalogParams, setCatalogParamsState] = useState(
    initialRoute.current.catalogParams || { q: '', category: 'All', brand: '' }
  );
  const [pendingCheckoutAfterLogin, setPendingCheckoutAfterLogin] = useState(false);
  const [pendingRegisterPhone, setPendingRegisterPhone] = useState('');

  // Catalog & meta
  const [meta, setMeta] = useState({ heroSlides: [], razorpayMode: 'simulated_test', razorpayKeyId: null });
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [products, setProducts] = useState([]);
  const [brands, setBrands] = useState([]);
  const [coupons, setCoupons] = useState([]);

  // User sessions (strictly server-verified — never cached in localStorage)
  const [customer, setCustomerState] = useState(null);
  const [seller, setSellerState] = useState(null);

  // Single active account per browser: signing in as one role clears the other role in memory.
  const setCustomer = useCallback((next) => {
    authGenRef.current += 1;
    setCustomerState(next);
    if (next) {
      setSellerState(null);
    }
  }, []);

  const setSeller = useCallback((next) => {
    authGenRef.current += 1;
    setSellerState(next);
    if (next) {
      setCustomerState(null);
      setCart([]);
      setCartStockIssues([]);
      setWishlistIds([]);
      setAppliedCoupon(null);
      cartLoadedUserRef.current = null;
      loadedWishlistUserRef.current = null;
    }
  }, []);

  // Persistent cart (database-backed for signed-in customers; empty when logged out), wishlist, recently viewed
  const [cart, setCart] = useState([]);
  const [cartStockIssues, setCartStockIssues] = useState([]);
  const [cartCheckingStock, setCartCheckingStock] = useState(false);
  const [cartReady, setCartReady] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [wishlistIds, setWishlistIds] = useState([]);
  const [recentlyViewedIds, setRecentlyViewedIds] = useState(() => readLS(LS_RECENT, []));

  // Drawers, modals, audio & toasts
  const [cartOpen, setCartOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [soundMuted, setSoundMuted] = useState(() => readLS(LS_MUTED, false));
  const [toasts, setToasts] = useState([]);
  const [lastConfirmedOrder, setLastConfirmedOrder] = useState(null);
  const [tourState, setTourState] = useState({ open: false, role: 'customer', userId: null });

  const cartLoadedUserRef = useRef(null);
  const skipNextDbSaveRef = useRef(false);
  const loadedWishlistUserRef = useRef(null);
  const sessionResolvedRef = useRef(false);
  const authGenRef = useRef(0);
  const [sessionReady, setSessionReady] = useState(false);

  // Hydrate & merge user's database cart whenever customer signs in (after server session check)
  useEffect(() => {
    let alive = true;
    if (!sessionReady) return undefined;
    const uid = customer?.id || null;

    if (!uid) {
      cartLoadedUserRef.current = null;
      skipNextDbSaveRef.current = false;
      setCartReady(true);
      return undefined;
    }

    setCartReady(false);
    async function syncUserCart() {
      const guestItems = slimCartItems(readLS(LS_CART, []));
      try {
        const res = guestItems.length > 0
          ? await api.mergeCart(uid, guestItems)
          : await api.getCart(uid);
        if (!alive) return;
        if (guestItems.length > 0) writeGuestCart([]);
        skipNextDbSaveRef.current = true;
        cartLoadedUserRef.current = uid;
        setCart(res.items || []);
        setCartStockIssues(res.issues || []);
        setCartReady(true);
      } catch (err) {
        if (!alive) return;
        if (err?.status === 401) {
          clearAuthToken('customer');
          cartLoadedUserRef.current = null;
          setCustomer(null);
          setCart([]);
          setWishlistIds([]);
          setCartReady(true);
          return;
        }
        console.error('Failed to sync user cart:', err);
        cartLoadedUserRef.current = uid;
        setCartReady(true);
      }
    }

    syncUserCart();
    return () => { alive = false; };
  }, [customer?.id, sessionReady]);

  // Persist cart for signed-in customers via /api/cart/ (no guest cart persistence)
  useEffect(() => {
    if (!sessionReady) return;
    const uid = customer?.id || null;
    if (!uid) {
      writeGuestCart([]);
      return;
    }
    if (cartLoadedUserRef.current !== uid) return;
    if (skipNextDbSaveRef.current) {
      skipNextDbSaveRef.current = false;
      return;
    }
    api.saveCart(uid, slimCartItems(cart))
      .then((res) => {
        setCartStockIssues(res.issues || []);
      })
      .catch((err) => {
        console.error('Failed to save user cart:', err);
      });
  }, [cart, customer?.id, sessionReady]);

  // Hydrate & merge database-backed wishlist whenever customer logs in or logs out
  useEffect(() => {
    let alive = true;
    if (!sessionReady) return undefined;
    const uid = customer?.id || null;

    if (!uid) {
      loadedWishlistUserRef.current = null;
      setWishlistIds([]);
      return undefined;
    }

    async function syncUserWishlist() {
      const legacyLocal = readLS(`${LS_WISHLIST}:${uid}`, []);
      const legacyIds = Array.isArray(legacyLocal) ? legacyLocal : [];
      try {
        const res = legacyIds.length > 0
          ? await api.mergeWishlist(legacyIds)
          : await api.getWishlist();
        if (!alive) return;
        if (legacyIds.length > 0) {
          try { localStorage.removeItem(`${LS_WISHLIST}:${uid}`); } catch {}
        }
        loadedWishlistUserRef.current = uid;
        setWishlistIds(Array.isArray(res.productIds) ? res.productIds : []);
      } catch (err) {
        if (!alive) return;
        if (err?.status === 401) {
          clearAuthToken('customer');
          loadedWishlistUserRef.current = null;
          setWishlistIds([]);
          return;
        }
        console.error('Failed to sync wishlist:', err);
        loadedWishlistUserRef.current = uid;
        setWishlistIds(legacyIds);
      }
    }

    syncUserWishlist();
    return () => { alive = false; };
  }, [customer?.id, sessionReady]);

  useEffect(() => {
    try { localStorage.setItem(LS_RECENT, JSON.stringify(recentlyViewedIds)); } catch {}
  }, [recentlyViewedIds]);

  useEffect(() => {
    try { localStorage.setItem(LS_MUTED, JSON.stringify(soundMuted)); } catch {}
  }, [soundMuted]);

  // Wipe any legacy localStorage auth caches left over from earlier versions.
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_LS_CUSTOMER);
      localStorage.removeItem(LEGACY_LS_SELLER);
    } catch {}
  }, []);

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

  const refreshBrands = useCallback(async () => {
    try {
      const data = await api.getBrands();
      setBrands(data.brands || []);
    } catch (err) {
      console.error('Failed to load brands:', err);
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

  const refreshCoupons = useCallback(async (userId) => {
    try {
      const uid = userId !== undefined ? userId : customer?.id;
      const data = await api.getCoupons(uid);
      const list = data.coupons || [];
      setCoupons(list);
      if (uid) {
        setAppliedCoupon((prev) => {
          if (!prev) return null;
          const match = list.find((c) => c.code.toUpperCase() === prev.code.toUpperCase());
          return match?.usedByUser ? null : prev;
        });
      }
    } catch (err) {
      console.error('Failed to load coupons:', err);
    }
  }, [customer?.id]);

  // Initial load with blurred SHINE logo overlay + server session check
  useEffect(() => {
    let alive = true;
    const startAuthGen = authGenRef.current;
    async function bootstrap() {
      try {
        let [sessionRes, metaRes, catRes, prodRes, brandRes, coupRes] = await Promise.all([
          api.getSession().catch(() => ({ customer: null, seller: null, needsRefresh: false })),
          api.getMeta().catch(() => ({ heroSlides: [], razorpayMode: 'simulated_test', razorpayKeyId: null })),
          api.getCategories().catch(() => ({ categories: [] })),
          api.getProducts().catch(() => ({ products: [] })),
          api.getBrands().catch(() => ({ brands: [] })),
          api.getCoupons().catch(() => ({ coupons: [] })),
        ]);
        if (!alive) return;
        // If access token expired (15m) but refresh cookie is still valid & not blacklisted, rotate silently.
        if (!sessionRes?.user && sessionRes?.needsRefresh) {
          const refreshed = await api.refreshSession();
          if (!alive) return;
          if (refreshed?.user) {
            sessionRes = {
              user: refreshed.user,
              customer: refreshed.user.role === 'customer' ? refreshed.user : null,
              seller: refreshed.user.role === 'seller' ? refreshed.user : null,
              needsRefresh: false,
            };
          }
        }
        if (!sessionResolvedRef.current && authGenRef.current === startAuthGen) {
          sessionResolvedRef.current = true;
          setCustomerState(sessionRes?.customer || null);
          setSellerState(sessionRes?.seller && sessionRes.seller.role === 'seller' ? sessionRes.seller : null);
          if (!sessionRes?.customer) {
            setWishlistIds([]);
            setCart([]);
            writeGuestCart([]);
          }
          setSessionReady(true);
        }
        const loadedProducts = prodRes.products || [];
        const derivedBrands = (() => {
          const map = new Map();
          [...(brandRes.brands || []), ...loadedProducts.map((p) => p.brand)].forEach((b) => {
            const label = String(b || '').trim();
            if (!label) return;
            const key = label.toLowerCase();
            if (!map.has(key)) map.set(key, label);
          });
          return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
        })();
        setMeta(metaRes);
        setCategories(mergeCategoriesWithDefaults(catRes.categories || []));
        setProducts(loadedProducts);
        setBrands(derivedBrands);
        setCoupons(coupRes.coupons || []);
      } catch (err) {
        console.error('Bootstrap error:', err);
        if (alive && !sessionResolvedRef.current) {
          sessionResolvedRef.current = true;
          setSessionReady(true);
        }
      } finally {
        setTimeout(() => {
          if (alive) setBooting(false);
        }, 900);
      }
    }
    bootstrap();
    return () => { alive = false; };
  }, []);

  // Refresh per-user coupon eligibility whenever the signed-in customer changes
  useEffect(() => {
    refreshCoupons(customer?.id);
  }, [customer?.id, refreshCoupons]);

  const navStateRef = useRef({ view, accountTab, sellerTab, selectedProductId, catalogParams });
  navStateRef.current = { view, accountTab, sellerTab, selectedProductId, catalogParams };

  const setAccountTab = useCallback((nextTab) => {
    setAccountTabState(nextTab);
    if (navStateRef.current.view === 'account') {
      syncBrowserUrl({ ...navStateRef.current, accountTab: nextTab });
    }
  }, []);

  const setSellerTab = useCallback((nextTab) => {
    setSellerTabState(nextTab);
    if (navStateRef.current.view === 'seller') {
      syncBrowserUrl({ ...navStateRef.current, sellerTab: nextTab });
    }
  }, []);

  const setCatalogParams = useCallback((next) => {
    setCatalogParamsState((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      if (navStateRef.current.view === 'catalog') {
        syncBrowserUrl({ ...navStateRef.current, catalogParams: resolved }, { replace: true });
      }
      return resolved;
    });
  }, []);

  // Support browser Back / Forward buttons across all views, products, and tabs.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPopState = () => {
      const parsed = parseLocation(window.location.pathname, window.location.search);
      setRouteLoading(false);
      setView(parsed.view || 'home');
      if (parsed.accountTab) setAccountTabState(parsed.accountTab);
      if (parsed.sellerTab) setSellerTabState(parsed.sellerTab);
      if (parsed.selectedProductId !== undefined) setSelectedProductId(parsed.selectedProductId);
      if (parsed.catalogParams) setCatalogParamsState(parsed.catalogParams);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = useCallback((nextView, opts = {}) => {
    setRouteLoading(false);
    const nextCatalogParams = opts.catalogParams || navStateRef.current.catalogParams;
    const nextProductId = opts.productId !== undefined ? opts.productId : navStateRef.current.selectedProductId;
    const nextAccountTab = opts.accountTab || navStateRef.current.accountTab;
    const nextSellerTab = opts.sellerTab || navStateRef.current.sellerTab;

    if (opts.catalogParams) setCatalogParamsState(opts.catalogParams);
    if (opts.productId) {
      setSelectedProductId(opts.productId);
      setRecentlyViewedIds((prev) => [opts.productId, ...prev.filter((id) => id !== opts.productId)].slice(0, 10));
    }
    if (opts.accountTab) setAccountTabState(opts.accountTab);
    if (opts.sellerTab) setSellerTabState(opts.sellerTab);
    if (opts.registerPhone !== undefined) setPendingRegisterPhone(opts.registerPhone);
    setView(nextView);

    syncBrowserUrl(
      {
        view: nextView,
        accountTab: nextAccountTab,
        sellerTab: nextSellerTab,
        selectedProductId: nextProductId,
        catalogParams: nextCatalogParams,
      },
      { replace: Boolean(opts.replace) }
    );
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openCategory = useCallback((category) => {
    navigateTo('catalog', { catalogParams: { q: '', category, brand: '' } });
  }, [navigateTo]);

  const openSearch = useCallback((q) => {
    navigateTo('catalog', { catalogParams: { q: q || '', category: 'All', brand: '' } });
  }, [navigateTo]);

  const openBrand = useCallback((brand) => {
    navigateTo('catalog', { catalogParams: { q: '', category: 'All', brand: brand || '' } });
  }, [navigateTo]);

  const openProduct = useCallback((productId) => {
    navigateTo('product', { productId });
  }, [navigateTo]);

  // Cart helpers (color-variant price, MRP, image, and stock cap aware)
  const addToCart = useCallback((product, { size, color, qty = 1, openDrawer = false } = {}) => {
    if (!product) return;
    if (!customer?.id) {
      notify('Please sign in to add items to your bag.', 'info');
      navigateTo('customer-login');
      return;
    }
    const chosenSize = size || product.sizes?.[0] || 'ONE SIZE';
    const chosenColor = color || product.selectedColorDefault || product.colors?.[0] || 'Standard';
    const variant = getColorVariant(product, chosenColor);
    const activeColorName = variant ? variant.name : chosenColor;
    const activePrice = variant ? Number(variant.price) : Number(product.price);
    const activeMrp = variant ? Number(variant.mrp) : Number(product.mrp || activePrice);
    const activeStock = variant ? Number(variant.stockCount) : Number(product.stockCount);
    const activeImg = variant?.images?.[0] || product.images?.[0] || { url: '', style: {} };

    if (activeStock <= 0) {
      notify(`${activeColorName} is currently out of stock.`, 'error', 'error');
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex(
        (it) =>
          it.productId === product.id &&
          it.size === chosenSize &&
          String(it.color).toLowerCase() === String(activeColorName).toLowerCase()
      );
      if (idx > -1) {
        const nextQty = Math.min(activeStock, prev[idx].qty + qty);
        const updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          qty: nextQty,
          price: activePrice,
          mrp: activeMrp,
          image: activeImg.url || updated[idx].image,
          imageStyle: activeImg.style || updated[idx].imageStyle,
          maxStock: activeStock,
          availableStock: activeStock,
          outOfStock: false,
          insufficientStock: nextQty > activeStock,
          unavailable: false,
        };
        return updated;
      }
      const initialQty = Math.min(qty, activeStock);
      return [
        ...prev,
        {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          image: activeImg.url || '',
          imageStyle: activeImg.style || {},
          size: chosenSize,
          color: activeColorName,
          price: activePrice,
          mrp: activeMrp,
          qty: initialQty,
          maxStock: activeStock,
          availableStock: activeStock,
          outOfStock: false,
          insufficientStock: initialQty > activeStock,
          unavailable: false,
        },
      ];
    });
    notify(`Added to bag · ${product.name} (${activeColorName})`, 'success', 'cart');
    if (openDrawer) setCartOpen(true);
  }, [customer?.id, navigateTo, notify]);

  const validateCartStock = useCallback(async (itemsOverride = null, { silent = false } = {}) => {
    const targetItems = itemsOverride !== null ? itemsOverride : cart;
    if (!targetItems.length) {
      setCartStockIssues([]);
      return { valid: true, items: [], issues: [], hasOutOfStock: false, hasStockIssues: false };
    }
    if (!silent) setCartCheckingStock(true);
    try {
      const [res] = await Promise.all([
        api.validateCart(slimCartItems(targetItems), customer?.id),
        refreshProducts(),
      ]);
      const nextItems = res.items || [];
      setCartStockIssues(res.issues || []);
      if (customer?.id && cartLoadedUserRef.current === customer.id) {
        skipNextDbSaveRef.current = true;
      }
      setCart(nextItems);
      return res;
    } catch (err) {
      console.error('Stock validation failed:', err);
      return { valid: false, items: targetItems, issues: [{ message: err.message || 'Could not verify stock.' }], hasOutOfStock: false, hasStockIssues: true };
    } finally {
      if (!silent) setCartCheckingStock(false);
    }
  }, [cart, customer?.id, refreshProducts]);

  const updateCartQty = useCallback((productId, size, color, nextQty) => {
    if (!customer?.id) return;
    setCart((prev) => {
      if (nextQty <= 0) {
        return prev.filter((it) => !(it.productId === productId && it.size === size && it.color === color));
      }
      return prev.map((it) => {
        if (it.productId === productId && it.size === size && it.color === color) {
          const liveProduct = products.find((p) => p.id === productId);
          const liveVariant = liveProduct ? getColorVariant(liveProduct, color) : null;
          const cap = liveVariant
            ? Number(liveVariant.stockCount)
            : liveProduct
            ? Number(liveProduct.stockCount)
            : it.availableStock ?? it.maxStock ?? 20;
          const clampedQty = cap > 0 ? Math.min(nextQty, cap) : it.qty;
          return {
            ...it,
            qty: clampedQty,
            maxStock: cap,
            availableStock: cap,
            outOfStock: cap <= 0,
            insufficientStock: cap > 0 && clampedQty > cap,
          };
        }
        return it;
      });
    });
  }, [customer?.id, products]);

  const removeFromCart = useCallback((productId, size, color) => {
    if (!customer?.id) return;
    setCart((prev) =>
      prev.filter((it) => !(it.productId === productId && it.size === size && it.color === color))
    );
  }, [customer?.id]);

  const clearCart = useCallback(() => {
    setCart([]);
    setCartStockIssues([]);
    setAppliedCoupon(null);
    if (customer?.id) {
      api.clearCart(customer.id).catch(() => {});
    } else {
      writeGuestCart([]);
    }
  }, [customer?.id]);

  // Wishlist helper (database-backed, tied to signed-in customer account)
  const toggleWishlist = useCallback((productId) => {
    if (!customer?.id) {
      notify('Please sign in to save items to your wishlist.', 'info');
      navigateTo('customer-login');
      return;
    }
    setWishlistIds((prev) => {
      const exists = prev.includes(productId);
      if (exists) {
        notify('Removed from wishlist', 'info');
        return prev.filter((id) => id !== productId);
      }
      notify('Saved to wishlist', 'success', 'wishlist');
      return [productId, ...prev];
    });
    api.toggleWishlist(productId)
      .then((res) => {
        if (Array.isArray(res.productIds)) {
          setWishlistIds(res.productIds);
        }
      })
      .catch((err) => {
        if (err?.status === 401) {
          clearAuthToken('customer');
          setCustomer(null);
          setWishlistIds([]);
          notify('Please sign in again to update your wishlist.', 'error', 'error');
          navigateTo('customer-login');
          return;
        }
        api.getWishlist()
          .then((r) => setWishlistIds(Array.isArray(r.productIds) ? r.productIds : []))
          .catch(() => {});
        notify(err.message || 'Could not update wishlist.', 'error', 'error');
      });
  }, [customer?.id, navigateTo, notify, setCustomer]);

  const signOutCustomer = useCallback(async () => {
    // Await server-side token blacklisting & cookie clearing before switching UI state.
    try {
      await api.logout('customer');
    } catch {}
    clearAuthToken();
    cartLoadedUserRef.current = null;
    loadedWishlistUserRef.current = null;
    skipNextDbSaveRef.current = false;
    setCustomer(null);
    setSeller(null);
    setCart([]);
    setCartStockIssues([]);
    writeGuestCart([]);
    setWishlistIds([]);
    setAppliedCoupon(null);
    setLastConfirmedOrder(null);
    notify('Signed out of customer account', 'info');
    navigateTo('home');
  }, [navigateTo, notify, setCustomer, setSeller]);

  const signOutSeller = useCallback(async () => {
    // Await server-side token blacklisting & cookie clearing so seller tokens cannot be reused.
    try {
      await api.logout('seller');
    } catch {}
    clearAuthToken();
    setSeller(null);
    setCustomer(null);
    setCart([]);
    setCartStockIssues([]);
    writeGuestCart([]);
    setWishlistIds([]);
    notify('Signed out of Seller Portal', 'info');
    navigateTo('home');
  }, [navigateTo, notify, setCustomer, setSeller]);

  // Checkout gate: verify live stock against DB BEFORE leaving cart for checkout!
  const proceedToCheckout = useCallback(async () => {
    if (!cart.length) {
      notify('Your shopping bag is empty.', 'error', 'error');
      return;
    }
    const validation = await validateCartStock(cart);
    if (!validation.valid) {
      setCartOpen(true);
      const firstIssue = validation.issues?.[0]?.message || 'Some items in your bag are out of stock. Please update your bag before checkout.';
      notify(firstIssue, 'error', 'error');
      return;
    }
    setCartOpen(false);
    if (!customer) {
      setPendingCheckoutAfterLogin(true);
      navigateTo('customer-login');
      notify('Please sign in to complete checkout.', 'info');
      return;
    }
    navigateTo('checkout');
  }, [cart, customer, navigateTo, notify, validateCartStock]);

  const hasSeenTour = useCallback((role = 'customer', userId = null) => {
    try {
      const key = `${LS_TOUR_PREFIX}${role}:${userId || 'guest'}`;
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  }, []);

  const startTour = useCallback((role = 'customer', userId = null) => {
    setTourState({ open: true, role, userId: userId || null });
  }, []);

  const finishTour = useCallback((skipped = false) => {
    setTourState((prev) => {
      try {
        const key = `${LS_TOUR_PREFIX}${prev.role}:${prev.userId || 'guest'}`;
        localStorage.setItem(key, '1');
      } catch {}
      return { ...prev, open: false };
    });
    if (skipped) {
      notify('Tour skipped. Replay it anytime from My Account.', 'info');
    } else {
      notify('Tour complete — enjoy exploring SHINE!', 'success');
    }
  }, [notify]);

  const cartCount = cart.reduce((acc, it) => acc + it.qty, 0);
  const cartSubtotal = cart.reduce(
    (acc, it) => (it.outOfStock || it.unavailable ? acc : acc + it.price * it.qty),
    0
  );
  const isCouponEligible =
    appliedCoupon && cartSubtotal >= Number(appliedCoupon.minCartValue || 0) && !appliedCoupon.usedByUser;
  const cartDiscount = isCouponEligible
    ? Math.min(Math.round((cartSubtotal * appliedCoupon.discountPercent) / 100), appliedCoupon.maxDiscount)
    : 0;
  const cartShipping = cartSubtotal === 0 ? 0 : cartSubtotal - cartDiscount >= 799 ? 0 : 49;
  const cartTotal = Math.max(0, cartSubtotal - cartDiscount + cartShipping);

  useEffect(() => {
    if (appliedCoupon && cartSubtotal > 0 && cartSubtotal < Number(appliedCoupon.minCartValue || 0)) {
      setAppliedCoupon(null);
      notify(`Coupon ${appliedCoupon.code} removed (min order ₹${appliedCoupon.minCartValue}).`, 'info');
    }
  }, [cartSubtotal, appliedCoupon, notify]);

  const value = {
    booting,
    setBooting,
    routeLoading,
    setRouteLoading,
    view,
    accountTab,
    setAccountTab,
    sellerTab,
    setSellerTab,
    selectedProductId,
    catalogParams,
    setCatalogParams,
    pendingCheckoutAfterLogin,
    setPendingCheckoutAfterLogin,
    pendingRegisterPhone,
    setPendingRegisterPhone,
    meta,
    categories,
    products,
    brands,
    coupons,
    customer,
    setCustomer,
    seller,
    setSeller,
    sessionReady,
    cart,
    cartCount,
    cartSubtotal,
    cartDiscount,
    cartShipping,
    cartTotal,
    cartStockIssues,
    cartCheckingStock,
    cartReady,
    validateCartStock,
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
    refreshBrands,
    refreshCoupons,
    refreshCustomerProfile,
    navigateTo,
    openCategory,
    openSearch,
    openBrand,
    openProduct,
    addToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    toggleWishlist,
    signOutCustomer,
    signOutSeller,
    proceedToCheckout,
    tourState,
    hasSeenTour,
    startTour,
    finishTour,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
