const JSON_HEADERS = { 'Content-Type': 'application/json', 'X-Requested-With': 'SHINE' };
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

// Session tokens kept strictly in memory (never written to localStorage/sessionStorage).
// Page refreshes rely on HttpOnly; Secure; SameSite=None; Partitioned session cookies.
const authTokens = {
  customer: null,
  seller: null,
};

export function setAuthToken(token, role = 'customer') {
  const key = role === 'seller' ? 'seller' : 'customer';
  authTokens[key] = token || null;
}

export function clearAuthToken(role) {
  if (role === 'seller') authTokens.seller = null;
  else if (role === 'customer') authTokens.customer = null;
  else {
    authTokens.customer = null;
    authTokens.seller = null;
  }
}

export function resolveApiUrl(path) {
  if (!path) return API_BASE;
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
}

export function resolveMediaUrl(url) {
  if (!url) return url;
  if (url.startsWith('/uploads/')) return resolveApiUrl(url);
  return url;
}

async function request(url, options = {}, authRole = null) {
  const headers = { ...JSON_HEADERS, ...(options.headers || {}) };
  const token =
    authRole === 'seller'
      ? authTokens.seller
      : authRole === 'customer'
      ? authTokens.customer
      : authTokens.customer || authTokens.seller;
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(resolveApiUrl(url), {
    credentials: 'same-origin',
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  getMeta: () => request('/api/meta/'),
  getCategories: () => request('/api/categories/'),
  getProducts: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const query = qs.toString();
    return request(`/api/products/${query ? `?${query}` : ''}`);
  },
  getProductDetail: (id) => request(`/api/products/${encodeURIComponent(id)}/`),
  getProductReviews: (productId, params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const query = qs.toString();
    return request(`/api/products/${encodeURIComponent(productId)}/reviews/${query ? `?${query}` : ''}`);
  },
  uploadReviewImage: (payload) =>
    request('/api/reviews/upload-image/', { method: 'POST', body: JSON.stringify(payload) }, 'customer'),
  submitProductReview: (productId, payload) =>
    request(
      `/api/products/${encodeURIComponent(productId)}/reviews/`,
      { method: 'POST', body: JSON.stringify(payload) },
      'customer'
    ),
  voteReview: (reviewId, payload) =>
    request(`/api/reviews/${encodeURIComponent(reviewId)}/vote/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getCoupons: (userId) =>
    request(`/api/coupons/${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`),
  getBrands: () => request('/api/brands/'),
  createBrand: (name) =>
    request('/api/brands/', { method: 'POST', body: JSON.stringify({ name }) }, 'seller'),
  validateCoupon: (code, subtotal, userId) =>
    request('/api/coupons/validate/', {
      method: 'POST',
      body: JSON.stringify({ code, subtotal, ...(userId ? { userId } : {}) }),
    }),

  requestOtp: (payload) =>
    request('/api/auth/request-otp/', { method: 'POST', body: JSON.stringify(payload) }),
  verifyOtp: (payload) =>
    request('/api/auth/verify-otp/', { method: 'POST', body: JSON.stringify(payload) }),
  requestRegisterOtp: (payload) =>
    request('/api/auth/register/request-otp/', { method: 'POST', body: JSON.stringify(payload) }),
  verifyRegisterOtp: (payload) =>
    request('/api/auth/register/verify-otp/', { method: 'POST', body: JSON.stringify(payload) }),
  registerCustomer: (payload) =>
    request('/api/auth/register/', { method: 'POST', body: JSON.stringify(payload) }),
  checkFirebasePhone: (payload) =>
    request('/api/auth/firebase/check-phone/', { method: 'POST', body: JSON.stringify(payload) }),
  firebaseLogin: (payload) =>
    request('/api/auth/firebase/login/', { method: 'POST', body: JSON.stringify(payload) }),
  firebaseRegister: (payload) =>
    request('/api/auth/firebase/register/', { method: 'POST', body: JSON.stringify(payload) }),
  getSession: () => request('/api/auth/session/'),
  logout: (role) =>
    request('/api/auth/logout/', { method: 'POST', body: JSON.stringify(role ? { role } : {}) }),

  getProfile: (userId, authRole = 'customer') =>
    request(`/api/profile/${encodeURIComponent(userId)}/`, {}, authRole),
  updateProfile: (userId, payload, authRole = 'customer') =>
    request(
      `/api/profile/${encodeURIComponent(userId)}/`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      authRole
    ),

  getAddresses: (userId) =>
    request(`/api/addresses/?userId=${encodeURIComponent(userId)}`, {}, 'customer'),
  createAddress: (payload) =>
    request('/api/addresses/', { method: 'POST', body: JSON.stringify(payload) }, 'customer'),
  updateAddress: (id, payload) =>
    request(`/api/addresses/${encodeURIComponent(id)}/`, { method: 'PATCH', body: JSON.stringify(payload) }, 'customer'),
  deleteAddress: (id) =>
    request(`/api/addresses/${encodeURIComponent(id)}/`, { method: 'DELETE' }, 'customer'),

  getSavedCards: (userId) =>
    request(`/api/saved-cards/?userId=${encodeURIComponent(userId)}`, {}, 'customer'),
  addSavedCard: (payload) =>
    request('/api/saved-cards/', { method: 'POST', body: JSON.stringify(payload) }, 'customer'),

  getWishlist: () => request('/api/wishlist/', {}, 'customer'),
  toggleWishlist: (productId) =>
    request('/api/wishlist/toggle/', { method: 'POST', body: JSON.stringify({ productId }) }, 'customer'),
  mergeWishlist: (productIds) =>
    request('/api/wishlist/merge/', { method: 'POST', body: JSON.stringify({ productIds }) }, 'customer'),

  getCart: (userId) =>
    request(`/api/cart/?userId=${encodeURIComponent(userId)}`, {}, 'customer'),
  saveCart: (userId, items) =>
    request('/api/cart/', { method: 'PUT', body: JSON.stringify({ userId, items }) }, 'customer'),
  mergeCart: (userId, items) =>
    request('/api/cart/merge/', { method: 'POST', body: JSON.stringify({ userId, items }) }, 'customer'),
  clearCart: (userId) =>
    request(`/api/cart/?userId=${encodeURIComponent(userId)}`, { method: 'DELETE' }, 'customer'),
  validateCart: (items, userId) =>
    request('/api/cart/validate/', {
      method: 'POST',
      body: JSON.stringify({ items, ...(userId ? { userId } : {}) }),
    }),

  createRazorpayOrder: (payload) =>
    request('/api/payments/razorpay/order/', { method: 'POST', body: JSON.stringify(payload) }, 'customer'),
  verifyRazorpayPayment: (payload) =>
    request('/api/payments/razorpay/verify/', { method: 'POST', body: JSON.stringify(payload) }, 'customer'),
  placeCodOrder: (payload) =>
    request('/api/orders/', { method: 'POST', body: JSON.stringify(payload) }, 'customer'),
  getOrders: (userId, authRole = 'customer') =>
    request(`/api/orders/${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`, {}, authRole),
  cancelRefundOrder: (orderId, authRole = 'customer') =>
    request(`/api/orders/${encodeURIComponent(orderId)}/cancel-refund/`, { method: 'POST' }, authRole),

  getSellerSummary: () => request('/api/seller/summary/', {}, 'seller'),
  createSellerProduct: (payload) =>
    request('/api/seller/products/', { method: 'POST', body: JSON.stringify(payload) }, 'seller'),
  updateSellerProduct: (id, payload) =>
    request(`/api/seller/products/${encodeURIComponent(id)}/`, { method: 'PATCH', body: JSON.stringify(payload) }, 'seller'),
  deleteSellerProduct: (id) =>
    request(`/api/seller/products/${encodeURIComponent(id)}/`, { method: 'DELETE' }, 'seller'),
  uploadSellerMedia: (payload) =>
    request('/api/seller/upload-media/', { method: 'POST', body: JSON.stringify(payload) }, 'seller'),
  getSellerOrders: () => request('/api/seller/orders/', {}, 'seller'),
  updateSellerOrderStatus: (id, status) =>
    request(
      `/api/seller/orders/${encodeURIComponent(id)}/status/`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      'seller'
    ),
  getInventoryLogs: () => request('/api/seller/inventory-logs/', {}, 'seller'),

  sendChat: (message, history = []) =>
    request('/api/chat/', { method: 'POST', body: JSON.stringify({ message, history }) }),
};
