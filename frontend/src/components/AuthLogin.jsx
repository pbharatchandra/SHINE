import React, { useState } from 'react';
import { BadgeCheck, Truck, RotateCcw, Eye, EyeOff, Store } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api, setAuthToken } from '../utils/api.js';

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
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.login({
        email: normalizedEmail,
        password,
        role: isSeller ? 'seller' : 'customer',
      });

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
        navigateTo('seller', { sellerTab: 'overview' });
        if (!hasSeenTour('seller', res.user?.id)) {
          setTimeout(() => startTour('seller', res.user?.id), 450);
        }
      } else {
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
    } catch (err) {
      const msg = err.message || 'Could not sign in. Please check your credentials.';
      setError(msg);
      notify(msg, 'error', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[65vh] flex items-center justify-center px-4 py-14 bg-white">
      <div className="w-full max-w-[400px] animate-shine-fade">
        <div className="text-center mb-6">
          {isSeller && (
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.18em] text-orange-600 mb-2">
              <Store className="w-3.5 h-3.5" />
              <span>Seller Portal</span>
            </div>
          )}
          <h1 className="font-display text-xl font-bold text-neutral-950">
            {isSeller ? 'Seller Login' : 'Sign In'}
          </h1>
          <p className="text-xs text-neutral-500 mt-1">
            {isSeller
              ? 'Sign in with your seller email and password.'
              : 'Sign in with your email and password to check out or view orders.'}
          </p>
        </div>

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

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="auth-email" className="block text-[11px] font-medium text-neutral-600 mb-1.5">
              {isSeller ? 'Seller Email Address' : 'Email Address'}
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError('');
              }}
              placeholder={isSeller ? 'seller@yourstore.com' : 'you@example.com'}
              className="w-full h-11 px-3 border border-neutral-400 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-[11px] font-medium text-neutral-600 mb-1.5">
              Password
            </label>
            <div className="flex items-center border border-neutral-400 focus-within:border-neutral-950 h-11 px-3 bg-white">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter your password"
                className="flex-1 text-sm text-neutral-950 focus:outline-none bg-transparent"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="text-neutral-400 hover:text-neutral-900 ml-2"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && <p className="text-[11px] text-red-600">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 bg-neutral-950 text-white text-sm font-bold hover:bg-neutral-800 disabled:opacity-50 transition-colors"
          >
            {loading ? 'Signing In...' : isSeller ? 'Open Seller Dashboard' : 'Sign In'}
          </button>

          <p className="text-[11px] text-center text-neutral-500 leading-relaxed">
            {isSeller
              ? 'Seller accounts are managed securely in Django Admin.'
              : 'Accounts are secured with encrypted password authentication.'}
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
                    onClick={() => navigateTo('register')}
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
    </div>
  );
}
