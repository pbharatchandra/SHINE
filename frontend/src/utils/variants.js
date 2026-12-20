/**
 * Shared helpers to work seamlessly with per-color product variants
 * while keeping full backwards compatibility for legacy single-price products.
 */
export function normalizeColorVariants(product) {
  if (!product) return [];

  if (Array.isArray(product.colorVariants) && product.colorVariants.length > 0) {
    const cleaned = product.colorVariants
      .filter((v) => v && String(v.name || '').trim())
      .map((v) => {
        const price = Math.max(1, Number(v.price ?? product.price ?? 1));
        const mrpRaw = Number(v.mrp ?? product.mrp ?? price);
        const mrp = mrpRaw >= price ? mrpRaw : price;
        const stockCount = Math.max(0, Math.round(Number(v.stockCount ?? 0)));
        const imgs = Array.isArray(v.images)
          ? v.images
              .map((im) => {
                if (typeof im === 'string') return { url: im.trim(), style: {} };
                const url = String(im?.url || '').trim();
                const publicId = typeof im?.publicId === 'string' && im.publicId.trim() ? im.publicId.trim() : '';
                return {
                  url,
                  style: im?.style || {},
                  ...(publicId ? { publicId } : {}),
                };
              })
              .filter((im) => im.url)
          : [];
        return {
          name: String(v.name).trim(),
          price,
          mrp,
          stockCount,
          images: imgs,
          isDefault: Boolean(v.isDefault),
        };
      });

    if (cleaned.length > 0 && !cleaned.some((v) => v.isDefault)) {
      cleaned[0].isDefault = true;
    }
    return cleaned;
  }

  // Fallback for legacy products without structured colorVariants
  const colors =
    Array.isArray(product.colors) && product.colors.length > 0
      ? product.colors.map((c) => String(c).trim()).filter(Boolean)
      : ['Standard'];
  const defaultColor = product.selectedColorDefault || colors[0];
  const baseImages = Array.isArray(product.images) ? product.images : [];
  const totalStock = Math.max(0, Math.round(Number(product.stockCount ?? 0)));
  const perColor = Math.floor(totalStock / colors.length);
  const remainder = totalStock - perColor * colors.length;

  return colors.map((colorName, idx) => ({
    name: colorName,
    price: Math.max(1, Number(product.price ?? 1)),
    mrp: Math.max(Number(product.price ?? 1), Number(product.mrp ?? product.price ?? 1)),
    stockCount: idx === 0 ? totalStock : perColor + (idx < remainder ? 1 : 0),
    images: idx === 0 ? baseImages : baseImages.slice(0, 1),
    isDefault: colorName.toLowerCase() === String(defaultColor).toLowerCase() || (idx === 0 && !colors.some((c) => c.toLowerCase() === String(defaultColor).toLowerCase())),
  }));
}

export function getColorVariant(product, colorName) {
  const variants = normalizeColorVariants(product);
  if (!variants.length) return null;
  if (colorName) {
    const needle = String(colorName).trim().toLowerCase();
    const match = variants.find((v) => v.name.toLowerCase() === needle);
    if (match) return match;
  }
  return variants.find((v) => v.isDefault) || variants[0];
}

export function getPriceRange(product) {
  const variants = normalizeColorVariants(product);
  if (!variants.length) {
    const p = Number(product?.price || 0);
    return { minPrice: p, maxPrice: p, hasRange: false, defaultVariant: null };
  }
  const prices = variants.map((v) => Number(v.price || 0));
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const defaultVariant = variants.find((v) => v.isDefault) || variants[0];
  return {
    minPrice,
    maxPrice,
    hasRange: maxPrice > minPrice,
    defaultVariant,
  };
}
