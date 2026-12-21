import React from 'react';
import { Home, Search, Sparkles, ShoppingCart, User } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';

export default function MobileBottomNav() {
  const {
    view,
    catalogParams,
    cartCount,
    cartOpen,
    customer,
    seller,
    setCartOpen,
    navigateTo,
    openSearch,
  } = useStore();

  // Keep seller portal clean with its own controls
  if (view === 'seller' || view === 'seller-login') return null;

  const isHome = !cartOpen && view === 'home';
  const isCategory = !cartOpen && view === 'categories';
  const isFresh =
    !cartOpen &&
    view === 'catalog' &&
    String(catalogParams?.q || '').toUpperCase() === 'NEW';
  const isCart = cartOpen;
  const isMe = !cartOpen && (view === 'account' || view === 'customer-login' || view === 'register');

  const items = [
    {
      id: 'home',
      label: 'SHINE',
      icon: Home,
      active: isHome,
      onClick: () => {
        setCartOpen(false);
        navigateTo('home');
      },
    },
    {
      id: 'category',
      label: 'Category',
      icon: Search,
      active: isCategory,
      onClick: () => {
        setCartOpen(false);
        navigateTo('categories');
      },
    },
    {
      id: 'fresh',
      label: 'Fresh Fits',
      icon: Sparkles,
      active: isFresh,
      onClick: () => {
        setCartOpen(false);
        openSearch('NEW');
      },
    },
    {
      id: 'cart',
      label: 'Cart',
      icon: ShoppingCart,
      active: isCart,
      badge: cartCount > 0 ? (cartCount > 9 ? '9+' : String(cartCount)) : null,
      onClick: () => {
        setCartOpen((prev) => !prev);
      },
    },
    {
      id: 'me',
      label: 'Me',
      icon: User,
      active: isMe,
      onClick: () => {
        setCartOpen(false);
        if (customer) {
          navigateTo('account', { accountTab: 'hub' });
        } else if (seller?.role === 'seller') {
          navigateTo('seller', { sellerTab: 'profile' });
        } else {
          navigateTo('customer-login', { accountTab: 'hub' });
        }
      },
    },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-[70] bg-white border-t border-neutral-200/90 h-[58px] px-1 flex items-center justify-around select-none"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className={`relative flex-1 h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
              item.active ? 'text-neutral-950' : 'text-neutral-500'
            }`}
          >
            <div className="relative">
              <Icon className={`w-5 h-5 ${item.active ? 'stroke-[2.2]' : 'stroke-[1.7]'}`} />
              {item.badge && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-neutral-950 text-white text-[9px] font-bold flex items-center justify-center tabular-nums leading-none">
                  {item.badge}
                </span>
              )}
            </div>
            <span className={`text-[10px] leading-tight ${item.active ? 'font-bold' : 'font-medium'}`}>
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
