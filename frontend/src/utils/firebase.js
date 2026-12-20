import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';

// Public Firebase Web App config (from user's shine-e-commerce project).
// Can be overridden via VITE_FIREBASE_* environment variables.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyDCn4WnS1WzBRBLoS3JnAwzcoxTz3vw8bM',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'shine-e-commerce.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'shine-e-commerce',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'shine-e-commerce.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '388125122463',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:388125122463:web:dd886f926e165a26c727aa',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-4NHEK81H3N',
};

export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);

export function formatPhoneE164(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  const local10 = digits.length > 10 ? digits.slice(-10) : digits;
  return local10.length === 10 ? `+91${local10}` : '';
}

const recaptchaRegistry = new Map();

export function clearRecaptchaVerifier(containerId) {
  const existing = recaptchaRegistry.get(containerId);
  if (existing) {
    try {
      existing.clear();
    } catch {}
    recaptchaRegistry.delete(containerId);
  }
  if (typeof document !== 'undefined') {
    const el = document.getElementById(containerId);
    if (el) el.innerHTML = '';
  }
}

export function getRecaptchaVerifier(containerId) {
  clearRecaptchaVerifier(containerId);
  const verifier = new RecaptchaVerifier(auth, containerId, {
    size: 'invisible',
  });
  recaptchaRegistry.set(containerId, verifier);
  return verifier;
}

export async function sendFirebasePhoneOtp(rawPhone, containerId = 'shine-recaptcha-container') {
  const e164 = formatPhoneE164(rawPhone);
  if (!e164) {
    throw new Error('Please enter a valid 10-digit mobile number.');
  }
  const verifier = getRecaptchaVerifier(containerId);
  try {
    return await signInWithPhoneNumber(auth, e164, verifier);
  } catch (err) {
    clearRecaptchaVerifier(containerId);
    throw err;
  }
}

export async function signInFirebaseEmailPassword(email, password) {
  return signInWithEmailAndPassword(auth, String(email || '').trim(), String(password || ''));
}

export async function signOutFirebase() {
  try {
    if (auth.currentUser) {
      await signOut(auth);
    }
  } catch {}
}

export function formatFirebaseError(err) {
  const code = err?.code || '';
  const msg = String(err?.message || '');
  if (code === 'auth/operation-not-allowed' && /region/i.test(msg)) {
    return 'SMS is not enabled for this region (+91 India). Enable it in Firebase Console → Authentication → Settings → SMS region policy.';
  }
  switch (code) {
    case 'auth/invalid-phone-number':
      return 'Please enter a valid 10-digit mobile number.';
    case 'auth/invalid-verification-code':
      return 'Invalid 6-digit OTP. Please check and try again.';
    case 'auth/code-expired':
      return 'OTP expired. Please request a new OTP.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/captcha-check-failed':
      return 'Verification check failed. Please retry sending the OTP.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled yet in Firebase Console → Authentication → Sign-in method.';
    case 'auth/billing-not-enabled':
      return 'Real SMS requires the Firebase Blaze plan. Upgrade billing or use a test phone number configured in Firebase Console.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/quota-exceeded':
      return 'SMS quota exceeded. Use a test phone number configured in Firebase Console.';
    default:
      return msg || 'Firebase authentication failed. Please try again.';
  }
}
