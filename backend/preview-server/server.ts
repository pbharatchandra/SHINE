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

// Helper: adjust inventory atomically and record ledger entry
function adjustInventory(
  productId: string,
  delta: number,
  action: string,
  orderRef: string | null,
  note: string
) {
  const product = store.products.find((p: any) => p.id === productId);
  if (!product) return null;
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

function computeOrderAmounts(items: any[], couponCode?: string) {
  let subtotal = 0;
  const enrichedItems: any[] = [];
  for (const item of items) {
    const product = store.products.find((p: any) => p.id === item.productId);
    if (!product) {
      throw new Error(`Product ${item.productId} not found.`);
    }
    const qty = Math.max(1, Number(item.qty || 1));
    if (product.stockCount < qty) {
      throw new Error(`Insufficient stock for "${product.name}". Only ${product.stockCount} left.`);
    }
    subtotal += product.price * qty;
    enrichedItems.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      image: product.images?.[0]?.url || '',
      imageStyle: product.images?.[0]?.style || {},
      size: item.size || product.sizes?.[0] || 'ONE SIZE',
      color: item.color || product.selectedColorDefault || product.colors?.[0] || 'Standard',
      unitPrice: product.price,
      qty,
    });
  }

  let discount = 0;
  let appliedCoupon: string | null = null;
  if (couponCode) {
    const c = store.coupons.find(
      (cp: any) => cp.active && cp.code.toUpperCase() === String(couponCode).trim().toUpperCase()
    );
    if (c && subtotal >= c.minCartValue) {
      discount = Math.min(Math.round((subtotal * c.discountPercent) / 100), c.maxDiscount);
      appliedCoupon = c.code;
    }
  }

  const shippingFee = subtotal - discount >= 799 ? 0 : 49;
  const total = Math.max(0, subtotal - discount + shippingFee);
  return { enrichedItems, subtotal, discount, shippingFee, total, appliedCoupon };
}

function hasLiveRazorpayKeys(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

async function startServer() {
  const app = express();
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
      razorpayKeyId: process.env.RAZORPAY_KEY_ID || null,
    });
  });

  // ── Catalog & Categories ─────────────────────────────────────────────────
  app.get('/api/categories', (_req, res) => {
    res.json({ categories: store.categories });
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
      list = list.filter((p: any) =>
        (p.colors || []).some((col: string) => cList.includes(col.toLowerCase()))
      );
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
      if (!Number.isNaN(d)) list = list.filter((p: any) => Number(p.discount || 0) >= d);
    }

    if (rating) {
      const r = Number(rating);
      if (!Number.isNaN(r)) list = list.filter((p: any) => Number(p.rating || 0) >= r);
    }

    if (minPrice !== '') list = list.filter((p: any) => p.price >= Number(minPrice));
    if (maxPrice !== '') list = list.filter((p: any) => p.price <= Number(maxPrice));
    if (trending === 'true') list = list.filter((p: any) => p.trending);

    switch (sort) {
      case 'price_asc':
        list.sort((a: any, b: any) => a.price - b.price);
        break;
      case 'price_desc':
        list.sort((a: any, b: any) => b.price - a.price);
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

  // ── Auth (Demo OTP for Customers & Dedicated Seller Login) ──────────────
  app.post('/api/auth/request-otp', (req, res) => {
    const { phone, email, role = 'customer' } = req.body || {};
    const identifier = String(role === 'seller' ? (phone || email || '').trim() : (phone || '').trim());
    if (!identifier) {
      return res.status(400).json({
        error: role === 'seller' ? 'Enter mobile number or store email.' : 'Enter a valid 10-digit mobile number.',
      });
    }
    const cleanPhone = identifier.replace(/\D/g, '');
    if (role === 'customer' && cleanPhone.length < 10) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
    }
    const key = `${role}:${identifier}`;
    store.otpChallenges[key] = {
      otp: DEMO_OTP,
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    saveStore(store);
    res.json({
      sent: true,
      identifier,
      role,
      expiresInSeconds: 30,
      demoOtp: DEMO_OTP,
      message: `OTP sent successfully. Demo OTP: ${DEMO_OTP}`,
    });
  });

  app.post('/api/auth/verify-otp', (req, res) => {
    const { phone, email, otp, role = 'customer' } = req.body || {};
    const identifier = String(role === 'seller' ? (phone || email || '').trim() : (phone || '').trim());
    if (!identifier || !otp) {
      return res.status(400).json({ error: 'Identifier and 4-digit OTP are required.' });
    }
    const key = `${role}:${identifier}`;
    const challenge = store.otpChallenges[key];
    const valid = (challenge && challenge.otp === String(otp).trim()) || String(otp).trim() === DEMO_OTP;
    if (!valid) {
      return res.status(400).json({ error: 'Invalid OTP. Please enter 1234 for demo access.' });
    }
    delete store.otpChallenges[key];

    let user = store.users.find(
      (u: any) => u.role === role && (u.phone === identifier || (u.email && u.email.toLowerCase() === identifier.toLowerCase()))
    );
    if (!user) {
      user = {
        id: `user-${role}-${Date.now()}`,
        role,
        phone: /^\d+$/.test(identifier) ? identifier : '9876543210',
        firstName: role === 'seller' ? 'Seller' : 'Shopper',
        lastName: '',
        screenName: role === 'seller' ? 'SHINE Seller' : 'SHINE Member',
        email: identifier.includes('@') ? identifier : '',
        storeName: role === 'seller' ? 'SHINE Partner Boutique' : undefined,
        gender: 'Female',
        dob: '',
        walletBalance: role === 'customer' ? 250 : 0,
      };
      store.users.push(user);
    }
    saveStore(store);
    res.json({ verified: true, user });
  });

  app.get('/api/profile/:userId', (req, res) => {
    const user = store.users.find((u: any) => u.id === req.params.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user });
  });

  app.patch('/api/profile/:userId', (req, res) => {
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
  app.get('/api/addresses', (req, res) => {
    const userId = req.query.userId;
    const addresses = userId
      ? store.addresses.filter((a: any) => a.userId === userId)
      : store.addresses;
    res.json({ addresses });
  });

  app.post('/api/addresses', (req, res) => {
    const payload = req.body || {};
    if (!payload.userId || !payload.name || !payload.phone || !payload.pincode || !payload.city) {
      return res.status(400).json({ error: 'Please complete all required address fields.' });
    }
    if (payload.isDefault) {
      store.addresses.forEach((a: any) => {
        if (a.userId === payload.userId) a.isDefault = false;
      });
    }
    const newAddr = {
      id: `addr-${Date.now()}`,
      userId: payload.userId,
      name: payload.name.trim(),
      phone: payload.phone.trim(),
      pincode: payload.pincode.trim(),
      city: payload.city.trim().toUpperCase(),
      state: (payload.state || '').trim().toUpperCase(),
      locality: (payload.locality || '').trim(),
      building: (payload.building || '').trim(),
      landmark: (payload.landmark || '').trim(),
      type: payload.type || 'Home',
      isDefault:
        Boolean(payload.isDefault) ||
        store.addresses.filter((a: any) => a.userId === payload.userId).length === 0,
    };
    store.addresses.unshift(newAddr);
    saveStore(store);
    res.status(201).json({ address: newAddr });
  });

  app.patch('/api/addresses/:id', (req, res) => {
    const addr = store.addresses.find((a: any) => a.id === req.params.id);
    if (!addr) return res.status(404).json({ error: 'Address not found' });
    if (req.body.isDefault) {
      store.addresses.forEach((a: any) => {
        if (a.userId === addr.userId) a.isDefault = false;
      });
    }
    Object.assign(addr, req.body);
    saveStore(store);
    res.json({ address: addr });
  });

  app.delete('/api/addresses/:id', (req, res) => {
    store.addresses = store.addresses.filter((a: any) => a.id !== req.params.id);
    saveStore(store);
    res.json({ deleted: true });
  });

  // ── Saved Cards (Mock tokenized display) ─────────────────────────────────
  app.get('/api/saved-cards', (req, res) => {
    const userId = String(req.query.userId || '');
    res.json({ cards: store.savedCardsByUser[userId] || [] });
  });

  app.post('/api/saved-cards', (req, res) => {
    const { userId, brand = 'VISA', last4, holderName, expiry } = req.body || {};
    if (!userId || !last4) return res.status(400).json({ error: 'Card details incomplete.' });
    if (!store.savedCardsByUser[userId]) store.savedCardsByUser[userId] = [];
    const card = { id: `card-${Date.now()}`, brand, last4: String(last4).slice(-4), holderName, expiry };
    store.savedCardsByUser[userId].push(card);
    saveStore(store);
    res.status(201).json({ card });
  });

  // ── Wishlist & Coupons ───────────────────────────────────────────────────
  app.get('/api/coupons', (_req, res) => {
    res.json({ coupons: store.coupons.filter((c: any) => c.active) });
  });

  app.post('/api/coupons/validate', (req, res) => {
    const { code, subtotal = 0 } = req.body || {};
    const c = store.coupons.find(
      (cp: any) => cp.active && cp.code.toUpperCase() === String(code || '').trim().toUpperCase()
    );
    if (!c) return res.status(404).json({ error: 'Coupon code is invalid or expired.' });
    if (Number(subtotal) < c.minCartValue) {
      return res.status(400).json({ error: `Minimum order value of ₹${c.minCartValue} required for ${c.code}.` });
    }
    const discount = Math.min(Math.round((Number(subtotal) * c.discountPercent) / 100), c.maxDiscount);
    res.json({ valid: true, coupon: c, discount });
  });

  // ── Razorpay Order Creation & Verification ───────────────────────────────
  app.post('/api/payments/razorpay/order', async (req, res) => {
    try {
      const { userId, items = [], couponCode = '', address } = req.body || {};
      if (!userId || !items.length || !address) {
        return res.status(400).json({ error: 'User, cart items, and delivery address are required.' });
      }
      const { enrichedItems, subtotal, discount, shippingFee, total, appliedCoupon } = computeOrderAmounts(items, couponCode);
      const amountPaise = total * 100;
      const receipt = `SHN-${Date.now().toString().slice(-6)}`;

      let razorpayOrderId = `order_test_${Date.now()}`;
      let mode = 'simulated_test';

      if (hasLiveRazorpayKeys()) {
        const keyId = process.env.RAZORPAY_KEY_ID || '';
        const keySecret = process.env.RAZORPAY_KEY_SECRET || '';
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
          return res.status(502).json({ error: `Razorpay order creation failed: ${errText}` });
        }
        const rzpData: any = await rzpRes.json();
        razorpayOrderId = rzpData.id;
        mode = 'live_test_sdk';
      }

      res.json({
        razorpayOrderId,
        keyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_SHINE_DEMO',
        amount: amountPaise,
        currency: 'INR',
        mode,
        summary: { enrichedItems, subtotal, discount, shippingFee, total, appliedCoupon },
      });
    } catch (err) {
      res.status(400).json({ error: getErrMessage(err) });
    }
  });

  app.post('/api/payments/razorpay/verify', (req, res) => {
    try {
      const {
        userId,
        items = [],
        couponCode = '',
        address,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        paymentModeDetail = 'UPI · Razorpay Test',
        simulated = true,
      } = req.body || {};

      if (!userId || !items.length || !address || !razorpayOrderId) {
        return res.status(400).json({ error: 'Missing required payment verification details.' });
      }

      if (!simulated && hasLiveRazorpayKeys()) {
        const secret = process.env.RAZORPAY_KEY_SECRET || '';
        const expected = crypto
          .createHmac('sha256', secret)
          .update(`${razorpayOrderId}|${razorpayPaymentId}`)
          .digest('hex');
        if (expected !== razorpaySignature) {
          return res.status(400).json({ error: 'Razorpay payment signature verification failed.' });
        }
      }

      const { enrichedItems, subtotal, discount, shippingFee, total, appliedCoupon } = computeOrderAmounts(items, couponCode);
      const orderId = `ORD-${Math.floor(1000 + Math.random() * 9000)}`;

      // Atomic stock decrement after verified payment
      for (const item of enrichedItems) {
        adjustInventory(
          item.productId,
          -item.qty,
          'SALE_DEDUCTION',
          orderId,
          `Confirmed online order (${paymentModeDetail})`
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
      saveStore(store);

      res.status(201).json({ order, verified: true });
    } catch (err) {
      res.status(400).json({ error: getErrMessage(err) });
    }
  });

  // Cash on Delivery order placement
  app.post('/api/orders', (req, res) => {
    try {
      const { userId, items = [], couponCode = '', address } = req.body || {};
      if (!userId || !items.length || !address) {
        return res.status(400).json({ error: 'User, items, and delivery address are required.' });
      }
      const { enrichedItems, subtotal, discount, shippingFee, total, appliedCoupon } = computeOrderAmounts(items, couponCode);
      const orderId = `ORD-${Math.floor(1000 + Math.random() * 9000)}`;
      for (const item of enrichedItems) {
        adjustInventory(item.productId, -item.qty, 'SALE_DEDUCTION', orderId, 'Cash on Delivery order confirmed');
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
      saveStore(store);
      res.status(201).json({ order });
    } catch (err) {
      res.status(400).json({ error: getErrMessage(err) });
    }
  });

  app.get('/api/orders', (req, res) => {
    const { userId } = req.query;
    const orders = userId ? store.orders.filter((o: any) => o.userId === userId) : store.orders;
    res.json({ orders });
  });

  // ── Cancel Order → Auto Refund + Auto Inventory Restore ──────────────────
  app.post('/api/orders/:id/cancel-refund', (req, res) => {
    const order = store.orders.find((o: any) => o.id === req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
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
          ? `Order cancelled & refunded (${order.refundId}) — auto-restocked`
          : `COD order cancelled — auto-restocked`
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
  app.get('/api/seller/summary', (_req, res) => {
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
      lowStockCount: lowStock.length,
      totalStockUnits: store.products.reduce((acc: number, p: any) => acc + Number(p.stockCount || 0), 0),
    });
  });

  app.post('/api/seller/products', (req, res) => {
    const body = req.body || {};
    if (!body.name || !body.price || !body.category) {
      return res.status(400).json({ error: 'Name, category, and price are required.' });
    }
    const price = Number(body.price);
    const mrp = Number(body.mrp || Math.round(price * 1.4));
    const discount = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
    const defaultImg = store.products[0]?.images?.[0]?.url || '';
    const newProduct = {
      id: `prod-${Date.now()}`,
      sku: body.sku || `SHN-${Date.now().toString().slice(-5)}`,
      name: body.name.trim(),
      brand: body.brand || 'SHINE Studio',
      category: body.category,
      subcategory: body.subcategory || body.category,
      gender: body.gender || 'Women',
      price,
      mrp,
      discount,
      rating: 4.5,
      reviewsCount: 1,
      stockCount: Math.max(0, Number(body.stockCount ?? 15)),
      colors: Array.isArray(body.colors) && body.colors.length ? body.colors : ['Black'],
      selectedColorDefault: Array.isArray(body.colors) && body.colors.length ? body.colors[0] : 'Black',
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
      images: [{ url: body.imageUrl || defaultImg, style: { objectPosition: '50% 35%' } }],
      previewMediaUrl: body.previewMediaUrl || '',
      previewMediaType: body.previewMediaType || '',
      createdAt: new Date().toISOString(),
    };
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
      note: 'Initial stock created by seller',
      createdAt: new Date().toISOString(),
    });
    saveStore(store);
    res.status(201).json({ product: newProduct });
  });

  app.patch('/api/seller/products/:id', (req, res) => {
    const product = store.products.find((p: any) => p.id === req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const oldStock = product.stockCount;
    const body = req.body || {};
    const fields = ['name', 'brand', 'category', 'subcategory', 'gender', 'description', 'occasion', 'fit', 'material', 'usp', 'trending', 'previewMediaUrl', 'previewMediaType'];
    for (const f of fields) {
      if (body[f] !== undefined) product[f] = body[f];
    }
    if (body.imageUrl) {
      product.images = [{ url: body.imageUrl, style: { objectPosition: '50% 35%' } }, ...(product.images || []).slice(1)];
    }
    if (body.price !== undefined) product.price = Number(body.price);
    if (body.mrp !== undefined) product.mrp = Number(body.mrp);
    product.discount = product.mrp > product.price ? Math.round(((product.mrp - product.price) / product.mrp) * 100) : 0;
    if (body.sizes) product.sizes = body.sizes;
    if (body.colors) product.colors = body.colors;
    if (body.stockCount !== undefined && Number(body.stockCount) !== oldStock) {
      const nextStock = Math.max(0, Number(body.stockCount));
      const delta = nextStock - oldStock;
      adjustInventory(product.id, delta, 'SELLER_ADJUSTMENT', null, 'Manual stock update from Seller Portal');
    }
    saveStore(store);
    res.json({ product });
  });

  app.post('/api/seller/upload-media', (req, res) => {
    try {
      const { filename = 'preview', dataUrl = '' } = req.body || {};
      const match = String(dataUrl).match(/^data:(image\/(?:gif|png|jpeg|webp)|video\/(?:mp4|webm|quicktime));base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ error: 'Only GIF, PNG, JPG, WEBP, MP4, WebM, or MOV files are supported.' });
      }
      const mime = match[1];
      const buf = Buffer.from(match[2], 'base64');
      if (buf.length > 12 * 1024 * 1024) {
        return res.status(400).json({ error: 'File size must be under 12 MB.' });
      }
      const extMap: Record<string, string> = {
        'image/gif': '.gif',
        'image/png': '.png',
        'image/jpeg': '.jpg',
        'image/webp': '.webp',
        'video/mp4': '.mp4',
        'video/webm': '.webm',
        'video/quicktime': '.mov',
      };
      const ext = extMap[mime] || '.bin';
      const safeBase = String(filename).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || 'media';
      const outName = `${safeBase}-${Date.now()}${ext}`;
      fs.writeFileSync(path.join(uploadsDir, outName), buf);
      const mediaType = mime.startsWith('video/') ? 'video' : mime === 'image/gif' ? 'gif' : 'image';
      res.status(201).json({ url: `/uploads/${outName}`, mediaType, mime });
    } catch (err) {
      res.status(500).json({ error: getErrMessage(err, 'Failed to upload media file.') });
    }
  });

  app.delete('/api/seller/products/:id', (req, res) => {
    const idx = store.products.findIndex((p: any) => p.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Product not found' });
    store.products.splice(idx, 1);
    saveStore(store);
    res.json({ deleted: true });
  });

  app.get('/api/seller/orders', (_req, res) => {
    res.json({ orders: store.orders });
  });

  app.patch('/api/seller/orders/:id/status', (req, res) => {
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

  app.get('/api/seller/inventory-logs', (_req, res) => {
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
        .map(
          (p: any) =>
            `- [${p.id}] ${p.name} | ₹${p.price} (${p.category}, ${p.gender}, sizes: ${p.sizes.join('/')}, stock: ${p.stockCount})`
        )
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
