import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Mic,
  MicOff,
  User,
  ShoppingCart,
  Heart,
  Headphones,
  ChevronDown,
  ChevronRight,
  X,
  LayoutGrid,
  Menu,
} from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';
import { playChime } from '../utils/sound.js';
import SafeImage from './SafeImage.jsx';

export default function Header() {
  const {
    view,
    categories,
    catalogParams,
    cartCount,
    wishlistIds,
    customer,
    seller,
    soundMuted,
    setCartOpen,
    setChatOpen,
    navigateTo,
    openCategory,
    openSearch,
    notify,
  } = useStore();

  const [query, setQuery] = useState(catalogParams.q || '');
  const [listening, setListening] = useState(false);
  const [megaOpen, setMegaOpen] = useState(false);
  const [activeMegaCatId, setActiveMegaCatId] = useState('women');
  const recognitionRef = useRef(null);
  const megaTimerRef = useRef(null);

  useEffect(() => {
    setQuery(catalogParams.q || '');
  }, [catalogParams.q]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    openSearch(query.trim());
    setMegaOpen(false);
  };

  // Google Web Speech API Voice Search
  const toggleVoiceSearch = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      notify('Voice search is not supported in this browser. Try Chrome or Edge.', 'error', 'error');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setListening(true);
        playChime('mic', soundMuted);
        notify('Listening... speak a product or category name', 'info');
      };

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() || '';
        if (transcript) {
          setQuery(transcript);
          openSearch(transcript);
          notify(`Voice search: "${transcript}"`, 'success', 'cart');
        }
      };

      recognition.onerror = (event) => {
        setListening(false);
        const code = event?.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          notify('Microphone permission was blocked. Allow mic access in your browser (or open in a new tab) to use voice search.', 'error', 'error');
        } else if (code === 'no-speech') {
          notify('No speech detected. Tap the mic and try again.', 'info');
        } else {
          notify('Could not hear speech clearly. Please try again.', 'error', 'error');
        }
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setListening(false);
      notify('Microphone permission is required for voice search.', 'error', 'error');
    }
  };

  const openMega = (catId) => {
    clearTimeout(megaTimerRef.current);
    if (catId) setActiveMegaCatId(catId);
    setMegaOpen(true);
  };

  const closeMegaDelayed = () => {
    megaTimerRef.current = setTimeout(() => setMegaOpen(false), 180);
  };

  const activeMegaCat = categories.find((c) => c.id === activeMegaCatId) || categories[0];

  const placeholders = ['T-Shirts', 'Wide Leg Jeans', 'Silver Rings', 'Hoodies', 'Platform Loafers'];
  const [phIndex, setPhIndex] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setPhIndex((i) => (i + 1) % placeholders.length), 3200);
    return () => clearInterval(id);
  }, []);

  const isMobileAccount = view === 'account';
  const isMobileCats = view === 'categories';

  return (
    <header className="sticky top-0 z-50 bg-white md:border-b md:border-neutral-200/80">
      {/* Dedicated Mobile Header (< md) */}
      {!isMobileAccount && (
        <div
          className={`md:hidden ${
            isMobileCats ? 'bg-white text-neutral-950 border-b border-neutral-100' : 'bg-neutral-950 text-white'
          }`}
        >
          <div className="px-3 h-14 flex items-center gap-2.5">
            <form
              onSubmit={handleSearchSubmit}
              data-tour="search-voice"
              className={`flex-1 flex items-center h-9 rounded-full overflow-hidden pl-3.5 pr-0.5 ${
                isMobileCats
                  ? 'bg-neutral-100 border border-neutral-200'
                  : 'bg-white border border-white'
              }`}
            >
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholders[phIndex]}
                aria-label="Search SHINE products"
                className="flex-1 min-w-0 h-full bg-transparent text-[13px] text-neutral-950 placeholder:text-neutral-500 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    if (view === 'catalog') openSearch('');
                  }}
                  aria-label="Clear search"
                  className="px-1.5 text-neutral-400 hover:text-neutral-900"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={toggleVoiceSearch}
                aria-label="Search by voice"
                className={`px-1.5 h-full flex items-center justify-center ${
                  listening ? 'text-orange-600' : 'text-neutral-500'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4 animate-pulse" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="submit"
                aria-label="Search"
                className="w-10 h-8 rounded-full bg-neutral-950 text-white flex items-center justify-center shrink-0"
              >
                <Search className="w-4 h-4" />
              </button>
            </form>

            <button
              type="button"
              onClick={() =>
                navigateTo(customer ? 'account' : 'customer-login', { accountTab: 'wishlist' })
              }
              aria-label="Wishlist"
              className="relative p-1.5 shrink-0"
            >
              <Heart className="w-[22px] h-[22px] stroke-[1.7]" />
              {wishlistIds.length > 0 && (
                <span
                  className={`absolute top-0.5 right-0 min-w-[14px] h-[14px] px-0.5 rounded-full text-[9px] font-bold flex items-center justify-center tabular-nums leading-none ${
                    isMobileCats ? 'bg-neutral-950 text-white' : 'bg-white text-neutral-950'
                  }`}
                >
                  {wishlistIds.length > 5 ? '5+' : wishlistIds.length}
                </span>
              )}
            </button>
          </div>

          {/* Mobile Scrollable Category Tabs (shown outside Category 2-pane view) */}
          {!isMobileCats && (
            <div className="px-3 h-9 flex items-center justify-between gap-2">
              <div className="flex items-center gap-5 overflow-x-auto no-scrollbar text-[13px] min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => navigateTo('home')}
                  className={`whitespace-nowrap shrink-0 h-9 border-b-2 transition-colors ${
                    view === 'home'
                      ? 'border-white text-white font-bold'
                      : 'border-transparent text-neutral-300 font-medium'
                  }`}
                >
                  All
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => openCategory(cat.slug)}
                    className={`whitespace-nowrap shrink-0 h-9 border-b-2 transition-colors ${
                      view === 'catalog' && catalogParams.category === cat.slug
                        ? 'border-white text-white font-bold'
                        : 'border-transparent text-neutral-300 font-medium'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => openSearch('TRENDING')}
                  className={`whitespace-nowrap shrink-0 h-9 border-b-2 transition-colors ${
                    view === 'catalog' && String(catalogParams.q || '').toUpperCase() === 'TRENDING'
                      ? 'border-white text-white font-bold'
                      : 'border-transparent text-neutral-300 font-medium'
                  }`}
                >
                  Trending
                </button>
              </div>
              <button
                type="button"
                onClick={() => navigateTo('categories')}
                aria-label="Open categories"
                className="p-1 text-white shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Desktop Header (md+) — unchanged */}
      <div className="hidden md:block">
      {/* Row 1: Primary Bar */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Brand Logo */}
        <button
          onClick={() => navigateTo('home')}
          className="flex items-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 rounded-sm"
          aria-label="SHINE Home"
        >
          <img
            src="/assets/shine-logo.png"
            alt="SHINE"
            className="h-8 sm:h-9 w-auto object-contain"
          />
        </button>

        {/* Centered Search Bar with Voice Search */}
        <form
          onSubmit={handleSearchSubmit}
          data-tour="search-voice"
          className="flex-1 max-w-xl hidden sm:flex items-center h-10 border border-neutral-900 bg-white overflow-hidden"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholders[phIndex]}
            aria-label="Search SHINE products"
            className="flex-1 h-full px-3.5 text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                if (view === 'catalog') openSearch('');
              }}
              className="px-2 text-neutral-400 hover:text-neutral-800 transition-colors"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={toggleVoiceSearch}
            title="Voice Search (Google Speech)"
            aria-label="Search by voice"
            className={`px-2.5 h-full flex items-center justify-center transition-colors ${
              listening
                ? 'text-orange-600 bg-orange-50'
                : 'text-neutral-500 hover:text-neutral-950'
            }`}
          >
            {listening ? <MicOff className="w-4 h-4 animate-pulse" /> : <Mic className="w-4 h-4" />}
          </button>
          <button
            type="submit"
            aria-label="Search"
            className="w-11 h-full bg-neutral-950 text-white flex items-center justify-center hover:bg-neutral-800 transition-colors shrink-0"
          >
            <Search className="w-4 h-4" />
          </button>
        </form>

        {/* Right Icon Actions */}
        <div className="flex items-center gap-3 sm:gap-4 shrink-0">
          <button
            onClick={() => {
              if (customer) {
                navigateTo('account', { accountTab: 'profile' });
              } else if (seller?.role === 'seller') {
                navigateTo('seller', { sellerTab: 'profile' });
              } else {
                navigateTo('customer-login', { accountTab: 'profile' });
              }
            }}
            data-tour="account-btn"
            className="flex items-center gap-1.5 p-1.5 text-neutral-800 hover:text-neutral-950 transition-colors"
            title={
              customer
                ? `Account (${customer.screenName || customer.firstName})`
                : seller?.role === 'seller'
                ? `Seller Profile (${seller.storeName || seller.screenName || seller.firstName || 'Seller'})`
                : 'Sign In / Register'
            }
            aria-label="Account"
          >
            <User className="w-5 h-5 stroke-[1.7]" />
            {(customer || seller?.role === 'seller') && (
              <span className="hidden lg:inline text-xs font-medium max-w-[100px] truncate">
                {customer
                  ? customer.screenName || customer.firstName
                  : seller.screenName || seller.firstName || seller.storeName || 'Seller'}
              </span>
            )}
          </button>

          <button
            onClick={() => setCartOpen(true)}
            data-tour="cart-btn"
            className="flex items-center gap-1 p-1.5 text-neutral-800 hover:text-neutral-950 transition-colors"
            aria-label="Open shopping bag"
          >
            <ShoppingCart className="w-5 h-5 stroke-[1.7]" />
            <span className="text-xs font-semibold tabular-nums">{cartCount}</span>
          </button>

          <button
            onClick={() => navigateTo(customer ? 'account' : 'customer-login', { accountTab: 'wishlist' })}
            data-tour="wishlist-btn"
            data-cursor-theme={wishlistIds.length > 0 ? 'liked' : undefined}
            className="flex items-center gap-1 p-1.5 text-neutral-800 hover:text-neutral-950 transition-colors"
            aria-label={`Wishlist (${wishlistIds.length > 5 ? '5+' : wishlistIds.length})`}
          >
            <Heart className="w-5 h-5 stroke-[1.7]" />
            <span className="text-xs font-semibold tabular-nums">
              {wishlistIds.length > 5 ? '5+' : wishlistIds.length}
            </span>
          </button>

          <button
            onClick={() => setChatOpen(true)}
            data-tour="chat-btn"
            className="p-1.5 text-neutral-800 hover:text-neutral-950 transition-colors"
            title="SHINE Style Assistant"
            aria-label="Open style assistant chat"
          >
            <Headphones className="w-5 h-5 stroke-[1.7]" />
          </button>
        </div>
      </div>

      {/* Legacy Mobile Search removed — replaced by dedicated mobile header above */}

      {/* Row 2: Category Nav Strip */}
      <div
        className="border-t border-neutral-100 relative bg-white"
        onMouseLeave={closeMegaDelayed}
      >
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 h-10 flex items-center justify-between gap-4 overflow-x-auto no-scrollbar">
          <nav data-tour="categories-nav" className="flex items-center gap-5 sm:gap-7 text-[13px] font-medium text-neutral-700 shrink-0">
            <button
              onClick={() => setMegaOpen((o) => !o)}
              onMouseEnter={() => openMega(activeMegaCatId)}
              className={`flex items-center gap-1 whitespace-nowrap shrink-0 h-10 border-b-2 transition-colors ${
                megaOpen ? 'border-neutral-950 text-neutral-950' : 'border-transparent hover:text-neutral-950'
              }`}
            >
              Categories
              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${megaOpen ? 'rotate-180' : ''}`} />
            </button>

            <button
              onClick={() => openCategory('All')}
              className={`whitespace-nowrap shrink-0 h-10 border-b-2 transition-colors ${
                view === 'catalog' && catalogParams.category === 'All' && !catalogParams.q
                  ? 'border-neutral-950 text-neutral-950'
                  : 'border-transparent hover:text-neutral-950'
              }`}
            >
              All
            </button>

            {categories.map((cat) => (
              <button
                key={cat.id}
                onMouseEnter={() => openMega(cat.id)}
                onClick={() => {
                  setMegaOpen(false);
                  openCategory(cat.slug);
                }}
                className={`whitespace-nowrap shrink-0 h-10 border-b-2 transition-colors ${
                  view === 'catalog' && catalogParams.category === cat.slug
                    ? 'border-neutral-950 text-neutral-950'
                    : 'border-transparent hover:text-neutral-950'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </nav>
        </div>

        {/* Mega Menu Dropdown (matching user screenshot) */}
        {megaOpen && activeMegaCat && (
          <div
            onMouseEnter={() => clearTimeout(megaTimerRef.current)}
            onMouseLeave={closeMegaDelayed}
            className="hidden md:block absolute left-0 right-0 top-full bg-white border-b border-neutral-200 shadow-2xl z-40 animate-shine-fade"
          >
            <div className="max-w-[1440px] mx-auto px-6 lg:px-10 py-6 grid grid-cols-[200px_1fr] gap-8 min-h-[300px]">
              {/* Left Category Rail */}
              <div className="border-r border-neutral-100 pr-4 space-y-1">
                <button
                  onClick={() => {
                    setMegaOpen(false);
                    openCategory('All');
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-100 transition-colors"
                >
                  <span>All</span>
                  <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    onMouseEnter={() => setActiveMegaCatId(cat.id)}
                    onClick={() => {
                      setMegaOpen(false);
                      openCategory(cat.slug);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 text-sm transition-colors ${
                      activeMegaCatId === cat.id
                        ? 'bg-neutral-100 text-neutral-950 font-semibold'
                        : 'text-neutral-700 hover:bg-neutral-50'
                    }`}
                  >
                    <span>{cat.name}</span>
                    <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                  </button>
                ))}
              </div>

              {/* Right Thumbnail Groups */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 max-h-[360px] overflow-y-auto pr-2">
                {Array.isArray(activeMegaCat.groups) && activeMegaCat.groups.length > 0 ? (
                  activeMegaCat.groups.map((grp, idx) => (
                    <div key={grp.title || idx}>
                      <h4 className={`text-xs font-bold tracking-wider uppercase mb-4 flex items-center gap-1.5 ${idx === 0 ? 'text-orange-600' : 'text-neutral-900'}`}>
                        {idx === 0 && <LayoutGrid className="w-3.5 h-3.5" />}
                        {grp.title}
                      </h4>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
                        {(grp.items || []).map((item) => (
                          <button
                            key={item.name}
                            onClick={() => {
                              setMegaOpen(false);
                              if (item.name === 'View all') {
                                openCategory(activeMegaCat.slug);
                              } else {
                                openSearch(item.query);
                              }
                            }}
                            className="group flex flex-col items-center gap-2 text-center"
                          >
                            <div className="w-16 h-16 rounded-full overflow-hidden bg-neutral-100 flex items-center justify-center ring-1 ring-neutral-200/70 group-hover:ring-neutral-950 transition-all">
                              {item.name === 'View all' ? (
                                <LayoutGrid className="w-5 h-5 text-neutral-700" />
                              ) : (
                                <SafeImage
                                  src={item.image}
                                  alt={item.name}
                                  width={200}
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  style={item.imageStyle}
                                />
                              )}
                            </div>
                            <span className="text-[11px] font-medium text-neutral-700 group-hover:text-neutral-950 leading-tight">
                              {item.name}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="col-span-full flex flex-col items-start justify-center py-8 gap-3">
                    <p className="text-sm font-semibold text-neutral-950">{activeMegaCat.name}</p>
                    <p className="text-xs text-neutral-500">Explore all available products in {activeMegaCat.name}.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setMegaOpen(false);
                        openCategory(activeMegaCat.slug);
                      }}
                      className="inline-flex items-center gap-2 px-5 py-2 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800 transition-colors"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      Browse {activeMegaCat.name}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      </div>
    </header>
  );
}
