import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { INITIAL_STORE_STATE, HERO_SLIDES } from './seedData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FRONTEND_DIR = path.resolve(__dirname, '../../frontend');
const DATA_FILE = path.resolve(__dirname, 'store.json');
const PORT = Number(process.env.PORT || 3000);
const DEMO_OTP = '1234';

// Shared Gemini client initialized strictly server-side
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function clone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

function getErrMessage(err: unknown, fallback = 'Unexpected server error'): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err && 'message' in err) return String((err as { message: unknown }).message);
  return fallback;
}

function loadStore(): any {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
      if (parsed && Array.isArray(parsed.products)) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Could not read store.json, starting from seed data:', getErrMessage(err));
  }
  const initial = clone(INITIAL_STORE_STATE);
  saveStore(initial);
  return initial;
}

function saveStore(state: any): void {
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist store.json:', getErrMessage(err));
  }
}

let store: any = loadStore();
if (!Array.isArray(store.reviews)) {
  store.reviews = clone((INITIAL_STORE_STATE as any).reviews || []);
  saveStore(store);
}
if (!store.carts || typeof store.carts !== 'object' || Array.isArray(store.carts)) {
  store.carts = {};
  saveStore(store);
}
if (!store.wishlists || typeof store.wishlists !== 'object' || Array.isArray(store.wishlists)) {
  store.wishlists = {};
  saveStore(store);
}

// ── Signed Session Auth Helpers (HttpOnly cookie + in-memory Bearer token) ──
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60; // 7 days
const CUSTOMER_COOKIE = 'shine_session';
const SELLER_COOKIE = 'shine_seller_session';

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 ? '='.repeat(4 - (normalized.length % 4)) : '';
  return Buffer.from(normalized + pad, 'base64').toString('utf-8');
}

function signSessionToken(user: { id: string; role: string }): string {
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: String(user.id),
      role: String(user.role),
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC,
    })
  );
  const sig = base64UrlEncode(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string | undefined | null): { sub: string; role: string } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = base64UrlEncode(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const decoded = JSON.parse(base64UrlDecode(payload));
    if (!decoded?.sub || !decoded?.exp || Number(decoded.exp) < Math.floor(Date.now() / 1000)) return null;
    return { sub: String(decoded.sub), role: String(decoded.role || 'customer') };
  } catch {
    return null;
  }
}

function parseCookies(req: express.Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function setSessionCookie(res: express.Response, role: string, token: string): void {
  const name = role === 'seller' ? SELLER_COOKIE : CUSTOMER_COOKIE;
  res.append(
    'Set-Cookie',
    `${name}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}`
  );
}

function clearSessionCookie(res: express.Response, role?: string): void {
  const names =
    role === 'seller'
      ? [SELLER_COOKIE]
      : role === 'customer'
      ? [CUSTOMER_COOKIE]
      : [CUSTOMER_COOKIE, SELLER_COOKIE];
  for (const name of names) {
    res.append(
      'Set-Cookie',
      `${name}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`
    );
  }
}

function isSafeMutationOrigin(req: express.Request): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  if (req.headers['x-requested-with']) return true;
  const origin = String(req.headers.origin || req.headers.referer || '');
  if (!origin) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function resolveUserFromToken(token: string | undefined | null) {
  const decoded = verifySessionToken(token);
  if (!decoded) return null;
  const user = (store.users || []).find((u: any) => String(u.id) === decoded.sub && u.role === decoded.role);
  return user || null;
}

function getAuthenticatedUser(req: express.Request, preferRole?: 'customer' | 'seller') {
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    const user = resolveUserFromToken(token);
    if (user) return { user, viaCookie: false };
    return { user: null, viaCookie: false };
  }
  const cookies = parseCookies(req);
  if (preferRole === 'seller') {
    return { user: resolveUserFromToken(cookies[SELLER_COOKIE]), viaCookie: true };
  }
  if (preferRole === 'customer') {
    return { user: resolveUserFromToken(cookies[CUSTOMER_COOKIE]), viaCookie: true };
  }
  const cust = resolveUserFromToken(cookies[CUSTOMER_COOKIE]);
  if (cust) return { user: cust, viaCookie: true };
  const sell = resolveUserFromToken(cookies[SELLER_COOKIE]);
  if (sell) return { user: sell, viaCookie: true };
  return { user: null, viaCookie: false };
}

function requireAuth(preferRole?: 'customer' | 'seller'): express.RequestHandler {
  return (req, res, next) => {
    const { user, viaCookie } = getAuthenticatedUser(req, preferRole);
    if (!user) {
      return res.status(401).json({ error: 'Please sign in to continue.' });
    }
    if (viaCookie && !isSafeMutationOrigin(req)) {
      return res.status(403).json({ error: 'Cross-site request blocked.' });
    }
    (req as any).authUser = user;
    next();
  };
}

const requireSeller: express.RequestHandler = (req, res, next) => {
  const { user, viaCookie } = getAuthenticatedUser(req, 'seller');
  if (!user) {
    return res.status(401).json({ error: 'Please sign in as an authorized seller.' });
  }
  if (viaCookie && !isSafeMutationOrigin(req)) {
    return res.status(403).json({ error: 'Cross-site request blocked.' });
  }
  if (user.role !== 'seller') {
    return res.status(403).json({ error: 'Seller authorization required.' });
  }
  (req as any).authUser = user;
  next();
};

function generateOrderId(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  let candidate = '';
  do {
    candidate = `ORD-${y}${m}${d}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  } while ((store.orders || []).some((o: any) => o.id === candidate));
  return candidate;
}

function sanitizeWishlistIds(rawIds: any[]): string[] {
  if (!Array.isArray(rawIds)) return [];
  const validIds = new Set((store.products || []).map((p: any) => String(p.id)));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of rawIds) {
    const pid = String(id || '').trim();
    if (!pid || seen.has(pid) || !validIds.has(pid)) continue;
    seen.add(pid);
    out.push(pid);
  }
  return out;
}

// Keep review like/dislike counts strictly derived from real voter arrays in store.json
{
  let normalized = false;
  for (const r of store.reviews || []) {
    const up = Array.isArray(r.helpfulVoters) ? Array.from(new Set(r.helpfulVoters.map(String))) : [];
    const down = Array.isArray(r.notHelpfulVoters)
      ? Array.from(new Set(r.notHelpfulVoters.map(String))).filter((v) => !up.includes(v))
      : [];
    if (
      !Array.isArray(r.helpfulVoters) ||
      !Array.isArray(r.notHelpfulVoters) ||
      r.helpfulVoters.length !== up.length ||
      r.notHelpfulVoters.length !== down.length ||
      Number(r.helpfulCount || 0) !== up.length ||
      Number(r.notHelpfulCount || 0) !== down.length
    ) {
      r.helpfulVoters = up;
      r.notHelpfulVoters = down;
      r.helpfulCount = up.length;
      r.notHelpfulCount = down.length;
      normalized = true;
    }
  }
  if (normalized) saveStore(store);
}

const REVIEW_FEATURES = ['Colour', 'Comfort', 'Material Quality', 'Light Weight', 'True to Specs', 'Fit'];
const MAX_REVIEW_IMAGE_BYTES = 1024 * 1024; // 1 MB hard server cap for product & review photos
const MAX_PREVIEW_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB hard server cap for hover GIFs/videos
const CLOUDINARY_PUBLIC_ID_RE = /^shine\/(products|reviews|previews)\/[a-zA-Z0-9_\/-]+$/;

function getCloudinaryCreds() {
  const clean = (v?: string) => (v || '').trim().replace(/^["']|["']$/g, '');
  return {
    cloudName: clean(process.env.CLOUDINARY_CLOUD_NAME),
    apiKey: clean(process.env.CLOUDINARY_API_KEY),
    apiSecret: clean(process.env.CLOUDINARY_API_SECRET),
  };
}

function hasCloudinaryCreds() {
  const { cloudName, apiKey, apiSecret } = getCloudinaryCreds();
  return Boolean(cloudName && apiKey && apiSecret);
}

function sanitizeCloudinaryPublicId(id: unknown): string {
  const val = typeof id === 'string' ? id.trim() : '';
  return CLOUDINARY_PUBLIC_ID_RE.test(val) ? val : '';
}

function findEligibleOrder(userId: string, productId: string) {
  if (!userId || !productId) return null;
  return (
    store.orders.find(
      (o: any) =>
        o.userId === userId &&
        o.orderStatus !== 'CANCELLED' &&
        Array.isArray(o.items) &&
        o.items.some((it: any) => it.productId === productId)
    ) || null
  );
}

function isMatchingImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === 'image/png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (mime === 'image/webp') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

function isMatchingMediaMagicBytes(buf: Buffer, mime: string): boolean {
  if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') {
    return isMatchingImageMagicBytes(buf, mime);
  }
  if (mime === 'image/gif') {
    if (buf.length < 6) return false;
    const header = buf.subarray(0, 6).toString('ascii');
    return header === 'GIF87a' || header === 'GIF89a';
  }
  if (mime === 'video/mp4' || mime === 'video/quicktime') {
    return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mime === 'video/webm') {
    return buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  return false;
}

async function uploadBufferToCloudinary(opts: {
  buf: Buffer;
  mime: string;
  folder: 'shine/products' | 'shine/reviews' | 'shine/previews';
  filename: string;
  resourceType?: 'image' | 'video';
}) {
  const { buf, mime, folder, filename, resourceType = 'image' } = opts;
  const { cloudName, apiKey, apiSecret } = getCloudinaryCreds();
  const timestamp = Math.floor(Date.now() / 1000);
  const sigBase = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash('sha1').update(sigBase).digest('hex');

  const extMap: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
  };
  const ext = extMap[mime] || 'bin';
  const safeName = String(filename).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || 'media';

  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(buf)], { type: mime }), `${safeName}.${ext}`);
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('signature', signature);

  const cldRes = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
    { method: 'POST', body: form }
  );
  const cldData: any = await cldRes.json().catch(() => ({}));
  if (!cldRes.ok || !cldData.secure_url) {
    throw new Error(cldData?.error?.message || 'Cloudinary upload failed. Please double-check your Cloudinary credentials.');
  }

  return {
    url: String(cldData.secure_url),
    publicId: sanitizeCloudinaryPublicId(cldData.public_id) || null,
    sizeBytes: buf.length,
    format: cldData.format || null,
    width: cldData.width || null,
    height: cldData.height || null,
  };
}

async function deleteFromCloudinary(publicId: string, resourceType: 'image' | 'video' = 'image') {
  const safeId = sanitizeCloudinaryPublicId(publicId);
  if (!safeId || !hasCloudinaryCreds()) return;
  try {
    const { cloudName, apiKey, apiSecret } = getCloudinaryCreds();
    const timestamp = Math.floor(Date.now() / 1000);
    const sigBase = `public_id=${safeId}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(sigBase).digest('hex');

    const form = new FormData();
    form.append('public_id', safeId);
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('signature', signature);

    await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/destroy`,
      { method: 'POST', body: form }
    );
  } catch (err) {
    console.warn('Cloudinary cleanup failed for', safeId, getErrMessage(err));
  }
}

function collectProductCloudinaryAssets(product: any): Map<string, 'image' | 'video'> {
  const assets = new Map<string, 'image' | 'video'>();
  const addImg = (im: any) => {
    const pid = sanitizeCloudinaryPublicId(im?.publicId);
    if (pid) assets.set(pid, 'image');
  };
  if (Array.isArray(product?.images)) product.images.forEach(addImg);
  if (Array.isArray(product?.colorVariants)) {
    for (const v of product.colorVariants) {
      if (Array.isArray(v?.images)) v.images.forEach(addImg);
    }
  }
  const previewPid = sanitizeCloudinaryPublicId(product?.previewMediaPublicId);
  if (previewPid) {
    assets.set(previewPid, product?.previewMediaType === 'video' ? 'video' : 'image');
  }
  return assets;
}

function isCloudinaryIdReferencedElsewhere(publicId: string, excludeProductId?: string): boolean {
  for (const p of store.products || []) {
    if (excludeProductId && p.id === excludeProductId) continue;
    if (collectProductCloudinaryAssets(p).has(publicId)) return true;
  }
  for (const r of store.reviews || []) {
    if (Array.isArray(r?.images) && r.images.some((im: any) => sanitizeCloudinaryPublicId(im?.publicId) === publicId)) {
      return true;
    }
  }
  return false;
}

function isValidReviewImageUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('/uploads/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function getRatingLabel(avg: number): string {
  if (avg >= 4.5) return 'Excellent';
  if (avg >= 4.0) return 'Very Good';
  if (avg >= 3.2) return 'Good';
  if (avg >= 2.2) return 'Average';
  return 'Fair';
}

function cleanBrandName(name: string): string {
  return String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
}

function getCanonicalBrandsList(): string[] {
  const seen = new Map<string, string>();
  const add = (raw?: string) => {
    const cleaned = cleanBrandName(raw || '');
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) seen.set(key, cleaned);
  };
  if (Array.isArray(store.brands)) {
    for (const b of store.brands) add(b);
  }
  if (Array.isArray(store.products)) {
    for (const p of store.products) add(p?.brand);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

function findBrandCaseInsensitive(name: string): string | null {
  const needle = cleanBrandName(name).toLowerCase();
  if (!needle) return null;
  const list = getCanonicalBrandsList();
  return list.find((b) => b.toLowerCase() === needle) || null;
}

if (!Array.isArray(store.brands)) {
  store.brands = getCanonicalBrandsList();
  saveStore(store);
} else {
  const merged = getCanonicalBrandsList();
  if (merged.length !== store.brands.length) {
    store.brands = merged;
    saveStore(store);
  }
}

function isAllowedProductImageUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/assets/') || trimmed.startsWith('/src/assets/')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sanitizeColorVariants(rawVariants: any[], fallbackPrice = 1, fallbackMrp = 1, fallbackStock = 0, fallbackImages: any[] = []) {
  if (!Array.isArray(rawVariants) || rawVariants.length === 0) {
    throw new Error('Add at least one color variant.');
  }
  const seenColors = new Set<string>();
  const normalized: any[] = [];

  for (const raw of rawVariants) {
    const name = String(raw?.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!name) throw new Error('Every color variant must have a name.');
    const key = name.toLowerCase();
    if (seenColors.has(key)) {
      throw new Error(`Duplicate color "${name}". Each color name must be unique (case-insensitive).`);
    }
    seenColors.add(key);

    const price = Math.round(Number(raw?.price ?? fallbackPrice));
    if (!Number.isFinite(price) || price <= 0) {
      throw new Error(`Enter a valid price greater than ₹0 for color "${name}".`);
    }
    const mrpRaw = Math.round(Number(raw?.mrp || price || fallbackMrp));
    const mrp = Number.isFinite(mrpRaw) && mrpRaw >= price ? mrpRaw : price;
    const stockCount = Math.round(Number(raw?.stockCount ?? fallbackStock));
    if (!Number.isFinite(stockCount) || stockCount < 0) {
      throw new Error(`Stock count cannot be negative for color "${name}".`);
    }

    const rawImgs = Array.isArray(raw?.images) ? raw.images : [];
    const images = rawImgs
      .map((im: any) => {
        if (typeof im === 'string') {
          return { url: im.trim(), style: { objectPosition: '50% 35%' } };
        }
        const url = String(im?.url || '').trim();
        const publicId = sanitizeCloudinaryPublicId(im?.publicId);
        return {
          url,
          style: im?.style || { objectPosition: '50% 35%' },
          ...(publicId ? { publicId } : {}),
        };
      })
      .filter((im: any) => isAllowedProductImageUrl(im.url))
      .slice(0, 8);

    normalized.push({
      name,
      price,
      mrp,
      stockCount,
      images: images.length > 0 ? images : fallbackImages.slice(0, 1),
      isDefault: Boolean(raw?.isDefault),
    });
  }

  if (!normalized.some((v) => v.isDefault)) {
    normalized[0].isDefault = true;
  } else {
    let foundDefault = false;
    for (const v of normalized) {
      if (v.isDefault && !foundDefault) {
        foundDefault = true;
      } else {
        v.isDefault = false;
      }
    }
  }
  return normalized;
}

function syncProductFromVariants(product: any) {
  if (!Array.isArray(product.colorVariants) || product.colorVariants.length === 0) return;
  const def = product.colorVariants.find((v: any) => v.isDefault) || product.colorVariants[0];
  product.price = Number(def.price);
  product.mrp = Math.max(Number(def.price), Number(def.mrp || def.price));
  product.discount = product.mrp > product.price ? Math.round(((product.mrp - product.price) / product.mrp) * 100) : 0;
  product.stockCount = product.colorVariants.reduce((acc: number, v: any) => acc + Math.max(0, Number(v.stockCount || 0)), 0);
  product.colors = product.colorVariants.map((v: any) => v.name);
  product.selectedColorDefault = def.name;
  const coverImgs =
    def.images?.length > 0
      ? def.images
      : product.colorVariants.find((v: any) => v.images?.length > 0)?.images || product.images || [];
  if (coverImgs.length > 0) product.images = coverImgs;
}

function getServerColorVariant(product: any, colorName?: string) {
  if (!Array.isArray(product?.colorVariants) || product.colorVariants.length === 0) return null;
  if (colorName) {
    const needle = String(colorName).trim().toLowerCase();
    const matched = product.colorVariants.find((v: any) => v.name.toLowerCase() === needle);
    if (matched) return matched;
  }
  return product.colorVariants.find((v: any) => v.isDefault) || product.colorVariants[0];
}

// Helper: adjust inventory atomically (per color variant when present) and record ledger entry
function adjustInventory(
  productId: string,
  delta: number,
  action: string,
  orderRef: string | null,
  note: string,
  colorName?: string
) {
  const product = store.products.find((p: any) => p.id === productId);
  if (!product) return null;

  const variant = colorName ? getServerColorVariant(product, colorName) : null;
  if (variant) {
    const prevTotal = Number(product.stockCount || 0);
    const prevVar = Number(variant.stockCount || 0);
    variant.stockCount = Math.max(0, prevVar + delta);
    syncProductFromVariants(product);
    const log = {
      id: `log-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      productId: product.id,
      productName: `${product.name} (${variant.name})`,
      sku: product.sku,
      action,
      delta,
      previousStock: prevTotal,
      newStock: product.stockCount,
      orderRef: orderRef || null,
      note: note || '',
      createdAt: new Date().toISOString(),
    };
    store.inventoryLogs.unshift(log);
    return { product, log, variant };
  }

  const previousStock = Number(product.stockCount || 0);
  const newStock = Math.max(0, previousStock + delta);
  product.stockCount = newStock;
  const log = {
    id: `log-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    action,
    delta,
    previousStock,
    newStock,
    orderRef: orderRef || null,
    note: note || '',
    createdAt: new Date().toISOString(),
  };
  store.inventoryLogs.unshift(log);
  return { product, log };
}

function findUserCouponRedemption(userId: string | undefined, couponCode: string) {
  const uid = String(userId || '').trim();
  const code = String(couponCode || '').trim().toUpperCase();
  if (!uid || !code) return null;
  return (
    (store.orders || []).find(
      (o: any) =>
        o.userId === uid &&
        o.orderStatus !== 'CANCELLED' &&
        String(o.couponCode || '').trim().toUpperCase() === code
    ) || null
  );
}

function normalizeCartKey(item: any): string {
  return `${String(item?.productId || '').trim()}::${String(item?.size || 'ONE SIZE').trim().toUpperCase()}::${String(item?.color || 'Standard').trim().toLowerCase()}`;
}

function sanitizeStoredCartItems(rawItems: any[]): any[] {
  if (!Array.isArray(rawItems)) return [];
  const map = new Map<string, any>();
  for (const raw of rawItems) {
    const productId = String(raw?.productId || '').trim();
    if (!productId) continue;
    const size = String(raw?.size || 'ONE SIZE').trim() || 'ONE SIZE';
    const color = String(raw?.color || 'Standard').trim() || 'Standard';
    const qty = Math.max(1, Math.min(99, Math.round(Number(raw?.qty || 1))));
    const key = normalizeCartKey({ productId, size, color });
    if (map.has(key)) {
      const existing = map.get(key);
      existing.qty = Math.min(99, existing.qty + qty);
    } else {
      map.set(key, { productId, size, color, qty });
    }
  }
  return Array.from(map.values());
}

function enrichAndValidateCartItems(rawItems: any[]) {
  const cleanItems = sanitizeStoredCartItems(rawItems);
  const items: any[] = [];
  const issues: any[] = [];
  let subtotal = 0;

  for (const raw of cleanItems) {
    const product = store.products.find((p: any) => p.id === raw.productId);
    if (!product) {
      items.push({
        productId: raw.productId,
        sku: '',
        name: 'Product unavailable',
        image: '',
        imageStyle: {},
        size: raw.size,
        color: raw.color,
        price: 0,
        mrp: 0,
        qty: raw.qty,
        maxStock: 0,
        availableStock: 0,
        outOfStock: true,
        insufficientStock: false,
        unavailable: true,
      });
      issues.push({
        productId: raw.productId,
        size: raw.size,
        color: raw.color,
        type: 'unavailable',
        availableStock: 0,
        requestedQty: raw.qty,
        message: 'One item in your bag is no longer available.',
      });
      continue;
    }

    const chosenColor = raw.color || product.selectedColorDefault || product.colors?.[0] || 'Standard';
    const variant = getServerColorVariant(product, chosenColor);
    const activeColorName = variant ? variant.name : chosenColor;
    const availableStock = Math.max(0, Number(variant ? variant.stockCount : product.stockCount || 0));
    const unitPrice = Number(variant ? variant.price : product.price);
    const unitMrp = Number(variant ? variant.mrp : product.mrp || unitPrice);
    const variantImg = variant?.images?.[0] || product.images?.[0] || { url: '', style: {} };
    const outOfStock = availableStock <= 0;
    const insufficientStock = !outOfStock && raw.qty > availableStock;

    if (outOfStock) {
      issues.push({
        productId: product.id,
        name: product.name,
        size: raw.size,
        color: activeColorName,
        type: 'out_of_stock',
        availableStock: 0,
        requestedQty: raw.qty,
        message: `"${product.name}" (${activeColorName}) is out of stock.`,
      });
    } else if (insufficientStock) {
      issues.push({
        productId: product.id,
        name: product.name,
        size: raw.size,
        color: activeColorName,
        type: 'insufficient_stock',
        availableStock,
        requestedQty: raw.qty,
        message: `Only ${availableStock} left for "${product.name}" (${activeColorName}).`,
      });
    }

    if (!outOfStock) {
      subtotal += unitPrice * raw.qty;
    }

    items.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      image: variantImg.url || '',
      imageStyle: variantImg.style || {},
      size: raw.size || product.sizes?.[0] || 'ONE SIZE',
      color: activeColorName,
      price: unitPrice,
      mrp: unitMrp,
      qty: raw.qty,
      maxStock: availableStock,
      availableStock,
      outOfStock,
      insufficientStock,
      unavailable: false,
    });
  }

  return {
    items,
    issues,
    valid: issues.length === 0,
    hasOutOfStock: issues.some((i) => i.type === 'out_of_stock' || i.type === 'unavailable'),
    hasStockIssues: issues.length > 0,
    subtotal,
  };
}

function mergeStoredCarts(existingItems: any[], incomingItems: any[]) {
  const map = new Map<string, any>();
  for (const item of sanitizeStoredCartItems(existingItems)) {
    map.set(normalizeCartKey(item), { ...item });
  }
  for (const incoming of sanitizeStoredCartItems(incomingItems)) {
    const key = normalizeCartKey(incoming);
    if (map.has(key)) {
      const current = map.get(key);
      const product = store.products.find((p: any) => p.id === incoming.productId);
      const variant = product ? getServerColorVariant(product, incoming.color) : null;
      const available = product ? Math.max(0, Number(variant ? variant.stockCount : product.stockCount || 0)) : current.qty + incoming.qty;
      const combined = current.qty + incoming.qty;
      current.qty = available > 0 ? Math.min(combined, available) : combined;
    } else {
      map.set(key, { ...incoming });
    }
  }
  return Array.from(map.values());
}

function computeOrderAmounts(items: any[], couponCode?: string, userId?: string) {
  let subtotal = 0;
  const enrichedItems: any[] = [];
  for (const item of items) {
    const product = store.products.find((p: any) => p.id === item.productId);
    if (!product) {
      throw new Error(`Product ${item.productId} not found.`);
    }
    const qty = Math.max(1, Number(item.qty || 1));
    const chosenColor = item.color || product.selectedColorDefault || product.colors?.[0] || 'Standard';
    const variant = getServerColorVariant(product, chosenColor);
    const availableStock = variant ? Number(variant.stockCount || 0) : Number(product.stockCount || 0);
    const unitPrice = variant ? Number(variant.price) : Number(product.price);
    const variantImg = variant?.images?.[0] || product.images?.[0] || { url: '', style: {} };

    if (availableStock < qty) {
      throw new Error(
        `Insufficient stock for "${product.name}" (${variant ? variant.name : chosenColor}). Only ${availableStock} left.`
      );
    }
    subtotal += unitPrice * qty;
    enrichedItems.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      image: variantImg.url || '',
      imageStyle: variantImg.style || {},
      size: item.size || product.sizes?.[0] || 'ONE SIZE',
      color: variant ? variant.name : chosenColor,
      unitPrice,
      qty,
    });
  }

  let discount = 0;
  let appliedCoupon: string | null = null;
  const trimmedCoupon = String(couponCode || '').trim();
  if (trimmedCoupon) {
    const c = store.coupons.find(
      (cp: any) => cp.active && cp.code.toUpperCase() === trimmedCoupon.toUpperCase()
    );
    if (!c) {
      throw new Error('Coupon code is invalid or expired.');
    }
    const priorOrder = findUserCouponRedemption(userId, c.code);
    if (priorOrder) {
      throw new Error(`You have already used coupon "${c.code}" on this account (limit: 1 use per account).`);
    }
    if (subtotal < c.minCartValue) {
      throw new Error(`Minimum order value of ₹${c.minCartValue} required for ${c.code}.`);
    }
    discount = Math.min(Math.round((subtotal * c.discountPercent) / 100), c.maxDiscount);
    appliedCoupon = c.code;
  }

  const shippingFee = subtotal - discount >= 799 ? 0 : 49;
  const total = Math.max(0, subtotal - discount + shippingFee);
  return { enrichedItems, subtotal, discount, shippingFee, total, appliedCoupon };
}

function getRazorpayCreds(): { keyId: string; keySecret: string } {
  const clean = (v?: string) => (v || '').trim().replace(/^["']|["']$/g, '');
  return {
    keyId: clean(process.env.RAZORPAY_KEY_ID),
    keySecret: clean(process.env.RAZORPAY_KEY_SECRET),
  };
}

function hasLiveRazorpayKeys(): boolean {
  const { keyId, keySecret } = getRazorpayCreds();
  return Boolean(keyId && keySecret);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));
  const uploadsDir = path.resolve(FRONTEND_DIR, 'public/uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  app.use('/uploads', express.static(uploadsDir));

  // ── Health & Store Meta ──────────────────────────────────────────────────
  app.get('/api/meta', (_req, res) => {
    res.json({
      brand: 'SHINE',
      heroSlides: HERO_SLIDES,
      razorpayMode: hasLiveRazorpayKeys() ? 'live_test_sdk' : 'simulated_test',
      razorpayKeyId: getRazorpayCreds().keyId || null,
      cloudinaryConfigured: hasCloudinaryCreds(),
    });
  });

  // ── Catalog, Brands & Categories ─────────────────────────────────────────
  app.get('/api/categories', (_req, res) => {
    res.json({ categories: store.categories });
  });

  app.get('/api/brands', (_req, res) => {
    const brands = getCanonicalBrandsList();
    res.json({ brands });
  });

  app.post('/api/brands', requireSeller, (req, res) => {
    const clean = cleanBrandName(req.body?.name || '');
    if (!clean) {
      return res.status(400).json({ error: 'Please enter a brand name.' });
    }
    if (clean.length < 2) {
      return res.status(400).json({ error: 'Brand name must be at least 2 characters.' });
    }
    const existing = findBrandCaseInsensitive(clean);
    if (existing) {
      return res.status(409).json({
        error: `"${existing}" is already in the catalog.`,
        existingBrand: existing,
      });
    }
    if (!Array.isArray(store.brands)) store.brands = getCanonicalBrandsList();
    store.brands.push(clean);
    store.brands = getCanonicalBrandsList();
    saveStore(store);
    res.status(201).json({ brand: clean, brands: store.brands });
  });

  app.get('/api/products', (req, res) => {
    const {
      q = '',
      category = '',
      gender = '',
      brand = '',
      occasion = '',
      color = '',
      size = '',
      tag = '',
      discount = '',
      rating = '',
      minPrice = '',
      maxPrice = '',
      trending = '',
      sort = 'recommended',
    } = req.query;

    let list: any[] = [...store.products];

    if (q) {
      const needle = String(q).toLowerCase().trim();
      list = list.filter(
        (p: any) =>
          p.name.toLowerCase().includes(needle) ||
          p.category.toLowerCase().includes(needle) ||
          (p.subcategory || '').toLowerCase().includes(needle) ||
          (p.brand || '').toLowerCase().includes(needle) ||
          (p.description || '').toLowerCase().includes(needle) ||
          (p.tags || []).some((t: string) => t.toLowerCase().includes(needle))
      );
    }

    if (category && category !== 'All') {
      const c = String(category).toLowerCase();
      list = list.filter(
        (p: any) =>
          p.category.toLowerCase() === c ||
          (p.subcategory || '').toLowerCase() === c ||
          p.gender.toLowerCase() === c
      );
    }

    if (gender) {
      const gList = String(gender).split(',').map((s) => s.toLowerCase());
      list = list.filter((p: any) => gList.includes((p.gender || '').toLowerCase()));
    }

    if (brand) {
      const bList = String(brand).split(',').map((s) => s.toLowerCase());
      list = list.filter((p: any) => bList.includes((p.brand || '').toLowerCase()));
    }

    if (occasion) {
      const oList = String(occasion).split(',').map((s) => s.toLowerCase());
      list = list.filter((p: any) => oList.includes((p.occasion || '').toLowerCase()));
    }

    if (color) {
      const cList = String(color).split(',').map((s) => s.toLowerCase());
      list = list.filter((p: any) => {
        const names =
          Array.isArray(p.colorVariants) && p.colorVariants.length > 0
            ? p.colorVariants.map((v: any) => String(v.name || ''))
            : p.colors || [];
        return names.some((col: string) => cList.includes(col.toLowerCase()));
      });
    }

    if (size) {
      const sList = String(size).split(',').map((s) => s.toLowerCase());
      list = list.filter((p: any) =>
        (p.sizes || []).some((sz: string) => sList.includes(sz.toLowerCase()))
      );
    }

    if (tag) {
      const tList = String(tag).split(',').map((s) => s.toUpperCase());
      list = list.filter((p: any) =>
        (p.tags || []).some((tg: string) => tList.includes(tg.toUpperCase()))
      );
    }

    if (discount) {
      const d = Number(discount);
      if (!Number.isNaN(d)) {
        list = list.filter((p: any) => {
          if (Array.isArray(p.colorVariants) && p.colorVariants.length > 0) {
            return p.colorVariants.some((v: any) => {
              const pr = Number(v.price || 0);
              const mr = Number(v.mrp || pr);
              const pct = mr > pr ? Math.round(((mr - pr) / mr) * 100) : 0;
              return pct >= d;
            });
          }
          return Number(p.discount || 0) >= d;
        });
      }
    }

    if (rating) {
      const r = Number(rating);
      if (!Number.isNaN(r)) list = list.filter((p: any) => Number(p.rating || 0) >= r);
    }

    if (minPrice !== '') {
      const minP = Number(minPrice);
      list = list.filter((p: any) =>
        Array.isArray(p.colorVariants) && p.colorVariants.length > 0
          ? p.colorVariants.some((v: any) => Number(v.price) >= minP)
          : p.price >= minP
      );
    }
    if (maxPrice !== '') {
      const maxP = Number(maxPrice);
      list = list.filter((p: any) =>
        Array.isArray(p.colorVariants) && p.colorVariants.length > 0
          ? p.colorVariants.some((v: any) => Number(v.price) <= maxP)
          : p.price <= maxP
      );
    }
    if (trending === 'true') list = list.filter((p: any) => p.trending);

    const getSortPrice = (p: any) => {
      if (Array.isArray(p.colorVariants) && p.colorVariants.length > 0) {
        return Math.min(...p.colorVariants.map((v: any) => Number(v.price || 0)));
      }
      return Number(p.price || 0);
    };

    switch (sort) {
      case 'price_asc':
        list.sort((a: any, b: any) => getSortPrice(a) - getSortPrice(b));
        break;
      case 'price_desc':
        list.sort((a: any, b: any) => getSortPrice(b) - getSortPrice(a));
        break;
      case 'rating':
        list.sort((a: any, b: any) => b.rating - a.rating);
        break;
      case 'newest':
        list.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
      default:
        list.sort(
          (a: any, b: any) =>
            Number(Boolean(b.trending)) - Number(Boolean(a.trending)) || b.reviewsCount - a.reviewsCount
        );
    }

    res.json({ products: list, total: list.length });
  });

  app.get('/api/products/:id', (req, res) => {
    const product = store.products.find((p: any) => p.id === req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const recommended = store.products
      .filter((p: any) => p.id !== product.id)
      .sort((a: any, b: any) => Number(b.category === product.category) - Number(a.category === product.category))
      .slice(0, 5);
    res.json({ product, recommended });
  });

  // ── Product Reviews (Verified Buyers Only + Cloudinary Images) ───────────
  app.get('/api/products/:id/reviews', (req, res) => {
    const product = store.products.find((p: any) => p.id === req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });

    const { sort = 'helpful', feature = 'Overall', userId = '' } = req.query;
    const productReviews: any[] = (store.reviews || []).filter((r: any) => r.productId === product.id);

    // Aggregate rating breakdown (exact live counts from saved reviews)
    const breakdown: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    const featureCounts: Record<string, number> = {};
    for (const f of REVIEW_FEATURES) featureCounts[f] = 0;

    const allImages: any[] = [];
    for (const r of productReviews) {
      const star = Math.min(5, Math.max(1, Math.round(Number(r.rating || 5))));
      breakdown[star] = (breakdown[star] || 0) + 1;
      for (const f of Array.isArray(r.features) ? r.features : []) {
        if (featureCounts[f] !== undefined) featureCounts[f] += 1;
      }
      for (const img of Array.isArray(r.images) ? r.images : []) {
        const imgUrl = typeof img === 'string' ? img : img?.url;
        if (!imgUrl) continue;
        allImages.push({
          url: imgUrl,
          style: typeof img === 'object' && img?.style ? img.style : {},
          reviewId: r.id,
          authorName: r.authorName,
          city: r.city || '',
          rating: r.rating,
          title: r.title,
          comment: r.comment,
          variant: r.variant || null,
          createdAt: r.createdAt,
        });
      }
    }

    const totalReviews = productReviews.length;
    const avgRating =
      totalReviews > 0
        ? Number((productReviews.reduce((acc, r) => acc + Number(r.rating || 0), 0) / totalReviews).toFixed(1))
        : Number(product.rating || 0);

    // Filter by feature chip
    const featureNeedle = String(feature || 'Overall').trim();
    let filtered = [...productReviews];
    if (featureNeedle && featureNeedle.toLowerCase() !== 'overall') {
      filtered = filtered.filter((r) =>
        (r.features || []).some((f: string) => f.toLowerCase() === featureNeedle.toLowerCase())
      );
    }

    // Sort reviews
    switch (String(sort)) {
      case 'latest':
        filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
      case 'positive':
        filtered.sort((a, b) => Number(b.rating) - Number(a.rating) || Number(b.helpfulCount || 0) - Number(a.helpfulCount || 0));
        break;
      case 'negative':
        filtered.sort((a, b) => Number(a.rating) - Number(b.rating) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
      case 'helpful':
      default:
        filtered.sort(
          (a, b) =>
            (Number(b.helpfulCount || 0) - Number(b.notHelpfulCount || 0)) -
            (Number(a.helpfulCount || 0) - Number(a.notHelpfulCount || 0))
        );
    }

    // Map viewer's vote state cleanly without leaking voter IDs
    const uid = String(userId || '').trim();
    const mappedReviews = filtered.map((r) => {
      const helpfulVoters = Array.isArray(r.helpfulVoters) ? r.helpfulVoters : [];
      const notHelpfulVoters = Array.isArray(r.notHelpfulVoters) ? r.notHelpfulVoters : [];
      return {
        id: r.id,
        productId: r.productId,
        orderId: r.orderId,
        authorName: r.authorName,
        city: r.city || '',
        rating: r.rating,
        title: r.title,
        comment: r.comment,
        variant: r.variant || null,
        features: r.features || [],
        images: (r.images || []).map((img: any) => (typeof img === 'string' ? { url: img, style: {} } : img)),
        helpfulCount: helpfulVoters.length,
        notHelpfulCount: notHelpfulVoters.length,
        verifiedPurchase: Boolean(r.verifiedPurchase),
        createdAt: r.createdAt,
        userVote: uid
          ? helpfulVoters.includes(uid)
            ? 'helpful'
            : notHelpfulVoters.includes(uid)
            ? 'not_helpful'
            : null
          : null,
      };
    });

    const eligibleOrder = uid ? findEligibleOrder(uid, product.id) : null;
    const purchasedItem = eligibleOrder?.items?.find((it: any) => it.productId === product.id) || null;
    const alreadyReviewed = uid ? productReviews.some((r) => r.userId === uid) : false;

    const features = REVIEW_FEATURES.map((name) => ({ name, count: featureCounts[name] || 0 }));

    res.json({
      reviews: mappedReviews,
      allImages,
      stats: {
        avgRating,
        ratingLabel: totalReviews > 0 ? getRatingLabel(avgRating) : 'New',
        totalRatings: totalReviews,
        totalReviews,
        breakdown,
      },
      features,
      cloudinaryConfigured: hasCloudinaryCreds(),
      eligibility: {
        canReview: Boolean(eligibleOrder) && !alreadyReviewed,
        hasOrdered: Boolean(eligibleOrder),
        alreadyReviewed,
        orderId: eligibleOrder?.id || null,
        variant: purchasedItem ? { color: purchasedItem.color, size: purchasedItem.size } : null,
      },
    });
  });

  app.post('/api/reviews/upload-image', requireAuth('customer'), async (req, res) => {
    try {
      const authUser = (req as any).authUser;
      const { productId = '', dataUrl = '', filename = 'review' } = req.body || {};
      const uid = String(authUser.id);
      const pid = String(productId).trim();
      if (!pid) {
        return res.status(400).json({ error: 'Product ID is required to upload review photos.' });
      }
      if (!findEligibleOrder(uid, pid)) {
        return res.status(403).json({ error: 'Only customers who placed an order for this item can upload review photos.' });
      }
      if (!hasCloudinaryCreds()) {
        return res.status(503).json({
          error:
            'Cloudinary is not configured yet. Please add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in Secrets to enable photo uploads.',
        });
      }

      const match = String(dataUrl).match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        return res.status(400).json({ error: 'Only JPG, PNG, or WEBP review images are supported.' });
      }
      const mime = match[1];
      const buf = Buffer.from(match[2], 'base64');
      if (buf.length === 0 || buf.length > MAX_REVIEW_IMAGE_BYTES) {
        return res.status(400).json({ error: 'Each compressed image must be under 1 MB before uploading.' });
      }
      if (!isMatchingImageMagicBytes(buf, mime)) {
        return res.status(400).json({ error: 'Uploaded file content does not match a valid JPG, PNG, or WEBP image.' });
      }

      const uploaded = await uploadBufferToCloudinary({
        buf,
        mime,
        folder: 'shine/reviews',
        filename: String(filename || 'review'),
        resourceType: 'image',
      });

      res.status(201).json({
        url: uploaded.url,
        publicId: uploaded.publicId,
        sizeBytes: uploaded.sizeBytes,
        storage: 'cloudinary',
      });
    } catch (err) {
      const msg = getErrMessage(err, 'Failed to upload review image.');
      const status = msg.toLowerCase().includes('cloudinary') ? 502 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/products/:id/reviews', requireAuth('customer'), (req, res) => {
    const product = store.products.find((p: any) => p.id === req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });

    const authUser = (req as any).authUser;
    const { rating, title = '', comment = '', city = '', features = [], images = [] } = req.body || {};
    const uid = String(authUser.id);
    const eligibleOrder = findEligibleOrder(uid, product.id);
    if (!eligibleOrder) {
      return res.status(403).json({ error: 'Only customers who have placed an order for this product can submit a review.' });
    }
    const existing = (store.reviews || []).find((r: any) => r.productId === product.id && r.userId === uid);
    if (existing) {
      return res.status(409).json({ error: 'You have already submitted a review for this product.' });
    }

    const numericRating = Math.round(Number(rating));
    if (!Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ error: 'Please choose a rating between 1 and 5 stars.' });
    }
    const cleanComment = String(comment || '').trim().slice(0, 1200);
    if (cleanComment.length < 4) {
      return res.status(400).json({ error: 'Please write at least a short review (4+ characters).' });
    }
    const cleanTitle = String(title || '').trim().slice(0, 80) || getRatingLabel(numericRating);
    const cleanCity = String(city || eligibleOrder.address?.city || '').trim().slice(0, 60);
    const cleanFeatures = Array.isArray(features)
      ? Array.from(new Set(features.map((f) => String(f)).filter((f) => REVIEW_FEATURES.includes(f))))
      : [];
    const cleanImages = Array.isArray(images)
      ? images
          .slice(0, 5)
          .map((img) => {
            if (typeof img === 'string') return { url: img.trim(), publicId: '' };
            return {
              url: String(img?.url || '').trim(),
              publicId: sanitizeCloudinaryPublicId(img?.publicId),
            };
          })
          .filter((im) => isValidReviewImageUrl(im.url))
          .map((im) => ({
            url: im.url,
            style: {},
            ...(im.publicId ? { publicId: im.publicId } : {}),
          }))
      : [];

    const user = store.users.find((u: any) => u.id === uid);
    const authorName =
      [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() ||
      user?.screenName ||
      eligibleOrder.customerName ||
      'SHINE Buyer';
    const purchasedItem = eligibleOrder.items.find((it: any) => it.productId === product.id);

    const newReview = {
      id: `rev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      productId: product.id,
      userId: uid,
      orderId: eligibleOrder.id,
      authorName,
      city: cleanCity,
      rating: numericRating,
      title: cleanTitle,
      comment: cleanComment,
      variant: purchasedItem ? { color: purchasedItem.color, size: purchasedItem.size } : null,
      features: cleanFeatures,
      images: cleanImages,
      helpfulCount: 0,
      notHelpfulCount: 0,
      helpfulVoters: [],
      notHelpfulVoters: [],
      verifiedPurchase: true,
      createdAt: new Date().toISOString(),
    };

    if (!Array.isArray(store.reviews)) store.reviews = [];
    store.reviews.unshift(newReview);

    // Update cached product aggregate rating & count
    const allForProduct = store.reviews.filter((r: any) => r.productId === product.id);
    product.reviewsCount = allForProduct.length;
    product.rating = Number(
      (allForProduct.reduce((acc: number, r: any) => acc + Number(r.rating || 0), 0) / allForProduct.length).toFixed(1)
    );

    saveStore(store);
    res.status(201).json({
      review: {
        id: newReview.id,
        productId: newReview.productId,
        orderId: newReview.orderId,
        authorName: newReview.authorName,
        city: newReview.city,
        rating: newReview.rating,
        title: newReview.title,
        comment: newReview.comment,
        variant: newReview.variant,
        features: newReview.features,
        images: newReview.images,
        helpfulCount: 0,
        notHelpfulCount: 0,
        verifiedPurchase: true,
        createdAt: newReview.createdAt,
        userVote: null,
      },
      product,
    });
  });

  app.post('/api/reviews/:reviewId/vote', (req, res) => {
    const review = (store.reviews || []).find((r: any) => r.id === req.params.reviewId);
    if (!review) return res.status(404).json({ error: 'Review not found' });
    const { type, userId = '' } = req.body || {};
    if (type !== 'helpful' && type !== 'not_helpful') {
      return res.status(400).json({ error: 'Invalid vote type.' });
    }
    const { user: authUser } = getAuthenticatedUser(req);
    const voter = String(authUser?.id || userId || req.ip || 'guest').slice(0, 80);
    if (!Array.isArray(review.helpfulVoters)) review.helpfulVoters = [];
    if (!Array.isArray(review.notHelpfulVoters)) review.notHelpfulVoters = [];

    const hasUp = review.helpfulVoters.includes(voter);
    const hasDown = review.notHelpfulVoters.includes(voter);
    let userVote: 'helpful' | 'not_helpful' | null = null;

    if (type === 'helpful') {
      if (hasUp) {
        review.helpfulVoters = review.helpfulVoters.filter((v: string) => v !== voter);
      } else {
        review.helpfulVoters.push(voter);
        userVote = 'helpful';
        if (hasDown) {
          review.notHelpfulVoters = review.notHelpfulVoters.filter((v: string) => v !== voter);
        }
      }
    } else {
      if (hasDown) {
        review.notHelpfulVoters = review.notHelpfulVoters.filter((v: string) => v !== voter);
      } else {
        review.notHelpfulVoters.push(voter);
        userVote = 'not_helpful';
        if (hasUp) {
          review.helpfulVoters = review.helpfulVoters.filter((v: string) => v !== voter);
        }
      }
    }

    review.helpfulVoters = Array.from(new Set(review.helpfulVoters));
    review.notHelpfulVoters = Array.from(new Set(review.notHelpfulVoters)).filter(
      (v) => !review.helpfulVoters.includes(v)
    );
    review.helpfulCount = review.helpfulVoters.length;
    review.notHelpfulCount = review.notHelpfulVoters.length;

    saveStore(store);
    res.json({
      reviewId: review.id,
      helpfulCount: review.helpfulCount,
      notHelpfulCount: review.notHelpfulCount,
      userVote,
    });
  });

  // ── Auth (Demo OTP for Customers & Dedicated Seller Login) ──────────────
  const normalizePhoneDigits = (val: string) => {
    const digits = String(val || '').replace(/\D/g, '');
    return digits.length > 10 ? digits.slice(-10) : digits;
  };

  const findUserByRoleAndIdentifier = (targetRole: string, identifier: string) => {
    const isEmail = identifier.includes('@');
    const lower = identifier.toLowerCase();
    const phoneDigits = normalizePhoneDigits(identifier);
    return store.users.find((u: any) => {
      if (u.role !== targetRole) return false;
      if (isEmail) return Boolean(u.email && u.email.toLowerCase() === lower);
      return Boolean(phoneDigits && normalizePhoneDigits(u.phone) === phoneDigits);
    });
  };

  const isValidEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(val || '').trim());

  const signVerificationToken = (channel: 'email' | 'phone', value: string): string => {
    const payload = base64UrlEncode(
      JSON.stringify({
        purpose: 'reg_verify',
        channel,
        value,
        exp: Math.floor(Date.now() / 1000) + 15 * 60, // 15 minutes
      })
    );
    const sig = base64UrlEncode(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
    return `${payload}.${sig}`;
  };

  const verifyRegistrationToken = (
    token: unknown,
    expectedChannel: 'email' | 'phone',
    expectedValue: string
  ): boolean => {
    if (!token || typeof token !== 'string') return false;
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    const [payload, sig] = parts;
    const expectedSig = base64UrlEncode(crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest());
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return false;
    try {
      const decoded = JSON.parse(base64UrlDecode(payload));
      if (decoded?.purpose !== 'reg_verify') return false;
      if (Number(decoded?.exp || 0) < Math.floor(Date.now() / 1000)) return false;
      return decoded?.channel === expectedChannel && String(decoded?.value || '') === expectedValue;
    } catch {
      return false;
    }
  };

  app.post('/api/auth/request-otp', (req, res) => {
    const { phone, email, role = 'customer' } = req.body || {};
    if (role !== 'customer' && role !== 'seller') {
      return res.status(400).json({ error: 'Invalid account role.' });
    }
    const identifier = String(role === 'seller' ? (phone || email || '').trim() : (phone || '').trim());
    if (!identifier) {
      return res.status(400).json({
        error: role === 'seller' ? 'Enter mobile number or store email.' : 'Enter a valid 10-digit mobile number.',
      });
    }
    const cleanPhone = normalizePhoneDigits(identifier);
    if (role === 'customer' && cleanPhone.length < 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
    }

    if (role === 'seller') {
      const sellerUser = findUserByRoleAndIdentifier('seller', identifier);
      if (!sellerUser) {
        const customerMatch = findUserByRoleAndIdentifier('customer', identifier);
        return res.status(403).json({
          error: customerMatch
            ? 'This account is registered as a customer and cannot access the Seller Portal.'
            : 'No authorized seller account found for this mobile number or email.',
        });
      }
    } else {
      // If customer phone number is not registered yet, redirect to Register page
      const existingCustomer = findUserByRoleAndIdentifier('customer', cleanPhone);
      if (!existingCustomer) {
        return res.json({
          sent: false,
          exists: false,
          isNewUser: true,
          phone: cleanPhone,
          message: 'New number detected. Please complete registration to create your account.',
        });
      }
    }

    const key = `${role}:${(role === 'customer' ? cleanPhone : identifier).toLowerCase()}`;
    store.otpChallenges[key] = {
      otp: DEMO_OTP,
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    saveStore(store);
    res.json({
      sent: true,
      exists: true,
      isNewUser: false,
      identifier,
      role,
      expiresInSeconds: 30,
      demoOtp: DEMO_OTP,
      message: `OTP sent successfully. Demo OTP: ${DEMO_OTP}`,
    });
  });

  app.post('/api/auth/verify-otp', (req, res) => {
    const { phone, email, otp, role = 'customer' } = req.body || {};
    if (role !== 'customer' && role !== 'seller') {
      return res.status(400).json({ error: 'Invalid account role.' });
    }
    const identifier = String(role === 'seller' ? (phone || email || '').trim() : (phone || '').trim());
    if (!identifier || !otp) {
      return res.status(400).json({ error: 'Identifier and 4-digit OTP are required.' });
    }
    const cleanPhone = normalizePhoneDigits(identifier);
    const key = `${role}:${(role === 'customer' ? cleanPhone : identifier).toLowerCase()}`;
    const challenge = store.otpChallenges[key];
    const valid = (challenge && challenge.otp === String(otp).trim()) || String(otp).trim() === DEMO_OTP;
    if (!valid) {
      return res.status(400).json({ error: 'Invalid OTP. Please enter 1234 for demo access.' });
    }
    delete store.otpChallenges[key];

    if (role === 'seller') {
      const sellerUser = findUserByRoleAndIdentifier('seller', identifier);
      if (!sellerUser) {
        const customerMatch = findUserByRoleAndIdentifier('customer', identifier);
        return res.status(403).json({
          error: customerMatch
            ? 'This account is registered as a customer and cannot access the Seller Portal.'
            : 'No authorized seller account found for this mobile number or email.',
        });
      }
      saveStore(store);
      const token = signSessionToken(sellerUser);
      setSessionCookie(res, 'seller', token);
      return res.json({ verified: true, user: sellerUser, token });
    }

    const user = findUserByRoleAndIdentifier('customer', cleanPhone || identifier);
    if (!user) {
      saveStore(store);
      return res.json({
        verified: false,
        exists: false,
        isNewUser: true,
        phone: cleanPhone || identifier,
        message: 'No account found for this mobile number. Please complete registration.',
      });
    }
    saveStore(store);
    const token = signSessionToken(user);
    setSessionCookie(res, 'customer', token);
    res.json({ verified: true, user, token });
  });

  // ── Customer Registration with Separate Email & Mobile OTP Verification ───
  app.post('/api/auth/register/request-otp', (req, res) => {
    const channel = req.body?.channel === 'email' ? 'email' : req.body?.channel === 'phone' ? 'phone' : '';
    const rawValue = String(req.body?.value || '').trim();
    if (!channel || !rawValue) {
      return res.status(400).json({ error: 'Channel (email or phone) and value are required.' });
    }

    let normalized = '';
    if (channel === 'email') {
      normalized = rawValue.toLowerCase();
      if (!isValidEmail(normalized)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      const existing = findUserByRoleAndIdentifier('customer', normalized);
      if (existing) {
        return res.status(409).json({
          error: 'An account with this email already exists. Please sign in instead.',
          alreadyExists: true,
        });
      }
    } else {
      normalized = normalizePhoneDigits(rawValue);
      if (normalized.length < 10) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
      }
      const existing = findUserByRoleAndIdentifier('customer', normalized);
      if (existing) {
        return res.status(409).json({
          error: 'An account with this mobile number already exists. Please sign in instead.',
          alreadyExists: true,
        });
      }
    }

    const key = `reg:${channel}:${normalized}`;
    store.otpChallenges[key] = {
      otp: DEMO_OTP,
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    saveStore(store);
    res.json({
      sent: true,
      channel,
      value: normalized,
      expiresInSeconds: 30,
      demoOtp: DEMO_OTP,
      message: `OTP sent to ${channel === 'email' ? normalized : `+91 ${normalized}`}. Demo OTP: ${DEMO_OTP}`,
    });
  });

  app.post('/api/auth/register/verify-otp', (req, res) => {
    const channel = req.body?.channel === 'email' ? 'email' : req.body?.channel === 'phone' ? 'phone' : '';
    const rawValue = String(req.body?.value || '').trim();
    const otp = String(req.body?.otp || '').trim();
    if (!channel || !rawValue || !otp) {
      return res.status(400).json({ error: 'Channel, value, and 4-digit OTP are required.' });
    }
    const normalized = channel === 'email' ? rawValue.toLowerCase() : normalizePhoneDigits(rawValue);
    if (channel === 'email' && !isValidEmail(normalized)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (channel === 'phone' && normalized.length < 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
    }

    const key = `reg:${channel}:${normalized}`;
    const challenge = store.otpChallenges[key];
    const valid =
      (challenge && challenge.otp === otp && Number(challenge.expiresAt || 0) >= Date.now()) ||
      otp === DEMO_OTP;
    if (!valid) {
      return res.status(400).json({ error: 'Invalid OTP. Please enter 1234 for demo verification.' });
    }
    delete store.otpChallenges[key];
    saveStore(store);

    const verificationToken = signVerificationToken(channel, normalized);
    res.json({
      verified: true,
      channel,
      value: normalized,
      verificationToken,
    });
  });

  app.post('/api/auth/register', (req, res) => {
    const rawName = String(req.body?.name || '').trim().replace(/\s+/g, ' ').slice(0, 100);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = normalizePhoneDigits(String(req.body?.phone || ''));
    const { emailVerificationToken, phoneVerificationToken } = req.body || {};

    if (rawName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (phone.length < 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
    }
    if (!verifyRegistrationToken(emailVerificationToken, 'email', email)) {
      return res.status(400).json({ error: 'Please verify your email address with OTP before creating your account.' });
    }
    if (!verifyRegistrationToken(phoneVerificationToken, 'phone', phone)) {
      return res.status(400).json({ error: 'Please verify your mobile number with OTP before creating your account.' });
    }
    if (findUserByRoleAndIdentifier('customer', phone)) {
      return res.status(409).json({ error: 'An account with this mobile number already exists. Please sign in.' });
    }
    if (findUserByRoleAndIdentifier('customer', email)) {
      return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
    }

    const parts = rawName.split(' ');
    const firstName = parts[0] || rawName;
    const lastName = parts.slice(1).join(' ');

    const newUser = {
      id: `user-customer-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      role: 'customer',
      phone,
      email,
      firstName,
      lastName,
      screenName: firstName,
      gender: 'Female',
      dob: '',
      walletBalance: 250,
      emailVerified: true,
      phoneVerified: true,
      createdAt: new Date().toISOString(),
    };
    store.users.push(newUser);
    saveStore(store);

    const token = signSessionToken(newUser);
    setSessionCookie(res, 'customer', token);
    res.status(201).json({ created: true, user: newUser, token });
  });

  // ── Firebase Auth Server-Side ID Token Verification (RS256 against Google Certs) ──
  const FIREBASE_PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || 'shine-e-commerce').trim();
  let firebaseCertsCache: { certs: Record<string, string>; expiresAt: number } = { certs: {}, expiresAt: 0 };

  async function fetchFirebasePublicCerts(): Promise<Record<string, string>> {
    if (Date.now() < firebaseCertsCache.expiresAt && Object.keys(firebaseCertsCache.certs).length > 0) {
      return firebaseCertsCache.certs;
    }
    const resp = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
    );
    if (!resp.ok) {
      throw new Error('Could not reach Google public certificate service to verify Firebase token.');
    }
    const certs = (await resp.json()) as Record<string, string>;
    const cc = String(resp.headers.get('cache-control') || '');
    const m = cc.match(/max-age=(\d+)/i);
    const maxAgeMs = m ? Math.min(Number(m[1]), 3600) * 1000 : 1800 * 1000;
    firebaseCertsCache = { certs, expiresAt: Date.now() + maxAgeMs };
    return certs;
  }

  async function verifyFirebaseIdToken(idToken: unknown) {
    if (!idToken || typeof idToken !== 'string') {
      throw new Error('Missing Firebase authentication token.');
    }
    const parts = idToken.split('.');
    if (parts.length !== 3) {
      throw new Error('Malformed Firebase ID token.');
    }
    const [headerB64, payloadB64, sigB64] = parts;
    let header: any;
    let payload: any;
    try {
      header = JSON.parse(base64UrlDecode(headerB64));
      payload = JSON.parse(base64UrlDecode(payloadB64));
    } catch {
      throw new Error('Invalid Firebase token encoding.');
    }
    if (header?.alg !== 'RS256' || !header?.kid) {
      throw new Error('Unsupported Firebase token signing algorithm.');
    }

    const certs = await fetchFirebasePublicCerts();
    const certPem = certs[String(header.kid)];
    if (!certPem) {
      throw new Error('Firebase token signing key not recognized.');
    }

    const normalizedSig = sigB64.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalizedSig.length % 4 ? '='.repeat(4 - (normalizedSig.length % 4)) : '';
    const sigBuf = Buffer.from(normalizedSig + pad, 'base64');

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    if (!verifier.verify(certPem, sigBuf)) {
      throw new Error('Firebase token signature verification failed.');
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
    if (payload?.aud !== FIREBASE_PROJECT_ID) {
      throw new Error('Firebase token project mismatch.');
    }
    if (payload?.iss !== expectedIss) {
      throw new Error('Firebase token issuer mismatch.');
    }
    if (!payload?.sub || typeof payload.sub !== 'string') {
      throw new Error('Firebase token subject missing.');
    }
    if (Number(payload?.exp || 0) <= nowSec) {
      throw new Error('Firebase session token expired. Please verify again.');
    }
    if (Number(payload?.iat || 0) > nowSec + 300) {
      throw new Error('Firebase token issued-at time is invalid.');
    }

    return {
      uid: String(payload.sub),
      phone: payload.phone_number ? normalizePhoneDigits(String(payload.phone_number)) : '',
      phoneE164: payload.phone_number ? String(payload.phone_number) : '',
      email: payload.email ? String(payload.email).trim().toLowerCase() : '',
      emailVerified: Boolean(payload.email_verified),
      signInProvider: String(payload?.firebase?.sign_in_provider || ''),
    };
  }

  app.post('/api/auth/firebase/check-phone', (req, res) => {
    const cleanPhone = normalizePhoneDigits(String(req.body?.phone || ''));
    if (cleanPhone.length < 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
    }
    const role = req.body?.role === 'seller' ? 'seller' : 'customer';
    const existing = findUserByRoleAndIdentifier(role, cleanPhone);
    if (role === 'seller' && !existing) {
      const custMatch = findUserByRoleAndIdentifier('customer', cleanPhone);
      return res.status(403).json({
        exists: false,
        error: custMatch
          ? 'This account is registered as a customer and cannot access the Seller Portal.'
          : 'No authorized seller account found for this mobile number.',
      });
    }
    res.json({ exists: Boolean(existing), isNewUser: !existing, phone: cleanPhone });
  });

  app.post('/api/auth/firebase/login', async (req, res) => {
    try {
      const { idToken, role = 'customer' } = req.body || {};
      if (role !== 'customer' && role !== 'seller') {
        return res.status(400).json({ error: 'Invalid account role.' });
      }
      const claims = await verifyFirebaseIdToken(idToken);

      if (role === 'seller') {
        let sellerUser =
          (claims.email ? findUserByRoleAndIdentifier('seller', claims.email) : null) ||
          (claims.phone ? findUserByRoleAndIdentifier('seller', claims.phone) : null) ||
          store.users.find((u: any) => u.role === 'seller' && u.firebaseUid === claims.uid);

        if (!sellerUser) {
          const custMatch =
            (claims.email ? findUserByRoleAndIdentifier('customer', claims.email) : null) ||
            (claims.phone ? findUserByRoleAndIdentifier('customer', claims.phone) : null);
          return res.status(403).json({
            error: custMatch
              ? 'This account is registered as a customer and cannot access the Seller Portal.'
              : 'No authorized seller account found for this Firebase account.',
          });
        }
        if (!sellerUser.firebaseUid) {
          sellerUser.firebaseUid = claims.uid;
          saveStore(store);
        }
        const token = signSessionToken(sellerUser);
        setSessionCookie(res, 'seller', token);
        return res.json({ authenticated: true, verified: true, user: sellerUser, token });
      }

      const user =
        store.users.find((u: any) => u.role === 'customer' && u.firebaseUid === claims.uid) ||
        (claims.phone ? findUserByRoleAndIdentifier('customer', claims.phone) : null) ||
        (claims.email ? findUserByRoleAndIdentifier('customer', claims.email) : null);

      if (!user) {
        return res.json({
          authenticated: false,
          verified: false,
          isNewUser: true,
          phone: claims.phone,
          email: claims.email,
          message: 'No SHINE account found yet. Please complete registration.',
        });
      }

      let dirty = false;
      if (!user.firebaseUid) {
        user.firebaseUid = claims.uid;
        dirty = true;
      }
      if (claims.phone && !user.phone) {
        user.phone = claims.phone;
        dirty = true;
      }
      if (claims.email && !user.email) {
        user.email = claims.email;
        dirty = true;
      }
      if (dirty) saveStore(store);

      const token = signSessionToken(user);
      setSessionCookie(res, 'customer', token);
      res.json({ authenticated: true, verified: true, user, token });
    } catch (err) {
      res.status(401).json({ error: getErrMessage(err, 'Firebase verification failed.') });
    }
  });

  app.post('/api/auth/firebase/register', async (req, res) => {
    try {
      const rawName = String(req.body?.name || '').trim().replace(/\s+/g, ' ').slice(0, 100);
      const email = String(req.body?.email || '').trim().toLowerCase();
      const phone = normalizePhoneDigits(String(req.body?.phone || ''));
      const { phoneIdToken, emailVerificationToken } = req.body || {};

      if (rawName.length < 2) {
        return res.status(400).json({ error: 'Please enter your full name.' });
      }
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (phone.length < 10) {
        return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
      }
      if (!verifyRegistrationToken(emailVerificationToken, 'email', email)) {
        return res.status(400).json({ error: 'Please verify your email address with OTP first.' });
      }

      const phoneClaims = await verifyFirebaseIdToken(phoneIdToken);
      if (!phoneClaims.phone || phoneClaims.phone !== phone) {
        return res.status(400).json({ error: 'Firebase verified mobile number does not match the entered number.' });
      }

      if (findUserByRoleAndIdentifier('customer', phone)) {
        return res.status(409).json({ error: 'An account with this mobile number already exists. Please sign in.' });
      }
      if (findUserByRoleAndIdentifier('customer', email)) {
        return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      }

      const parts = rawName.split(' ');
      const firstName = parts[0] || rawName;
      const lastName = parts.slice(1).join(' ');

      const newUser = {
        id: `user-customer-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        role: 'customer',
        firebaseUid: phoneClaims.uid,
        phone,
        email,
        firstName,
        lastName,
        screenName: firstName,
        gender: 'Female',
        dob: '',
        walletBalance: 250,
        emailVerified: true,
        phoneVerified: true,
        createdAt: new Date().toISOString(),
      };
      store.users.push(newUser);
      saveStore(store);

      const token = signSessionToken(newUser);
      setSessionCookie(res, 'customer', token);
      res.status(201).json({ created: true, user: newUser, token });
    } catch (err) {
      res.status(401).json({ error: getErrMessage(err, 'Could not verify Firebase phone authentication.') });
    }
  });

  app.get('/api/auth/session', (req, res) => {
    const cookies = parseCookies(req);
    const authHeader = String(req.headers.authorization || '');
    const bearerUser = authHeader.toLowerCase().startsWith('bearer ')
      ? resolveUserFromToken(authHeader.slice(7).trim())
      : null;
    const customer =
      bearerUser?.role === 'customer'
        ? bearerUser
        : resolveUserFromToken(cookies[CUSTOMER_COOKIE]);
    const seller =
      bearerUser?.role === 'seller'
        ? bearerUser
        : resolveUserFromToken(cookies[SELLER_COOKIE]);
    res.json({ user: customer || seller || null, customer: customer || null, seller: seller || null });
  });

  app.post('/api/auth/logout', (req, res) => {
    const role = req.body?.role ? String(req.body.role) : undefined;
    clearSessionCookie(res, role === 'seller' || role === 'customer' ? role : undefined);
    res.json({ loggedOut: true });
  });

  app.get('/api/profile/:userId', requireAuth(), (req, res) => {
    const authUser = (req as any).authUser;
    if (String(authUser.id) !== String(req.params.userId) && authUser.role !== 'seller') {
      return res.status(403).json({ error: 'You can only view your own profile.' });
    }
    const user = store.users.find((u: any) => u.id === req.params.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user });
  });

  app.patch('/api/profile/:userId', requireAuth(), (req, res) => {
    const authUser = (req as any).authUser;
    if (String(authUser.id) !== String(req.params.userId)) {
      return res.status(403).json({ error: 'You can only update your own profile.' });
    }
    const user = store.users.find((u: any) => u.id === req.params.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const allowed = ['firstName', 'lastName', 'screenName', 'email', 'phone', 'gender', 'dob', 'storeName'];
    for (const k of allowed) {
      if (req.body[k] !== undefined) user[k] = req.body[k];
    }
    saveStore(store);
    res.json({ user });
  });

  // ── Addresses ────────────────────────────────────────────────────────────
  app.get('/api/addresses', requireAuth('customer'), (req, res) => {
    const authUser = (req as any).authUser;
    const requested = req.query.userId ? String(req.query.userId) : String(authUser.id);
    if (requested !== String(authUser.id) && authUser.role !== 'seller') {
      return res.status(403).json({ error: 'You can only view your own addresses.' });
    }
    const addresses = store.addresses.filter((a: any) => String(a.userId) === requested);
    res.json({ addresses });
  });

  app.post('/api/addresses', requireAuth('customer'), (req, res) => {
    const authUser = (req as any).authUser;
    const payload = req.body || {};
    const ownerId = String(authUser.id);
    if (!payload.name || !payload.phone || !payload.pincode || !payload.city) {
      return res.status(400).json({ error: 'Please complete all required address fields.' });
    }
    if (payload.isDefault) {
      store.addresses.forEach((a: any) => {
        if (String(a.userId) === ownerId) a.isDefault = false;
      });
    }
    const newAddr = {
      id: `addr-${Date.now()}`,
      userId: ownerId,
      name: String(payload.name).trim(),
      phone: String(payload.phone).trim(),
      pincode: String(payload.pincode).trim(),
      city: String(payload.city).trim().toUpperCase(),
      state: String(payload.state || '').trim().toUpperCase(),
      locality: String(payload.locality || '').trim(),
      building: String(payload.building || '').trim(),
      landmark: String(payload.landmark || '').trim(),
      type: payload.type || 'Home',
      isDefault:
        Boolean(payload.isDefault) ||
        store.addresses.filter((a: any) => String(a.userId) === ownerId).length === 0,
    };
    store.addresses.unshift(newAddr);
    saveStore(store);
    res.status(201).json({ address: newAddr });
  });

  app.patch('/api/addresses/:id', requireAuth('customer'), (req, res) => {
    const authUser = (req as any).authUser;
    const addr = store.addresses.find((a: any) => a.id === req.params.id);
    if (!addr) return res.status(404).json({ error: 'Address not found' });
    if (String(addr.userId) !== String(authUser.id)) {
      return res.status(403).json({ error: 'You can only update your own addresses.' });
    }
    if (req.body.isDefault) {
      store.addresses.forEach((a: any) => {
        if (String(a.userId) === String(addr.userId)) a.isDefault = false;
      });
    }
    const allowed = ['name', 'phone', 'pincode', 'city', 'state', 'locality', 'building', 'landmark', 'type', 'isDefault'];
    for (const k of allowed) {
      if (req.body[k] !== undefined) addr[k] = req.body[k];
    }
    saveStore(store);
    res.json({ address: addr });
  });

  app.delete('/api/addresses/:id', requireAuth('customer'), (req, res) => {
    const authUser = (req as any).authUser;
    const addr = store.addresses.find((a: any) => a.id === req.params.id);
    if (!addr) return res.status(404).json({ error: 'Address not found' });
    if (String(addr.userId) !== String(authUser.id)) {
      return res.status(403).json({ error: 'You can only delete your own addresses.' });
    }
    store.addresses = store.addresses.filter((a: any) => a.id !== req.params.id);
    saveStore(store);
    res.json({ deleted: true });
  });

  // ── Saved Cards (Mock tokenized display) ─────────────────────────────────
  app.get('/api/saved-cards', requireAuth('customer'), (req, res) => {
    const authUser = (req as any).authUser;
    const requested = req.query.userId ? String(req.query.userId) : String(authUser.id);
    if (requested !== String(authUser.id)) {
      return res.status(403).json({ error: 'You can only view your own saved cards.' });
    }
    res.json({ cards: store.savedCardsByUser[requested] || [] });
  });

  app.post('/api/saved-cards', requireAuth('customer'), (req, res) => {
    const authUser = (req as any).authUser;
    const ownerId = String(authUser.id);
    const { brand = 'VISA', last4, holderName, expiry } = req.body || {};
    if (!last4) return res.status(400).json({ error: 'Card details incomplete.' });
    if (!store.savedCardsByUser[ownerId]) store.savedCardsByUser[ownerId] = [];
    const card = { id: `card-${Date.now()}`, brand, last4: String(last4).slice(-4), holderName, expiry };
    store.savedCardsByUser[ownerId].push(card);
    saveStore(store);
    res.status(201).json({ card });
  });

  // ── Database-Backed Wishlist ─────────────────────────────────────────────
  app.get('/api/wishlist', requireAuth('customer'), (req, res) => {
    const authUser = (req as any).authUser;
    const ownerId = String(authUser.id);
    const clean = sanitizeWishlistIds(store.wishlists[ownerId] || []);
    res.json({ productIds: clean });
  });

  app.post('/api/wishlist/toggle', requireAuth('customer'), (req, res) => {
    const authUser = (req as any).authUser;
    const ownerId = String(authUser.id);
    const productId = String(req.body?.productId || '').trim();
    if (!productId || !store.products.some((p: any) => String(p.id) === productId)) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    const current = sanitizeWishlistIds(store.wishlists[ownerId] || []);
    const exists = current.includes(productId);
    const next = exists ? current.filter((id) => id !== productId) : [productId, ...current];
    store.wishlists[ownerId] = next;
    saveStore(store);
    res.json({ productIds: next, wishlisted: !exists });
  });

  app.post('/api/wishlist/merge', requireAuth('customer'), (req, res) => {
    const authUser = (req as any).authUser;
    const ownerId = String(authUser.id);
    const existing = sanitizeWishlistIds(store.wishlists[ownerId] || []);
    const incoming = sanitizeWishlistIds(req.body?.productIds || []);
    const merged = Array.from(new Set([...incoming, ...existing]));
    store.wishlists[ownerId] = merged;
    saveStore(store);
    res.json({ productIds: merged });
  });

  // ── Wishlist & Coupons ───────────────────────────────────────────────────
  app.get('/api/coupons', (req, res) => {
    const userId = String(req.query.userId || '').trim();
    const coupons = store.coupons
      .filter((c: any) => c.active)
      .map((c: any) => {
        const priorOrder = userId ? findUserCouponRedemption(userId, c.code) : null;
        return {
          ...c,
          oneTimePerUser: true,
          usedByUser: Boolean(priorOrder),
          usedOrderId: priorOrder?.id || null,
        };
      });
    res.json({ coupons });
  });

  app.post('/api/coupons/validate', (req, res) => {
    const { code, subtotal = 0, userId = '' } = req.body || {};
    const c = store.coupons.find(
      (cp: any) => cp.active && cp.code.toUpperCase() === String(code || '').trim().toUpperCase()
    );
    if (!c) return res.status(404).json({ error: 'Coupon code is invalid or expired.' });
    const priorOrder = userId ? findUserCouponRedemption(userId, c.code) : null;
    if (priorOrder) {
      return res.status(409).json({
        error: `You have already used coupon "${c.code}" on this account (limit: 1 use per account).`,
        alreadyUsed: true,
        orderId: priorOrder.id,
      });
    }
    if (Number(subtotal) < c.minCartValue) {
      return res.status(400).json({ error: `Minimum order value of ₹${c.minCartValue} required for ${c.code}.` });
    }
    const discount = Math.min(Math.round((Number(subtotal) * c.discountPercent) / 100), c.maxDiscount);
    res.json({
      valid: true,
      coupon: { ...c, oneTimePerUser: true, usedByUser: false, usedOrderId: null },
      discount,
    });
  });

  // ── Persistent Per-User Cart & Live Stock Validation ─────────────────────
  app.get('/api/cart', requireAuth('customer'), (req, res) => {
    const ownerId = String((req as any).authUser.id);
    const rawItems = store.carts[ownerId] || [];
    res.json(enrichAndValidateCartItems(rawItems));
  });

  app.put('/api/cart', requireAuth('customer'), (req, res) => {
    const ownerId = String((req as any).authUser.id);
    const stored = sanitizeStoredCartItems(req.body?.items || []);
    store.carts[ownerId] = stored;
    saveStore(store);
    res.json(enrichAndValidateCartItems(stored));
  });

  app.post('/api/cart/merge', requireAuth('customer'), (req, res) => {
    const ownerId = String((req as any).authUser.id);
    const existing = store.carts[ownerId] || [];
    const incoming = req.body?.items || [];
    const merged = mergeStoredCarts(existing, incoming);
    store.carts[ownerId] = merged;
    saveStore(store);
    res.json(enrichAndValidateCartItems(merged));
  });

  app.delete('/api/cart', requireAuth('customer'), (req, res) => {
    const ownerId = String((req as any).authUser.id);
    delete store.carts[ownerId];
    saveStore(store);
    res.json({ items: [], issues: [], valid: true, hasOutOfStock: false, hasStockIssues: false, subtotal: 0 });
  });

  app.post('/api/cart/validate', (req, res) => {
    const userId = String(req.body?.userId || '').trim();
    const rawItems = Array.isArray(req.body?.items)
      ? req.body.items
      : userId
        ? (store.carts[userId] || [])
        : [];
    res.json(enrichAndValidateCartItems(rawItems));
  });

  // ── Razorpay Order Creation & Verification ───────────────────────────────
  app.post('/api/payments/razorpay/order', requireAuth('customer'), async (req, res) => {
    try {
      const userId = String((req as any).authUser.id);
      const { items = [], couponCode = '', address } = req.body || {};
      if (!items.length || !address) {
        return res.status(400).json({ error: 'Cart items and delivery address are required.' });
      }
      const { enrichedItems, subtotal, discount, shippingFee, total, appliedCoupon } = computeOrderAmounts(
        items,
        couponCode,
        String(userId)
      );
      const amountPaise = total * 100;
      const receipt = `SHN-${Date.now().toString().slice(-6)}`;

      let razorpayOrderId = `order_test_${Date.now()}`;
      let mode = 'simulated_test';

      if (hasLiveRazorpayKeys()) {
        const { keyId, keySecret } = getRazorpayCreds();
        const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${auth}`,
          },
          body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt }),
        });
        if (!rzpRes.ok) {
          const errText = await rzpRes.text();
          if (rzpRes.status === 401 || errText.includes('Authentication failed')) {
            return res.status(502).json({
              error:
                'Razorpay rejected RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (Authentication failed). Double-check or regenerate your Test Mode API keys in Razorpay Dashboard and update them in Secrets (or clear them to use simulated test checkout).',
            });
          }
          return res.status(502).json({ error: `Razorpay order creation failed: ${errText}` });
        }
        const rzpData: any = await rzpRes.json();
        razorpayOrderId = rzpData.id;
        mode = 'live_test_sdk';
      }

      res.json({
        razorpayOrderId,
        keyId: getRazorpayCreds().keyId || 'rzp_test_SHINE_DEMO',
        amount: amountPaise,
        currency: 'INR',
        mode,
        summary: { enrichedItems, subtotal, discount, shippingFee, total, appliedCoupon },
      });
    } catch (err) {
      res.status(400).json({ error: getErrMessage(err) });
    }
  });

  app.post('/api/payments/razorpay/verify', requireAuth('customer'), (req, res) => {
    try {
      const userId = String((req as any).authUser.id);
      const {
        items = [],
        couponCode = '',
        address,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        paymentModeDetail = 'UPI · Razorpay Test',
        simulated = true,
      } = req.body || {};

      if (!items.length || !address || !razorpayOrderId) {
        return res.status(400).json({ error: 'Missing required payment verification details.' });
      }

      if (!simulated && hasLiveRazorpayKeys()) {
        const { keySecret: secret } = getRazorpayCreds();
        const expected = crypto
          .createHmac('sha256', secret)
          .update(`${razorpayOrderId}|${razorpayPaymentId}`)
          .digest('hex');
        if (expected !== razorpaySignature) {
          return res.status(400).json({ error: 'Razorpay payment signature verification failed.' });
        }
      }

      const { enrichedItems, subtotal, discount, shippingFee, total, appliedCoupon } = computeOrderAmounts(
        items,
        couponCode,
        userId
      );
      const orderId = generateOrderId();

      // Atomic stock decrement after verified payment (per color variant)
      for (const item of enrichedItems) {
        adjustInventory(
          item.productId,
          -item.qty,
          'SALE_DEDUCTION',
          orderId,
          `Confirmed online order (${paymentModeDetail}) · ${item.color}`,
          item.color
        );
      }

      const order = {
        id: orderId,
        userId,
        customerName: address.name,
        customerPhone: address.phone,
        items: enrichedItems,
        address,
        couponCode: appliedCoupon,
        subtotal,
        discount,
        shippingFee,
        total,
        paymentMethod: 'RAZORPAY',
        paymentModeDetail,
        paymentStatus: 'PAID',
        orderStatus: 'CONFIRMED',
        razorpayOrderId,
        razorpayPaymentId: razorpayPaymentId || `pay_test_${Date.now()}`,
        refundId: null,
        refundedAt: null,
        createdAt: new Date().toISOString(),
      };
      store.orders.unshift(order);
      if (store.carts && userId) {
        delete store.carts[String(userId)];
      }
      saveStore(store);

      res.status(201).json({ order, verified: true });
    } catch (err) {
      res.status(400).json({ error: getErrMessage(err) });
    }
  });

  // Cash on Delivery order placement
  app.post('/api/orders', requireAuth('customer'), (req, res) => {
    try {
      const userId = String((req as any).authUser.id);
      const { items = [], couponCode = '', address } = req.body || {};
      if (!items.length || !address) {
        return res.status(400).json({ error: 'Items and delivery address are required.' });
      }
      const { enrichedItems, subtotal, discount, shippingFee, total, appliedCoupon } = computeOrderAmounts(
        items,
        couponCode,
        userId
      );
      const orderId = generateOrderId();
      for (const item of enrichedItems) {
        adjustInventory(
          item.productId,
          -item.qty,
          'SALE_DEDUCTION',
          orderId,
          `Cash on Delivery order confirmed · ${item.color}`,
          item.color
        );
      }
      const order = {
        id: orderId,
        userId,
        customerName: address.name,
        customerPhone: address.phone,
        items: enrichedItems,
        address,
        couponCode: appliedCoupon,
        subtotal,
        discount,
        shippingFee,
        total,
        paymentMethod: 'COD',
        paymentModeDetail: 'Cash on Delivery',
        paymentStatus: 'PENDING',
        orderStatus: 'CONFIRMED',
        razorpayOrderId: null,
        razorpayPaymentId: null,
        refundId: null,
        refundedAt: null,
        createdAt: new Date().toISOString(),
      };
      store.orders.unshift(order);
      if (store.carts && userId) {
        delete store.carts[String(userId)];
      }
      saveStore(store);
      res.status(201).json({ order });
    } catch (err) {
      res.status(400).json({ error: getErrMessage(err) });
    }
  });

  app.get('/api/orders', requireAuth(), (req, res) => {
    const authUser = (req as any).authUser;
    const requested = req.query.userId ? String(req.query.userId) : null;
    if (authUser.role === 'seller') {
      const orders = requested
        ? store.orders.filter((o: any) => String(o.userId) === requested)
        : store.orders;
      return res.json({ orders });
    }
    if (requested && requested !== String(authUser.id)) {
      return res.status(403).json({ error: 'You can only view your own orders.' });
    }
    const orders = store.orders.filter((o: any) => String(o.userId) === String(authUser.id));
    res.json({ orders });
  });

  // ── Cancel Order → Auto Refund + Auto Inventory Restore ──────────────────
  app.post('/api/orders/:id/cancel-refund', requireAuth(), (req, res) => {
    const authUser = (req as any).authUser;
    const order = store.orders.find((o: any) => o.id === req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (String(order.userId) !== String(authUser.id) && authUser.role !== 'seller') {
      return res.status(403).json({ error: 'You are not authorized to cancel this order.' });
    }
    if (order.orderStatus === 'CANCELLED') {
      return res.status(400).json({ error: 'This order is already cancelled and refunded.' });
    }
    if (order.orderStatus === 'DELIVERED') {
      return res.status(400).json({ error: 'Delivered orders cannot be auto-cancelled.' });
    }

    order.orderStatus = 'CANCELLED';
    const wasPaidOnline = order.paymentStatus === 'PAID';
    order.paymentStatus = wasPaidOnline ? 'REFUNDED' : 'CANCELLED';
    if (wasPaidOnline) {
      order.refundId = `rfnd_${Date.now().toString().slice(-8)}`;
      order.refundedAt = new Date().toISOString();
      const user = store.users.find((u: any) => u.id === order.userId);
      if (user) {
        user.walletBalance = Number(user.walletBalance || 0) + Number(order.total || 0);
      }
    }

    const restocked: any[] = [];
    for (const item of order.items) {
      const result = adjustInventory(
        item.productId,
        item.qty,
        'CANCEL_RESTOCK',
        order.id,
        wasPaidOnline
          ? `Order cancelled & refunded (${order.refundId}) — auto-restocked (${item.color})`
          : `COD order cancelled — auto-restocked (${item.color})`,
        item.color
      );
      if (result) {
        restocked.push({
          productId: item.productId,
          productName: item.name,
          restoredQty: item.qty,
          newStockCount: result.product.stockCount,
        });
      }
    }

    saveStore(store);
    res.json({
      order,
      refunded: wasPaidOnline,
      refundId: order.refundId,
      restocked,
      user: store.users.find((u: any) => u.id === order.userId) || null,
    });
  });

  // ── Seller Portal APIs ───────────────────────────────────────────────────
  app.get('/api/seller/summary', requireSeller, (_req, res) => {
    const activeOrders = store.orders.filter((o: any) => !['CANCELLED', 'DELIVERED'].includes(o.orderStatus));
    const refundedOrders = store.orders.filter((o: any) => o.paymentStatus === 'REFUNDED');
    const paidOrders = store.orders.filter((o: any) => o.paymentStatus === 'PAID');
    const revenue = paidOrders.reduce((acc: number, o: any) => acc + Number(o.total || 0), 0);
    const lowStock = store.products.filter((p: any) => Number(p.stockCount) <= 12);
    res.json({
      revenue,
      totalOrders: store.orders.length,
      activeOrdersCount: activeOrders.length,
      refundedOrdersCount: refundedOrders.length,
      refundedAmount: refundedOrders.reduce((acc: number, o: any) => acc + Number(o.total || 0), 0),
      totalProducts: store.products.length,
      totalBrands: getCanonicalBrandsList().length,
      totalReviews: (store.reviews || []).length,
      lowStockCount: lowStock.length,
      totalStockUnits: store.products.reduce((acc: number, p: any) => acc + Number(p.stockCount || 0), 0),
    });
  });

  app.post('/api/seller/products', requireSeller, (req, res) => {
    try {
      const body = req.body || {};
      if (!body.name || !body.category) {
        return res.status(400).json({ error: 'Name and category are required.' });
      }

      // Resolve brand case-insensitively and persist new custom brands
      const rawBrand = cleanBrandName(body.brand || 'SHINE Studio') || 'SHINE Studio';
      const existingBrand = findBrandCaseInsensitive(rawBrand);
      const canonicalBrand = existingBrand || rawBrand;
      if (!existingBrand) {
        if (!Array.isArray(store.brands)) store.brands = getCanonicalBrandsList();
        store.brands.push(canonicalBrand);
        store.brands = getCanonicalBrandsList();
      }

      const defaultImg = store.products[0]?.images?.[0]?.url || '';
      const fallbackImages = body.imageUrl && isAllowedProductImageUrl(body.imageUrl)
        ? [{ url: body.imageUrl.trim(), style: { objectPosition: '50% 35%' } }]
        : defaultImg
        ? [{ url: defaultImg, style: { objectPosition: '50% 35%' } }]
        : [];

      let colorVariants: any[] = [];
      if (Array.isArray(body.colorVariants) && body.colorVariants.length > 0) {
        colorVariants = sanitizeColorVariants(body.colorVariants, Number(body.price || 1), Number(body.mrp || body.price || 1), Number(body.stockCount ?? 15), fallbackImages);
      } else {
        if (!body.price || Number(body.price) <= 0) {
          return res.status(400).json({ error: 'Name, category, and valid price are required.' });
        }
        const colors = Array.isArray(body.colors) && body.colors.length ? body.colors : ['Black'];
        const price = Number(body.price);
        const mrp = Math.max(price, Number(body.mrp || Math.round(price * 1.4)));
        const stockCount = Math.max(0, Number(body.stockCount ?? 15));
        colorVariants = sanitizeColorVariants(
          colors.map((c: string, i: number) => ({
            name: c,
            price,
            mrp,
            stockCount: i === 0 ? stockCount : 0,
            images: fallbackImages,
            isDefault: i === 0,
          })),
          price,
          mrp,
          stockCount,
          fallbackImages
        );
      }

      const newProduct: any = {
        id: `prod-${Date.now()}`,
        sku: body.sku || `SHN-${Date.now().toString().slice(-5)}`,
        name: String(body.name).trim(),
        brand: canonicalBrand,
        category: body.category,
        subcategory: body.subcategory || body.category,
        gender: body.gender || 'Women',
        price: 0,
        mrp: 0,
        discount: 0,
        rating: 4.5,
        reviewsCount: 0,
        stockCount: 0,
        colors: [],
        selectedColorDefault: '',
        colorVariants,
        sizes: Array.isArray(body.sizes) && body.sizes.length ? body.sizes : ['S', 'M', 'L', 'XL'],
        occasion: body.occasion || 'Casual',
        fit: body.fit || 'Regular Fit',
        material: body.material || 'Cotton Blend',
        usp: body.usp || 'New Studio Drop',
        tags: ['NEW', ...(body.trending ? ['TRENDING'] : [])],
        trending: Boolean(body.trending),
        isNew: true,
        description: body.description || 'Contemporary minimalist essential crafted for everyday versatility.',
        soldBy: 'SHINE Fast Fashion Pvt Ltd, Mumbai, Maharashtra 403702',
        origin: 'INDIA',
        netQty: '1 N',
        images: fallbackImages,
        previewMediaUrl: body.previewMediaUrl && isAllowedProductImageUrl(body.previewMediaUrl) ? String(body.previewMediaUrl).trim() : '',
        previewMediaType: body.previewMediaUrl && isAllowedProductImageUrl(body.previewMediaUrl) ? body.previewMediaType || '' : '',
        previewMediaPublicId:
          body.previewMediaUrl && isAllowedProductImageUrl(body.previewMediaUrl)
            ? sanitizeCloudinaryPublicId(body.previewMediaPublicId)
            : '',
        createdAt: new Date().toISOString(),
      };
      syncProductFromVariants(newProduct);

      store.products.unshift(newProduct);
      store.inventoryLogs.unshift({
        id: `log-${Date.now()}`,
        productId: newProduct.id,
        productName: newProduct.name,
        sku: newProduct.sku,
        action: 'SELLER_ADJUSTMENT',
        delta: newProduct.stockCount,
        previousStock: 0,
        newStock: newProduct.stockCount,
        orderRef: null,
        note: `Initial stock across ${colorVariants.length} color variant${colorVariants.length > 1 ? 's' : ''}`,
        createdAt: new Date().toISOString(),
      });
      saveStore(store);
      res.status(201).json({ product: newProduct, brands: store.brands });
    } catch (err) {
      res.status(400).json({ error: getErrMessage(err, 'Could not create product.') });
    }
  });

  app.patch('/api/seller/products/:id', requireSeller, (req, res) => {
    try {
      const product = store.products.find((p: any) => p.id === req.params.id);
      if (!product) return res.status(404).json({ error: 'Product not found' });
      const previousAssets = collectProductCloudinaryAssets(product);
      const oldStock = Number(product.stockCount || 0);
      const body = req.body || {};
      const fields = ['name', 'category', 'subcategory', 'gender', 'description', 'occasion', 'fit', 'material', 'usp', 'trending'];
      for (const f of fields) {
        if (body[f] !== undefined) product[f] = body[f];
      }
      if (body.previewMediaUrl !== undefined) {
        const nextPreviewUrl = String(body.previewMediaUrl || '').trim();
        if (!nextPreviewUrl) {
          product.previewMediaUrl = '';
          product.previewMediaType = '';
          product.previewMediaPublicId = '';
        } else if (isAllowedProductImageUrl(nextPreviewUrl)) {
          product.previewMediaUrl = nextPreviewUrl;
          product.previewMediaType = body.previewMediaType || '';
          product.previewMediaPublicId = sanitizeCloudinaryPublicId(body.previewMediaPublicId);
        } else {
          return res.status(400).json({ error: 'Preview media URL must start with https:// or http://.' });
        }
      } else if (body.previewMediaType !== undefined) {
        product.previewMediaType = body.previewMediaType;
      }

      if (body.brand !== undefined) {
        const rawBrand = cleanBrandName(body.brand);
        if (rawBrand) {
          const existingBrand = findBrandCaseInsensitive(rawBrand);
          product.brand = existingBrand || rawBrand;
          if (!existingBrand) {
            if (!Array.isArray(store.brands)) store.brands = getCanonicalBrandsList();
            store.brands.push(product.brand);
            store.brands = getCanonicalBrandsList();
          }
        }
      }

      if (body.sizes) product.sizes = body.sizes;

      if (Array.isArray(body.colorVariants) && body.colorVariants.length > 0) {
        const fallbackImages = product.images?.length ? product.images : [];
        product.colorVariants = sanitizeColorVariants(body.colorVariants, product.price, product.mrp, 0, fallbackImages);
        syncProductFromVariants(product);
        const delta = Number(product.stockCount || 0) - oldStock;
        if (delta !== 0) {
          store.inventoryLogs.unshift({
            id: `log-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            action: 'SELLER_ADJUSTMENT',
            delta,
            previousStock: oldStock,
            newStock: product.stockCount,
            orderRef: null,
            note: `Updated color variants (${product.colorVariants.length} colors)`,
            createdAt: new Date().toISOString(),
          });
        }
      } else {
        if (body.imageUrl && isAllowedProductImageUrl(body.imageUrl)) {
          product.images = [{ url: body.imageUrl.trim(), style: { objectPosition: '50% 35%' } }, ...(product.images || []).slice(1)];
        }
        if (body.price !== undefined) product.price = Number(body.price);
        if (body.mrp !== undefined) product.mrp = Number(body.mrp);
        product.discount = product.mrp > product.price ? Math.round(((product.mrp - product.price) / product.mrp) * 100) : 0;
        if (body.colors) product.colors = body.colors;
        if (body.stockCount !== undefined && Number(body.stockCount) !== oldStock) {
          const nextStock = Math.max(0, Number(body.stockCount));
          const delta = nextStock - oldStock;
          adjustInventory(product.id, delta, 'SELLER_ADJUSTMENT', null, 'Manual stock update from Seller Portal');
        }
      }

      saveStore(store);

      // Best-effort cleanup of Cloudinary assets removed during this edit
      const nextAssets = collectProductCloudinaryAssets(product);
      for (const [oldPid, resourceType] of previousAssets.entries()) {
        if (!nextAssets.has(oldPid) && !isCloudinaryIdReferencedElsewhere(oldPid, product.id)) {
          void deleteFromCloudinary(oldPid, resourceType);
        }
      }

      res.json({ product, brands: store.brands });
    } catch (err) {
      res.status(400).json({ error: getErrMessage(err, 'Could not update product.') });
    }
  });

  app.post('/api/seller/upload-media', requireSeller, async (req, res) => {
    try {
      if (!hasCloudinaryCreds()) {
        return res.status(503).json({
          error:
            'Cloudinary is not configured. Please add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to your server environment.',
        });
      }

      const { filename = 'media', dataUrl = '', purpose = '' } = req.body || {};
      const match = String(dataUrl).match(
        /^data:(image\/(?:gif|png|jpeg|webp)|video\/(?:mp4|webm|quicktime));base64,([A-Za-z0-9+/=]+)$/
      );
      if (!match) {
        return res.status(400).json({ error: 'Only JPG, PNG, WEBP, GIF, MP4, WebM, or MOV files are supported.' });
      }
      const mime = match[1];
      const isVideo = mime.startsWith('video/');
      const isGif = mime === 'image/gif';
      const normalizedPurpose: 'product' | 'preview' =
        purpose === 'product'
          ? 'product'
          : purpose === 'preview' || isVideo || isGif
          ? 'preview'
          : 'product';

      if (normalizedPurpose === 'product' && !['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
        return res.status(400).json({ error: 'Product photos must be JPG, PNG, or WEBP.' });
      }

      const buf = Buffer.from(match[2], 'base64');
      const maxBytes = normalizedPurpose === 'product' ? MAX_REVIEW_IMAGE_BYTES : MAX_PREVIEW_MEDIA_BYTES;
      if (buf.length === 0 || buf.length > maxBytes) {
        return res.status(400).json({
          error:
            normalizedPurpose === 'product'
              ? 'Each compressed product image must be under 1 MB before uploading.'
              : 'Hover preview GIF/video must be under 10 MB.',
        });
      }
      if (!isMatchingMediaMagicBytes(buf, mime)) {
        return res.status(400).json({
          error: 'Uploaded file content does not match a valid image or video format.',
        });
      }

      const folder = normalizedPurpose === 'product' ? 'shine/products' : 'shine/previews';
      const resourceType: 'image' | 'video' = isVideo ? 'video' : 'image';
      const uploaded = await uploadBufferToCloudinary({
        buf,
        mime,
        folder,
        filename: String(filename || normalizedPurpose),
        resourceType,
      });

      const mediaType = isVideo ? 'video' : isGif ? 'gif' : 'image';
      res.status(201).json({
        url: uploaded.url,
        publicId: uploaded.publicId,
        sizeBytes: uploaded.sizeBytes,
        storage: 'cloudinary',
        mediaType,
        mime,
      });
    } catch (err) {
      const msg = getErrMessage(err, 'Failed to upload media file.');
      const status = msg.toLowerCase().includes('cloudinary') ? 502 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.delete('/api/seller/products/:id', requireSeller, (req, res) => {
    const idx = store.products.findIndex((p: any) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Product not found' });
    const [removed] = store.products.splice(idx, 1);
    const removedAssets = collectProductCloudinaryAssets(removed);
    saveStore(store);

    for (const [oldPid, resourceType] of removedAssets.entries()) {
      if (!isCloudinaryIdReferencedElsewhere(oldPid)) {
        void deleteFromCloudinary(oldPid, resourceType);
      }
    }

    res.json({ deleted: true });
  });

  app.get('/api/seller/orders', requireSeller, (_req, res) => {
    res.json({ orders: store.orders });
  });

  app.patch('/api/seller/orders/:id/status', requireSeller, (req, res) => {
    const order = store.orders.find((o: any) => o.id === req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const { status } = req.body || {};
    const allowed = ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: 'Invalid status. Use cancel-refund endpoint for cancellations.' });
    }
    if (order.orderStatus === 'CANCELLED') {
      return res.status(400).json({ error: 'Cancelled orders cannot be reopened.' });
    }
    order.orderStatus = status;
    if (status === 'DELIVERED' && order.paymentMethod === 'COD') {
      order.paymentStatus = 'PAID';
    }
    saveStore(store);
    res.json({ order });
  });

  app.get('/api/seller/inventory-logs', requireSeller, (_req, res) => {
    res.json({ logs: store.inventoryLogs.slice(0, 80) });
  });

  // ── Gemini AI Style Assistant Chatbot (server-side Interactions API) ────
  app.post('/api/chat', async (req, res) => {
    try {
      const { message = '', history = [] } = req.body || {};
      if (!String(message).trim()) return res.status(400).json({ error: 'Message cannot be empty.' });
      if (!process.env.GEMINI_API_KEY) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured in Secrets yet. Please add your key to enable live AI styling.',
        });
      }

      const catalogDigest = store.products
        .slice(0, 16)
        .map((p: any) => {
          const priceLabel =
            Array.isArray(p.colorVariants) && p.colorVariants.length > 0
              ? (() => {
                  const ps = p.colorVariants.map((v: any) => Number(v.price));
                  const lo = Math.min(...ps);
                  const hi = Math.max(...ps);
                  return lo === hi ? `₹${lo}` : `₹${lo}-₹${hi}`;
                })()
              : `₹${p.price}`;
          return `- [${p.id}] ${p.name} | Brand: ${p.brand || 'SHINE'} | ${priceLabel} (${p.category}, ${p.gender}, colors: ${(p.colors || []).join('/')}, sizes: ${(p.sizes || []).join('/')}, stock: ${p.stockCount})`;
        })
        .join('\n');

      const systemInstruction = `You are SHINE's crisp, helpful fashion stylist and shopping assistant.
Keep answers concise (2-4 short sentences max), friendly, and practical. Never invent products outside the catalog below.
Store facts: Free shipping over ₹799 (₹49 below), 7-day easy returns & exchange, Cash on Delivery available, Razorpay Test Mode online checkout supported. Active coupons: SGZ2112 (25% off above ₹499), SHINE10 (10% off above ₹299), NEWDROP15 (15% off above ₹799).
When recommending products, cite the exact product name and ₹ price.
Cancelling an unshipped order automatically marks the payment Refunded, credits the customer wallet, and restores inventory stock.

Live Catalog:
${catalogDigest}`;

      const convoLines: string[] = [];
      for (const h of Array.isArray(history) ? history.slice(-6) : []) {
        if (h?.role === 'user') convoLines.push(`Shopper: ${String(h.text)}`);
        else if (h?.role === 'assistant') convoLines.push(`Stylist: ${String(h.text)}`);
      }
      convoLines.push(`Shopper: ${String(message)}`);

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: convoLines.join('\n'),
        system_instruction: systemInstruction,
        store: false,
      });

      const reply = (interaction.output_text || '').trim();
      if (!reply) {
        return res.status(502).json({ error: 'Assistant returned an empty response. Please try again.' });
      }

      const lowerReply = reply.toLowerCase();
      const suggestedProducts = store.products
        .filter((p: any) => lowerReply.includes(p.name.toLowerCase()) || lowerReply.includes(p.id.toLowerCase()))
        .slice(0, 3);

      res.json({ reply, suggestedProducts });
    } catch (err: unknown) {
      console.error('Gemini chat error:', err);
      const status =
        typeof err === 'object' && err && 'status' in err && typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      res.status(status).json({
        error: getErrMessage(err, 'Unable to reach SHINE Style Assistant right now.'),
      });
    }
  });

  // ── Mount Vite Middleware in Dev / Static Dist in Prod ───────────────────
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(FRONTEND_DIR, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      root: FRONTEND_DIR,
      configFile: path.resolve(FRONTEND_DIR, 'vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SHINE server running on http://localhost:${PORT}`);
  });
}

startServer();
