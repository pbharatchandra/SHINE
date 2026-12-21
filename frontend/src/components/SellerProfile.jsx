import React, { useEffect, useMemo, useState } from 'react';
import { Store, ShieldCheck, Check, LogOut, ArrowLeft, RotateCcw } from 'lucide-react';
import { api } from '../utils/api.js';

function buildForm(seller) {
  return {
    storeName: seller?.storeName || '',
    screenName: seller?.screenName || '',
    firstName: seller?.firstName || '',
    lastName: seller?.lastName || '',
    email: seller?.email || '',
    phone: seller?.phone || '',
    gender: seller?.gender || 'Female',
    dob: seller?.dob || '',
  };
}

export default function SellerProfile({
  seller,
  summary,
  onUpdated,
  notify,
  onViewStorefront,
  onSignOut,
  signingOut = false,
}) {
  const [form, setForm] = useState(() => buildForm(seller));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setForm(buildForm(seller));
    setError('');
  }, [
    seller?.id,
    seller?.storeName,
    seller?.screenName,
    seller?.firstName,
    seller?.lastName,
    seller?.email,
    seller?.phone,
    seller?.gender,
    seller?.dob,
  ]);

  const isDirty = useMemo(() => {
    const base = buildForm(seller);
    return Object.keys(base).some((k) => String(form[k] || '') !== String(base[k] || ''));
  }, [form, seller]);

  const initials = useMemo(() => {
    const source = (seller?.storeName || seller?.screenName || seller?.firstName || seller?.email || 'S').trim();
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return source.slice(0, 2).toUpperCase();
  }, [seller?.storeName, seller?.screenName, seller?.firstName, seller?.email]);

  const joinedLabel = useMemo(() => {
    if (!seller?.createdAt) return 'Active Seller';
    const d = new Date(seller.createdAt);
    if (Number.isNaN(d.getTime())) return 'Active Seller';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }, [seller?.createdAt]);

  const handleChange = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
    if (error) setError('');
  };

  const handleReset = () => {
    setForm(buildForm(seller));
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const storeName = form.storeName.trim();
    const email = form.email.trim().toLowerCase();
    const phone = form.phone.trim();

    if (storeName.length < 2) {
      setError('Please enter a store name (at least 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (phone && phone.replace(/\D/g, '').length < 10) {
      setError('Please enter a valid 10-digit mobile number or leave it blank.');
      return;
    }

    setSaving(true);
    try {
      const res = await api.updateProfile(
        seller.id,
        {
          storeName,
          screenName: form.screenName.trim(),
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          email,
          phone,
          gender: form.gender,
          dob: form.dob || '',
        },
        'seller'
      );
      if (res?.user) {
        onUpdated(res.user);
      }
      notify('Seller profile updated successfully.', 'success');
    } catch (err) {
      const msg = err.message || 'Could not update seller profile.';
      setError(msg);
      notify(msg, 'error', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white border border-neutral-200 p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-14 h-14 bg-neutral-950 text-white font-display text-lg font-bold flex items-center justify-center shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-bold text-neutral-950 truncate">
                {seller?.storeName || 'SHINE Storefront'}
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-neutral-950 text-white text-[10px] font-bold uppercase tracking-wider">
                <Store className="w-3 h-3" />
                Seller
              </span>
            </div>
            <p className="text-xs text-neutral-500 mt-0.5 truncate">{seller?.email}</p>
            <p className="text-[11px] text-neutral-400 mt-1">
              Member since {joinedLabel} · Account {seller?.isActive === false ? 'Inactive' : 'Active'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onViewStorefront}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 border border-neutral-300 text-xs font-medium text-neutral-800 hover:border-neutral-950"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Storefront
          </button>
          <button
            type="button"
            disabled={signingOut}
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800 disabled:opacity-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            {signingOut ? 'Signing Out...' : 'Sign Out'}
          </button>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_290px] gap-5 items-start">
        <form onSubmit={handleSubmit} className="bg-white border border-neutral-200 p-6 space-y-5">
          <div>
            <h3 className="font-display text-sm font-bold text-neutral-950">Store &amp; Account Details</h3>
            <p className="text-[11px] text-neutral-500 mt-0.5">
              Changes save directly to your seller account in the database.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="seller-store-name" className="block text-[11px] font-semibold text-neutral-600 mb-1.5">
                Store Name
              </label>
              <input
                id="seller-store-name"
                type="text"
                value={form.storeName}
                onChange={handleChange('storeName')}
                placeholder="e.g. SHINE Atelier Storefront"
                className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
              />
            </div>

            <div>
              <label htmlFor="seller-first-name" className="block text-[11px] font-semibold text-neutral-600 mb-1.5">
                First Name
              </label>
              <input
                id="seller-first-name"
                type="text"
                value={form.firstName}
                onChange={handleChange('firstName')}
                placeholder="First name"
                className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
              />
            </div>

            <div>
              <label htmlFor="seller-last-name" className="block text-[11px] font-semibold text-neutral-600 mb-1.5">
                Last Name
              </label>
              <input
                id="seller-last-name"
                type="text"
                value={form.lastName}
                onChange={handleChange('lastName')}
                placeholder="Last name"
                className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
              />
            </div>

            <div>
              <label htmlFor="seller-screen-name" className="block text-[11px] font-semibold text-neutral-600 mb-1.5">
                Display Name
              </label>
              <input
                id="seller-screen-name"
                type="text"
                value={form.screenName}
                onChange={handleChange('screenName')}
                placeholder="Display name"
                className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
              />
            </div>

            <div>
              <label htmlFor="seller-phone" className="block text-[11px] font-semibold text-neutral-600 mb-1.5">
                Mobile Number
              </label>
              <input
                id="seller-phone"
                type="tel"
                value={form.phone}
                onChange={handleChange('phone')}
                placeholder="10-digit mobile number"
                className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="seller-email" className="block text-[11px] font-semibold text-neutral-600 mb-1.5">
                Seller Email Address
              </label>
              <input
                id="seller-email"
                type="email"
                value={form.email}
                onChange={handleChange('email')}
                placeholder="seller@yourstore.com"
                className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
              />
            </div>

            <div>
              <label htmlFor="seller-gender" className="block text-[11px] font-semibold text-neutral-600 mb-1.5">
                Gender
              </label>
              <select
                id="seller-gender"
                value={form.gender}
                onChange={handleChange('gender')}
                className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
              >
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label htmlFor="seller-dob" className="block text-[11px] font-semibold text-neutral-600 mb-1.5">
                Date of Birth
              </label>
              <input
                id="seller-dob"
                type="date"
                value={form.dob}
                onChange={handleChange('dob')}
                className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
              />
            </div>
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-neutral-100">
            <button
              type="submit"
              disabled={saving || !isDirty}
              className="inline-flex items-center gap-1.5 h-10 px-5 bg-neutral-950 text-white text-xs font-bold hover:bg-neutral-800 disabled:opacity-45 transition-colors"
            >
              <Check className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              disabled={saving || !isDirty}
              className="inline-flex items-center gap-1.5 h-10 px-4 border border-neutral-300 text-xs font-medium text-neutral-700 hover:border-neutral-950 disabled:opacity-45 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </form>

        {/* Side Info Card */}
        <div className="space-y-4">
          <div className="bg-white border border-neutral-200 p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-neutral-950">Store Snapshot</h3>
            <div className="divide-y divide-neutral-100 text-xs">
              <div className="flex items-center justify-between py-2">
                <span className="text-neutral-500">Published Products</span>
                <span className="font-bold text-neutral-950 tabular-nums">{Number(summary?.totalProducts || 0)}</span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-neutral-500">Total Orders</span>
                <span className="font-bold text-neutral-950 tabular-nums">{Number(summary?.totalOrders || 0)}</span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-neutral-500">Net Revenue</span>
                <span className="font-bold text-orange-600 tabular-nums">
                  ₹{Number(summary?.revenue || 0).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-neutral-500">Seller ID</span>
                <span className="font-mono text-[11px] text-neutral-600 truncate max-w-[140px]">{seller?.id}</span>
              </div>
            </div>
          </div>

          <div className="bg-neutral-50 border border-neutral-200 p-5 space-y-2">
            <div className="flex items-center gap-2 text-neutral-950">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              <h4 className="text-xs font-bold">Session &amp; Security</h4>
            </div>
            <p className="text-[11px] text-neutral-600 leading-relaxed">
              Your seller session uses short-lived access tokens and rotating refresh cookies. Signing out immediately blacklists your tokens so they cannot be reused.
            </p>
            <p className="text-[11px] text-neutral-500 leading-relaxed">
              Password resets and role changes are managed securely by your store administrator in Django Admin.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
