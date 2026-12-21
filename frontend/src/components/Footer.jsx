import React, { useState } from 'react';
import { ShieldCheck, Instagram, Facebook } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';

// Place your payment PNG files in: frontend/public/assets/payments/
const PAYMENT_METHODS = [
  { key: 'visa', label: 'VISA', src: '/assets/payments/visa.png' },
  { key: 'mastercard', label: 'MasterCard', src: '/assets/payments/mastercard.png' },
  { key: 'rupay', label: 'RuPay', src: '/assets/payments/rupay.png' },
  { key: 'upi', label: 'UPI', src: '/assets/payments/upi.png' },
  { key: 'netbanking', label: 'NetBanking', src: '/assets/payments/netbanking.png' },
  { key: 'cod', label: 'COD', src: '/assets/payments/cod.png' },
];

function PaymentBadge({ method }) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className="h-8 min-w-[52px] px-2 border border-neutral-200 bg-neutral-50 rounded-[2px] flex items-center justify-center overflow-hidden"
      title={method.label}
    >
      {failed ? (
        <span className="text-[10px] font-bold tracking-wider text-neutral-500">
          {method.label}
        </span>
      ) : (
        <img
          src={method.src}
          alt={method.label}
          onError={() => setFailed(true)}
          className="h-5 w-auto max-w-[64px] object-contain"
        />
      )}
    </div>
  );
}

export default function Footer() {
  const { navigateTo, customer, seller, openCategory } = useStore();

  return (
    <footer className="border-t border-neutral-200 bg-white mt-12">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-12">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-8">
          {/* Brand Column */}
          <div>
            <h4 className="font-display text-sm font-bold text-neutral-950 mb-3.5">SHINE</h4>
            <ul className="space-y-2 text-xs text-neutral-600">
              <li>
                <button onClick={() => openCategory('All')} className="hover:text-neutral-950 transition-colors">
                  About SHINE
                </button>
              </li>
              <li>
                <button onClick={() => navigateTo(customer ? 'account' : 'customer-login', { accountTab: 'policy' })} className="hover:text-neutral-950 transition-colors">
                  Terms &amp; Conditions
                </button>
              </li>
              <li>
                <button onClick={() => navigateTo(customer ? 'account' : 'customer-login', { accountTab: 'policy' })} className="hover:text-neutral-950 transition-colors">
                  We Respect Your Privacy
                </button>
              </li>
              <li>
                <button onClick={() => navigateTo(customer ? 'account' : 'customer-login', { accountTab: 'policy' })} className="hover:text-neutral-950 transition-colors">
                  Fees and Payments
                </button>
              </li>
              <li>
                <button onClick={() => navigateTo(customer ? 'account' : 'customer-login', { accountTab: 'policy' })} className="hover:text-neutral-950 transition-colors">
                  Return &amp; Refund Policy
                </button>
              </li>
            </ul>
          </div>

          {/* Help & Support */}
          <div>
            <h4 className="font-display text-sm font-bold text-neutral-950 mb-3.5">Help &amp; Support</h4>
            <ul className="space-y-2 text-xs text-neutral-600">
              <li>
                <button onClick={() => navigateTo(customer ? 'account' : 'customer-login', { accountTab: 'orders' })} className="hover:text-neutral-950 transition-colors">
                  Track Your Order
                </button>
              </li>
              <li>
                <button onClick={() => navigateTo(customer ? 'account' : 'customer-login', { accountTab: 'care' })} className="hover:text-neutral-950 transition-colors">
                  Frequently Asked Questions
                </button>
              </li>
              <li>
                <button onClick={() => navigateTo(seller?.role === 'seller' ? 'seller' : 'seller-login')} className="hover:text-neutral-950 transition-colors">
                  Seller Portal
                </button>
              </li>
            </ul>
          </div>

          {/* Customer Care */}
          <div>
            <h4 className="font-display text-sm font-bold text-neutral-950 mb-3.5">Customer Care</h4>
            <ul className="space-y-2 text-xs text-neutral-600">
              <li>
                <button onClick={() => navigateTo(customer ? 'account' : 'customer-login', { accountTab: 'care' })} className="hover:text-neutral-950 transition-colors">
                  Contact Us
                </button>
              </li>
              <li className="text-neutral-500">care@shine.example</li>
            </ul>
          </div>

          {/* Social & Payment Trust Marks */}
          <div className="col-span-2">
            <h4 className="font-display text-sm font-bold text-neutral-950 mb-3.5">Find Us On</h4>
            <div className="flex items-center gap-4 mb-6 text-neutral-800">
              <a href="#top" onClick={(e) => e.preventDefault()} aria-label="Facebook" className="hover:text-neutral-500 transition-colors">
                <Facebook className="w-4 h-4" />
              </a>
              <a href="#top" onClick={(e) => e.preventDefault()} aria-label="Instagram" className="hover:text-neutral-500 transition-colors">
                <Instagram className="w-4 h-4" />
              </a>
            </div>

            <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 mb-3">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>100% Secure payments · Powered by Razorpay Test Mode</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {PAYMENT_METHODS.map((method) => (
                <PaymentBadge key={method.key} method={method} />
              ))}
            </div>
          </div>
        </div>

        <div className="mt-10 pt-5 border-t border-neutral-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-neutral-500">
          <span>© 2026 SHINE All Rights Reserved</span>
          <img
            src="/assets/shine-logo.png"
            alt="SHINE"
            className="h-5 w-auto opacity-80 object-contain"
          />
        </div>
      </div>
    </footer>
  );
}
