import React from 'react';
import { useStore } from '../context/StoreContext.jsx';

export default function NeedHelpButton() {
  const { view, chatOpen, cartOpen, setChatOpen } = useStore();

  // Hide when the assistant drawer or shopping bag is open, or inside seller views.
  if (chatOpen || cartOpen || view === 'seller' || view === 'seller-login') {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => setChatOpen(true)}
      data-tour="chat-btn"
      aria-label="Need Help? Open SHINE assistant"
      className="fixed bottom-[74px] md:bottom-6 right-4 md:right-6 z-[65] group flex items-center pl-5 pr-14 h-12 rounded-full bg-neutral-950 text-white shadow-[0_12px_28px_rgba(0,0,0,0.28)] border border-white/10 hover:bg-neutral-900 hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 cursor-pointer select-none"
    >
      <span className="font-display text-sm font-semibold tracking-tight whitespace-nowrap">
        Need Help!
      </span>

      {/* Floating minimalist helper badge peeking above the right side of the pill */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-1.5 -top-3.5 w-12 h-12 rounded-full bg-gradient-to-br from-orange-500 to-amber-400 border-2 border-white shadow-md flex items-center justify-center overflow-visible transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3"
      >
        <svg viewBox="0 0 48 48" className="w-11 h-11" fill="none" xmlns="http://www.w3.org/2000/svg">
          {/* Minimalist stylized concierge figure peeking out */}
          <path d="M12 41C12 33.8 17.4 29 24 29C30.6 29 36 33.8 36 41" fill="#171717" />
          <circle cx="24" cy="19.5" r="8.5" fill="#fff7ed" />
          <path d="M15.8 18.2C16.4 12.8 19.8 10 24.4 10C28.8 10 31.8 12.8 32.3 18C30.1 15.6 27.2 14.5 23.6 14.8C20.4 15.1 17.9 16.3 15.8 18.2Z" fill="#171717" />
          <circle cx="21" cy="20.2" r="1.2" fill="#171717" />
          <circle cx="27" cy="20.2" r="1.2" fill="#171717" />
          <path d="M21 23.8C22.2 25.1 25.8 25.1 27 23.8" stroke="#171717" strokeWidth="1.5" strokeLinecap="round" />
          {/* Friendly speech sparkle */}
          <path d="M35.5 9.5L36.5 12.2L39.2 13.2L36.5 14.2L35.5 16.9L34.5 14.2L31.8 13.2L34.5 12.2L35.5 9.5Z" fill="#ffffff" />
        </svg>
      </span>
    </button>
  );
}
