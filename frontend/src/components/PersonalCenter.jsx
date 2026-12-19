import React, { useState, useEffect } from 'react';
import {
  User,
  MapPin,
  CreditCard,
  Ticket,
  Wallet,
  Package,
  Heart,
  Clock,
  Headphones,
  FileText,
  Trash2,
  Plus,
  ShoppingCart,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api } from '../utils/api.js';
import AddressModal from './AddressModal.jsx';
import ProductCard from './ProductCard.jsx';
import SafeImage from './SafeImage.jsx';

const SIDEBAR_GROUPS = [
  {
    title: 'My Account',
    items: [
      { id: 'profile', label: 'My Profile', icon: User },
      { id: 'addresses', label: 'Address Book', icon: MapPin },
      { id: 'payments', label: 'My Payment Options', icon: CreditCard },
    ],
  },
  {
    title: 'My Assets',
    items: [
      { id: 'coupons', label: 'My Coupons', icon: Ticket },
      { id: 'wallet', label: 'My Wallet', icon: Wallet },
    ],
  },
  {
    title: 'My Orders',
    items: [{ id: 'orders', label: 'All Orders', icon: Package }],
  },
  {
    title: 'My Favorite',
    items: [
      { id: 'wishlist', label: 'Wishlist', icon: Heart },
      { id: 'recent', label: 'Recently Viewed', icon: Clock },
    ],
  },
  {
    title: 'Customer Service',
    items: [{ id: 'care', label: 'Customer Care', icon: Headphones }],
  },
  {
    title: 'Policy',
    items: [{ id: 'policy', label: 'Terms & Refund Policy', icon: FileText }],
  },
];

export default function PersonalCenter() {
  const {
    customer,
    setCustomer,
    accountTab,
    setAccountTab,
    products,
    coupons,
    wishlistIds,
    recentlyViewedIds,
    toggleWishlist,
    addToCart,
    refreshProducts,
    navigateTo,
    notify,
    setChatOpen,
  } = useStore();

  const [profileForm, setProfileForm] = useState(customer || {});
  const [addresses, setAddresses] = useState([]);
  const [addrModalOpen, setAddrModalOpen] = useState(false);
  const [editingAddr, setEditingAddr] = useState(null);
  const [savedCards, setSavedCards] = useState([]);
  const [showCardForm, setShowCardForm] = useState(false);
  const [cardInput, setCardInput] = useState({ last4: '', holderName: '', expiry: '' });
  const [orders, setOrders] = useState([]);
  const [cancellingId, setCancellingId] = useState(null);

  useEffect(() => {
    if (!customer) {
      navigateTo('customer-login');
      return;
    }
    setProfileForm(customer);
    api.getAddresses(customer.id).then((r) => setAddresses(r.addresses || [])).catch(() => {});
    api.getSavedCards(customer.id).then((r) => setSavedCards(r.cards || [])).catch(() => {});
    api.getOrders(customer.id).then((r) => setOrders(r.orders || [])).catch(() => {});
  }, [customer?.id, accountTab]);

  if (!customer) return null;

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      const res = await api.updateProfile(customer.id, profileForm);
      setCustomer(res.user);
      notify('Profile updated', 'success');
    } catch (err) {
      notify(err.message, 'error', 'error');
    }
  };

  const handleSaveAddress = async (form) => {
    try {
      if (editingAddr) {
        const res = await api.updateAddress(editingAddr.id, form);
        setAddresses((prev) =>
          prev.map((a) => (a.id === res.address.id ? res.address : res.address.isDefault ? { ...a, isDefault: false } : a))
        );
        notify('Address updated', 'success');
      } else {
        const res = await api.createAddress({ ...form, userId: customer.id });
        setAddresses((prev) => [res.address, ...prev.map((a) => (res.address.isDefault ? { ...a, isDefault: false } : a))]);
        notify('New address added', 'success');
      }
      setEditingAddr(null);
    } catch (err) {
      notify(err.message, 'error', 'error');
    }
  };

  const handleDeleteAddress = async (id) => {
    try {
      await api.deleteAddress(id);
      setAddresses((prev) => prev.filter((a) => a.id !== id));
      notify('Address removed', 'info');
    } catch (err) {
      notify(err.message, 'error', 'error');
    }
  };

  const handleAddCard = async (e) => {
    e.preventDefault();
    try {
      const res = await api.addSavedCard({ ...cardInput, userId: customer.id });
      setSavedCards((prev) => [...prev, res.card]);
      setCardInput({ last4: '', holderName: '', expiry: '' });
      setShowCardForm(false);
      notify('Test card saved', 'success');
    } catch (err) {
      notify(err.message, 'error', 'error');
    }
  };

  // Cancel order → automatic REFUNDED state + automatic inventory restock!
  const handleCancelRefund = async (orderId) => {
    setCancellingId(orderId);
    try {
      const res = await api.cancelRefundOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      if (res.user) setCustomer(res.user);
      await refreshProducts();
      notify(
        res.refunded
          ? `Order ${orderId} cancelled · ₹${res.order.total} Refunded (${res.refundId}) & inventory restocked.`
          : `Order ${orderId} cancelled & inventory restocked.`,
        'success',
        'refund'
      );
    } catch (err) {
      notify(err.message, 'error', 'error');
    } finally {
      setCancellingId(null);
    }
  };

  const wishlistProducts = products.filter((p) => wishlistIds.includes(p.id));
  const recentProducts = recentlyViewedIds.map((id) => products.find((p) => p.id === id)).filter(Boolean);
  const suggestedProducts = products.slice(0, 4);

  return (
    <div className="bg-neutral-50/60 min-h-[75vh] py-6">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-xs text-neutral-500 mb-5 flex items-center gap-1.5">
          <button onClick={() => navigateTo('home')} className="hover:text-neutral-950">Home</button>
          <span>/</span>
          <span className="font-semibold text-neutral-950">Personal Center</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-6 items-start">
          {/* Left Navigation Sidebar (exact match to screenshot) */}
          <aside className="bg-white border border-neutral-200/80 p-5 space-y-5">
            <h2 className="font-display text-sm font-bold text-neutral-950">Personal Center</h2>
            {SIDEBAR_GROUPS.map((grp) => (
              <div key={grp.title}>
                <p className="text-xs font-semibold text-neutral-900 mb-2">{grp.title}</p>
                <ul className="space-y-1">
                  {grp.items.map((item) => {
                    const Icon = item.icon;
                    const active = accountTab === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          onClick={() => setAccountTab(item.id)}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs transition-colors ${
                            active
                              ? 'text-neutral-950 font-semibold bg-neutral-100'
                              : 'text-neutral-500 hover:text-neutral-950'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}

            <button
              onClick={() => {
                setCustomer(null);
                notify('Signed out of customer account', 'info');
                navigateTo('home');
              }}
              className="text-xs font-bold text-neutral-900 hover:text-red-600 pt-2 block"
            >
              Sign out
            </button>
          </aside>

          {/* Right Panel Content */}
          <section className="space-y-6">
            {/* PROFILE */}
            {accountTab === 'profile' && (
              <div className="bg-white border border-neutral-200/80 p-6 sm:p-7">
                <h1 className="font-display text-lg font-bold text-neutral-950 mb-5">Profile</h1>
                <form onSubmit={handleSaveProfile} className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[11px] text-neutral-600 mb-1">First Name *</label>
                      <input
                        value={profileForm.firstName || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, firstName: e.target.value })}
                        className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-neutral-600 mb-1">Last Name</label>
                      <input
                        value={profileForm.lastName || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, lastName: e.target.value })}
                        className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-neutral-600 mb-1">Screen Name</label>
                      <input
                        value={profileForm.screenName || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, screenName: e.target.value })}
                        className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-neutral-600 mb-1">DOB</label>
                      <input
                        type="date"
                        value={profileForm.dob || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, dob: e.target.value })}
                        className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-neutral-600 mb-2">Gender</label>
                    <div className="flex items-center gap-6">
                      {['Male', 'Female', 'Other'].map((g) => (
                        <label key={g} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="gender"
                            checked={profileForm.gender === g}
                            onChange={() => setProfileForm({ ...profileForm, gender: g })}
                            className="accent-neutral-950"
                          />
                          <span>{g}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-neutral-600 mb-1">Email Address</label>
                    <input
                      type="email"
                      value={profileForm.email || ''}
                      onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                      className="w-full h-10 px-3 border border-neutral-300 bg-neutral-50 focus:bg-white focus:border-neutral-950 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-neutral-600 mb-1">Phone Number (+91)</label>
                    <input
                      value={profileForm.phone || ''}
                      onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                      className="w-full h-10 px-3 border border-neutral-300 bg-neutral-50 focus:bg-white focus:border-neutral-950 focus:outline-none tabular-nums"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_2fr] gap-3 pt-4">
                    <button
                      type="button"
                      onClick={() => setProfileForm(customer)}
                      className="h-10 border border-neutral-300 font-semibold text-neutral-800 hover:border-neutral-950"
                    >
                      Reset
                    </button>
                    <button
                      type="submit"
                      className="h-10 bg-neutral-950 text-white font-bold hover:bg-neutral-800"
                    >
                      Update
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* ADDRESS BOOK */}
            {accountTab === 'addresses' && (
              <div className="bg-white border border-neutral-200/80 p-6 sm:p-7">
                <h1 className="font-display text-xl font-bold text-neutral-950 text-center pb-5 border-b border-neutral-100">
                  Address Book
                </h1>
                <button
                  onClick={() => {
                    setEditingAddr(null);
                    setAddrModalOpen(true);
                  }}
                  className="mt-5 mb-6 inline-flex items-center gap-1.5 px-6 h-10 bg-neutral-950 text-white text-xs font-bold hover:bg-neutral-800"
                >
                  <Plus className="w-4 h-4" />
                  Add New Address
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {addresses.map((addr) => (
                    <div key={addr.id} className="border border-neutral-200 p-4 rounded-sm text-xs space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-neutral-950">{addr.name}</span>
                        <div className="flex items-center gap-3">
                          <button
                            onClick={() => {
                              setEditingAddr(addr);
                              setAddrModalOpen(true);
                            }}
                            className="text-blue-600 hover:underline font-medium"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => handleDeleteAddress(addr.id)}
                            className="text-neutral-400 hover:text-red-600"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      {addr.isDefault && (
                        <span className="inline-block px-2 py-0.5 bg-emerald-700 text-white text-[10px] font-bold uppercase tracking-wider">
                          Default
                        </span>
                      )}
                      <p className="text-neutral-600 leading-relaxed">
                        {addr.building}, {addr.locality}, {addr.city}, {addr.state} - {addr.pincode}
                      </p>
                      <p className="text-neutral-800 tabular-nums">
                        Phone: <strong>{addr.phone}</strong>
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* PAYMENT OPTIONS */}
            {accountTab === 'payments' && (
              <div className="bg-white border border-neutral-200/80 p-6 sm:p-7">
                <div className="text-center pb-5 border-b border-neutral-100">
                  <h1 className="font-display text-xl font-bold text-neutral-950">My Payment Options</h1>
                  <p className="text-xs text-neutral-500 mt-1">Manage your saved payment methods</p>
                </div>

                <div className="bg-neutral-100 mt-4">
                  <button
                    onClick={() => setShowCardForm((v) => !v)}
                    className="px-6 py-2.5 bg-neutral-700 text-white text-xs font-bold uppercase tracking-wider hover:bg-neutral-950 transition-colors"
                  >
                    + Add a New Card
                  </button>
                </div>

                {showCardForm && (
                  <form onSubmit={handleAddCard} className="mt-4 p-4 border border-neutral-200 bg-neutral-50 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                    <input
                      required
                      maxLength={4}
                      placeholder="Last 4 digits"
                      value={cardInput.last4}
                      onChange={(e) => setCardInput({ ...cardInput, last4: e.target.value.replace(/\D/g, '') })}
                      className="h-9 px-3 border border-neutral-300 bg-white font-mono"
                    />
                    <input
                      required
                      placeholder="Cardholder Name"
                      value={cardInput.holderName}
                      onChange={(e) => setCardInput({ ...cardInput, holderName: e.target.value })}
                      className="h-9 px-3 border border-neutral-300 bg-white"
                    />
                    <input
                      required
                      placeholder="MM/YY"
                      value={cardInput.expiry}
                      onChange={(e) => setCardInput({ ...cardInput, expiry: e.target.value })}
                      className="h-9 px-3 border border-neutral-300 bg-white font-mono"
                    />
                    <button type="submit" className="h-9 bg-neutral-950 text-white font-semibold">Save</button>
                  </form>
                )}

                {savedCards.length === 0 ? (
                  <div className="py-16 text-center text-xs text-neutral-500">
                    <CreditCard className="w-8 h-8 mx-auto text-neutral-300 mb-2" />
                    There are no saved cards
                  </div>
                ) : (
                  <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {savedCards.map((c) => (
                      <div key={c.id} className="border border-neutral-200 p-4 flex items-center justify-between">
                        <div>
                          <p className="font-bold text-neutral-950">{c.brand} •••• {c.last4}</p>
                          <p className="text-[11px] text-neutral-500">{c.holderName} · Exp {c.expiry}</p>
                        </div>
                        <span className="text-[10px] text-neutral-400 uppercase">Test</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* COUPONS */}
            {accountTab === 'coupons' && (
              <div className="bg-white border border-neutral-200/80 p-6 sm:p-7">
                <h1 className="font-display text-lg font-bold text-neutral-950 mb-5">My Coupons</h1>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {coupons.map((c) => (
                    <div key={c.code} className="border border-neutral-200 p-4 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-mono text-sm font-bold text-neutral-950">{c.code}</p>
                        <p className="text-xs text-neutral-600 mt-0.5">{c.label}</p>
                        <p className="text-[11px] text-neutral-400 mt-1 tabular-nums">
                          Min order ₹{c.minCartValue} · Max off ₹{c.maxDiscount}
                        </p>
                      </div>
                      <button
                        onClick={() => {
                          if (navigator.clipboard) navigator.clipboard.writeText(c.code).catch(() => {});
                          notify(`Copied ${c.code}`, 'success');
                        }}
                        className="px-3 py-1.5 border border-neutral-950 text-[11px] font-semibold hover:bg-neutral-950 hover:text-white transition-colors"
                      >
                        Copy
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* WALLET */}
            {accountTab === 'wallet' && (
              <div className="bg-white border border-neutral-200/80 p-6 sm:p-7">
                <h1 className="font-display text-lg font-bold text-neutral-950 mb-4">My Wallet</h1>
                <div className="bg-neutral-950 text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-neutral-400 uppercase tracking-wider">Available SHINE Balance</p>
                    <p className="font-display text-3xl font-bold mt-1 tabular-nums">
                      ₹{Number(customer.walletBalance || 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <p className="text-xs text-neutral-300 max-w-xs leading-relaxed">
                    Refunds from cancelled online orders are automatically credited here alongside refund reference IDs.
                  </p>
                </div>
              </div>
            )}

            {/* ALL ORDERS + AUTO REFUND & RESTOCK */}
            {accountTab === 'orders' && (
              <div className="bg-white border border-neutral-200/80 p-6 sm:p-7">
                <h1 className="font-display text-lg font-bold text-neutral-950 mb-5">All Orders</h1>
                {orders.length === 0 ? (
                  <div className="py-12 text-center text-xs text-neutral-500">
                    You have not placed any orders yet.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {orders.map((order) => (
                      <div key={order.id} className="border border-neutral-200 p-4 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-neutral-100">
                          <div>
                            <span className="font-mono font-bold text-neutral-950">{order.id}</span>
                            <span className="mx-2 text-neutral-300">·</span>
                            <span className="text-neutral-500">
                              {new Date(order.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-[11px] font-semibold">
                            <span
                              className={
                                order.orderStatus === 'CANCELLED'
                                  ? 'text-red-700'
                                  : order.orderStatus === 'DELIVERED'
                                  ? 'text-emerald-700'
                                  : 'text-neutral-900'
                              }
                            >
                              {order.orderStatus}
                            </span>
                            <span className="text-neutral-300">·</span>
                            <span
                              className={
                                order.paymentStatus === 'REFUNDED'
                                  ? 'text-blue-700'
                                  : order.paymentStatus === 'PAID'
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                              }
                            >
                              Payment: {order.paymentStatus}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-2">
                          {order.items.map((it, idx) => (
                            <div key={idx} className="flex items-center gap-3">
                              <div className="w-12 h-14 bg-neutral-100 overflow-hidden shrink-0">
                                <SafeImage src={it.image} alt={it.name} className="w-full h-full object-cover" style={it.imageStyle} />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="font-medium text-neutral-900 truncate">{it.name}</p>
                                <p className="text-[11px] text-neutral-500">
                                  {it.color} · {it.size} · Qty {it.qty}
                                </p>
                              </div>
                              <span className="font-bold text-neutral-900 tabular-nums">
                                ₹{(it.unitPrice * it.qty).toLocaleString('en-IN')}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="pt-2.5 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-3">
                          <div className="text-neutral-600">
                            Total: <strong className="text-neutral-950 tabular-nums">₹{order.total.toLocaleString('en-IN')}</strong>
                            {order.refundId && (
                              <span className="ml-3 text-[11px] text-blue-700 font-mono">
                                Refund Ref: {order.refundId} · Stock Restocked
                              </span>
                            )}
                          </div>

                          {!['CANCELLED', 'DELIVERED'].includes(order.orderStatus) && (
                            <button
                              disabled={cancellingId === order.id}
                              onClick={() => handleCancelRefund(order.id)}
                              className="px-4 py-1.5 border border-red-300 text-red-700 font-semibold hover:bg-red-50 disabled:opacity-50 transition-colors"
                            >
                              {cancellingId === order.id ? 'Processing Refund...' : 'Cancel Order & Refund'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* WISHLIST */}
            {accountTab === 'wishlist' && (
              <div className="space-y-8">
                <div className="bg-white border border-neutral-200/80 p-6 sm:p-7">
                  <h1 className="font-display text-lg font-bold text-neutral-950 text-center mb-6">
                    My Wishlist ({wishlistProducts.length})
                  </h1>
                  {wishlistProducts.length === 0 ? (
                    <p className="text-xs text-center text-neutral-500 py-8">Your wishlist is empty.</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                      {wishlistProducts.map((p) => (
                        <div key={p.id} className="group">
                          <div className="relative aspect-[3/4] bg-neutral-100 overflow-hidden">
                            <SafeImage src={p.images?.[0]?.url} alt={p.name} className="w-full h-full object-cover" style={p.images?.[0]?.style} />
                            <button
                              onClick={() => toggleWishlist(p.id)}
                              aria-label="Remove from wishlist"
                              className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-white shadow flex items-center justify-center text-neutral-600 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <p className="mt-2 text-xs font-medium truncate">{p.name}</p>
                          <div className="mt-1 flex items-center justify-between">
                            <span className="text-xs font-bold text-orange-600 tabular-nums">₹{p.price}</span>
                            <button
                              onClick={() => addToCart(p, { qty: 1 })}
                              className="h-7 px-2.5 rounded-full border border-neutral-300 hover:bg-neutral-950 hover:text-white transition-colors"
                            >
                              <ShoppingCart className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h2 className="font-display text-lg font-bold text-neutral-950 text-center mb-5">You may also like</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {suggestedProducts.map((p) => (
                      <ProductCard key={p.id} product={p} />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* RECENTLY VIEWED */}
            {accountTab === 'recent' && (
              <div className="bg-white border border-neutral-200/80 p-6 sm:p-7">
                <h1 className="font-display text-lg font-bold text-neutral-950 mb-5">Recently Viewed</h1>
                {recentProducts.length === 0 ? (
                  <p className="text-xs text-neutral-500">No recently viewed items yet.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                    {recentProducts.map((p) => (
                      <ProductCard key={p.id} product={p} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* CARE & POLICY */}
            {(accountTab === 'care' || accountTab === 'policy') && (
              <div className="bg-white border border-neutral-200/80 p-6 sm:p-7 text-xs text-neutral-600 space-y-4 leading-relaxed">
                <h1 className="font-display text-lg font-bold text-neutral-950">
                  {accountTab === 'care' ? 'Customer Care' : 'Terms & Return / Refund Policy'}
                </h1>
                <p>
                  Orders confirmed through Razorpay Test Mode or Cash on Delivery can be cancelled prior to delivery from
                  <strong> All Orders</strong>. On cancellation, online payments automatically transition to{' '}
                  <strong>Refunded</strong> with a generated refund reference ID, the amount credits to your SHINE Wallet,
                  and every item&apos;s stock count is immediately restored in inventory.
                </p>
                <p>Need help choosing a size or tracking an order?</p>
                <button
                  onClick={() => setChatOpen(true)}
                  className="px-5 py-2.5 bg-neutral-950 text-white font-semibold hover:bg-neutral-800"
                >
                  Open Style Assistant Chat
                </button>
              </div>
            )}
          </section>
        </div>
      </div>

      <AddressModal
        open={addrModalOpen}
        initial={editingAddr}
        onClose={() => {
          setAddrModalOpen(false);
          setEditingAddr(null);
        }}
        onSave={handleSaveAddress}
      />
    </div>
  );
}
