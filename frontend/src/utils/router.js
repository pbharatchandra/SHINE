const ACCOUNT_TABS = new Set([
  'profile',
  'hub',
  'addresses',
  'payments',
  'coupons',
  'wallet',
  'orders',
  'wishlist',
  'recent',
  'care',
  'settings',
  'policy',
]);

const SELLER_TABS = new Set(['overview', 'products', 'orders', 'logs', 'profile']);

export function buildPath({
  view = 'home',
  accountTab = 'profile',
  sellerTab = 'overview',
  selectedProductId = null,
  catalogParams = null,
} = {}) {
  switch (view) {
    case 'categories':
      return '/categories';
    case 'catalog': {
      const qs = new URLSearchParams();
      if (catalogParams?.category && catalogParams.category !== 'All') {
        qs.set('category', String(catalogParams.category));
      }
      if (catalogParams?.q) qs.set('q', String(catalogParams.q));
      if (catalogParams?.brand) qs.set('brand', String(catalogParams.brand));
      const str = qs.toString();
      return `/catalog${str ? `?${str}` : ''}`;
    }
    case 'product':
      return selectedProductId ? `/product/${encodeURIComponent(String(selectedProductId))}` : '/catalog';
    case 'checkout':
      return '/checkout';
    case 'customer-login':
      return '/login';
    case 'register':
      return '/register';
    case 'account': {
      const tab = ACCOUNT_TABS.has(accountTab) ? accountTab : 'profile';
      return `/account/${tab}`;
    }
    case 'seller-login':
      return '/seller/login';
    case 'seller': {
      const tab = SELLER_TABS.has(sellerTab) ? sellerTab : 'overview';
      return tab === 'overview' ? '/seller' : `/seller/${tab}`;
    }
    case 'home':
    default:
      return '/';
  }
}

export function parseLocation(pathname = '/', search = '') {
  const cleanPath = String(pathname || '/').replace(/\/+$/, '') || '/';
  const parts = cleanPath.split('/').filter(Boolean);
  const qs = new URLSearchParams(search || '');

  if (parts.length === 0) {
    return { view: 'home' };
  }

  const head = parts[0].toLowerCase();

  if (head === 'categories') {
    return { view: 'categories' };
  }

  if (head === 'catalog') {
    return {
      view: 'catalog',
      catalogParams: {
        q: qs.get('q') || '',
        category: qs.get('category') || 'All',
        brand: qs.get('brand') || '',
      },
    };
  }

  if (head === 'product' && parts[1]) {
    let productId = parts.slice(1).join('/');
    try {
      productId = decodeURIComponent(productId);
    } catch {}
    return { view: 'product', selectedProductId: productId };
  }

  if (head === 'checkout') {
    return { view: 'checkout' };
  }

  if (head === 'login') {
    return { view: 'customer-login' };
  }

  if (head === 'register' || head === 'signup') {
    return { view: 'register' };
  }

  if (head === 'account') {
    const rawTab = (parts[1] || 'profile').toLowerCase();
    return {
      view: 'account',
      accountTab: ACCOUNT_TABS.has(rawTab) ? rawTab : 'profile',
    };
  }

  if (head === 'seller') {
    const rawSub = (parts[1] || 'overview').toLowerCase();
    if (rawSub === 'login') {
      return { view: 'seller-login' };
    }
    return {
      view: 'seller',
      sellerTab: SELLER_TABS.has(rawSub) ? rawSub : 'overview',
    };
  }

  return { view: 'home' };
}

export function syncBrowserUrl(state, { replace = false } = {}) {
  if (typeof window === 'undefined' || !window.history) return;
  const target = buildPath(state);
  const current = `${window.location.pathname}${window.location.search}`;
  if (target === current) return;
  if (replace) {
    window.history.replaceState(null, '', target);
  } else {
    window.history.pushState(null, '', target);
  }
}
