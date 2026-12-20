import React, { useState, useEffect, useRef } from 'react';
import { BadgeCheck, Truck, RotateCcw, Check, ChevronLeft } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { api, setAuthToken } from '../utils/api.js';
import {
  sendFirebasePhoneOtp,
  clearRecaptchaVerifier,
  formatFirebaseError,
} from '../utils/firebase.js';

const RECAPTCHA_ID = 'shine-register-recaptcha';
const PHONE_OTP_LENGTH = 6;

function OtpRow({ otp, onChange, onKeyDown, onPaste, refs, labelPrefix, compact = false }) {
  return (
    <div className="flex items-center gap-1.5" onPaste={onPaste}>
      {otp.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          maxLength={1}
          value={digit}
          onChange={(e) => onChange(i, e.target.value)}
          onKeyDown={(e) => onKeyDown(i, e)}
          aria-label={`${labelPrefix} OTP digit ${i + 1}`}
          className={`${compact ? 'w-8 h-9 text-xs' : 'w-10 h-10 text-sm'} border border-neutral-300 focus:border-neutral-950 text-center font-bold tabular-nums focus:outline-none transition-colors bg-white`}
        />
      ))}
    </div>
  );
}

export default function RegisterPage() {
  const {
    pendingRegisterPhone,
    setPendingRegisterPhone,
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
  const [phone, setPhone] = useState(() => pendingRegisterPhone || '');

  // Email OTP verification (4-digit server-verified token)
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtp, setEmailOtp] = useState(['', '', '', '']);
  const [emailTimer, setEmailTimer] = useState(0);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailToken, setEmailToken] = useState('');
  const [emailError, setEmailError] = useState('');
  const emailOtpRefs = useRef([]);

  // Mobile OTP verification (real 6-digit Firebase Phone OTP)
  const [phoneConfirmResult, setPhoneConfirmResult] = useState(null);
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [phoneOtp, setPhoneOtp] = useState(Array(PHONE_OTP_LENGTH).fill(''));
  const [phoneTimer, setPhoneTimer] = useState(0);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneIdToken, setPhoneIdToken] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const phoneOtpRefs = useRef([]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    return () => {
      clearRecaptchaVerifier(RECAPTCHA_ID);
    };
  }, []);

  useEffect(() => {
    if (pendingRegisterPhone && !phone) {
      setPhone(pendingRegisterPhone);
    }
  }, [pendingRegisterPhone, phone]);

  useEffect(() => {
    if (emailTimer <= 0) return undefined;
    const t = setInterval(() => setEmailTimer((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [emailTimer]);

  useEffect(() => {
    if (phoneTimer <= 0) return undefined;
    const t = setInterval(() => setPhoneTimer((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [phoneTimer]);

  const cleanPhone = phone.replace(/\D/g, '').slice(-10);
  const isEmailVerified = Boolean(emailToken);
  const isPhoneVerified = Boolean(phoneIdToken);
  const canCreate = name.trim().length >= 2 && isEmailVerified && isPhoneVerified && !submitting;

  const makeOtpHandlers = (values, setter, refs, len) => ({
    onChange: (idx, raw) => {
      const digit = raw.replace(/\D/g, '').slice(-1);
      const next = [...values];
      next[idx] = digit;
      setter(next);
      if (digit && idx < len - 1) refs.current[idx + 1]?.focus();
    },
    onKeyDown: (idx, e) => {
      if (e.key === 'Backspace' && !values[idx] && idx > 0) {
        refs.current[idx - 1]?.focus();
      }
    },
    onPaste: (e) => {
      const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, len);
      if (!pasted) return;
      e.preventDefault();
      const next = Array(len).fill('');
      pasted.split('').forEach((ch, i) => {
        next[i] = ch;
      });
      setter(next);
      refs.current[Math.min(pasted.length, len - 1)]?.focus();
    },
  });

  const handleSendEmailOtp = async () => {
    setEmailError('');
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError('Please enter a valid email address.');
      return;
    }
    setEmailBusy(true);
    try {
      const res = await api.requestRegisterOtp({ channel: 'email', value: trimmed });
      setEmailOtp(['', '', '', '']);
      setEmailOtpSent(true);
      setEmailTimer(res.expiresInSeconds || 30);
      notify(res.message || 'Email OTP sent (demo: 1234)', 'success', 'mic');
      setTimeout(() => emailOtpRefs.current[0]?.focus(), 100);
    } catch (err) {
      setEmailError(err.message);
      notify(err.message, 'error', 'error');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    setEmailError('');
    const code = emailOtp.join('');
    if (code.length !== 4) {
      setEmailError('Enter the 4-digit OTP sent to your email.');
      return;
    }
    setEmailBusy(true);
    try {
      const res = await api.verifyRegisterOtp({
        channel: 'email',
        value: email.trim().toLowerCase(),
        otp: code,
      });
      setEmailToken(res.verificationToken);
      setEmailOtpSent(false);
      setEmail(res.value);
      notify('Email verified!', 'success', 'otp');
    } catch (err) {
      setEmailError(err.message);
      notify(err.message, 'error', 'error');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleSendPhoneOtp = async () => {
    setPhoneError('');
    if (cleanPhone.length < 10) {
      setPhoneError('Please enter a valid 10-digit mobile number.');
      return;
    }
    setPhoneBusy(true);
    try {
      const check = await api.checkFirebasePhone({ phone: cleanPhone, role: 'customer' });
      if (check?.exists) {
        const msg = 'An account with this mobile number already exists. Please sign in instead.';
        setPhoneError(msg);
        notify(msg, 'error', 'error');
        return;
      }

      const result = await sendFirebasePhoneOtp(cleanPhone, RECAPTCHA_ID);
      setPhoneConfirmResult(result);
      setPhoneOtp(Array(PHONE_OTP_LENGTH).fill(''));
      setPhoneOtpSent(true);
      setPhoneTimer(30);
      notify(`6-digit OTP sent to +91 ${cleanPhone}`, 'success', 'mic');
      setTimeout(() => phoneOtpRefs.current[0]?.focus(), 100);
    } catch (err) {
      const msg = err?.code ? formatFirebaseError(err) : err.message;
      setPhoneError(msg);
      notify(msg, 'error', 'error');
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    setPhoneError('');
    const code = phoneOtp.join('');
    if (code.length !== PHONE_OTP_LENGTH) {
      setPhoneError('Enter the 6-digit OTP sent to your mobile number.');
      return;
    }
    if (!phoneConfirmResult) {
      setPhoneError('OTP session expired. Please resend the OTP.');
      return;
    }
    setPhoneBusy(true);
    try {
      const cred = await phoneConfirmResult.confirm(code);
      const idToken = await cred.user.getIdToken();
      setPhoneIdToken(idToken);
      setPhoneOtpSent(false);
      setPhone(cleanPhone);
      clearRecaptchaVerifier(RECAPTCHA_ID);
      notify('Mobile number verified with Firebase!', 'success', 'otp');
    } catch (err) {
      const msg = err?.code ? formatFirebaseError(err) : err.message;
      setPhoneError(msg);
      notify(msg, 'error', 'error');
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setFormError('');
    if (name.trim().length < 2) {
      setFormError('Please enter your full name.');
      return;
    }
    if (!isEmailVerified) {
      setFormError('Please verify your email address with OTP.');
      return;
    }
    if (!isPhoneVerified) {
      setFormError('Please verify your mobile number with Firebase OTP.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.firebaseRegister({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: cleanPhone,
        phoneIdToken,
        emailVerificationToken: emailToken,
      });
      setAuthToken(res.token, 'customer');
      setCustomer(res.user);
      setPendingRegisterPhone('');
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
      setFormError(err.message);
      notify(err.message, 'error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const emailHandlers = makeOtpHandlers(emailOtp, setEmailOtp, emailOtpRefs, 4);
  const phoneHandlers = makeOtpHandlers(phoneOtp, setPhoneOtp, phoneOtpRefs, PHONE_OTP_LENGTH);

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12 bg-white">
      <div id={RECAPTCHA_ID} />
      <div className="w-full max-w-[440px] animate-shine-fade">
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
            Verify both your email and mobile number to join SHINE.
          </p>
        </div>

        <div className="grid grid-cols-3 py-3.5 px-2 mb-6 text-center text-[11px] font-semibold bg-[#f6efe6] text-[#3f2c1f]">
          <div className="flex flex-col items-center gap-1">
            <BadgeCheck className="w-4 h-4 stroke-[1.7]" />
            <span>Verified Account</span>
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
          {/* Full Name */}
          <div>
            <label className="block text-[11px] font-medium text-neutral-600 mb-1.5">
              Full Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aanya Sharma"
              className="w-full h-11 px-3 border border-neutral-400 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none"
            />
          </div>

          {/* Email + 4-Digit OTP Verification */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-medium text-neutral-600">Email Address</label>
              {isEmailVerified && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                  <Check className="w-3.5 h-3.5" />
                  Verified
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="email"
                value={email}
                disabled={isEmailVerified}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailOtpSent) setEmailOtpSent(false);
                  if (emailError) setEmailError('');
                }}
                placeholder="you@example.com"
                className="flex-1 h-11 px-3 border border-neutral-400 focus:border-neutral-950 text-sm text-neutral-950 focus:outline-none disabled:bg-neutral-50 disabled:text-neutral-600"
              />
              {isEmailVerified ? (
                <button
                  type="button"
                  onClick={() => {
                    setEmailToken('');
                    setEmailOtp(['', '', '', '']);
                  }}
                  className="px-3.5 h-11 border border-neutral-300 text-xs font-medium text-neutral-700 hover:border-neutral-950"
                >
                  Change
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSendEmailOtp}
                  disabled={emailBusy || (emailOtpSent && emailTimer > 0)}
                  className="px-3.5 h-11 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800 disabled:opacity-50 whitespace-nowrap"
                >
                  {emailBusy
                    ? 'Sending...'
                    : emailOtpSent && emailTimer > 0
                    ? `${emailTimer}s`
                    : emailOtpSent
                    ? 'Resend'
                    : 'Send OTP'}
                </button>
              )}
            </div>
            {emailOtpSent && !isEmailVerified && (
              <div className="mt-2.5 p-3 bg-neutral-50 border border-neutral-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <OtpRow
                    otp={emailOtp}
                    onChange={emailHandlers.onChange}
                    onKeyDown={emailHandlers.onKeyDown}
                    onPaste={emailHandlers.onPaste}
                    refs={emailOtpRefs}
                    labelPrefix="Email"
                  />
                  <button
                    type="button"
                    onClick={handleVerifyEmailOtp}
                    disabled={emailBusy}
                    className="px-4 h-10 bg-neutral-950 text-white text-xs font-bold hover:bg-neutral-800 disabled:opacity-50"
                  >
                    {emailBusy ? '...' : 'Verify'}
                  </button>
                </div>
                <p className="text-[11px] text-neutral-500">
                  Demo email OTP:{' '}
                  <button
                    type="button"
                    onClick={() => setEmailOtp(['1', '2', '3', '4'])}
                    className="font-mono font-bold text-neutral-900 underline"
                  >
                    1234
                  </button>
                </p>
              </div>
            )}
            {emailError && <p className="text-[11px] text-red-600 mt-1">{emailError}</p>}
          </div>

          {/* Mobile Number + 6-Digit Firebase Phone OTP Verification */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-medium text-neutral-600">
                Mobile Number (Firebase OTP)
              </label>
              {isPhoneVerified && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                  <Check className="w-3.5 h-3.5" />
                  Verified
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <div className="flex-1 flex items-center border border-neutral-400 focus-within:border-neutral-950 h-11 px-3 bg-white">
                <span className="text-sm text-neutral-500 mr-2 select-none">+91</span>
                <input
                  type="tel"
                  value={phone}
                  disabled={isPhoneVerified}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (phoneOtpSent) setPhoneOtpSent(false);
                    if (phoneError) setPhoneError('');
                  }}
                  placeholder="9876543210"
                  className="flex-1 text-sm text-neutral-950 focus:outline-none tabular-nums disabled:text-neutral-600 bg-transparent"
                />
              </div>
              {isPhoneVerified ? (
                <button
                  type="button"
                  onClick={() => {
                    setPhoneIdToken('');
                    setPhoneConfirmResult(null);
                    setPhoneOtp(Array(PHONE_OTP_LENGTH).fill(''));
                  }}
                  className="px-3.5 h-11 border border-neutral-300 text-xs font-medium text-neutral-700 hover:border-neutral-950"
                >
                  Change
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSendPhoneOtp}
                  disabled={phoneBusy || (phoneOtpSent && phoneTimer > 0)}
                  className="px-3.5 h-11 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800 disabled:opacity-50 whitespace-nowrap"
                >
                  {phoneBusy
                    ? 'Sending...'
                    : phoneOtpSent && phoneTimer > 0
                    ? `${phoneTimer}s`
                    : phoneOtpSent
                    ? 'Resend'
                    : 'Send OTP'}
                </button>
              )}
            </div>
            {phoneOtpSent && !isPhoneVerified && (
              <div className="mt-2.5 p-3 bg-neutral-50 border border-neutral-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <OtpRow
                    otp={phoneOtp}
                    onChange={phoneHandlers.onChange}
                    onKeyDown={phoneHandlers.onKeyDown}
                    onPaste={phoneHandlers.onPaste}
                    refs={phoneOtpRefs}
                    labelPrefix="Mobile"
                    compact
                  />
                  <button
                    type="button"
                    onClick={handleVerifyPhoneOtp}
                    disabled={phoneBusy}
                    className="px-3.5 h-9 bg-neutral-950 text-white text-xs font-bold hover:bg-neutral-800 disabled:opacity-50"
                  >
                    {phoneBusy ? '...' : 'Verify'}
                  </button>
                </div>
                <p className="text-[11px] text-neutral-500">
                  Enter the 6-digit OTP sent via Firebase Auth.
                </p>
              </div>
            )}
            {phoneError && <p className="text-[11px] text-red-600 mt-1">{phoneError}</p>}
          </div>

          {formError && <p className="text-[11px] text-red-600">{formError}</p>}

          <button
            type="submit"
            disabled={!canCreate}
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
              Sign in with OTP
            </button>
          </p>
        </form>
      </div>
    </div>
  );
}
