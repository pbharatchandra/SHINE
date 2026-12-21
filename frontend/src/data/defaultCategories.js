const ASSETS = {
  hero: '/src/assets/images/hero_campaign_brunch_1797663401997.jpg',
  denim: '/src/assets/images/product_women_denim_1797663402184.jpg',
  hoodie: '/src/assets/images/product_men_hoodie_1797663400264.jpg',
  ring: '/src/assets/images/product_silver_ring_1797663402426.jpg',
  dress: '/src/assets/images/product_women_dress_1797663401370.jpg',
  loafers: '/src/assets/images/product_black_loafers_1797663401511.jpg',
};

export const DEFAULT_CATEGORIES = [
  {
    id: 'women',
    name: 'Women',
    slug: 'Women',
    image: ASSETS.dress,
    imageStyle: { objectPosition: '50% 18%' },
    groups: [
      {
        title: 'NEW IN',
        items: [
          { name: 'View all', query: 'Women', image: ASSETS.hero, imageStyle: { objectPosition: '38% 20%' } },
          { name: 'Dresses', query: 'Dresses', image: ASSETS.dress, imageStyle: { objectPosition: '50% 20%' } },
          { name: 'Tops & Shirts', query: 'Tops', image: ASSETS.hero, imageStyle: { objectPosition: '42% 25%' } },
          { name: 'Jeans & Jeggings', query: 'Jeans', image: ASSETS.denim, imageStyle: { objectPosition: '50% 55%' } },
          { name: 'Co-ords', query: 'Co-ords', image: ASSETS.dress, imageStyle: { objectPosition: '50% 42%', filter: 'contrast(1.04) saturate(0.92)' } },
          { name: 'Bags', query: 'Accessories', image: ASSETS.dress, imageStyle: { objectPosition: '66% 52%', transform: 'scale(1.6)' } },
        ],
      },
      {
        title: 'DENIM & BOTTOMS',
        items: [
          { name: 'Wide Leg Jeans', query: 'Wide Leg', image: ASSETS.denim, imageStyle: { objectPosition: '50% 62%' } },
          { name: 'High Waist Denim', query: 'High Waist', image: ASSETS.denim, imageStyle: { objectPosition: '50% 48%', filter: 'brightness(0.94) saturate(1.1)' } },
          { name: 'Tailored Trousers', query: 'Trousers', image: ASSETS.hero, imageStyle: { objectPosition: '42% 65%' } },
        ],
      },
      {
        title: 'OCCASIONWEAR',
        items: [
          { name: 'Satin Slip Dresses', query: 'Slip Dress', image: ASSETS.dress, imageStyle: { objectPosition: '50% 35%' } },
          { name: 'Evening Blazers', query: 'Blazer', image: ASSETS.dress, imageStyle: { objectPosition: '50% 24%', filter: 'brightness(0.92)' } },
        ],
      },
    ],
  },
  {
    id: 'men',
    name: 'Men',
    slug: 'Men',
    image: ASSETS.hoodie,
    imageStyle: { objectPosition: '50% 18%' },
    groups: [
      {
        title: 'NEW IN',
        items: [
          { name: 'View all', query: 'Men', image: ASSETS.hoodie, imageStyle: { objectPosition: '50% 20%' } },
          { name: 'T-Shirts', query: 'T-Shirt', image: ASSETS.hero, imageStyle: { objectPosition: '62% 24%' } },
          { name: 'Shirts', query: 'Shirt', image: ASSETS.hero, imageStyle: { objectPosition: '60% 26%' } },
          { name: 'Denims', query: 'Men Jeans', image: ASSETS.hoodie, imageStyle: { objectPosition: '50% 68%' } },
          { name: 'Hoodies', query: 'Hoodie', image: ASSETS.hoodie, imageStyle: { objectPosition: '50% 28%' } },
          { name: 'Trousers', query: 'Linen', image: ASSETS.hero, imageStyle: { objectPosition: '60% 68%' } },
        ],
      },
      {
        title: 'STREETWEAR ESSENTIALS',
        items: [
          { name: 'Oversized Hoodies', query: 'Oversized', image: ASSETS.hoodie, imageStyle: { objectPosition: '50% 26%' } },
          { name: 'Cargo & Relaxed', query: 'Cargo', image: ASSETS.hero, imageStyle: { objectPosition: '42% 62%' } },
          { name: 'Linen Shirts', query: 'Linen', image: ASSETS.hero, imageStyle: { objectPosition: '60% 28%' } },
        ],
      },
    ],
  },
  {
    id: 'footwear',
    name: 'Footwear',
    slug: 'Footwear',
    image: ASSETS.loafers,
    imageStyle: { objectPosition: '50% 50%' },
    groups: [
      {
        title: 'TRENDING FOOTWEAR',
        items: [
          { name: 'Platform Loafers', query: 'Loafers', image: ASSETS.loafers, imageStyle: { objectPosition: '42% 56%' } },
          { name: 'Chunky Flats', query: 'Footwear', image: ASSETS.loafers, imageStyle: { objectPosition: '65% 42%', filter: 'contrast(1.06)' } },
          { name: 'Minimal Sneakers', query: 'Sneakers', image: ASSETS.denim, imageStyle: { objectPosition: '55% 92%' } },
        ],
      },
    ],
  },
  {
    id: 'jewellery',
    name: 'Jewellery',
    slug: 'Jewellery',
    image: ASSETS.ring,
    imageStyle: { objectPosition: '50% 50%' },
    groups: [
      {
        title: 'FASHION JEWELLERY',
        items: [
          { name: 'Statement Rings', query: 'Ring', image: ASSETS.ring, imageStyle: { objectPosition: '50% 50%' } },
          { name: 'Silver Pieces', query: 'Silver', image: ASSETS.ring, imageStyle: { objectPosition: '48% 52%', filter: 'saturate(0.4) contrast(1.1)' } },
          { name: 'Gold Tone Sets', query: 'Gold', image: ASSETS.ring, imageStyle: { objectPosition: '52% 48%', filter: 'sepia(0.45) saturate(1.4)' } },
        ],
      },
    ],
  },
  {
    id: 'accessories',
    name: 'Accessories',
    slug: 'Accessories',
    image: ASSETS.hero,
    imageStyle: { objectPosition: '60% 25%' },
    groups: [
      {
        title: 'DAILY ACCENTS',
        items: [
          { name: 'Structured Bags', query: 'Accessories', image: ASSETS.dress, imageStyle: { objectPosition: '66% 52%' } },
          { name: 'Minimalist Chains', query: 'Chain', image: ASSETS.ring, imageStyle: { objectPosition: '48% 50%', filter: 'brightness(1.05)' } },
          { name: 'Belts & More', query: 'Belt', image: ASSETS.denim, imageStyle: { objectPosition: '50% 42%' } },
        ],
      },
    ],
  },
];

/**
 * Merges live backend categories (from Django or preview server) with the default
 * storefront mega-menu taxonomy so Women, Men, Footwear, Jewellery, and Accessories
 * always render with full subcategory thumbnails even when PostgreSQL has few/no rows.
 * Any extra custom categories added in Django Admin are appended right after.
 */
export function mergeCategoriesWithDefaults(apiCategories = []) {
  const byKey = new Map();
  (Array.isArray(apiCategories) ? apiCategories : []).forEach((cat) => {
    if (!cat) return;
    const key = String(cat.slug || cat.name || '').trim().toLowerCase();
    if (key) byKey.set(key, cat);
  });

  const merged = DEFAULT_CATEGORIES.map((def) => {
    const match =
      byKey.get(String(def.slug).toLowerCase()) ||
      byKey.get(String(def.name).toLowerCase());
    if (!match) return def;
    byKey.delete(String(def.slug).toLowerCase());
    byKey.delete(String(def.name).toLowerCase());
    const hasGroups = Array.isArray(match.groups) && match.groups.length > 0;
    return {
      ...def,
      ...match,
      slug: match.slug || def.slug,
      name: match.name || def.name,
      image: match.image || match.imageUrl || def.image,
      imageStyle: match.imageStyle || def.imageStyle,
      groups: hasGroups ? match.groups : def.groups,
    };
  });

  // Append any custom categories created in Django Admin that aren't in defaults.
  const seenExtras = new Set();
  for (const extra of byKey.values()) {
    const k = String(extra.id || extra.slug || extra.name).toLowerCase();
    if (seenExtras.has(k)) continue;
    seenExtras.add(k);
    merged.push({
      ...extra,
      groups: Array.isArray(extra.groups) ? extra.groups : [],
    });
  }

  return merged;
}
