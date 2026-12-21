import React, { useState, useEffect, useMemo } from 'react';
import { CheckCircle2, MapPin, Plus, ShieldCheck, Banknote, CreditCard, Tag, Pencil, X } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api } from '../utils/api.js';
import AddressModal from './AddressModal.jsx';
import RazorpayModal from './RazorpayModal.jsx';
import SafeImage from './SafeImage.jsx';

export default function CheckoutView() {
  const {
    customer,
    cart,
    cartSubtotal,
    cartDiscount,
    cartShipping,
    cartTotal,
    coupons,
    appliedCoupon,
    setAppliedCoupon,
    clearCart,
    validateCartStock,
    cartReady,
    sessionReady,
    setCartOpen,
    cartStockIssues,
    refreshProducts,
    refreshCoupons,
    navigateTo,
    notify,
    meta,
    lastConfirmedOrder,
    setLastConfirmedOrder,
  } = useStore();

  const MAX_INLINE_ADDRESSES = 2;
  const [addresses, setAddresses] = useState([]);
  const [selectedAddrId, setSelectedAddrId] = useState(null);
  const [addrModalOpen, setAddrModalOpen] = useState(false);
  const [editingAddr, setEditingAddr] = useState(null);
  const [addrPickerOpen, setAddrPickerOpen] = useState(false);
  const [draftAddrId, setDraftAddrId] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('RAZORPAY');
  const [submitting, setSubmitting] = useState(false);
  const [rzpOrderData, setRzpOrderData] = useState(null);
  const [rzpModalOpen, setRzpModalOpen] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [couponError, setCouponError] = useState('');

  useEffect(() => {
    if (!sessionReady) return;
    setLastConfirmedOrder(null);
    if (!customer) {
      navigateTo('customer-login', { replace: true });
      return;
    }
    refreshCoupons(customer.id);
    if (cartReady && cart.length > 0) {
      validateCartStock(cart, { silent: true });
    }
    api.getAddresses(customer.id)
      .then((res) => {
        const list = res.addresses || [];
        setAddresses(list);
        const def = list.find((a) => a.isDefault) || list[0];
        if (def) setSelectedAddrId(def.id);
      })
      .catch(() => {});
  }, [sessionReady, customer?.id, cartReady, refreshCoupons]);

  const applyCouponCode = async (rawCode) => {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return;
    setCouponError('');
    setValidatingCoupon(true);
    try {
      const res = await api.validateCoupon(code, cartSubtotal, customer?.id);
      setAppliedCoupon(res.coupon);
      setCouponInput('');
      notify(`Applied ${res.coupon.code} — saved ₹${res.discount}!`, 'success', 'cart');
    } catch (err) {
      const msg = err.message || 'Could not apply coupon.';
      setCouponError(msg);
      if (err.status === 409) {
        await refreshCoupons(customer?.id);
      }
      notify(msg, 'error', 'error');
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleApplyCouponSubmit = async (e) => {
    e.preventDefault();
    await applyCouponCode(couponInput);
  };

  const openNewAddress = () => {
    setEditingAddr(null);
    setAddrModalOpen(true);
  };

  const openEditAddress = (addr, e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setEditingAddr(addr);
    setAddrModalOpen(true);
  };

  const handleSaveAddress = async (form) => {
    try {
      if (editingAddr) {
        const res = await api.updateAddress(editingAddr.id, form);
        const updated = res.address;
        setAddresses((prev) =>
          prev.map((a) => {
            if (a.id === updated.id) return updated;
            return updated.isDefault ? { ...a, isDefault: false } : a;
          })
        );
        setSelectedAddrId(updated.id);
        setDraftAddrId(updated.id);
        setEditingAddr(null);
        notify('Delivery address updated', 'success');
      } else {
        const res = await api.createAddress({ ...form, userId: customer.id });
        const created = res.address;
        setAddresses((prev) => [
          created,
          ...prev.map((a) => (created.isDefault ? { ...a, isDefault: false } : a)),
        ]);
        setSelectedAddrId(created.id);
        setDraftAddrId(created.id);
        notify('Delivery address saved', 'success');
      }
    } catch (err) {
      notify(err.message, 'error', 'error');
    }
  };

  const selectedAddress = addresses.find((a) => a.id === selectedAddrId) || addresses[0];

  const visibleAddresses = useMemo(() => {
    if (addresses.length <= MAX_INLINE_ADDRESSES) return addresses;
    const first = addresses.slice(0, MAX_INLINE_ADDRESSES);
    if (!selectedAddress || first.some((a) => a.id === selectedAddress.id)) {
      return first;
    }
    return [selectedAddress, ...addresses.filter((a) => a.id !== selectedAddress.id).slice(0, MAX_INLINE_ADDRESSES - 1)];
  }, [addresses, selectedAddress]);

  const hiddenAddressCount = Math.max(0, addresses.length - visibleAddresses.length);

  const loadRazorpaySdk = () =>
    new Promise((resolve) => {
      if (window.Razorpay) return resolve(true);
      const s = document.createElement('script');
      s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.body.appendChild(s);
    });

  const handlePlaceOrder = async () => {
    if (!selectedAddress) {
      notify('Please add or select a delivery address first.', 'error', 'error');
      openNewAddress();
      return;
    }
    setSubmitting(true);
    const stockCheck = await validateCartStock(cart);
    if (!stockCheck.valid) {
      setSubmitting(false);
      const firstIssue = stockCheck.issues?.[0]?.message || 'Some items in your bag are out of stock. Please review your bag.';
      notify(firstIssue, 'error', 'error');
      return;
    }
    const itemsPayload = cart.map((it) => ({
      productId: it.productId,
      size: it.size,
      color: it.color,
      qty: it.qty,
    }));

    try {
      if (paymentMethod === 'COD') {
        const res = await api.placeCodOrder({
          userId: customer.id,
          items: itemsPayload,
          couponCode: appliedCoupon?.code || '',
          address: selectedAddress,
        });
        setLastConfirmedOrder(res.order);
        clearCart();
        await Promise.all([refreshProducts(), refreshCoupons(customer.id)]);
        notify(`Order ${res.order.id} confirmed!`, 'success', 'success');
        return;
      }

      // Razorpay Order Creation
      const rzpOrder = await api.createRazorpayOrder({
        userId: customer.id,
        items: itemsPayload,
        couponCode: appliedCoupon?.code || '',
        address: selectedAddress,
      });

      if (rzpOrder.mode === 'live_test_sdk' && meta.razorpayKeyId) {
        const ok = await loadRazorpaySdk();
        if (ok && window.Razorpay) {
          const rzp = new window.Razorpay({
            key: rzpOrder.keyId,
            amount: rzpOrder.amount,
            currency: rzpOrder.currency,
            name: 'SHINE',
            description: 'Fashion Order Payment',
            order_id: rzpOrder.razorpayOrderId,
            prefill: { name: selectedAddress.name, contact: selectedAddress.phone, email: customer.email || '' },
            theme: { color: '#0a0a0a' },
            handler: async (response) => {
              await finalizeRazorpayVerification({
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
                paymentModeDetail: 'Razorpay Verified Test SDK',
                simulated: false,
              });
            },
          });
          rzp.open();
          setSubmitting(false);
          return;
        }
      }

      // Interactive Razorpay-style Test Checkout Modal
      setRzpOrderData(rzpOrder);
      setRzpModalOpen(true);
    } catch (err) {
      const msg = String(err.message || '');
      if (msg.toLowerCase().includes('coupon')) {
        setAppliedCoupon(null);
        setCouponError(msg);
        refreshCoupons(customer?.id);
      } else if (msg.toLowerCase().includes('stock')) {
        await validateCartStock(cart, { silent: true });
      }
      notify(msg, 'error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const finalizeRazorpayVerification = async (paymentResult) => {
    setRzpModalOpen(false);
    setSubmitting(true);
    try {
      const res = await api.verifyRazorpayPayment({
        userId: customer.id,
        items: cart.map((it) => ({
          productId: it.productId,
          size: it.size,
          color: it.color,
          qty: it.qty,
        })),
        couponCode: appliedCoupon?.code || '',
        address: selectedAddress,
        ...paymentResult,
      });
      setLastConfirmedOrder(res.order);
      clearCart();
      await Promise.all([refreshProducts(), refreshCoupons(customer.id)]);
      notify(`Payment verified · Order ${res.order.id} confirmed!`, 'success', 'success');
    } catch (err) {
      if (String(err.message || '').toLowerCase().includes('coupon')) {
        setAppliedCoupon(null);
        setCouponError(err.message);
        refreshCoupons(customer?.id);
      }
      notify(err.message, 'error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (lastConfirmedOrder) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center animate-shine-fade">
        <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto mb-4" />
        <h1 className="font-display text-2xl font-bold text-neutral-950">Order Confirmed</h1>
        <p className="text-xs text-neutral-500 mt-1.5">
          Order <strong className="font-mono text-neutral-950">{lastConfirmedOrder.id}</strong> ·{' '}
          Payment {lastConfirmedOrder.paymentStatus} ({lastConfirmedOrder.paymentModeDetail})
        </p>

        <div className="mt-8 border border-neutral-200 bg-neutral-50/60 p-5 text-left text-xs space-y-3">
          <div className="flex justify-between font-bold text-neutral-950 pb-2 border-b border-neutral-200">
            <span>Receipt Summary</span>
            <span className="tabular-nums">₹{lastConfirmedOrder.total.toLocaleString('en-IN')}</span>
          </div>
          {lastConfirmedOrder.items.map((it, idx) => (
            <div key={idx} className="flex justify-between text-neutral-700">
              <span>{it.qty} × {it.name} ({it.size})</span>
              <span className="tabular-nums">₹{(it.unitPrice * it.qty).toLocaleString('en-IN')}</span>
            </div>
          ))}
          {lastConfirmedOrder.discount > 0 && lastConfirmedOrder.couponCode && (
            <div className="flex justify-between text-emerald-700 pt-2 border-t border-neutral-200">
              <span>Coupon Discount ({lastConfirmedOrder.couponCode})</span>
              <span className="tabular-nums">−₹{lastConfirmedOrder.discount.toLocaleString('en-IN')}</span>
            </div>
          )}
          {lastConfirmedOrder.razorpayPaymentId && (
            <p className="text-[11px] text-neutral-500 pt-2 border-t border-neutral-200 font-mono">
              Payment ID: {lastConfirmedOrder.razorpayPaymentId}
            </p>
          )}
        </div>

        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <button
            onClick={() => navigateTo('account', { accountTab: 'orders' })}
            className="px-6 py-2.5 bg-neutral-950 text-white text-xs font-bold hover:bg-neutral-800"
          >
            View My Orders
          </button>
          <button
            onClick={() => navigateTo('home')}
            className="px-6 py-2.5 border border-neutral-300 text-xs font-semibold hover:border-neutral-950"
          >
            Continue Shopping
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6 pb-4 border-b border-neutral-200 flex items-center justify-between">
        <h1 className="font-display text-xl font-bold text-neutral-950">Secure Checkout</h1>
        <span className="flex items-center gap-1.5 text-xs text-neutral-500">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          Protected Payment Flow
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_0.9fr] gap-8 items-start">
        {/* Left: Delivery Address & Payment Method */}
        <div className="space-y-8">
          {/* Delivery Address */}
          <section>
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="font-display text-sm font-bold text-neutral-950 flex items-center gap-2">
                <MapPin className="w-4 h-4" />
                1. Delivery Address
              </h2>
              <button
                type="button"
                onClick={openNewAddress}
                className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-950 border border-neutral-300 px-3 py-1.5 hover:border-neutral-950"
              >
                <Plus className="w-3.5 h-3.5" />
                Add New Address
              </button>
            </div>

            {addresses.length === 0 ? (
              <div className="border border-dashed border-neutral-300 p-6 text-center text-xs text-neutral-500">
                No saved addresses yet. Add a delivery address to place your order.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {visibleAddresses.map((addr) => {
                    const isSelected = selectedAddress?.id === addr.id;
                    return (
                      <div
                        key={addr.id}
                        role="radio"
                        tabIndex={0}
                        aria-checked={isSelected}
                        onClick={() => setSelectedAddrId(addr.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedAddrId(addr.id);
                          }
                        }}
                        className={`p-4 border cursor-pointer transition-colors text-xs flex flex-col justify-between ${
                          isSelected
                            ? 'border-neutral-950 bg-neutral-50'
                            : 'border-neutral-200 hover:border-neutral-400'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="radio"
                                name="deliveryAddr"
                                checked={isSelected}
                                onChange={() => setSelectedAddrId(addr.id)}
                                className="accent-neutral-950 shrink-0"
                              />
                              <span className="font-bold text-neutral-950 truncate">{addr.name}</span>
                              {addr.type && (
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 shrink-0">
                                  {addr.type}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => openEditAddress(addr, e)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-700 hover:text-neutral-950 underline underline-offset-2 shrink-0"
                              aria-label={`Edit address for ${addr.name}`}
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                          </div>
                          <p className="text-neutral-600 leading-relaxed pl-5">
                            {addr.building}, {addr.locality}
                            {addr.landmark ? `, Near ${addr.landmark}` : ''}, {addr.city}, {addr.state} — {addr.pincode}
                          </p>
                        </div>
                        <div className="flex items-center justify-between pl-5 mt-2 pt-1.5 border-t border-neutral-100">
                          <p className="text-neutral-700 font-medium tabular-nums">Phone: {addr.phone}</p>
                          {addr.isDefault && (
                            <span className="text-[10px] font-bold text-emerald-700 uppercase">Default</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {hiddenAddressCount > 0 && (
                  <div className="flex items-center justify-between pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDraftAddrId(selectedAddress?.id || null);
                        setAddrPickerOpen(true);
                      }}
                      className="text-xs font-semibold text-neutral-950 border border-neutral-300 px-3.5 py-2 hover:border-neutral-950 transition-colors"
                    >
                      View More Addresses ({hiddenAddressCount} more · {addresses.length} total)
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Payment Method */}
          <section>
            <h2 className="font-display text-sm font-bold text-neutral-950 mb-3.5">
              2. Payment Method
            </h2>
            <div className="space-y-2.5 text-xs">
              <label
                className={`flex items-start gap-3 p-4 border cursor-pointer ${
                  paymentMethod === 'RAZORPAY' ? 'border-neutral-950 bg-neutral-50' : 'border-neutral-200'
                }`}
              >
                <input
                  type="radio"
                  name="payMethod"
                  checked={paymentMethod === 'RAZORPAY'}
                  onChange={() => setPaymentMethod('RAZORPAY')}
                  className="accent-neutral-950 mt-0.5"
                />
                <CreditCard className="w-4 h-4 mt-0.5 text-neutral-800 shrink-0" />
                <div>
                  <p className="font-bold text-neutral-950">Razorpay Test Checkout (UPI / Cards / Netbanking / Wallet)</p>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    Orders confirm immediately after verified payment. Instant refund status on cancellation.
                  </p>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 p-4 border cursor-pointer ${
                  paymentMethod === 'COD' ? 'border-neutral-950 bg-neutral-50' : 'border-neutral-200'
                }`}
              >
                <input
                  type="radio"
                  name="payMethod"
                  checked={paymentMethod === 'COD'}
                  onChange={() => setPaymentMethod('COD')}
                  className="accent-neutral-950 mt-0.5"
                />
                <Banknote className="w-4 h-4 mt-0.5 text-neutral-800 shrink-0" />
                <div>
                  <p className="font-bold text-neutral-950">Cash on Delivery</p>
                  <p className="text-[11px] text-neutral-500 mt-0.5">Pay upon delivery in cash or UPI.</p>
                </div>
              </label>
            </div>
          </section>
        </div>

        {/* Right: Order Summary */}
        <aside className="border border-neutral-200 p-5 bg-neutral-50/40 space-y-4">
          <h3 className="font-display text-sm font-bold text-neutral-950 pb-3 border-b border-neutral-200">
            Order Summary ({cart.reduce((a, b) => a + b.qty, 0)} items)
          </h3>

          <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
            {cart.map((it) => (
              <div key={`${it.productId}-${it.size}-${it.color}`} className="flex items-center gap-3">
                <div className="w-12 h-14 bg-neutral-100 overflow-hidden shrink-0">
                  <SafeImage src={it.image} alt={it.name} width={200} className="w-full h-full object-cover" style={it.imageStyle} />
                </div>
                <div className="flex-1 min-w-0 text-xs">
                  <p className="font-medium text-neutral-900 truncate">{it.name}</p>
                  <p className="text-[11px] text-neutral-500">
                    {it.color} · {it.size} · Qty {it.qty}
                  </p>
                </div>
                <span className="text-xs font-bold text-neutral-950 tabular-nums">
                  ₹{(it.price * it.qty).toLocaleString('en-IN')}
                </span>
              </div>
            ))}
          </div>

          {/* Apply Coupon Section */}
          <div className="pt-3 border-t border-neutral-200 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-neutral-950 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" />
                Apply Coupon
              </span>
              <span className="text-[10px] text-neutral-500">1 use per account</span>
            </div>

            {appliedCoupon ? (
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200">
                <div className="min-w-0">
                  <p className="text-emerald-900 font-medium">
                    <span className="font-mono font-bold">{appliedCoupon.code}</span> applied · saved ₹{cartDiscount.toLocaleString('en-IN')}
                  </p>
                  <p className="text-[10px] text-emerald-700">Valid once per user account</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon(null);
                    setCouponError('');
                  }}
                  className="text-[11px] font-semibold underline text-emerald-900 shrink-0"
                >
                  Remove
                </button>
              </div>
            ) : (
              <form onSubmit={handleApplyCouponSubmit} className="flex gap-2">
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => {
                    setCouponInput(e.target.value.toUpperCase());
                    if (couponError) setCouponError('');
                  }}
                  placeholder="Enter promo code"
                  className="flex-1 h-9 px-3 bg-white border border-neutral-300 text-xs font-mono focus:outline-none focus:border-neutral-950"
                />
                <button
                  type="submit"
                  disabled={validatingCoupon || !couponInput.trim()}
                  className="px-4 h-9 border border-neutral-950 bg-white text-neutral-950 text-xs font-semibold hover:bg-neutral-950 hover:text-white disabled:opacity-50 transition-colors"
                >
                  {validatingCoupon ? '...' : 'Apply'}
                </button>
              </form>
            )}

            {couponError && (
              <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 px-2.5 py-1.5">
                {couponError}
              </p>
            )}

            {coupons.length > 0 && !appliedCoupon && (
              <div className="space-y-1.5 pt-0.5">
                {coupons.map((c) => {
                  const used = Boolean(c.usedByUser);
                  const eligible = !used && cartSubtotal >= Number(c.minCartValue || 0);
                  return (
                    <div
                      key={c.code}
                      className={`flex items-center justify-between gap-2 px-2.5 py-2 border text-[11px] ${
                        used
                          ? 'bg-neutral-100/80 border-neutral-200 text-neutral-400'
                          : 'bg-white border-neutral-200 text-neutral-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-bold truncate">
                          {c.code}
                          <span className="font-sans font-normal text-[10px] ml-1.5">
                            {c.discountPercent}% off (max ₹{c.maxDiscount})
                          </span>
                        </p>
                        <p className="text-[10px] text-neutral-500">
                          {used
                            ? 'Already used on your account'
                            : `Min order ₹${c.minCartValue}`}
                        </p>
                      </div>
                      {used ? (
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400 shrink-0">
                          Used
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!eligible || validatingCoupon}
                          onClick={() => applyCouponCode(c.code)}
                          className="text-[11px] font-semibold text-neutral-950 underline underline-offset-2 hover:text-orange-600 disabled:text-neutral-400 disabled:no-underline shrink-0"
                        >
                          {eligible ? 'Apply' : `Add ₹${Math.max(0, Number(c.minCartValue || 0) - cartSubtotal)}`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-neutral-200 space-y-1.5 text-xs">
            <div className="flex justify-between text-neutral-600">
              <span>Bag Subtotal</span>
              <span className="tabular-nums">₹{cartSubtotal.toLocaleString('en-IN')}</span>
            </div>
            {cartDiscount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount ({appliedCoupon?.code})</span>
                <span className="tabular-nums">−₹{cartDiscount.toLocaleString('en-IN')}</span>
              </div>
            )}
            <div className="flex justify-between text-neutral-600">
              <span>Shipping</span>
              <span className="tabular-nums">{cartShipping === 0 ? 'Free' : `₹${cartShipping}`}</span>
            </div>
            <div className="flex justify-between text-sm font-bold text-neutral-950 pt-2 border-t border-neutral-200">
              <span>Amount Payable</span>
              <span className="tabular-nums text-orange-600">₹{cartTotal.toLocaleString('en-IN')}</span>
            </div>
          </div>

          {cartStockIssues.length > 0 && (
            <div className="p-3 border border-red-200 bg-red-50 text-[11px] space-y-1.5" style={{ color: '#FB2C36' }}>
              <p className="font-semibold">Some items in your bag need attention:</p>
              <ul className="list-disc pl-4 space-y-0.5">
                {cartStockIssues.map((issue, idx) => (
                  <li key={idx}>{issue.message}</li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="font-semibold underline text-red-700 hover:text-red-900 pt-0.5"
              >
                Review Bag
              </button>
            </div>
          )}

          <button
            disabled={submitting || !cart.length || cartStockIssues.length > 0}
            onClick={handlePlaceOrder}
            className="w-full h-11 bg-neutral-950 text-white text-xs font-bold uppercase tracking-wider hover:bg-neutral-800 disabled:opacity-50 transition-colors"
          >
            {submitting
              ? 'Processing...'
              : cartStockIssues.length > 0
                ? 'Resolve Out-of-Stock Items'
                : paymentMethod === 'RAZORPAY'
                  ? `Pay ₹${cartTotal.toLocaleString('en-IN')} Securely`
                  : `Place COD Order · ₹${cartTotal.toLocaleString('en-IN')}`}
          </button>
        </aside>
      </div>

      {/* All Saved Addresses Chooser Popup */}
      {addrPickerOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 backdrop-blur-sm p-4"
          onClick={() => setAddrPickerOpen(false)}
        >
          <div
            className="w-full max-w-2xl bg-white shadow-2xl flex flex-col max-h-[85vh] animate-shine-scale"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-neutral-200">
              <div>
                <h2 className="font-display text-base font-bold text-neutral-950">
                  Select Delivery Address
                </h2>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  {addresses.length} saved addresses — pick one or edit details below.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openNewAddress}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-950 border border-neutral-300 px-3 py-1.5 hover:border-neutral-950"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add New
                </button>
                <button
                  type="button"
                  onClick={() => setAddrPickerOpen(false)}
                  aria-label="Close address selector"
                  className="p-1 text-neutral-500 hover:text-neutral-950"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-3">
              {addresses.map((addr) => {
                const isSelected = (draftAddrId ?? selectedAddress?.id) === addr.id;
                return (
                  <div
                    key={addr.id}
                    role="radio"
                    tabIndex={0}
                    aria-checked={isSelected}
                    onClick={() => setDraftAddrId(addr.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setDraftAddrId(addr.id);
                      }
                    }}
                    className={`p-4 border cursor-pointer transition-colors text-xs ${
                      isSelected
                        ? 'border-neutral-950 bg-neutral-50'
                        : 'border-neutral-200 hover:border-neutral-400'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <input
                          type="radio"
                          name="deliveryAddrPopup"
                          checked={isSelected}
                          onChange={() => setDraftAddrId(addr.id)}
                          className="accent-neutral-950 shrink-0"
                        />
                        <span className="font-bold text-neutral-950">{addr.name}</span>
                        {addr.type && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 border border-neutral-200 px-1.5 py-0.5 bg-white">
                            {addr.type}
                          </span>
                        )}
                        {addr.isDefault && (
                          <span className="text-[10px] font-bold text-emerald-700 uppercase">
                            Default
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => openEditAddress(addr, e)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-800 hover:text-neutral-950 underline underline-offset-2 shrink-0"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit
                      </button>
                    </div>
                    <p className="text-neutral-600 leading-relaxed pl-5">
                      {addr.building}, {addr.locality}
                      {addr.landmark ? `, Near ${addr.landmark}` : ''}, {addr.city}, {addr.state} — {addr.pincode}
                    </p>
                    <p className="text-neutral-700 font-medium pl-5 mt-1 tabular-nums">
                      Phone: {addr.phone}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-neutral-200 bg-neutral-50/60">
              <button
                type="button"
                onClick={() => setAddrPickerOpen(false)}
                className="px-5 h-9 border border-neutral-300 text-xs font-semibold text-neutral-800 hover:border-neutral-950 bg-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (draftAddrId) setSelectedAddrId(draftAddrId);
                  setAddrPickerOpen(false);
                }}
                className="px-6 h-9 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800"
              >
                Deliver Here
              </button>
            </div>
          </div>
        </div>
      )}

      <AddressModal
        open={addrModalOpen}
        initial={editingAddr}
        onClose={() => {
          setAddrModalOpen(false);
          setEditingAddr(null);
        }}
        onSave={handleSaveAddress}
      />
      <RazorpayModal
        open={rzpModalOpen}
        orderData={rzpOrderData}
        onClose={() => setRzpModalOpen(false)}
        onSuccess={finalizeRazorpayVerification}
        onFailure={(msg) => {
          setRzpModalOpen(false);
          notify(msg, 'error', 'error');
        }}
      />
    </div>
  );
}
