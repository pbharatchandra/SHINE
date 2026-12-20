import React, { useEffect, useState, useCallback, useLayoutEffect } from 'react';
import { X, ArrowLeft, ArrowRight } from 'lucide-react';
import { useStore } from '../context/StoreContext.jsx';

const CUSTOMER_STEPS = [
  {
    id: 'welcome',
    target: null,
    title: 'Welcome to SHINE',
    body: 'Let us take 20 seconds to show you around voice search, categories, shopping bag, and your style assistant. You can skip anytime.',
  },
  {
    id: 'search',
    target: '[data-tour="search-voice"]',
    title: 'Search & Voice Input',
    body: 'Type what you are looking for, or tap the microphone icon to search hands-free using Google Voice Search.',
  },
  {
    id: 'categories',
    target: '[data-tour="categories-nav"]',
    title: 'Browse Categories',
    body: 'Hover over Categories or pick Women, Men, Footwear, Jewellery, or Accessories to filter styles fast.',
  },
  {
    id: 'cart-wishlist',
    target: '[data-tour="cart-btn"]',
    title: 'Bag & Quick Checkout',
    body: 'Open your shopping bag to apply coupons like SGZ2112 or SHINE10, review free shipping over ₹799, and check out securely.',
  },
  {
    id: 'wishlist',
    target: '[data-tour="wishlist-btn"]',
    title: 'Saved Wishlist',
    body: 'Tap the heart on any item to save favorites here so you can compare looks or add them to your bag later.',
  },
  {
    id: 'assistant',
    target: '[data-tour="chat-btn"]',
    title: 'Style Assistant Chat',
    body: 'Need outfit ideas, size help, or order updates? Open the SHINE Style Assistant anytime for instant recommendations.',
  },
  {
    id: 'account',
    target: '[data-tour="account-btn"]',
    title: 'Your Account & Tour Replay',
    body: 'Track orders, manage addresses, cancel for automatic refunds, or replay this tour anytime right from My Account.',
  },
];

const SELLER_STEPS = [
  {
    id: 'seller-welcome',
    target: null,
    title: 'Welcome to SHINE Seller Portal',
    body: 'You have full control over catalog items, hover GIF/video previews, live orders, refunds, and stock tracking. Skip anytime.',
  },
  {
    id: 'seller-nav',
    target: '[data-tour="account-btn"]',
    title: 'Switch Between Storefront & Account',
    body: 'Use the top bar icons anytime to preview the customer storefront or return to your seller controls.',
  },
  {
    id: 'seller-sound',
    target: null,
    title: 'Notification Chimes',
    body: 'You can turn subtle audio chimes on or off anytime inside My Account → Settings or the Seller Portal sidebar.',
  },
];

function getVisibleTargetRect(selector) {
  if (!selector || typeof document === 'undefined') return null;
  const nodes = document.querySelectorAll(selector);
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return rect;
    }
  }
  return null;
}

export default function GuidedTour() {
  const { tourState, finishTour } = useStore();
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState(null);
  const [vp, setVp] = useState({ width: 1280, height: 720 });

  const steps = tourState.role === 'seller' ? SELLER_STEPS : CUSTOMER_STEPS;
  const step = steps[stepIdx] || steps[0];

  useEffect(() => {
    if (tourState.open) {
      setStepIdx(0);
    }
  }, [tourState.open, tourState.role]);

  const measure = useCallback(() => {
    if (!tourState.open) return;
    setVp({ width: window.innerWidth, height: window.innerHeight });
    const found = getVisibleTargetRect(step?.target);
    if (found) {
      const pad = 6;
      setRect({
        top: Math.max(4, found.top - pad),
        left: Math.max(4, found.left - pad),
        width: Math.min(window.innerWidth - 8, found.width + pad * 2),
        height: Math.min(window.innerHeight - 8, found.height + pad * 2),
      });
    } else {
      setRect(null);
    }
  }, [tourState.open, step?.target]);

  useLayoutEffect(() => {
    if (!tourState.open) return undefined;
    measure();
    const timer = window.setTimeout(measure, 120);
    window.addEventListener('resize', measure, { passive: true });
    window.addEventListener('scroll', measure, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
    };
  }, [tourState.open, stepIdx, measure]);

  useEffect(() => {
    if (!tourState.open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        finishTour(true);
      } else if (e.key === 'ArrowRight') {
        if (stepIdx < steps.length - 1) setStepIdx((i) => i + 1);
        else finishTour(false);
      } else if (e.key === 'ArrowLeft' && stepIdx > 0) {
        setStepIdx((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tourState.open, stepIdx, steps.length, finishTour]);

  if (!tourState.open) return null;

  const isFirst = stepIdx === 0;
  const isLast = stepIdx === steps.length - 1;
  const progressPct = ((stepIdx + 1) / steps.length) * 100;

  // Smart tooltip card placement below/above spotlight, or centered when no target
  const cardWidth = Math.min(340, vp.width - 32);
  let cardStyle;
  if (rect) {
    const spaceBelow = vp.height - (rect.top + rect.height);
    const placeAbove = spaceBelow < 210 && rect.top > 200;
    const rawLeft = rect.left + rect.width / 2 - cardWidth / 2;
    const clampedLeft = Math.max(16, Math.min(vp.width - cardWidth - 16, rawLeft));
    cardStyle = {
      width: `${cardWidth}px`,
      left: `${clampedLeft}px`,
      ...(placeAbove
        ? { bottom: `${Math.max(16, vp.height - rect.top + 14)}px` }
        : { top: `${Math.min(vp.height - 200, rect.top + rect.height + 14)}px` }),
    };
  }

  return (
    <div
      className="fixed inset-0 z-[150]"
      role="dialog"
      aria-modal="true"
      aria-label="SHINE guided tour"
    >
      {/* Dimmed backdrop or crisp cutout spotlight */}
      {rect ? (
        <div
          aria-hidden="true"
          className="fixed pointer-events-none border-[1.5px] border-white transition-all duration-200 ease-out"
          style={{
            top: `${rect.top}px`,
            left: `${rect.left}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            boxShadow: '0 0 0 9999px rgba(10, 10, 10, 0.52)',
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          className="fixed inset-0 bg-neutral-950/55 backdrop-blur-[2px]"
          onClick={() => finishTour(true)}
        />
      )}

      {/* Click-outside to skip when spotlight is active */}
      {rect && (
        <button
          type="button"
          aria-label="Skip tour"
          onClick={() => finishTour(true)}
          className="fixed inset-0 w-full h-full bg-transparent cursor-default"
        />
      )}

      {/* Tooltip Card */}
      <div
        className={`fixed z-[151] bg-white border border-neutral-950 shadow-2xl p-5 animate-shine-scale ${
          rect ? '' : 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-32px)] max-w-[380px]'
        }`}
        style={rect ? cardStyle : undefined}
      >
        <div className="flex items-start justify-between gap-3 mb-2.5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-neutral-500 tabular-nums">
              Quick Tour · {stepIdx + 1} / {steps.length}
            </p>
            <h2 className="font-display text-[15px] font-bold text-neutral-950 mt-0.5 leading-snug">
              {step.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => finishTour(true)}
            aria-label="Skip tour"
            className="p-1 text-neutral-400 hover:text-neutral-950 transition-colors shrink-0 -mt-1 -mr-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-neutral-600 mb-4">
          {step.body}
        </p>

        {/* Progress bar */}
        <div className="h-[2px] w-full bg-neutral-200 mb-4 overflow-hidden">
          <div
            className="h-full bg-neutral-950 transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => finishTour(true)}
            className="text-[11px] font-medium text-neutral-500 hover:text-neutral-950 underline underline-offset-2"
          >
            Skip tour
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 border border-neutral-300 text-xs font-medium text-neutral-800 hover:border-neutral-950 transition-colors"
              >
                <ArrowLeft className="w-3 h-3" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) finishTour(false);
                else setStepIdx((i) => i + 1);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800 transition-colors"
            >
              {isLast ? (tourState.role === 'seller' ? 'Open Dashboard' : 'Start Shopping') : 'Next'}
              {!isLast && <ArrowRight className="w-3 h-3" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
