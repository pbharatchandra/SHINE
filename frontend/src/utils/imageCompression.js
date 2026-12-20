import imageCompression from 'browser-image-compression';

export const MAX_IMAGE_BYTES = 1024 * 1024; // Strict 1 MB limit before upload
export const MAX_PREVIEW_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB limit for hover GIFs/videos
const TARGET_MAX_MB = 0.88; // Leave headroom for base64 / container overhead

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses any JPG/PNG/WEBP image strictly under 1 MB on the client
 * using browser-image-compression before sending it to the server/Cloudinary.
 */
export async function compressImageUnder1MB(file, { maxWidthOrHeight = 1600 } = {}) {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!file || !allowed.includes(file.type)) {
    throw new Error('Please select a JPG, PNG, or WEBP image.');
  }

  const originalSize = file.size;
  let compressed = await imageCompression(file, {
    maxSizeMB: TARGET_MAX_MB,
    maxWidthOrHeight,
    useWebWorker: true,
    initialQuality: 0.82,
    fileType: file.type === 'image/png' && originalSize > MAX_IMAGE_BYTES ? 'image/jpeg' : file.type,
  });

  // Second pass safety net if a very noisy image is still >= 1 MB
  if (compressed.size >= MAX_IMAGE_BYTES) {
    compressed = await imageCompression(compressed, {
      maxSizeMB: 0.65,
      maxWidthOrHeight: Math.min(maxWidthOrHeight, 1280),
      useWebWorker: true,
      initialQuality: 0.68,
      fileType: 'image/jpeg',
    });
  }

  if (compressed.size > MAX_IMAGE_BYTES) {
    throw new Error(`Could not compress "${file.name}" under 1 MB. Please pick a smaller image.`);
  }

  const dataUrl = await fileToDataUrl(compressed);
  return {
    file: compressed,
    dataUrl,
    originalSize,
    compressedSize: compressed.size,
    name: file.name,
  };
}

export async function compressReviewImage(file) {
  return compressImageUnder1MB(file, { maxWidthOrHeight: 1600 });
}

export function isCloudinaryUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
}

function hasExistingCloudinaryTransform(afterUpload) {
  if (!afterUpload) return false;
  const firstSegment = afterUpload.split('/')[0] || '';
  if (!firstSegment || /^v\d+$/.test(firstSegment)) return false;
  return firstSegment.includes(',') || /^(?:f|q|w|h|c|ar|dpr|e|g)_/.test(firstSegment);
}

/**
 * Safely injects Cloudinary delivery optimizations (f_auto, q_auto, c_limit, w_<N>)
 * into https://res.cloudinary.com/.../image/upload/... URLs without double-transforming.
 */
export function optimizeCloudinaryUrl(
  url,
  { width, quality = 'auto', format = 'auto', crop = 'limit' } = {}
) {
  if (!isCloudinaryUrl(url)) return url;
  try {
    const parsed = new URL(url);
    const marker = '/image/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return url;

    const prefix = parsed.pathname.slice(0, idx + marker.length);
    const rest = parsed.pathname.slice(idx + marker.length);
    if (!rest || hasExistingCloudinaryTransform(rest)) return url;

    const transforms = [];
    if (format) transforms.push(`f_${format}`);
    if (quality) transforms.push(`q_${quality}`);
    const numericWidth = Math.round(Number(width));
    if (Number.isFinite(numericWidth) && numericWidth > 0) {
      const safeWidth = Math.max(64, Math.min(2400, numericWidth));
      if (crop) transforms.push(`c_${crop}`);
      transforms.push(`w_${safeWidth}`);
    }
    if (!transforms.length) return url;

    parsed.pathname = `${prefix}${transforms.join(',')}/${rest}`;
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * Builds a responsive srcSet string for Cloudinary image URLs.
 */
export function buildCloudinarySrcSet(url, widths = []) {
  if (!isCloudinaryUrl(url) || !Array.isArray(widths) || widths.length === 0) return undefined;
  const cleanWidths = Array.from(
    new Set(widths.map((w) => Math.round(Number(w))).filter((w) => Number.isFinite(w) && w >= 64 && w <= 2400))
  ).sort((a, b) => a - b);
  if (!cleanWidths.length) return undefined;

  const entries = cleanWidths.map((w) => `${optimizeCloudinaryUrl(url, { width: w })} ${w}w`);
  return entries.join(', ');
}

/**
 * Safely injects Cloudinary delivery optimizations for hover preview videos
 * (https://res.cloudinary.com/.../video/upload/...).
 */
export function optimizeCloudinaryVideoUrl(url, { width = 720, quality = 'auto', format = 'auto' } = {}) {
  if (!isCloudinaryUrl(url)) return url;
  try {
    const parsed = new URL(url);
    const marker = '/video/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return url;

    const prefix = parsed.pathname.slice(0, idx + marker.length);
    const rest = parsed.pathname.slice(idx + marker.length);
    if (!rest || hasExistingCloudinaryTransform(rest)) return url;

    const transforms = [];
    if (format) transforms.push(`f_${format}`);
    if (quality) transforms.push(`q_${quality}`);
    const numericWidth = Math.round(Number(width));
    if (Number.isFinite(numericWidth) && numericWidth > 0) {
      transforms.push('c_limit', `w_${Math.max(160, Math.min(1920, numericWidth))}`);
    }
    if (!transforms.length) return url;

    parsed.pathname = `${prefix}${transforms.join(',')}/${rest}`;
    return parsed.toString();
  } catch {
    return url;
  }
}
