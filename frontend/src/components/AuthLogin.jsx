import React, { useState, useRef, useEffect } from 'react';
import { BadgeCheck, Truck, RotateCcw, X, ChevronLeft, Store } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api, setAuthToken } from '../utils/api.js';
import {
  sendFirebasePhoneOtp,
  signInFirebaseEmailPassword,
  clearRecaptchaVerifier,
  formatFirebaseError,
} from '../utils/firebase.js';

const OTP_LENGTH = 6;
const RECAPTCHA_ID = 'shine-login-recaptcha';

export default function AuthLogin({ role = 'customer' }) {
  const {
    setCustomer,
    setSeller,
    pendingCheckoutAfterLogin,
    setPendingCheckoutAfterLogin,
    hasSeenTour,
    startTour,
    navigateTo,
    notify,
  } = useStore();

  const isSeller = role === 'seller';
  const [identifier, setIdentifier] = useState(isSeller ? '9876543210' : '9777765428');
  const [password, setPassword] = useState('');
  const [confirmationResult, setConfirmationResult] = useState(null);
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [otp, setOtp] = useState(Array(OTP_LENGTH).fill(''));
  const [countdown, setCountdown] = useState(30);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const otpRefs = useRef([]);

  const isSellerEmailMode = isSeller && identifier.includes('@');

  useEffect(() => {
    return () => {
      clearRecaptchaVerifier(RECAPTCHA_ID);
    };
  }, []);

  useEffect(() => {
    if (!otpModalOpen || countdown <= 0) return undefined;
    const t = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [otpModalOpen, countdown]);

  const finishSignIn = (res) => {
    if (isSeller) {
      if (res.user?.role !== 'seller') {
        const msg = 'This account is not authorized to access the Seller Portal.';
        setError(msg);
        notify(msg, 'error', 'error');
        return;
      }
      setAuthToken(res.token, 'seller');
      setSeller(res.user);
      notify('Signed in to SHINE Seller Portal', 'success', 'otp');
      navigateTo('seller');
      if (!hasSeenTour('seller', res.user?.id)) {
        setTimeout(() => startTour('seller', res.user?.id), 450);
      }
    } else {
      if (res?.isNewUser) {
        notify(res.message || 'New number — please create your SHINE account.', 'info');
        navigateTo('register', {
          registerPhone: res.phone || identifier.replace(/\D/g, '').slice(-10),
        });
        return;
      }
      setAuthToken(res.token, 'customer');
      setCustomer(res.user);
      notify('Signed in successfully!', 'success', 'otp');
      if (pendingCheckoutAfterLogin) {
        setPendingCheckoutAfterLogin(false);
        navigateTo('checkout');
      } else {
        navigateTo('home');
        if (!hasSeenTour('customer', res.user?.id)) {
          setTimeout(() => startTour('customer', res.user?.id), 450);
        }
      }
    }
  };

  const handleRequestOtp = async (e) => {
    if (e) e.preventDefault();
    setError('');
    const trimmed = identifier.trim();
    if (!trimmed) {
      setError(
        isSeller
          ? 'Please enter your seller mobile number or store email.'
          : 'Please enter your 10-digit mobile number.'
      );
      return;
    }

    // Seller email/password login via Firebase Auth
    if (isSellerEmailMode) {
      if (!password) {
        setError('Please enter your seller password.');
        return;
      }
      setLoading(true);
      try {
        const cred = await signInFirebaseEmailPassword(trimmed, password);
        const idToken = await cred.user.getIdToken();
        const res = await api.firebaseLogin({ idToken, role: 'seller' });
        finishSignIn(res);
      } catch (err) {
        const msg = err?.code ? formatFirebaseError(err) : err.message;
        setError(msg);
        notify(msg, 'error', 'error');
      } finally {
        setLoading(false);
      }
      return;
    }

    const cleanPhone = trimmed.replace(/\D/g, '').slice(-10);
    if (cleanPhone.length < 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setLoading(true);
    try {
      // Check server first so new customer numbers redirect straight to Register without sending an unnecessary OTP
      const check = await api.checkFirebasePhone({
        phone: cleanPhone,
        role: isSeller ? 'seller' : 'customer',
      });
      if (!isSeller && check?.isNewUser) {
        notify('New number detected — please complete registration.', 'info');
        navigateTo('register', { registerPhone: check.phone || cleanPhone });
        return;
      }

      const result = await sendFirebasePhoneOtp(cleanPhone, RECAPTCHA_ID);
      setConfirmationResult(result);
      setOtp(Array(OTP_LENGTH).fill(''));
      setCountdown(30);
      setOtpModalOpen(true);
      notify(`6-digit OTP sent to +91 ${cleanPhone}`, 'success', 'mic');
      setTimeout(() => otpRefs.current[0]?.focus(), 120);
    } catch (err) {
      const msg = err?.code ? formatFirebaseError(err) : err.message;
      setError(msg);
      notify(msg, 'error', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (idx, value) => {
    const digit = value.replace(/\D/g, '').slice(-1);
    const next = [...otp];
    next[idx] = digit;
    setOtp(next);
    if (digit && idx < OTP_LENGTH - 1) otpRefs.current[idx + 1]?.focus();
  };

  const handleOtpPaste = (e) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!pasted) return;
    e.preventDefault();
    const next = Array(OTP_LENGTH).fill('');
    pasted.split('').forEach((ch, i) => {
      next[i] = ch;
    });
    setOtp(next);
    const focusIdx = Math.min(pasted.length, OTP_LENGTH - 1);
    otpRefs.current[focusIdx]?.focus();
  };

  const handleOtpKeyDown = (idx, e) => {
    if (e.key === 'Backspace' && !otp[idx] && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const code = otp.join('');
    if (code.length !== OTP_LENGTH) {
      setError('Please enter the 6-digit OTP.');
      return;
    }
    if (!confirmationResult) {
      setError('OTP session expired. Please request a new OTP.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const cred = await confirmationResult.confirm(code);
      const idToken = await cred.user.getIdToken();
      const res = await api.firebaseLogin({ idToken, role: isSeller ? 'seller' : 'customer' });
      setOtpModalOpen(false);
      clearRecaptchaVerifier(RECAPTCHA_ID);
      finishSignIn(res);
    } catch (err) {
      const msg = err?.code ? formatFirebaseError(err) : err.message;
      setError(msg);
      notify(msg, 'error', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[65vh] flex items-center justify-center px-4 py-14 bg-white">
      <div id={RECAPTCHA_ID} />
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
              ? 'Sign in with your authorized seller phone OTP or email password.'
              : 'Sign in with Firebase mobile OTP to check out or view orders.'}
          </p>
        </div>

        {/* Trust Strip */}
        <div
          className={`grid grid-cols-3 py-4 px-2 mb-6 text-center text-[11px] font-semibold ${
            isSeller ? 'bg-neutral-950 text-white' : 'bg-[#f6efe6] text-[#3f2c1f]'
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
              {!isSellerEmailMode && (
                <span className="text-sm text-neutral-500 mr-2 select-none">+91</span>
              )}
              <input
                type={isSeller ? 'text' : 'tel'}
                value={identifier}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  if (error) setError('');
                }}
                placeholder={isSeller ? '9876543210 or seller@shine.example' : '9777765428'}
                className="flex-1 text-sm text-neutral-950 focus:outline-none tabular-nums"
              />
              {identifier && (
                <button
                  type="button"
                  onClick={() => setIdentifier('')}
                  className="text-neutral-400 hover:text-neutral-800"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {isSellerEmailMode && (
            <div>
              <label className="block text-[11px] font-medium text-neutral-500 mb-1.5">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter seller password"
                className="w-full h-11 px-3 border border-neutral-400 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none"
              />
            </div>
          )}

          {error && <p className="text-[11px] text-red-600">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 bg-neutral-950 text-white text-sm font-bold hover:bg-neutral-800 disabled:opacity-50 transition-colors"
          >
            {loading
              ? isSellerEmailMode
                ? 'Signing In...'
                : 'Sending OTP...'
              : isSellerEmailMode
              ? 'Sign In'
              : 'Continue'}
          </button>

          <p className="text-[11px] text-center text-neutral-500 leading-relaxed">
            Secured with Firebase Phone OTP (6-digit code)
            <br />
            By continuing, you agree to our{' '}
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="text-blue-600 hover:underline"
            >
              Privacy Policy
            </button>{' '}
            and{' '}
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="text-blue-600 hover:underline"
            >
              Terms &amp; Conditions
            </button>
          </p>

          <div className="pt-3 border-t border-neutral-100 text-center text-xs text-neutral-500 space-y-2">
            {isSeller ? (
              <button
                type="button"
                onClick={() => navigateTo('customer-login')}
                className="hover:text-neutral-950 font-medium"
              >
                Shopping as a customer? Sign in here
              </button>
            ) : (
              <>
                <div>
                  <button
                    type="button"
                    onClick={() =>
                      navigateTo('register', {
                        registerPhone: identifier.replace(/\D/g, '').slice(-10),
                      })
                    }
                    className="text-neutral-950 font-semibold hover:underline"
                  >
                    New to SHINE? Create an account
                  </button>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => navigateTo('seller-login')}
                    className="hover:text-neutral-950 font-medium"
                  >
                    Are you a seller? Go to Seller Login
                  </button>
                </div>
              </>
            )}
          </div>
        </form>
      </div>

      {/* 6-Digit Firebase OTP Verification Modal */}
      {otpModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-[420px] bg-white p-7 shadow-2xl relative animate-shine-scale">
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
              <h2 className="font-display text-lg font-bold text-neutral-950">Enter 6-Digit OTP</h2>
              <p className="text-xs text-neutral-500 mt-1">
                Sent to{' '}
                <strong className="text-neutral-900 tabular-nums">
                  +91 {identifier.replace(/\D/g, '').slice(-10)}
                </strong>
              </p>
            </div>

            <form onSubmit={handleVerifyOtp}>
              <div
                className="flex items-center justify-center gap-2 mb-4"
                onPaste={handleOtpPaste}
              >
                {otp.map((digit, i) => (
                  <input
                    key={i}
                    ref={(el) => {
                      otpRefs.current[i] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleOtpChange(i, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                    aria-label={`OTP digit ${i + 1}`}
                    className="w-11 h-13 border border-neutral-300 focus:border-neutral-950 text-center text-lg font-bold tabular-nums focus:outline-none transition-colors"
                  />
                ))}
              </div>

              {error && <p className="text-[11px] text-red-600 text-center mb-3">{error}</p>}

              <p className="text-[11px] text-center text-neutral-500 mb-5">
                {countdown > 0 ? (
                  <>
                    Resend available in <span className="tabular-nums font-medium">{countdown}s</span>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleRequestOtp}
                    className="text-blue-600 font-semibold hover:underline"
                  >
                    Resend OTP
                  </button>
                )}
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
