import React, { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard,
  Package,
  ShoppingBag,
  History,
  Database,
  Plus,
  Pencil,
  Trash2,
  X,
  LogOut,
  ArrowLeft,
  Upload,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api, resolveMediaUrl } from '../utils/api.js';
import SafeImage from './SafeImage.jsx';

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'products', label: 'Products & Stock', icon: Package },
  { id: 'orders', label: 'Orders & Refunds', icon: ShoppingBag },
  { id: 'logs', label: 'Inventory Ledger', icon: History },
  { id: 'django', label: 'Django & PostgreSQL Guide', icon: Database },
];

const EMPTY_PROD = {
  name: '',
  brand: 'SHINE Studio',
  category: 'Women',
  subcategory: 'Tops',
  gender: 'Women',
  price: '',
  mrp: '',
  stockCount: 15,
  sizes: 'S, M, L, XL',
  colors: 'Black, Ivory',
  occasion: 'Casual',
  material: 'Cotton Blend',
  description: '',
  imageUrl: '',
  previewMediaUrl: '',
  previewMediaType: '',
  trending: true,
};

export default function SellerPortal() {
  const { seller, setSeller, products, refreshProducts, navigateTo, notify } = useStore();
  const [tab, setTab] = useState('overview');
  const [summary, setSummary] = useState(null);
  const [orders, setOrders] = useState([]);
  const [logs, setLogs] = useState([]);
  const [search, setSearch] = useState('');

  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editingProd, setEditingProd] = useState(null);
  const [form, setForm] = useState(EMPTY_PROD);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingPreview, setUploadingPreview] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [s, o, l] = await Promise.all([
        api.getSellerSummary(),
        api.getSellerOrders(),
        api.getInventoryLogs(),
      ]);
      setSummary(s);
      setOrders(o.orders || []);
      setLogs(l.logs || []);
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    if (!seller) {
      navigateTo('seller-login');
      return;
    }
    loadAll();
  }, [seller?.id, loadAll]);

  if (!seller) return null;

  const openAddModal = () => {
    setEditingProd(null);
    setForm(EMPTY_PROD);
    setProdModalOpen(true);
  };

  const openEditModal = (p) => {
    setEditingProd(p);
    setForm({
      name: p.name,
      brand: p.brand || 'SHINE Studio',
      category: p.category,
      subcategory: p.subcategory || p.category,
      gender: p.gender || 'Women',
      price: String(p.price),
      mrp: String(p.mrp || p.price),
      stockCount: p.stockCount,
      sizes: (p.sizes || []).join(', '),
      colors: (p.colors || []).join(', '),
      occasion: p.occasion || 'Casual',
      material: p.material || '',
      description: p.description || '',
      imageUrl: p.images?.[0]?.url || '',
      previewMediaUrl: p.previewMediaUrl || '',
      previewMediaType: p.previewMediaType || '',
      trending: Boolean(p.trending),
    });
    setProdModalOpen(true);
  };

  const handleFileUpload = async (file, target) => {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      notify('File must be smaller than 12 MB.', 'error', 'error');
      return;
    }
    const setBusy = target === 'cover' ? setUploadingCover : setUploadingPreview;
    setBusy(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const res = await api.uploadSellerMedia({ filename: file.name, dataUrl });
      if (target === 'cover') {
        setForm((prev) => ({ ...prev, imageUrl: res.url }));
        notify('Cover image uploaded', 'success');
      } else {
        setForm((prev) => ({
          ...prev,
          previewMediaUrl: res.url,
          previewMediaType: res.mediaType === 'video' ? 'video' : 'gif',
        }));
        notify(`Hover preview ${res.mediaType === 'video' ? 'video' : 'GIF'} uploaded!`, 'success');
      }
    } catch (err) {
      notify(err.message, 'error', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        price: Number(form.price),
        mrp: Number(form.mrp || Math.round(Number(form.price) * 1.4)),
        stockCount: Number(form.stockCount),
        sizes: form.sizes.split(',').map((s) => s.trim()).filter(Boolean),
        colors: form.colors.split(',').map((c) => c.trim()).filter(Boolean),
        imageUrl: form.imageUrl.trim(),
        previewMediaUrl: form.previewMediaUrl.trim(),
        previewMediaType: form.previewMediaUrl.trim()
          ? form.previewMediaType ||
            (form.previewMediaUrl.split('?')[0].toLowerCase().match(/\.(mp4|webm|mov)$/) ? 'video' : 'gif')
          : '',
      };
      if (editingProd) {
        await api.updateSellerProduct(editingProd.id, payload);
        notify('Product updated', 'success');
      } else {
        await api.createSellerProduct(payload);
        notify('New product published to storefront!', 'success', 'success');
      }
      setProdModalOpen(false);
      await refreshProducts();
      await loadAll();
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
        const res = await api.cancelRefundOrder(orderId);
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

  const filteredProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.sku.toLowerCase().includes(search.toLowerCase()) ||
      p.category.toLowerCase().includes(search.toLowerCase())
  );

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
              onClick={() => {
                setSeller(null);
                notify('Signed out of Seller Portal', 'info');
                navigateTo('home');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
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
          </aside>

          {/* Content */}
          <section className="space-y-6 min-w-0">
            {/* KPI Strip */}
            {summary && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-neutral-200 p-4">
                  <p className="text-[11px] text-neutral-500 font-medium">Net Revenue</p>
                  <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
                    ₹{Number(summary.revenue).toLocaleString('en-IN')}
                  </p>
                  <p className="text-[11px] text-neutral-400 mt-1 tabular-nums">{summary.totalOrders} total orders</p>
                </div>
                <div className="bg-white border border-neutral-200 p-4">
                  <p className="text-[11px] text-neutral-500 font-medium">Active Orders</p>
                  <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
                    {summary.activeOrdersCount}
                  </p>
                  <p className="text-[11px] text-neutral-400 mt-1">Awaiting fulfillment</p>
                </div>
                <div className="bg-white border border-neutral-200 p-4">
                  <p className="text-[11px] text-neutral-500 font-medium">Catalog &amp; Stock</p>
                  <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
                    {summary.totalProducts}
                  </p>
                  <p className="text-[11px] text-orange-600 font-medium mt-1 tabular-nums">
                    {summary.lowStockCount} low stock · {summary.totalStockUnits} units
                  </p>
                </div>
                <div className="bg-white border border-neutral-200 p-4">
                  <p className="text-[11px] text-neutral-500 font-medium">Refunded Orders</p>
                  <p className="font-display text-2xl font-bold text-blue-700 mt-1 tabular-nums">
                    {summary.refundedOrdersCount}
                  </p>
                  <p className="text-[11px] text-neutral-400 mt-1 tabular-nums">
                    ₹{Number(summary.refundedAmount).toLocaleString('en-IN')} refunded
                  </p>
                </div>
              </div>
            )}

            {/* OVERVIEW */}
            {tab === 'overview' && (
              <div className="bg-white border border-neutral-200 p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold">Recent Orders</h2>
                  <button onClick={() => setTab('orders')} className="text-xs font-semibold text-neutral-700 hover:underline">
                    Manage All
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-200 text-neutral-500">
                        <th className="py-2 pr-4 font-semibold">Order ID</th>
                        <th className="py-2 pr-4 font-semibold">Customer</th>
                        <th className="py-2 pr-4 font-semibold">Total</th>
                        <th className="py-2 pr-4 font-semibold">Payment</th>
                        <th className="py-2 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {orders.slice(0, 6).map((o) => (
                        <tr key={o.id}>
                          <td className="py-3 pr-4 font-mono font-bold text-neutral-950">{o.id}</td>
                          <td className="py-3 pr-4 text-neutral-700">{o.customerName}</td>
                          <td className="py-3 pr-4 font-bold tabular-nums">₹{o.total.toLocaleString('en-IN')}</td>
                          <td className="py-3 pr-4">{o.paymentStatus}</td>
                          <td className="py-3 font-semibold">{o.orderStatus}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* PRODUCTS CRUD */}
            {tab === 'products' && (
              <div className="bg-white border border-neutral-200 p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search SKU, product name, or category..."
                    className="h-9 px-3 border border-neutral-300 text-xs w-full sm:w-72 focus:outline-none focus:border-neutral-950"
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
                        <tr key={p.id} className="hover:bg-neutral-50/70">
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-3 min-w-[200px]">
                              <div className="w-10 h-12 bg-neutral-100 overflow-hidden shrink-0">
                                <SafeImage src={p.images?.[0]?.url} alt={p.name} className="w-full h-full object-cover" style={p.images?.[0]?.style} />
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-neutral-950 truncate max-w-[230px]">{p.name}</p>
                                <p className="text-[11px] text-neutral-400 font-mono">
                                  {p.sku}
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
                          <td className="py-3 pr-4 font-bold text-orange-600 tabular-nums">₹{p.price}</td>
                          <td className={`py-3 pr-4 font-bold tabular-nums ${p.stockCount <= 12 ? 'text-orange-700' : 'text-emerald-700'}`}>
                            {p.stockCount}
                          </td>
                          <td className="py-3 pr-4 text-neutral-600">{p.trending ? 'Yes' : 'No'}</td>
                          <td className="py-3 text-right whitespace-nowrap">
                            <button
                              onClick={() => openEditModal(p)}
                              className="inline-flex items-center justify-center p-1.5 text-neutral-600 hover:text-neutral-950"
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
                            {o.items.map((it) => `${it.qty}× ${it.name.slice(0, 22)}…`).join(', ')}
                          </td>
                          <td className="py-3 pr-4 font-bold tabular-nums">₹{o.total.toLocaleString('en-IN')}</td>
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

            {/* DJANGO + POSTGRESQL SETUP GUIDE */}
            {tab === 'django' && (
              <div className="bg-white border border-neutral-200 p-6 space-y-4 text-xs text-neutral-700 leading-relaxed">
                <h2 className="font-display text-base font-bold text-neutral-950">
                  Django REST Framework + PostgreSQL + Razorpay Backend
                </h2>
                <p>
                  This repository includes a complete Python/Django backend under <code className="px-1.5 py-0.5 bg-neutral-100 font-mono">backend/</code> that
                  mirrors every API endpoint powering this live preview — with PostgreSQL configuration, Razorpay HMAC-SHA256 payment verification,
                  atomic inventory decrement/restock on cancellation &amp; refund, and a customized Django Admin dashboard.
                </p>
                <pre className="p-4 bg-neutral-950 text-neutral-100 font-mono text-[11px] overflow-x-auto leading-relaxed">
{`# 1. Create PostgreSQL database (via psql or pgAdmin)
CREATE DATABASE shine_db;
CREATE USER shine_user WITH PASSWORD 'your_password';
GRANT ALL PRIVILEGES ON DATABASE shine_db TO shine_user;

# 2. Setup Django backend
cd backend
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # add DB_NAME, DB_USER, DB_PASSWORD, RAZORPAY_KEY_ID/SECRET

# 3. Migrate, seed catalog, create Django Admin superuser, run!
python manage.py makemigrations store
python manage.py migrate
python manage.py seed_shine
python manage.py createsuperuser
python manage.py runserver 8000`}
                </pre>
                <p className="text-neutral-500">
                  Full step-by-step instructions (including pgAdmin steps &amp; Windows commands) are saved in{' '}
                  <code className="font-mono text-neutral-900">backend/POSTGRES_SETUP_GUIDE.md</code>.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      {prodModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl bg-white p-6 shadow-2xl max-h-[90vh] overflow-y-auto animate-shine-scale">
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-display text-base font-bold">
                {editingProd ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button onClick={() => setProdModalOpen(false)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">Product Name *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">Category *</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full h-9 px-2 border border-neutral-300 bg-white"
                  >
                    {['Women', 'Men', 'Footwear', 'Jewellery', 'Accessories'].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">Gender</label>
                  <select
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value })}
                    className="w-full h-9 px-2 border border-neutral-300 bg-white"
                  >
                    <option value="Women">Women</option>
                    <option value="Men">Men</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">Brand</label>
                  <input
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                    className="w-full h-9 px-3 border border-neutral-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">Price (₹) *</label>
                  <input
                    required
                    type="number"
                    min="1"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    className="w-full h-9 px-3 border border-neutral-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">MRP (₹)</label>
                  <input
                    type="number"
                    min="1"
                    value={form.mrp}
                    onChange={(e) => setForm({ ...form, mrp: e.target.value })}
                    className="w-full h-9 px-3 border border-neutral-300 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">Stock Count *</label>
                  <input
                    required
                    type="number"
                    min="0"
                    value={form.stockCount}
                    onChange={(e) => setForm({ ...form, stockCount: e.target.value })}
                    className="w-full h-9 px-3 border border-neutral-300 tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">Sizes (comma separated)</label>
                  <input
                    value={form.sizes}
                    onChange={(e) => setForm({ ...form, sizes: e.target.value })}
                    className="w-full h-9 px-3 border border-neutral-300"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-600 mb-1">Colors (comma separated)</label>
                  <input
                    value={form.colors}
                    onChange={(e) => setForm({ ...form, colors: e.target.value })}
                    className="w-full h-9 px-3 border border-neutral-300"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full p-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                />
              </div>

              {/* Cover Image & Hover GIF / Video Preview */}
              <div className="p-3.5 border border-neutral-200 bg-neutral-50/70 space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-800 mb-1">
                    Cover Image URL or Upload
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      placeholder="https://... or upload an image"
                      value={form.imageUrl}
                      onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                      className="flex-1 h-9 px-3 border border-neutral-300 bg-white focus:border-neutral-950 focus:outline-none"
                    />
                    <label className="inline-flex items-center gap-1.5 h-9 px-3 border border-neutral-950 bg-white text-neutral-950 font-semibold cursor-pointer hover:bg-neutral-950 hover:text-white transition-colors shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingCover ? 'Uploading...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => handleFileUpload(e.target.files?.[0], 'cover')}
                      />
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-neutral-800 mb-1">
                    Hover Preview GIF / Video (plays automatically when shoppers hover)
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
                        onChange={(e) => handleFileUpload(e.target.files?.[0], 'preview')}
                      />
                    </label>
                  </div>
                  <p className="text-[10px] text-neutral-500 mt-1">
                    Accepts animated GIF, MP4, WebM, or MOV up to 12 MB.
                  </p>

                  {form.previewMediaUrl && (
                    <div className="mt-2.5 flex items-center gap-3 p-2 bg-white border border-neutral-200">
                      <div className="w-16 h-20 bg-neutral-100 overflow-hidden shrink-0">
                        {form.previewMediaType === 'video' ? (
                          <video src={resolveMediaUrl(form.previewMediaUrl)} autoPlay muted loop playsInline className="w-full h-full object-cover" />
                        ) : (
                          <img src={resolveMediaUrl(form.previewMediaUrl)} alt="Hover preview" className="w-full h-full object-cover" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px] font-semibold text-neutral-900">
                          Hover {form.previewMediaType === 'video' ? 'Video' : 'GIF'} Ready
                        </p>
                        <p className="text-[10px] text-neutral-500 truncate">{form.previewMediaUrl}</p>
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, previewMediaUrl: '', previewMediaType: '' })}
                          className="text-[11px] text-red-600 font-medium hover:underline mt-1"
                        >
                          Remove preview media
                        </button>
                      </div>
                    </div>
                  )}
                </div>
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
    </div>
  );
}
