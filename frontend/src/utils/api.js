const JSON_HEADERS = { 'Content-Type': 'application/json' };
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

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

async function request(url, options = {}) {
  const res = await fetch(resolveApiUrl(url), {
    ...options,
    headers: { ...JSON_HEADERS, ...(options.headers || {}) },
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
  getMeta: () => request('/api/meta'),
  getCategories: () => request('/api/categories'),
  getProducts: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    });
    const query = qs.toString();
    return request(`/api/products${query ? `?${query}` : ''}`);
  },
  getProductDetail: (id) => request(`/api/products/${id}`),
  getCoupons: () => request('/api/coupons'),
  validateCoupon: (code, subtotal) =>
    request('/api/coupons/validate', { method: 'POST', body: JSON.stringify({ code, subtotal }) }),

  requestOtp: (payload) =>
    request('/api/auth/request-otp', { method: 'POST', body: JSON.stringify(payload) }),
  verifyOtp: (payload) =>
    request('/api/auth/verify-otp', { method: 'POST', body: JSON.stringify(payload) }),
  getProfile: (userId) => request(`/api/profile/${userId}`),
  updateProfile: (userId, payload) =>
    request(`/api/profile/${userId}`, { method: 'PATCH', body: JSON.stringify(payload) }),

  getAddresses: (userId) => request(`/api/addresses?userId=${encodeURIComponent(userId)}`),
  createAddress: (payload) =>
    request('/api/addresses', { method: 'POST', body: JSON.stringify(payload) }),
  updateAddress: (id, payload) =>
    request(`/api/addresses/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteAddress: (id) => request(`/api/addresses/${id}`, { method: 'DELETE' }),

  getSavedCards: (userId) => request(`/api/saved-cards?userId=${encodeURIComponent(userId)}`),
  addSavedCard: (payload) =>
    request('/api/saved-cards', { method: 'POST', body: JSON.stringify(payload) }),

  createRazorpayOrder: (payload) =>
    request('/api/payments/razorpay/order', { method: 'POST', body: JSON.stringify(payload) }),
  verifyRazorpayPayment: (payload) =>
    request('/api/payments/razorpay/verify', { method: 'POST', body: JSON.stringify(payload) }),
  placeCodOrder: (payload) =>
    request('/api/orders', { method: 'POST', body: JSON.stringify(payload) }),
  getOrders: (userId) =>
    request(`/api/orders${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`),
  cancelRefundOrder: (orderId) =>
    request(`/api/orders/${orderId}/cancel-refund`, { method: 'POST' }),

  getSellerSummary: () => request('/api/seller/summary'),
  createSellerProduct: (payload) =>
    request('/api/seller/products', { method: 'POST', body: JSON.stringify(payload) }),
  updateSellerProduct: (id, payload) =>
    request(`/api/seller/products/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteSellerProduct: (id) =>
    request(`/api/seller/products/${id}`, { method: 'DELETE' }),
  uploadSellerMedia: (payload) =>
    request('/api/seller/upload-media', { method: 'POST', body: JSON.stringify(payload) }),
  getSellerOrders: () => request('/api/seller/orders'),
  updateSellerOrderStatus: (id, status) =>
    request(`/api/seller/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  getInventoryLogs: () => request('/api/seller/inventory-logs'),

  sendChat: (message, history = []) =>
    request('/api/chat', { method: 'POST', body: JSON.stringify({ message, history }) }),
};
