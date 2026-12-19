import React, { useState } from 'react';
import { X, ShieldCheck, Smartphone, CreditCard, Landmark, Wallet } from 'lucide-react';

const METHODS = [
  { id: 'UPI', label: 'UPI / QR', icon: Smartphone, detail: 'UPI · Razorpay Test Mode' },
  { id: 'CARD', label: 'Card', icon: CreditCard, detail: 'Visa/MasterCard · Test Mode' },
  { id: 'NETBANKING', label: 'Netbanking', icon: Landmark, detail: 'Netbanking · Test Mode' },
  { id: 'WALLET', label: 'Wallets', icon: Wallet, detail: 'Wallet · Test Mode' },
];

export default function RazorpayModal({ open, orderData, onClose, onSuccess, onFailure }) {
  const [tab, setTab] = useState('UPI');
  const [upiId, setUpiId] = useState('success@razorpay');
  const [cardNo, setCardNo] = useState('4111 •••• •••• 1111');
  const [processing, setProcessing] = useState(false);

  if (!open || !orderData) return null;

  const amountRupees = (orderData.amount / 100).toLocaleString('en-IN');
  const activeMethod = METHODS.find((m) => m.id === tab) || METHODS[0];

  const handleSimulatePay = () => {
    setProcessing(true);
    setTimeout(() => {
      setProcessing(false);
      onSuccess({
        razorpayOrderId: orderData.razorpayOrderId,
        razorpayPaymentId: `pay_test_${Date.now().toString().slice(-8)}`,
        razorpaySignature: `sig_test_${Date.now()}`,
        paymentModeDetail: activeMethod.detail,
        simulated: true,
      });
    }, 850);
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
      <div className="w-full max-w-[420px] bg-white shadow-2xl overflow-hidden animate-shine-scale rounded-sm">
        {/* Razorpay-style Header */}
        <div className="bg-[#0b1f3a] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-white flex items-center justify-center rounded-sm shrink-0">
              <span className="font-display font-black text-xs text-neutral-950 tracking-tight">SH</span>
            </div>
            <div>
              <p className="font-display text-sm font-bold leading-tight">SHINE Official</p>
              <p className="text-[11px] text-blue-200">Razorpay Test Mode · {orderData.razorpayOrderId}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-sm font-bold tabular-nums">₹{amountRupees}</p>
            <button onClick={onClose} aria-label="Close payment modal" className="text-blue-200 hover:text-white mt-0.5">
              <X className="w-4 h-4 ml-auto" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 mb-3">
            Select Test Payment Method
          </p>

          <div className="grid grid-cols-4 gap-2 mb-5">
            {METHODS.map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  onClick={() => setTab(m.id)}
                  className={`flex flex-col items-center gap-1.5 py-2.5 px-1 border text-[11px] font-medium transition-colors ${
                    tab === m.id
                      ? 'border-[#0b1f3a] bg-blue-50/70 text-[#0b1f3a]'
                      : 'border-neutral-200 text-neutral-600 hover:border-neutral-400'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>

          {tab === 'UPI' && (
            <div className="space-y-2 mb-5">
              <label className="block text-[11px] text-neutral-600">Test UPI ID</label>
              <input
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                className="w-full h-9 px-3 border border-neutral-300 text-xs font-mono focus:outline-none focus:border-[#0b1f3a]"
              />
            </div>
          )}

          {tab === 'CARD' && (
            <div className="space-y-2.5 mb-5">
              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">Razorpay Test Card</label>
                <input
                  value={cardNo}
                  onChange={(e) => setCardNo(e.target.value)}
                  className="w-full h-9 px-3 border border-neutral-300 text-xs font-mono focus:outline-none focus:border-[#0b1f3a]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input defaultValue="12/29" aria-label="Expiry" className="h-9 px-3 border border-neutral-300 text-xs font-mono" />
                <input defaultValue="123" aria-label="CVV" className="h-9 px-3 border border-neutral-300 text-xs font-mono" />
              </div>
            </div>
          )}

          {(tab === 'NETBANKING' || tab === 'WALLET') && (
            <div className="mb-5 p-3 border border-neutral-200 bg-neutral-50 text-xs text-neutral-700">
              Instant simulated authorization selected for <strong>{activeMethod.label}</strong> in Razorpay Test Mode.
            </div>
          )}

          <div className="space-y-2.5">
            <button
              disabled={processing}
              onClick={handleSimulatePay}
              className="w-full h-11 bg-[#0b1f3a] text-white text-xs font-bold hover:bg-[#13325b] disabled:opacity-60 transition-colors"
            >
              {processing ? 'Verifying payment signature...' : `Pay ₹${amountRupees} (Test Success)`}
            </button>
            <button
              disabled={processing}
              onClick={() => onFailure('Payment cancelled or declined in test mode.')}
              className="w-full h-9 border border-neutral-300 text-neutral-700 text-xs font-medium hover:border-red-400 hover:text-red-700 transition-colors"
            >
              Simulate Failed Payment
            </button>
          </div>

          <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-neutral-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Orders confirm only after payment verification</span>
          </div>
        </div>
      </div>
    </div>
  );
}
