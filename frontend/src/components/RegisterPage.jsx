import React, { useState } from 'react';
import { BadgeCheck, Truck, RotateCcw, ChevronLeft, Eye, EyeOff } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api, setAuthToken } from '../utils/api.js';

export default function RegisterPage() {
  const {
    setCustomer,
    pendingCheckoutAfterLogin,
    setPendingCheckoutAfterLogin,
    hasSeenTour,
    startTour,
    navigateTo,
    notify,
  } = useStore();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setFormError('');

    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const rawPhone = phone.trim();
    const cleanPhone = rawPhone ? rawPhone.replace(/\D/g, '').slice(-10) : '';

    if (trimmedName.length < 2) {
      setFormError('Please enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (rawPhone && cleanPhone.length < 10) {
      setFormError('Please enter a valid 10-digit mobile number or leave it blank.');
      return;
    }
    if (password.length < 8) {
      setFormError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.registerCustomer({
        name: trimmedName,
        email: normalizedEmail,
        phone: cleanPhone,
        password,
        confirmPassword,
      });
      setAuthToken(res.token, 'customer');
      setCustomer(res.user);
      notify(`Welcome to SHINE, ${res.user.firstName}! Account created.`, 'success', 'otp');
      if (pendingCheckoutAfterLogin) {
        setPendingCheckoutAfterLogin(false);
        navigateTo('checkout');
      } else {
        navigateTo('home');
        if (!hasSeenTour('customer', res.user?.id)) {
          setTimeout(() => startTour('customer', res.user?.id), 450);
        }
      }
    } catch (err) {
      const msg = err.message || 'Could not create your account. Please try again.';
      setFormError(msg);
      notify(msg, 'error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12 bg-white">
      <div className="w-full max-w-[420px] animate-shine-fade">
        <button
          type="button"
          onClick={() => navigateTo('customer-login')}
          className="text-xs text-neutral-500 hover:text-neutral-950 inline-flex items-center gap-0.5 mb-4"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Back to Sign In
        </button>

        <div className="text-center mb-5">
          <h1 className="font-display text-xl font-bold text-neutral-950">Create Account</h1>
          <p className="text-xs text-neutral-500 mt-1">
            Register with your email and password to start shopping on SHINE.
          </p>
        </div>

        <div className="grid grid-cols-3 py-3.5 px-2 mb-6 text-center text-[11px] font-semibold bg-[#f6efe6] text-[#3f2c1f]">
          <div className="flex flex-col items-center gap-1">
            <BadgeCheck className="w-4 h-4 stroke-[1.7]" />
            <span>Secure Account</span>
          </div>
          <div className="flex flex-col items-center gap-1 border-x border-current/15">
            <Truck className="w-4 h-4 stroke-[1.7]" />
            <span>Free Shipping</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            <RotateCcw className="w-4 h-4 stroke-[1.7]" />
            <span>₹250 Welcome Credit</span>
          </div>
        </div>

        <form onSubmit={handleCreateAccount} className="space-y-4">
          <div>
            <label htmlFor="reg-name" className="block text-[11px] font-medium text-neutral-600 mb-1.5">
              Full Name
            </label>
            <input
              id="reg-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (formError) setFormError('');
              }}
              placeholder="e.g. Aanya Sharma"
              className="w-full h-11 px-3 border border-neutral-400 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-[11px] font-medium text-neutral-600 mb-1.5">
              Email Address
            </label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (formError) setFormError('');
              }}
              placeholder="you@example.com"
              className="w-full h-11 px-3 border border-neutral-400 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
            />
          </div>

          <div>
            <label htmlFor="reg-phone" className="block text-[11px] font-medium text-neutral-600 mb-1.5">
              Mobile Number <span className="text-neutral-400">(optional, for delivery updates)</span>
            </label>
            <div className="flex items-center border border-neutral-400 focus-within:border-neutral-950 h-11 px-3 bg-white">
              <span className="text-sm text-neutral-500 mr-2 select-none">+91</span>
              <input
                id="reg-phone"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="9876543210"
                className="flex-1 text-sm text-neutral-950 focus:outline-none tabular-nums bg-transparent"
              />
            </div>
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-[11px] font-medium text-neutral-600 mb-1.5">
              Password <span className="text-neutral-400">(minimum 8 characters)</span>
            </label>
            <div className="flex items-center border border-neutral-400 focus-within:border-neutral-950 h-11 px-3 bg-white">
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="Create a strong password"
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

          <div>
            <label htmlFor="reg-confirm" className="block text-[11px] font-medium text-neutral-600 mb-1.5">
              Confirm Password
            </label>
            <input
              id="reg-confirm"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (formError) setFormError('');
              }}
              placeholder="Re-enter your password"
              className="w-full h-11 px-3 border border-neutral-400 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none bg-white"
            />
          </div>

          {formError && <p className="text-[11px] text-red-600">{formError}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 bg-neutral-950 text-white text-sm font-bold hover:bg-neutral-800 disabled:opacity-40 transition-colors mt-2"
          >
            {submitting ? 'Creating Account...' : 'Create Account'}
          </button>

          <p className="text-[11px] text-center text-neutral-500 leading-relaxed">
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => navigateTo('customer-login')}
              className="text-neutral-950 font-semibold hover:underline"
            >
              Sign in
            </button>
          </p>
        </form>
      </div>
    </div>
  );
}
