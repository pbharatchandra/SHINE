import React, { useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import { resolveMediaUrl } from '../utils/api.js';

export default function SafeImage({
  src,
  alt = 'SHINE fashion item',
  className = '',
  style = {},
  imgClassName = '',
  loading = 'lazy',
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-neutral-100 via-neutral-50 to-neutral-200 text-neutral-400 ${className}`}
        aria-label={alt}
      >
        <ShoppingBag className="w-7 h-7 mb-2 stroke-[1.5]" />
        <span className="text-[11px] font-medium tracking-wider uppercase text-neutral-500">SHINE</span>
      </div>
    );
  }

  return (
    <img
      src={resolveMediaUrl(src)}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} ${imgClassName}`}
      style={style}
    />
  );
}
