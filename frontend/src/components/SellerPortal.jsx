import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  LayoutDashboard,
  Package,
  ShoppingBag,
  History,
  BarChart3,
  Plus,
  Pencil,
  Trash2,
  X,
  LogOut,
  ArrowLeft,
  Upload,
  Check,
  ImagePlus,
  Volume2,
  VolumeX,
  User,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api, resolveMediaUrl, clearAuthToken } from '../utils/api.js';
import { normalizeColorVariants, getPriceRange } from '../utils/variants.js';
import {
  compressImageUnder1MB,
  formatBytes,
  MAX_PREVIEW_MEDIA_BYTES,
  optimizeCloudinaryUrl,
  optimizeCloudinaryVideoUrl,
  isCloudinaryUrl,
} from '../utils/imageCompression.js';
import SafeImage from './SafeImage.jsx';
import SellerAnalytics from './SellerAnalytics.jsx';
import ProductAnalyticsModal from './ProductAnalyticsModal.jsx';
import SellerProfile from './SellerProfile.jsx';

const TABS = [
  { id: 'overview', label: 'Analytics & Overview', icon: LayoutDashboard },
  { id: 'products', label: 'Products & Stock', icon: Package },
  { id: 'orders', label: 'Orders & Refunds', icon: ShoppingBag },
  { id: 'logs', label: 'Inventory Ledger', icon: History },
  { id: 'profile', label: 'Seller Profile', icon: User },
];

const OTHER_BRAND_OPTION = '__OTHER__';

function makeEmptyVariant(name = 'Black', isDefault = true) {
  return {
    id: `cv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    price: '',
    mrp: '',
    stockCount: 15,
    images: [], // [{ url, style }]
    urlDraft: '',
    isDefault,
  };
}

const EMPTY_PROD = {
  name: '',
  brand: 'SHINE Studio',
  category: 'Women',
  subcategory: 'Tops',
  gender: 'Women',
  sizes: 'S, M, L, XL',
  occasion: 'Casual',
  material: 'Cotton Blend',
  description: '',
  previewMediaUrl: '',
  previewMediaType: '',
  previewMediaPublicId: '',
  trending: true,
};

export default function SellerPortal() {
  const { seller, setSeller, sessionReady, signOutSeller, sellerTab, setSellerTab, products, brands, refreshProducts, refreshBrands, navigateTo, notify, soundMuted, setSoundMuted } = useStore();
  const [signingOut, setSigningOut] = useState(false);
  const tab = sellerTab || 'overview';
  const setTab = setSellerTab;
  const [summary, setSummary] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [analyticsDays, setAnalyticsDays] = useState(30);
  const analyticsDaysRef = useRef(analyticsDays);
  analyticsDaysRef.current = analyticsDays;
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [selectedAnalyticsProduct, setSelectedAnalyticsProduct] = useState(null);
  const [orders, setOrders] = useState([]);
  const [logs, setLogs] = useState([]);
  const [search, setSearch] = useState('');

  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editingProd, setEditingProd] = useState(null);
  const [form, setForm] = useState(EMPTY_PROD);
  const [variants, setVariants] = useState([makeEmptyVariant('Black', true)]);
  const [brandMode, setBrandMode] = useState('existing'); // 'existing' | 'other'
  const [newBrandInput, setNewBrandInput] = useState('');
  const [addingBrand, setAddingBrand] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingVariantId, setUploadingVariantId] = useState(null);
  const [uploadingPreview, setUploadingPreview] = useState(false);

  const loadAnalytics = useCallback(async (daysOverride) => {
    const targetDays = daysOverride || analyticsDaysRef.current;
    setAnalyticsLoading(true);
    try {
      const a = await api.getSellerAnalytics(targetDays);
      setAnalytics(a);
    } catch (err) {
      if (err?.status === 401 || err?.status === 403) {
        clearAuthToken('seller');
        setSeller(null);
        notify('Seller session expired. Please sign in again.', 'error', 'error');
        navigateTo('seller-login');
        return;
      }
      console.error(err);
    } finally {
      setAnalyticsLoading(false);
    }
  }, [setSeller, navigateTo, notify]);

  const loadAll = useCallback(async (daysOverride) => {
    const targetDays = daysOverride || analyticsDaysRef.current;
    setAnalyticsLoading(true);
    try {
      const [s, o, l, a] = await Promise.all([
        api.getSellerSummary(),
        api.getSellerOrders(),
        api.getInventoryLogs(),
        api.getSellerAnalytics(targetDays),
      ]);
      setSummary(s);
      setOrders(o.orders || []);
      setLogs(l.logs || []);
      setAnalytics(a);
    } catch (err) {
      if (err?.status === 401 || err?.status === 403) {
        clearAuthToken('seller');
        setSeller(null);
        notify('Seller session expired. Please sign in again.', 'error', 'error');
        navigateTo('seller-login');
        return;
      }
      console.error(err);
    } finally {
      setAnalyticsLoading(false);
    }
  }, [setSeller, navigateTo, notify]);

  useEffect(() => {
    if (!sessionReady) return;
    if (!seller || seller.role !== 'seller') {
      if (seller) setSeller(null);
      navigateTo('seller-login', { replace: true });
      return;
    }
    let alive = true;
    api.getProfile(seller.id, 'seller')
      .then((res) => {
        if (!alive) return;
        if (res?.user?.role !== 'seller') {
          clearAuthToken('seller');
          setSeller(null);
          notify('Access denied. Please sign in with an authorized seller account.', 'error', 'error');
          navigateTo('seller-login', { replace: true });
          return;
        }
        loadAll();
        refreshBrands();
      })
      .catch((err) => {
        if (!alive) return;
        if (err?.status === 401 || err?.status === 403) {
          clearAuthToken('seller');
          setSeller(null);
          notify('Seller session expired. Please sign in again.', 'error', 'error');
          navigateTo('seller-login', { replace: true });
          return;
        }
        notify(err?.message || 'Could not load seller profile. Please retry.', 'error', 'error');
      });
    return () => { alive = false; };
  }, [sessionReady, seller?.id, seller?.role, loadAll, refreshBrands, setSeller, navigateTo, notify]);

  if (!seller || seller.role !== 'seller') return null;

  // Live brand options (canonical server list merged with existing product brands)
  const brandOptions = (() => {
    const map = new Map();
    [...(brands || []), ...(products || []).map((p) => p.brand)].forEach((b) => {
      const cleaned = String(b || '').trim();
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      if (!map.has(key)) map.set(key, cleaned);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  })();

  const effectiveBrandMode = brandOptions.length === 0 ? 'other' : brandMode;

  // Live case-insensitive duplicate brand match for "Other" input
  const trimmedNewBrand = newBrandInput.trim().replace(/\s+/g, ' ');
  const existingBrandMatch = trimmedNewBrand
    ? brandOptions.find((b) => b.toLowerCase() === trimmedNewBrand.toLowerCase()) || null
    : null;

  const openAddModal = () => {
    setEditingProd(null);
    const hasBrands = brandOptions.length > 0;
    setForm({
      ...EMPTY_PROD,
      brand: hasBrands
        ? (brandOptions.includes('SHINE Studio') ? 'SHINE Studio' : brandOptions[0])
        : '',
    });
    setBrandMode(hasBrands ? 'existing' : 'other');
    setNewBrandInput('');
    setVariants([makeEmptyVariant('Black', true)]);
    setProdModalOpen(true);
  };

  const openEditModal = (p) => {
    setEditingProd(p);
    const normalized = normalizeColorVariants(p).map((v, idx) => ({
      id: `cv-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      name: v.name,
      price: String(v.price),
      mrp: String(v.mrp),
      stockCount: v.stockCount,
      images: v.images || [],
      urlDraft: '',
      isDefault: Boolean(v.isDefault),
    }));
    const currentBrand = p.brand || 'SHINE Studio';
    const matched = brandOptions.find((b) => b.toLowerCase() === currentBrand.toLowerCase());
    setForm({
      name: p.name,
      brand: matched || currentBrand,
      category: p.category,
      subcategory: p.subcategory || p.category,
      gender: p.gender || 'Women',
      sizes: (p.sizes || []).join(', '),
      occasion: p.occasion || 'Casual',
      material: p.material || '',
      description: p.description || '',
      previewMediaUrl: p.previewMediaUrl || '',
      previewMediaType: p.previewMediaType || '',
      previewMediaPublicId: p.previewMediaPublicId || '',
      trending: Boolean(p.trending),
    });
    setBrandMode(matched ? 'existing' : 'other');
    setNewBrandInput(matched ? '' : currentBrand);
    setVariants(normalized.length ? normalized : [makeEmptyVariant('Black', true)]);
    setProdModalOpen(true);
  };

  const handleAddBrand = async () => {
    if (!trimmedNewBrand) {
      notify('Enter a new brand name first.', 'error', 'error');
      return;
    }
    if (existingBrandMatch) {
      notify(`"${existingBrandMatch}" is already in the catalog.`, 'info');
      return;
    }
    setAddingBrand(true);
    try {
      const res = await api.createBrand(trimmedNewBrand);
      await refreshBrands();
      setForm((prev) => ({ ...prev, brand: res.brand }));
      setBrandMode('existing');
      setNewBrandInput('');
      notify(`Brand "${res.brand}" added to catalog!`, 'success');
    } catch (err) {
      notify(err.message, 'error', 'error');
    } finally {
      setAddingBrand(false);
    }
  };

  const updateVariant = (id, patch) => {
    setVariants((prev) => prev.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  };

  const setDefaultVariant = (id) => {
    setVariants((prev) => prev.map((v) => ({ ...v, isDefault: v.id === id })));
  };

  const addVariantRow = () => {
    setVariants((prev) => [...prev, makeEmptyVariant('', prev.length === 0)]);
  };

  const removeVariantRow = (id) => {
    setVariants((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((v) => v.id !== id);
      if (!next.some((v) => v.isDefault)) next[0] = { ...next[0], isDefault: true };
      return next;
    });
  };

  const addVariantImageUrl = (id) => {
    const target = variants.find((v) => v.id === id);
    const url = String(target?.urlDraft || '').trim();
    if (!url) return;
    if (!/^(https?:\/\/|\/uploads\/|\/assets\/|\/src\/assets\/)/i.test(url)) {
      notify('Enter a valid image URL starting with https:// or upload a file.', 'error', 'error');
      return;
    }
    updateVariant(id, {
      images: [...(target.images || []), { url, style: { objectPosition: '50% 35%' } }],
      urlDraft: '',
    });
  };

  const removeVariantImage = (variantId, imgIdx) => {
    setVariants((prev) =>
      prev.map((v) =>
        v.id === variantId ? { ...v, images: v.images.filter((_, i) => i !== imgIdx) } : v
      )
    );
  };

  const makeCoverVariantImage = (variantId, imgIdx) => {
    setVariants((prev) =>
      prev.map((v) => {
        if (v.id !== variantId || imgIdx === 0) return v;
        const copy = [...v.images];
        const [picked] = copy.splice(imgIdx, 1);
        copy.unshift(picked);
        return { ...v, images: copy };
      })
    );
  };

  const handleVariantImagesUpload = async (variantId, fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploadingVariantId(variantId);
    try {
      const uploadedImgs = [];
      let totalOriginal = 0;
      let totalCompressed = 0;
      for (const file of files) {
        const compressed = await compressImageUnder1MB(file, { maxWidthOrHeight: 1600 });
        totalOriginal += compressed.originalSize;
        totalCompressed += compressed.compressedSize;
        const res = await api.uploadSellerMedia({
          filename: file.name,
          dataUrl: compressed.dataUrl,
          purpose: 'product',
        });
        uploadedImgs.push({
          url: res.url,
          ...(res.publicId ? { publicId: res.publicId } : {}),
          style: { objectPosition: '50% 35%' },
        });
      }
      if (uploadedImgs.length > 0) {
        setVariants((prev) =>
          prev.map((v) =>
            v.id === variantId ? { ...v, images: [...(v.images || []), ...uploadedImgs].slice(0, 8) } : v
          )
        );
        const savings =
          totalOriginal > totalCompressed
            ? ` (${formatBytes(totalOriginal)} → ${formatBytes(totalCompressed)})`
            : '';
        notify(
          `Uploaded ${uploadedImgs.length} image${uploadedImgs.length > 1 ? 's' : ''} to Cloudinary${savings}`,
          'success'
        );
      }
    } catch (err) {
      notify(err.message, 'error', 'error');
    } finally {
      setUploadingVariantId(null);
    }
  };

  const handlePreviewUpload = async (file) => {
    if (!file) return;
    if (file.size > MAX_PREVIEW_MEDIA_BYTES) {
      notify('Hover preview file must be smaller than 10 MB.', 'error', 'error');
      return;
    }
    setUploadingPreview(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const res = await api.uploadSellerMedia({
        filename: file.name,
        dataUrl,
        purpose: 'preview',
      });
      setForm((prev) => ({
        ...prev,
        previewMediaUrl: res.url,
        previewMediaType: res.mediaType === 'video' ? 'video' : 'gif',
        previewMediaPublicId: res.publicId || '',
      }));
      notify(`Hover preview ${res.mediaType === 'video' ? 'video' : 'GIF'} uploaded to Cloudinary!`, 'success');
    } catch (err) {
      notify(err.message, 'error', 'error');
    } finally {
      setUploadingPreview(false);
    }
  };

  // Detect duplicate color names inside the form (case-insensitive)
  const duplicateColorKeys = (() => {
    const counts = {};
    variants.forEach((v) => {
      const key = String(v.name || '').trim().toLowerCase();
      if (key) counts[key] = (counts[key] || 0) + 1;
    });
    return new Set(Object.keys(counts).filter((k) => counts[k] > 1));
  })();

  const totalVariantStock = variants.reduce((acc, v) => acc + Math.max(0, Number(v.stockCount || 0)), 0);
  const validVariantPrices = variants.map((v) => Number(v.price)).filter((n) => Number.isFinite(n) && n > 0);
  const minVariantPrice = validVariantPrices.length ? Math.min(...validVariantPrices) : 0;

  const handleSaveProduct = async (e) => {
    e.preventDefault();

    // Brand validation for "Other" mode
    let chosenBrand = form.brand;
    if (effectiveBrandMode === 'other') {
      if (!trimmedNewBrand) {
        notify('Please enter a new brand name or pick an existing brand.', 'error', 'error');
        return;
      }
      if (existingBrandMatch) {
        notify(`"${existingBrandMatch}" is already in the catalog. Please select it from the dropdown.`, 'error', 'error');
        return;
      }
      chosenBrand = trimmedNewBrand;
    }

    // Color variant validation
    if (duplicateColorKeys.size > 0) {
      notify('Each color variant must have a unique name (case-insensitive).', 'error', 'error');
      return;
    }
    const cleanVariants = [];
    for (const v of variants) {
      const name = String(v.name || '').trim();
      const price = Number(v.price);
      const mrp = Number(v.mrp || price);
      const stockCount = Number(v.stockCount);
      if (!name) {
        notify('Please fill in a color name for every variant.', 'error', 'error');
        return;
      }
      if (!Number.isFinite(price) || price <= 0) {
        notify(`Please enter a valid price greater than ₹0 for "${name}".`, 'error', 'error');
        return;
      }
      if (!Number.isFinite(stockCount) || stockCount < 0) {
        notify(`Stock cannot be negative for "${name}".`, 'error', 'error');
        return;
      }
      cleanVariants.push({
        name,
        price,
        mrp: mrp >= price ? mrp : price,
        stockCount,
        images: v.images || [],
        isDefault: Boolean(v.isDefault),
      });
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        brand: chosenBrand,
        sizes: form.sizes.split(',').map((s) => s.trim()).filter(Boolean),
        colorVariants: cleanVariants,
        previewMediaUrl: form.previewMediaUrl.trim(),
        previewMediaType: form.previewMediaUrl.trim()
          ? form.previewMediaType ||
            (form.previewMediaUrl.split('?')[0].toLowerCase().match(/\.(mp4|webm|mov)$/) ? 'video' : 'gif')
          : '',
        previewMediaPublicId: form.previewMediaUrl.trim() ? form.previewMediaPublicId || '' : '',
      };
      if (editingProd) {
        await api.updateSellerProduct(editingProd.id, payload);
        notify('Product updated', 'success');
      } else {
        await api.createSellerProduct(payload);
        notify('New product published to storefront!', 'success', 'success');
      }
      setProdModalOpen(false);
      await Promise.all([refreshProducts(), refreshBrands(), loadAll()]);
    } catch (err) {
      notify(err.message, 'error', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (id) => {
    try {
      await api.deleteSellerProduct(id);
      notify('Product removed from catalog', 'info');
      await refreshProducts();
      await loadAll();
    } catch (err) {
      notify(err.message, 'error', 'error');
    }
  };

  const handleOrderStatus = async (orderId, nextStatus) => {
    try {
      if (nextStatus === 'CANCELLED') {
        const res = await api.cancelRefundOrder(orderId, 'seller');
        notify(
          res.refunded
            ? `Order ${orderId} cancelled · Refunded (${res.refundId}) & restocked!`
            : `Order ${orderId} cancelled & inventory restocked!`,
          'success',
          'refund'
        );
        await refreshProducts();
      } else {
        await api.updateSellerOrderStatus(orderId, nextStatus);
        notify(`Order ${orderId} marked ${nextStatus}`, 'success');
      }
      await loadAll();
    } catch (err) {
      notify(err.message, 'error', 'error');
    }
  };

  const filteredProducts = (products || []).filter((p) => {
    if (!p) return false;
    const q = search.toLowerCase();
    return (
      String(p.name || '').toLowerCase().includes(q) ||
      String(p.sku || '').toLowerCase().includes(q) ||
      String(p.category || '').toLowerCase().includes(q) ||
      String(p.brand || '').toLowerCase().includes(q) ||
      (Array.isArray(p.colors) ? p.colors : []).some((c) => String(c).toLowerCase().includes(q))
    );
  });

  return (
    <div className="bg-neutral-50/60 min-h-[82vh] py-6">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10">
        {/* Top Seller Header */}
        <div className="bg-white border border-neutral-200 px-6 py-4 mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-orange-600">
              SHINE Seller Portal
            </p>
            <h1 className="font-display text-lg font-bold text-neutral-950">
              {seller.storeName || 'SHINE Atelier Storefront'}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => navigateTo('home')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-neutral-300 text-xs font-medium text-neutral-800 hover:border-neutral-950"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              View Storefront
            </button>
            <button
              disabled={signingOut}
              onClick={async () => {
                setSigningOut(true);
                try {
                  await signOutSeller();
                } finally {
                  setSigningOut(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800 disabled:opacity-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              {signingOut ? 'Signing Out...' : 'Sign Out'}
            </button>
          </div>
        </div>

        {/* Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-[230px_1fr] gap-6 items-start">
          {/* Sidebar */}
          <aside className="bg-white border border-neutral-200 p-3 space-y-1">
            {TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium transition-colors text-left ${
                    tab === t.id
                      ? 'bg-neutral-950 text-white font-semibold'
                      : 'text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{t.label}</span>
                </button>
              );
            })}
            <div className="pt-2 mt-2 border-t border-neutral-100">
              <button
                type="button"
                onClick={() => setSoundMuted((m) => !m)}
                className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  {soundMuted ? <VolumeX className="w-4 h-4 shrink-0" /> : <Volume2 className="w-4 h-4 shrink-0" />}
                  <span>Sound Chimes</span>
                </span>
                <span className="text-[11px] font-semibold text-neutral-950">{soundMuted ? 'Off' : 'On'}</span>
              </button>
            </div>
          </aside>

          {/* Content */}
          <section className="space-y-6 min-w-0">
            {/* KPI Strip (shown on management tabs; overview & profile have their own layouts) */}
            {summary && tab !== 'overview' && tab !== 'profile' && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-neutral-200 p-4">
                  <p className="text-[11px] text-neutral-500 font-medium">Net Revenue</p>
                  <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
                    ₹{Number(summary.revenue || 0).toLocaleString('en-IN')}
                  </p>
                  <p className="text-[11px] text-neutral-400 mt-1 tabular-nums">{summary.totalOrders || 0} total orders</p>
                </div>
                <div className="bg-white border border-neutral-200 p-4">
                  <p className="text-[11px] text-neutral-500 font-medium">Active Orders</p>
                  <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
                    {summary.activeOrdersCount || 0}
                  </p>
                  <p className="text-[11px] text-neutral-400 mt-1">Awaiting fulfillment</p>
                </div>
                <div className="bg-white border border-neutral-200 p-4">
                  <p className="text-[11px] text-neutral-500 font-medium">Catalog &amp; Stock</p>
                  <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
                    {summary.totalProducts || 0}
                  </p>
                  <p className="text-[11px] text-orange-600 font-medium mt-1 tabular-nums">
                    {summary.lowStockCount || 0} low stock · {summary.totalStockUnits || 0} units · {summary.totalBrands ?? brandOptions.length} brands
                  </p>
                </div>
                <div className="bg-white border border-neutral-200 p-4">
                  <p className="text-[11px] text-neutral-500 font-medium">Refunded Orders</p>
                  <p className="font-display text-2xl font-bold text-blue-700 mt-1 tabular-nums">
                    {summary.refundedOrdersCount || 0}
                  </p>
                  <p className="text-[11px] text-neutral-400 mt-1 tabular-nums">
                    ₹{Number(summary.refundedAmount || 0).toLocaleString('en-IN')} refunded
                  </p>
                </div>
              </div>
            )}

            {/* ANALYTICS & OVERVIEW */}
            {tab === 'overview' && (
              <SellerAnalytics
                analytics={analytics}
                days={analyticsDays}
                onChangeDays={(d) => {
                  setAnalyticsDays(d);
                  loadAnalytics(d);
                }}
                onRefresh={() => loadAll()}
                loading={analyticsLoading}
                orders={orders}
                onManageOrders={() => setTab('orders')}
                onSelectProduct={(p) => setSelectedAnalyticsProduct(p)}
              />
            )}

            {/* PRODUCTS CRUD */}
            {tab === 'products' && (
              <div className="bg-white border border-neutral-200 p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search SKU, name, brand, category, or color..."
                    className="h-9 px-3 border border-neutral-300 text-xs w-full sm:w-80 focus:outline-none focus:border-neutral-950"
                  />
                  <button
                    onClick={openAddModal}
                    className="inline-flex items-center gap-1.5 h-9 px-4 bg-neutral-950 text-white text-xs font-bold hover:bg-neutral-800"
                  >
                    <Plus className="w-4 h-4" />
                    Add Product
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-200 text-neutral-500">
                        <th className="py-2.5 pr-4 font-semibold">Product</th>
                        <th className="py-2.5 pr-4 font-semibold">Category</th>
                        <th className="py-2.5 pr-4 font-semibold">Price</th>
                        <th className="py-2.5 pr-4 font-semibold">Stock</th>
                        <th className="py-2.5 pr-4 font-semibold">Trending</th>
                        <th className="py-2.5 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {filteredProducts.map((p) => (
                        <tr
                          key={p.id}
                          onClick={() => setSelectedAnalyticsProduct(p)}
                          className="hover:bg-neutral-50/70 cursor-pointer"
                        >
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-3 min-w-[200px]">
                              <div className="w-10 h-12 bg-neutral-100 overflow-hidden shrink-0">
                                <SafeImage
                                  src={p.images?.[0]?.url}
                                  alt={p.name}
                                  width={160}
                                  className="w-full h-full object-cover"
                                  style={p.images?.[0]?.style}
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-neutral-950 truncate max-w-[230px] hover:underline">{p.name}</p>
                                <p className="text-[11px] text-neutral-400 font-mono">
                                  {p.brand ? `${p.brand} · ` : ''}{p.sku}
                                  {p.previewMediaUrl && (
                                    <span className="text-orange-600 font-semibold">
                                      {' '}· {p.previewMediaType === 'video' ? 'VIDEO' : 'GIF'}
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 pr-4 text-neutral-600">{p.category}</td>
                          <td className="py-3 pr-4 font-bold text-orange-600 tabular-nums whitespace-nowrap">
                            {(() => {
                              const pr = getPriceRange(p);
                              return pr.hasRange
                                ? `₹${pr.minPrice}–₹${pr.maxPrice}`
                                : `₹${Number(p.price || 0)}`;
                            })()}
                          </td>
                          <td className={`py-3 pr-4 font-bold tabular-nums ${Number(p.stockCount || 0) <= 12 ? 'text-orange-700' : 'text-emerald-700'}`}>
                            {Number(p.stockCount || 0)}
                            {(p.colors?.length || 0) > 1 && (
                              <span className="block text-[10px] font-normal text-neutral-400">
                                {p.colors.length} colors
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-4 text-neutral-600">{p.trending ? 'Yes' : 'No'}</td>
                          <td
                            className="py-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              onClick={() => setSelectedAnalyticsProduct(p)}
                              className="inline-flex items-center justify-center p-1.5 text-neutral-600 hover:text-orange-600"
                              aria-label="View product analytics"
                              title="View sales, likes & cart analytics"
                            >
                              <BarChart3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => openEditModal(p)}
                              className="inline-flex items-center justify-center p-1.5 text-neutral-600 hover:text-neutral-950 ml-1"
                              aria-label="Edit product"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteProduct(p.id)}
                              className="inline-flex items-center justify-center p-1.5 text-neutral-400 hover:text-red-600 ml-1"
                              aria-label="Delete product"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ORDERS & REFUNDS */}
            {tab === 'orders' && (
              <div className="bg-white border border-neutral-200 p-6 space-y-4">
                <h2 className="font-display text-base font-bold">Orders &amp; Refund Console</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-200 text-neutral-500">
                        <th className="py-2.5 pr-4 font-semibold">Order</th>
                        <th className="py-2.5 pr-4 font-semibold">Items</th>
                        <th className="py-2.5 pr-4 font-semibold">Amount</th>
                        <th className="py-2.5 pr-4 font-semibold">Payment</th>
                        <th className="py-2.5 font-semibold">Update Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {orders.map((o) => (
                        <tr key={o.id}>
                          <td className="py-3 pr-4">
                            <p className="font-mono font-bold text-neutral-950">{o.id}</p>
                            <p className="text-[11px] text-neutral-500">{o.customerName}</p>
                          </td>
                          <td className="py-3 pr-4 text-neutral-700">
                            {(o.items || [])
                              .map((it) => `${it.qty}× ${String(it.name || '').slice(0, 20)}… (${it.color || 'Std'}, ${it.size || 'OS'})`)
                              .join(', ')}
                          </td>
                          <td className="py-3 pr-4 font-bold tabular-nums">₹{Number(o.total || 0).toLocaleString('en-IN')}</td>
                          <td className="py-3 pr-4">
                            <span
                              className={`font-semibold ${
                                o.paymentStatus === 'REFUNDED'
                                  ? 'text-blue-700'
                                  : o.paymentStatus === 'PAID'
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                              }`}
                            >
                              {o.paymentStatus}
                            </span>
                            {o.refundId && <p className="text-[10px] font-mono text-blue-600">{o.refundId}</p>}
                          </td>
                          <td className="py-3">
                            {o.orderStatus === 'CANCELLED' ? (
                              <span className="text-red-700 font-semibold">CANCELLED · RESTOCKED</span>
                            ) : (
                              <select
                                value={o.orderStatus}
                                onChange={(e) => handleOrderStatus(o.id, e.target.value)}
                                className="h-8 px-2 border border-neutral-300 bg-white text-xs font-medium focus:outline-none focus:border-neutral-950"
                              >
                                <option value="CONFIRMED">Confirmed</option>
                                <option value="PROCESSING">Processing</option>
                                <option value="SHIPPED">Shipped</option>
                                <option value="DELIVERED">Delivered</option>
                                <option value="CANCELLED">Cancel &amp; Refund (Restock)</option>
                              </select>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* INVENTORY LEDGER */}
            {tab === 'logs' && (
              <div className="bg-white border border-neutral-200 p-6 space-y-4">
                <h2 className="font-display text-base font-bold">Automatic Inventory Ledger</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-200 text-neutral-500">
                        <th className="py-2 pr-4 font-semibold">Time</th>
                        <th className="py-2 pr-4 font-semibold">Product</th>
                        <th className="py-2 pr-4 font-semibold">Action</th>
                        <th className="py-2 pr-4 font-semibold">Delta</th>
                        <th className="py-2 pr-4 font-semibold">Before → After</th>
                        <th className="py-2 font-semibold">Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {logs.map((l) => (
                        <tr key={l.id}>
                          <td className="py-2.5 pr-4 text-neutral-500 tabular-nums whitespace-nowrap">
                            {new Date(l.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td className="py-2.5 pr-4 font-medium text-neutral-900">{l.productName}</td>
                          <td className="py-2.5 pr-4 font-mono text-[11px]">{l.action}</td>
                          <td className={`py-2.5 pr-4 font-bold tabular-nums ${l.delta >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                            {l.delta >= 0 ? `+${l.delta}` : l.delta}
                          </td>
                          <td className="py-2.5 pr-4 tabular-nums text-neutral-600">
                            {l.previousStock} → <strong>{l.newStock}</strong>
                          </td>
                          <td className="py-2.5 text-neutral-500">{l.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SELLER PROFILE */}
            {tab === 'profile' && (
              <SellerProfile
                seller={seller}
                summary={summary}
                onUpdated={(updatedUser) => setSeller(updatedUser)}
                notify={notify}
                onViewStorefront={() => navigateTo('home')}
                signingOut={signingOut}
                onSignOut={async () => {
                  setSigningOut(true);
                  try {
                    await signOutSeller();
                  } finally {
                    setSigningOut(false);
                  }
                }}
              />
            )}

          </section>
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      {prodModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl bg-white border border-neutral-950 p-6 shadow-2xl max-h-[92vh] overflow-y-auto shine-thin-scroll animate-shine-scale">
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-display text-base font-bold text-neutral-950">
                {editingProd ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button onClick={() => setProdModalOpen(false)} aria-label="Close" className="text-neutral-500 hover:text-neutral-950">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 mb-1">Product Name *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-700 mb-1">Category *</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full h-9 px-2 border border-neutral-300 bg-white focus:border-neutral-950 focus:outline-none"
                  >
                    {['Women', 'Men', 'Footwear', 'Jewellery', 'Accessories'].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-700 mb-1">Gender</label>
                  <select
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value })}
                    className="w-full h-9 px-2 border border-neutral-300 bg-white focus:border-neutral-950 focus:outline-none"
                  >
                    <option value="Women">Women</option>
                    <option value="Men">Men</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-700 mb-1">Brand *</label>
                  <select
                    value={effectiveBrandMode === 'other' ? OTHER_BRAND_OPTION : form.brand}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === OTHER_BRAND_OPTION) {
                        setBrandMode('other');
                        setNewBrandInput('');
                      } else {
                        setBrandMode('existing');
                        setNewBrandInput('');
                        setForm({ ...form, brand: val });
                      }
                    }}
                    className="w-full h-9 px-2 border border-neutral-300 bg-white focus:border-neutral-950 focus:outline-none"
                  >
                    {brandOptions.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                    <option value={OTHER_BRAND_OPTION}>Other (+ Add new brand)</option>
                  </select>
                </div>
              </div>

              {/* Inline "Other" Brand Creator with Case-Insensitive Duplicate Check */}
              {effectiveBrandMode === 'other' && (
                <div className="p-3 border border-neutral-300 bg-neutral-50 space-y-2">
                  <label className="block text-[11px] font-semibold text-neutral-900">
                    New Brand Name
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      value={newBrandInput}
                      onChange={(e) => setNewBrandInput(e.target.value)}
                      placeholder="e.g. Nova Atelier"
                      className="flex-1 h-9 px-3 border border-neutral-300 bg-white focus:border-neutral-950 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddBrand}
                      disabled={addingBrand || !trimmedNewBrand || Boolean(existingBrandMatch)}
                      className="h-9 px-4 bg-neutral-950 text-white font-semibold hover:bg-neutral-800 disabled:opacity-40 transition-colors shrink-0"
                    >
                      {addingBrand ? 'Adding...' : 'Add Brand'}
                    </button>
                  </div>
                  {existingBrandMatch ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-red-700 bg-red-50 border border-red-200 px-2.5 py-1.5">
                      <span>
                        <strong>{existingBrandMatch}</strong> is already in the catalog (case-insensitive match).
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setForm((prev) => ({ ...prev, brand: existingBrandMatch }));
                          setBrandMode('existing');
                          setNewBrandInput('');
                        }}
                        className="font-semibold underline text-neutral-950 shrink-0"
                      >
                        Select {existingBrandMatch}
                      </button>
                    </div>
                  ) : (
                    <p className="text-[10px] text-neutral-500">
                      Saved brands appear automatically in this dropdown next time and in the storefront Brands filter.
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 mb-1">Sizes (comma separated)</label>
                <input
                  value={form.sizes}
                  onChange={(e) => setForm({ ...form, sizes: e.target.value })}
                  className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                />
              </div>

              {/* ── Color Variants Editor (Price, MRP, Stock, Multiple Images) ── */}
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[12px] font-bold text-neutral-950">Color Variants *</p>
                    <p className="text-[11px] text-neutral-500">Set price, MRP, stock, and multiple images for each color.</p>
                  </div>
                  <button
                    type="button"
                    onClick={addVariantRow}
                    className="inline-flex items-center gap-1 h-8 px-3 border border-neutral-950 bg-white text-neutral-950 text-[11px] font-semibold hover:bg-neutral-950 hover:text-white transition-colors shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Color
                  </button>
                </div>

                <div className="space-y-3">
                  {variants.map((v, vIdx) => {
                    const colorKey = String(v.name || '').trim().toLowerCase();
                    const isDup = colorKey && duplicateColorKeys.has(colorKey);
                    const pNum = Number(v.price || 0);
                    const mNum = Number(v.mrp || pNum);
                    const discPct = mNum > pNum && pNum > 0 ? Math.round(((mNum - pNum) / mNum) * 100) : 0;

                    return (
                      <div
                        key={v.id}
                        className={`p-3.5 border space-y-3 ${
                          isDup ? 'border-red-400 bg-red-50/30' : 'border-neutral-300 bg-neutral-50/40'
                        }`}
                      >
                        {/* Row Header: Color Name, Default Radio, Delete */}
                        <div className="flex flex-wrap items-center gap-2.5">
                          <div className="flex-1 min-w-[140px]">
                            <label className="block text-[10px] font-semibold text-neutral-600 mb-0.5">
                              Color {vIdx + 1} Name *
                            </label>
                            <input
                              required
                              value={v.name}
                              onChange={(e) => updateVariant(v.id, { name: e.target.value })}
                              placeholder="e.g. Black, Ivory, Navy"
                              className="w-full h-9 px-2.5 border border-neutral-300 bg-white focus:border-neutral-950 focus:outline-none"
                            />
                          </div>

                          <label className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-800 cursor-pointer pt-4 shrink-0">
                            <input
                              type="radio"
                              name="defaultColorVariant"
                              checked={Boolean(v.isDefault)}
                              onChange={() => setDefaultVariant(v.id)}
                              className="accent-neutral-950"
                            />
                            <span>Default</span>
                          </label>

                          {variants.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeVariantRow(v.id)}
                              aria-label="Remove color variant"
                              className="mt-4 p-1.5 text-neutral-400 hover:text-red-600 transition-colors shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {isDup && (
                          <p className="text-[11px] text-red-700 font-medium">
                            Duplicate color name — each color must be unique.
                          </p>
                        )}

                        {/* Price, MRP, Stock */}
                        <div className="grid grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-semibold text-neutral-600 mb-0.5">
                              Price (₹) *
                            </label>
                            <input
                              required
                              type="number"
                              min="1"
                              value={v.price}
                              onChange={(e) => updateVariant(v.id, { price: e.target.value })}
                              className="w-full h-9 px-2.5 border border-neutral-300 bg-white tabular-nums focus:border-neutral-950 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-neutral-600 mb-0.5">
                              MRP (₹) {discPct > 0 && <span className="text-orange-600 font-bold">· {discPct}% off</span>}
                            </label>
                            <input
                              type="number"
                              min="1"
                              value={v.mrp}
                              onChange={(e) => updateVariant(v.id, { mrp: e.target.value })}
                              className="w-full h-9 px-2.5 border border-neutral-300 bg-white tabular-nums focus:border-neutral-950 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-neutral-600 mb-0.5">
                              Stock *
                            </label>
                            <input
                              required
                              type="number"
                              min="0"
                              value={v.stockCount}
                              onChange={(e) => updateVariant(v.id, { stockCount: e.target.value })}
                              className="w-full h-9 px-2.5 border border-neutral-300 bg-white tabular-nums focus:border-neutral-950 focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* Multiple Images for This Color */}
                        <div className="space-y-2 pt-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="text-[10px] font-semibold text-neutral-700 block">
                                Images for {v.name || `Color ${vIdx + 1}`} ({v.images?.length || 0}/8)
                              </span>
                              <span className="text-[10px] text-neutral-500">
                                Auto-compressed under 1 MB · Stored &amp; optimized on Cloudinary
                              </span>
                            </div>
                            <label className="inline-flex items-center gap-1 h-7 px-2.5 border border-neutral-950 bg-white text-neutral-950 text-[11px] font-semibold cursor-pointer hover:bg-neutral-950 hover:text-white transition-colors">
                              <ImagePlus className="w-3.5 h-3.5" />
                              <span>{uploadingVariantId === v.id ? 'Uploading...' : 'Upload Photos'}</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                multiple
                                className="hidden"
                                onChange={(e) => {
                                  handleVariantImagesUpload(v.id, e.target.files);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              placeholder="Or paste image URL (https://...) and click Add"
                              value={v.urlDraft || ''}
                              onChange={(e) => updateVariant(v.id, { urlDraft: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addVariantImageUrl(v.id);
                                }
                              }}
                              className="flex-1 h-8 px-2.5 border border-neutral-300 bg-white text-[11px] focus:border-neutral-950 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => addVariantImageUrl(v.id)}
                              className="h-8 px-3 border border-neutral-300 bg-white text-[11px] font-semibold text-neutral-800 hover:border-neutral-950 shrink-0"
                            >
                              Add URL
                            </button>
                          </div>

                          {v.images?.length > 0 && (
                            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 pt-1">
                              {v.images.map((img, iIdx) => (
                                <div key={`${img.url}-${iIdx}`} className="relative group">
                                  <div className="aspect-[3/4] bg-neutral-100 border border-neutral-200 overflow-hidden">
                                    <SafeImage
                                      src={img.url}
                                      alt={`${v.name} image ${iIdx + 1}`}
                                      width={240}
                                      className="w-full h-full object-cover"
                                      style={img.style}
                                    />
                                  </div>
                                  {iIdx === 0 ? (
                                    <span className="absolute bottom-0 inset-x-0 bg-neutral-950/85 text-white text-[9px] font-bold text-center py-0.5 uppercase tracking-wider">
                                      Cover
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => makeCoverVariantImage(v.id, iIdx)}
                                      title="Make cover photo"
                                      className="absolute bottom-0 inset-x-0 bg-white/95 text-neutral-950 text-[9px] font-semibold py-0.5 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-0.5 border-t border-neutral-200"
                                    >
                                      <Check className="w-2.5 h-2.5" />
                                      Cover
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => removeVariantImage(v.id, iIdx)}
                                    aria-label="Remove image"
                                    className="absolute top-1 right-1 w-5 h-5 bg-white/95 border border-neutral-300 text-neutral-950 flex items-center justify-center hover:bg-neutral-950 hover:text-white transition-colors"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Auto-calculated Totals Footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-neutral-100 border border-neutral-200 text-[11px] text-neutral-700 tabular-nums">
                  <span>
                    <strong className="text-neutral-950">{variants.length}</strong> color{variants.length > 1 ? 's' : ''} configured
                  </span>
                  <span>
                    Total Stock: <strong className="text-neutral-950">{totalVariantStock}</strong> units
                    {minVariantPrice > 0 && (
                      <>
                        {' · '}Starting from <strong className="text-neutral-950">₹{minVariantPrice.toLocaleString('en-IN')}</strong>
                      </>
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full p-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                />
              </div>

              {/* Hover GIF / Video Preview */}
              <div className="p-3.5 border border-neutral-200 bg-neutral-50/70 space-y-2">
                <label className="block text-[11px] font-semibold text-neutral-800">
                  Hover Preview GIF / Video (optional, plays when shoppers hover)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    placeholder="Paste .gif, .mp4, or .webm URL (optional)"
                    value={form.previewMediaUrl}
                    onChange={(e) => {
                      const val = e.target.value;
                      const isVideo = val.split('?')[0].toLowerCase().match(/\.(mp4|webm|mov)$/);
                      setForm({
                        ...form,
                        previewMediaUrl: val,
                        previewMediaType: val ? (isVideo ? 'video' : 'gif') : '',
                        previewMediaPublicId: '',
                      });
                    }}
                    className="flex-1 h-9 px-3 border border-neutral-300 bg-white focus:border-neutral-950 focus:outline-none"
                  />
                  <label className="inline-flex items-center gap-1.5 h-9 px-3 bg-neutral-950 text-white font-semibold cursor-pointer hover:bg-neutral-800 transition-colors shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingPreview ? 'Uploading...' : 'GIF / Video'}</span>
                    <input
                      type="file"
                      accept="image/gif,video/mp4,video/webm,video/quicktime"
                      className="hidden"
                      onChange={(e) => {
                        handlePreviewUpload(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                <p className="text-[10px] text-neutral-500">
                  Accepts animated GIF, MP4, WebM, or MOV up to 10 MB · Stored &amp; optimized on Cloudinary.
                </p>

                {form.previewMediaUrl && (
                  <div className="mt-2 flex items-center gap-3 p-2 bg-white border border-neutral-200">
                    <div className="w-14 h-16 bg-neutral-100 overflow-hidden shrink-0">
                      {form.previewMediaType === 'video' ? (
                        <video
                          src={optimizeCloudinaryVideoUrl(resolveMediaUrl(form.previewMediaUrl), { width: 240 })}
                          autoPlay
                          muted
                          loop
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img
                          src={optimizeCloudinaryUrl(resolveMediaUrl(form.previewMediaUrl), { width: 200 })}
                          alt="Hover preview"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] font-semibold text-neutral-900 flex items-center gap-1.5">
                        <span>Hover {form.previewMediaType === 'video' ? 'Video' : 'GIF'} Ready</span>
                        {isCloudinaryUrl(form.previewMediaUrl) && (
                          <span className="text-[9px] font-semibold uppercase tracking-wider text-neutral-600 border border-neutral-300 px-1 py-0.5">
                            Cloudinary
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-neutral-500 truncate">{form.previewMediaUrl}</p>
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, previewMediaUrl: '', previewMediaType: '', previewMediaPublicId: '' })}
                        className="text-[11px] text-red-600 font-medium hover:underline mt-1"
                      >
                        Remove preview media
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.trending}
                  onChange={(e) => setForm({ ...form, trending: e.target.checked })}
                  className="accent-neutral-950"
                />
                <span>Show in Trending Now section</span>
              </label>

              <div className="flex justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setProdModalOpen(false)}
                  className="px-5 h-9 border border-neutral-300 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 h-9 bg-neutral-950 text-white font-bold hover:bg-neutral-800 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingProd ? 'Update Product' : 'Publish Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Product Performance Analytics Modal */}
      {selectedAnalyticsProduct && (
        <ProductAnalyticsModal
          product={selectedAnalyticsProduct}
          onClose={() => setSelectedAnalyticsProduct(null)}
          onEdit={(prod) => {
            setSelectedAnalyticsProduct(null);
            openEditModal(prod);
          }}
        />
      )}
    </div>
  );
}
