import React, { useState } from 'react';
import { useStore } from '../context/StoreContext.jsx';

const LOCAL_GIF_SRC = '/assets/shine-loader.gif';
const FALLBACK_PNG_SRC = '/assets/shine-logo.png';

export default function LoadingOverlay() {
  const { booting, routeLoading } = useStore();
  const [gifFailed, setGifFailed] = useState(false);

  if (!booting && !routeLoading) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-white/70 backdrop-blur-md transition-opacity duration-300"
      role="status"
      aria-live="polite"
      aria-label="Loading SHINE"
    >
      <div className="flex flex-col items-center gap-4 px-6 py-5 animate-shine-scale">
        <img
          src={gifFailed ? FALLBACK_PNG_SRC : LOCAL_GIF_SRC}
          alt="SHINE"
          onError={() => setGifFailed(true)}
          className="h-10 sm:h-12 w-auto object-contain select-none bg-transparent"
        />
        <div className="w-32 h-[2px] bg-neutral-200 overflow-hidden rounded-full">
          <div className="w-14 h-full bg-neutral-950 animate-shine-loader-bar" />
        </div>
        <p className="text-[11px] tracking-[0.16em] text-neutral-500 uppercase">
          Curating your style edit
        </p>
      </div>
    </div>
  );
}
