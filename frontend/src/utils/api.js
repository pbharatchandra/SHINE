const JSON_HEADERS = { 'Content-Type': 'application/json', 'X-Requested-With': 'SHINE' };
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

// Single active in-memory access token (never written to localStorage/sessionStorage).
// The long-lived rotating refresh token lives strictly in an HttpOnly cookie.
let activeAccessToken = null;
let activeAuthRole = null;
let inflightRefresh = null;

export function setAuthToken(token, role = null) {
  activeAccessToken = token || null;
  if (role === 'seller' || role === 'customer') {
    activeAuthRole = token ? role : null;
  } else if (!token) {
    activeAuthRole = null;
  }
}

export function clearAuthToken(role) {
  if (!role || activeAuthRole === role) {
    activeAccessToken = null;
    activeAuthRole = null;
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

const SKIP_AUTO_REFRESH_PATHS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/session',
];

function shouldSkipRefresh(url) {
  return SKIP_AUTO_REFRESH_PATHS.some((prefix) => String(url).startsWith(prefix));
}

async function performRefresh() {
  if (inflightRefresh) return inflightRefresh;
  inflightRefresh = (async () => {
    try {
      const res = await fetch(resolveApiUrl('/api/auth/refresh/'), {
        method: 'POST',
        credentials: API_BASE ? 'include' : 'same-origin',
        headers: JSON_HEADERS,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.user) {
        activeAccessToken = null;
        activeAuthRole = null;
        return null;
      }
      setAuthToken(data.accessToken || data.token || null, data.user.role);
      return data;
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
}

async function request(url, options = {}, authRole = null, hasRetried = false) {
  const headers = { ...JSON_HEADERS, ...(options.headers || {}) };
  if (authRole && !headers['X-Auth-Role']) {
    headers['X-Auth-Role'] = authRole;
  }
  if (activeAccessToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${activeAccessToken}`;
  }

  const res = await fetch(resolveApiUrl(url), {
    credentials: API_BASE ? 'include' : 'same-origin',
    ...options,
    headers,
  });

  if (res.status === 401 && !hasRetried && !shouldSkipRefresh(url)) {
    const refreshed = await performRefresh();
    if (refreshed?.accessToken || refreshed?.token) {
      return request(url, options, authRole, true);
    }
  }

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

  login: (payload) =>
    request('/api/auth/login/', { method: 'POST', body: JSON.stringify(payload) }),
  registerCustomer: (payload) =>
    request('/api/auth/register/', { method: 'POST', body: JSON.stringify(payload) }),
  refreshSession: () => performRefresh(),
  getSession: () => request('/api/auth/session/'),
  logout: (role) =>
    request(
      '/api/auth/logout/',
      { method: 'POST', body: JSON.stringify(role ? { role } : {}) },
      role || null
    ),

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
  getSellerAnalytics: (days = 30) =>
    request(`/api/seller/analytics/?days=${encodeURIComponent(days)}`, {}, 'seller'),
  getSellerProductAnalytics: (productId) =>
    request(`/api/seller/products/${encodeURIComponent(productId)}/analytics/`, {}, 'seller'),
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
