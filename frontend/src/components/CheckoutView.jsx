import React, { useState, useEffect } from 'react';
import { CheckCircle2, MapPin, Plus, ShieldCheck, Banknote, CreditCard } from 'lucide-react';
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
    appliedCoupon,
    clearCart,
    refreshProducts,
    navigateTo,
    notify,
    meta,
    lastConfirmedOrder,
    setLastConfirmedOrder,
  } = useStore();

  const [addresses, setAddresses] = useState([]);
  const [selectedAddrId, setSelectedAddrId] = useState(null);
  const [addrModalOpen, setAddrModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('RAZORPAY');
  const [submitting, setSubmitting] = useState(false);
  const [rzpOrderData, setRzpOrderData] = useState(null);
  const [rzpModalOpen, setRzpModalOpen] = useState(false);

  useEffect(() => {
    setLastConfirmedOrder(null);
    if (!customer) {
      navigateTo('customer-login');
      return;
    }
    api.getAddresses(customer.id)
      .then((res) => {
        const list = res.addresses || [];
        setAddresses(list);
        const def = list.find((a) => a.isDefault) || list[0];
        if (def) setSelectedAddrId(def.id);
      })
      .catch(() => {});
  }, [customer?.id]);

  const handleSaveAddress = async (form) => {
    try {
      const res = await api.createAddress({ ...form, userId: customer.id });
      const next = [res.address, ...addresses.map((a) => (res.address.isDefault ? { ...a, isDefault: false } : a))];
      setAddresses(next);
      setSelectedAddrId(res.address.id);
      notify('Delivery address saved', 'success');
    } catch (err) {
      notify(err.message, 'error', 'error');
    }
  };

  const selectedAddress = addresses.find((a) => a.id === selectedAddrId) || addresses[0];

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
      setAddrModalOpen(true);
      return;
    }
    setSubmitting(true);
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
        await refreshProducts();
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
      notify(err.message, 'error', 'error');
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
      await refreshProducts();
      notify(`Payment verified · Order ${res.order.id} confirmed!`, 'success', 'success');
    } catch (err) {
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
                onClick={() => setAddrModalOpen(true)}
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {addresses.map((addr) => (
                  <label
                    key={addr.id}
                    className={`p-4 border cursor-pointer transition-colors text-xs ${
                      selectedAddrId === addr.id
                        ? 'border-neutral-950 bg-neutral-50'
                        : 'border-neutral-200 hover:border-neutral-400'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="deliveryAddr"
                          checked={selectedAddrId === addr.id}
                          onChange={() => setSelectedAddrId(addr.id)}
                          className="accent-neutral-950"
                        />
                        <span className="font-bold text-neutral-950">{addr.name}</span>
                      </div>
                      {addr.isDefault && (
                        <span className="text-[10px] font-bold text-emerald-700 uppercase">Default</span>
                      )}
                    </div>
                    <p className="text-neutral-600 leading-relaxed pl-5">
                      {addr.building}, {addr.locality}, {addr.city}, {addr.state} — {addr.pincode}
                    </p>
                    <p className="text-neutral-700 font-medium pl-5 mt-1 tabular-nums">Phone: {addr.phone}</p>
                  </label>
                ))}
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
                    Orders confirm immediately after verified payment. Automatic refund status &amp; inventory restock on cancellation.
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
                  <SafeImage src={it.image} alt={it.name} className="w-full h-full object-cover" style={it.imageStyle} />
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

          <button
            disabled={submitting || !cart.length}
            onClick={handlePlaceOrder}
            className="w-full h-11 bg-neutral-950 text-white text-xs font-bold uppercase tracking-wider hover:bg-neutral-800 disabled:opacity-50 transition-colors"
          >
            {submitting
              ? 'Processing...'
              : paymentMethod === 'RAZORPAY'
              ? `Pay ₹${cartTotal.toLocaleString('en-IN')} Securely`
              : `Place COD Order · ₹${cartTotal.toLocaleString('en-IN')}`}
          </button>
        </aside>
      </div>

      <AddressModal open={addrModalOpen} onClose={() => setAddrModalOpen(false)} onSave={handleSaveAddress} />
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
