import React, { useState, useEffect } from 'react';
import { ShoppingBag } from 'lucide-react';
import { resolveMediaUrl } from '../utils/api.js';
import { optimizeCloudinaryUrl, buildCloudinarySrcSet } from '../utils/imageCompression.js';

export default function SafeImage({
  src,
  alt = 'SHINE fashion item',
  className = '',
  style = {},
  imgClassName = '',
  loading = 'lazy',
  width = 800,
  srcSetWidths,
  sizes,
  optimize = true,
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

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

  const resolved = resolveMediaUrl(src);
  const finalSrc = optimize ? optimizeCloudinaryUrl(resolved, { width }) : resolved;
  const srcSet =
    optimize && Array.isArray(srcSetWidths) && srcSetWidths.length > 0
      ? buildCloudinarySrcSet(resolved, srcSetWidths)
      : undefined;

  return (
    <img
      src={finalSrc}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      alt={alt}
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} ${imgClassName}`}
      style={style}
    />
  );
}
