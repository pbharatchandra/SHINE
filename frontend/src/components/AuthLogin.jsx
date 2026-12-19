import React, { useState, useRef, useEffect } from 'react';
import { BadgeCheck, Truck, RotateCcw, X, ChevronLeft, Store } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api } from '../utils/api.js';

export default function AuthLogin({ role = 'customer' }) {
  const {
    setCustomer,
    setSeller,
    pendingCheckoutAfterLogin,
    setPendingCheckoutAfterLogin,
    navigateTo,
    notify,
  } = useStore();

  const isSeller = role === 'seller';
  const [identifier, setIdentifier] = useState(isSeller ? '9876543210' : '9777765428');
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otp, setOtp] = useState(['', '', '', '']);
  const [countdown, setCountdown] = useState(30);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const otpRefs = useRef([]);

  useEffect(() => {
    if (!otpModalOpen || countdown <= 0) return;
    const t = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [otpModalOpen, countdown]);

  const handleRequestOtp = async (e) => {
    if (e) e.preventDefault();
    setError('');
    if (!identifier.trim()) {
      setError(isSeller ? 'Please enter your seller mobile number or store email.' : 'Please enter your 10-digit mobile number.');
      return;
    }
    setLoading(true);
    try {
      const payload = isSeller
        ? (identifier.includes('@') ? { email: identifier.trim(), role: 'seller' } : { phone: identifier.trim(), role: 'seller' })
        : { phone: identifier.trim(), role: 'customer' };
      const res = await api.requestOtp(payload);
      setOtp(['', '', '', '']);
      setCountdown(res.expiresInSeconds || 30);
      setOtpModalOpen(true);
      notify(res.message || 'Demo OTP sent: 1234', 'success', 'mic');
      setTimeout(() => otpRefs.current[0]?.focus(), 120);
    } catch (err) {
      setError(err.message);
      notify(err.message, 'error', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (idx, value) => {
    const digit = value.replace(/\D/g, '').slice(-1);
    const next = [...otp];
    next[idx] = digit;
    setOtp(next);
    if (digit && idx < 3) otpRefs.current[idx + 1]?.focus();
  };

  const handleOtpKeyDown = (idx, e) => {
    if (e.key === 'Backspace' && !otp[idx] && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const code = otp.join('');
    if (code.length !== 4) {
      setError('Enter the 4-digit OTP (demo code: 1234).');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const payload = isSeller
        ? (identifier.includes('@')
            ? { email: identifier.trim(), otp: code, role: 'seller' }
            : { phone: identifier.trim(), otp: code, role: 'seller' })
        : { phone: identifier.trim(), otp: code, role: 'customer' };
      const res = await api.verifyOtp(payload);
      setOtpModalOpen(false);
      if (isSeller) {
        setSeller(res.user);
        notify('Signed in to SHINE Seller Portal', 'success', 'otp');
        navigateTo('seller');
      } else {
        setCustomer(res.user);
        notify('Signed in successfully!', 'success', 'otp');
        if (pendingCheckoutAfterLogin) {
          setPendingCheckoutAfterLogin(false);
          navigateTo('checkout');
        } else {
          navigateTo('home');
        }
      }
    } catch (err) {
      setError(err.message);
      notify(err.message, 'error', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[65vh] flex items-center justify-center px-4 py-14 bg-white">
      <div className="w-full max-w-[400px] animate-shine-fade">
        {/* Heading */}
        <div className="text-center mb-6">
          {isSeller && (
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.18em] text-orange-600 mb-2">
              <Store className="w-3.5 h-3.5" />
              <span>Seller Portal</span>
            </div>
          )}
          <h1 className="font-display text-xl font-bold text-neutral-950">
            {isSeller ? 'Seller Login' : 'Sign In / Register'}
          </h1>
          <p className="text-xs text-neutral-500 mt-1">
            {isSeller
              ? 'Manage SHINE catalog, orders, stock, and refunds.'
              : 'Sign in with demo OTP to check out or view orders.'}
          </p>
        </div>

        {/* Trust Strip (exact match to screenshot) */}
        <div
          className={`grid grid-cols-3 py-4 px-2 mb-6 text-center text-[11px] font-semibold ${
            isSeller
              ? 'bg-neutral-950 text-white'
              : 'bg-[#f6efe6] text-[#3f2c1f]'
          }`}
        >
          <div className="flex flex-col items-center gap-1">
            <BadgeCheck className="w-5 h-5 stroke-[1.7]" />
            <span>{isSeller ? 'Full Control' : 'Assured Quality'}</span>
          </div>
          <div className="flex flex-col items-center gap-1 border-x border-current/15">
            <Truck className="w-5 h-5 stroke-[1.7]" />
            <span>{isSeller ? 'Live Orders' : 'Free Shipping'}</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            <RotateCcw className="w-5 h-5 stroke-[1.7]" />
            <span>{isSeller ? 'Auto Restock' : 'Easy Returns'}</span>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleRequestOtp} className="space-y-4">
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1.5">
              {isSeller ? 'Seller Mobile Number or Store Email' : 'Mobile Number'}
            </label>
            <div className="flex items-center border border-neutral-400 focus-within:border-neutral-950 h-11 px-3 bg-white">
              {!isSeller && <span className="text-sm text-neutral-500 mr-2 select-none">+91</span>}
              <input
                type={isSeller ? 'text' : 'tel'}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={isSeller ? '9876543210 or seller@shine.example' : '9777765428'}
                className="flex-1 text-sm text-neutral-950 focus:outline-none tabular-nums"
              />
              {identifier && (
                <button type="button" onClick={() => setIdentifier('')} className="text-neutral-400 hover:text-neutral-800">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {error && <p className="text-[11px] text-red-600 mt-1.5">{error}</p>}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 bg-neutral-950 text-white text-sm font-bold hover:bg-neutral-800 disabled:opacity-50 transition-colors"
          >
            {loading ? 'Sending OTP...' : 'Continue'}
          </button>

          <p className="text-[11px] text-center text-neutral-500 leading-relaxed">
            Demo OTP for instant sign-in: <strong className="font-mono text-neutral-950">1234</strong>
            <br />
            By continuing, you agree to our{' '}
            <button type="button" onClick={() => navigateTo('home')} className="text-blue-600 hover:underline">
              Privacy Policy
            </button>{' '}
            and{' '}
            <button type="button" onClick={() => navigateTo('home')} className="text-blue-600 hover:underline">
              Terms &amp; Conditions
            </button>
          </p>

          <div className="pt-3 border-t border-neutral-100 text-center text-xs text-neutral-500">
            {isSeller ? (
              <button
                type="button"
                onClick={() => navigateTo('customer-login')}
                className="hover:text-neutral-950 font-medium"
              >
                Shopping as a customer? Sign in here
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigateTo('seller-login')}
                className="hover:text-neutral-950 font-medium"
              >
                Are you a seller? Go to Seller Login
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Blurred-Backdrop OTP Verification Modal (exact match to screenshot) */}
      {otpModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-[400px] bg-white p-7 shadow-2xl relative animate-shine-scale">
            <div className="flex items-center justify-between mb-5">
              <button
                type="button"
                onClick={() => setOtpModalOpen(false)}
                className="text-xs text-neutral-600 hover:text-neutral-950 flex items-center gap-0.5"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Go Back
              </button>
              <button
                type="button"
                onClick={() => setOtpModalOpen(false)}
                aria-label="Close OTP dialog"
                className="text-neutral-500 hover:text-neutral-950"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-center mb-6">
              {isSeller && (
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-orange-600 mb-1">
                  Seller Login Verification
                </p>
              )}
              <h2 className="font-display text-lg font-bold text-neutral-950">Login with OTP</h2>
              <p className="text-xs text-neutral-500 mt-1">
                Please enter OTP sent to{' '}
                <strong className="text-neutral-900 tabular-nums">
                  {isSeller ? identifier : `+91 ${identifier}`}
                </strong>
              </p>
            </div>

            <form onSubmit={handleVerifyOtp}>
              <div className="flex items-center justify-center gap-3 mb-4">
                {otp.map((digit, i) => (
                  <input
                    key={i}
                    ref={(el) => { otpRefs.current[i] = el; }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleOtpChange(i, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                    aria-label={`OTP digit ${i + 1}`}
                    className="w-12 h-14 border border-neutral-300 focus:border-neutral-950 text-center text-lg font-bold tabular-nums focus:outline-none transition-colors"
                  />
                ))}
              </div>

              {error && <p className="text-[11px] text-red-600 text-center mb-3">{error}</p>}

              <p className="text-[11px] text-center text-neutral-500 mb-2">
                {countdown > 0 ? (
                  <>Expires in <span className="tabular-nums font-medium">{countdown}s</span></>
                ) : (
                  <button type="button" onClick={handleRequestOtp} className="text-blue-600 font-semibold hover:underline">
                    Resend OTP
                  </button>
                )}
              </p>
              <p className="text-[11px] text-center text-neutral-400 mb-5">
                Tip: Use demo OTP{' '}
                <button
                  type="button"
                  onClick={() => setOtp(['1', '2', '3', '4'])}
                  className="font-mono font-bold text-neutral-900 underline"
                >
                  1234
                </button>
              </p>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 bg-neutral-950 text-white text-sm font-bold hover:bg-neutral-800 disabled:opacity-50 transition-colors"
              >
                {loading ? 'Verifying...' : isSeller ? 'Open Seller Dashboard' : 'Start Shopping'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
