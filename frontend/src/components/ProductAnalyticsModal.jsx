import React, { useEffect, useState } from 'react';
import {
  X,
  Heart,
  ShoppingCart,
  TrendingUp,
  Package,
  Star,
  Pencil,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { api } from '../utils/api.js';
import SafeImage from './SafeImage.jsx';

export default function ProductAnalyticsModal({ product, onClose, onEdit }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detailTab, setDetailTab] = useState('variants'); // 'variants' | 'likes' | 'carts' | 'buyers'
  const [hoverIdx, setHoverIdx] = useState(null);

  useEffect(() => {
    if (!product?.id) return undefined;
    let alive = true;
    setLoading(true);
    setError('');
    setDetailTab('variants');
    api.getSellerProductAnalytics(product.id)
      .then((res) => {
        if (!alive) return;
        setData(res);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err?.message || 'Could not load product analytics.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [product?.id]);

  if (!product) return null;

  const metrics = data?.metrics || {
    revenue: Number(product.revenue || 0),
    unitsSold: Number(product.unitsSold || 0),
    ordersCount: Number(product.ordersCount || 0),
    avgSellingPrice: Number(product.price || 0),
    likesCount: Number(product.likesCount || 0),
    inCartUsers: Number(product.inCartUsers || 0),
    inCartUnits: Number(product.inCartUnits || 0),
    stockCount: Number(product.stockCount || 0),
    rating: Number(product.rating || 0),
    reviewsCount: Number(product.reviewsCount || 0),
  };

  const series = Array.isArray(data?.salesSeries) ? data.salesSeries : [];
  const maxRev = Math.max(1, ...series.map((s) => Number(s.revenue || 0)));
  const activePoint = hoverIdx !== null && series[hoverIdx] ? series[hoverIdx] : null;
  const imgUrl = data?.product?.images?.[0]?.url || product.image || product.images?.[0]?.url || '';
  const imgStyle = data?.product?.images?.[0]?.style || product.imageStyle || product.images?.[0]?.style || {};

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-black/45 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white border border-neutral-950 shadow-2xl max-h-[92vh] flex flex-col animate-shine-scale"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-neutral-200 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-16 bg-neutral-100 overflow-hidden shrink-0 border border-neutral-200">
              <SafeImage
                src={imgUrl}
                alt={product.name}
                width={180}
                className="w-full h-full object-cover"
                style={imgStyle}
              />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-orange-600">
                Product Performance
              </p>
              <h3 className="font-display text-base font-bold text-neutral-950 truncate">
                {product.name}
              </h3>
              <p className="text-[11px] text-neutral-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                <span className="font-mono">{product.sku}</span>
                {product.brand && <span>· {product.brand}</span>}
                {product.category && <span>· {product.category}</span>}
                <span>· ₹{Number(product.price || 0).toLocaleString('en-IN')}</span>
                <span className="inline-flex items-center gap-0.5 text-neutral-700 font-medium">
                  · <Star className="w-3 h-3 fill-amber-400 text-amber-400" /> {Number(metrics.rating || 0).toFixed(1)} ({metrics.reviewsCount})
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onEdit && data?.product && (
              <button
                type="button"
                onClick={() => onEdit(data.product)}
                className="inline-flex items-center gap-1.5 h-8 px-3 border border-neutral-300 text-[11px] font-semibold text-neutral-800 hover:border-neutral-950"
              >
                <Pencil className="w-3 h-3" />
                Edit
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close product analytics"
              className="p-1.5 text-neutral-500 hover:text-neutral-950"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto shine-thin-scroll space-y-5 flex-1">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-neutral-500">
              <Loader2 className="w-5 h-5 animate-spin text-neutral-950" />
              <span>Loading product metrics...</span>
            </div>
          ) : error ? (
            <div className="p-4 border border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : (
            <>
              {/* 4 KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="border border-neutral-200 p-3.5 bg-neutral-50/40">
                  <div className="flex items-center justify-between text-neutral-500">
                    <span className="text-[11px] font-medium">Product Revenue</span>
                    <TrendingUp className="w-3.5 h-3.5 text-neutral-900" />
                  </div>
                  <p className="font-display text-xl font-bold text-neutral-950 mt-1 tabular-nums">
                    ₹{Number(metrics.revenue || 0).toLocaleString('en-IN')}
                  </p>
                  <p className="text-[10px] text-neutral-500 mt-0.5 tabular-nums">
                    {metrics.ordersCount} order{metrics.ordersCount === 1 ? '' : 's'} · avg ₹{Number(metrics.avgSellingPrice || 0).toLocaleString('en-IN')}
                  </p>
                </div>

                <div className="border border-neutral-200 p-3.5 bg-neutral-50/40">
                  <div className="flex items-center justify-between text-neutral-500">
                    <span className="text-[11px] font-medium">Units Sold</span>
                    <Package className="w-3.5 h-3.5 text-neutral-900" />
                  </div>
                  <p className="font-display text-xl font-bold text-neutral-950 mt-1 tabular-nums">
                    {metrics.unitsSold}
                  </p>
                  <p className={`text-[10px] mt-0.5 font-medium tabular-nums ${metrics.stockCount <= 12 ? 'text-orange-600' : 'text-emerald-700'}`}>
                    {metrics.stockCount} left in stock
                  </p>
                </div>

                <div className="border border-neutral-200 p-3.5 bg-neutral-50/40">
                  <div className="flex items-center justify-between text-neutral-500">
                    <span className="text-[11px] font-medium">People Liked</span>
                    <Heart className="w-3.5 h-3.5 text-red-500 fill-red-500" />
                  </div>
                  <p className="font-display text-xl font-bold text-neutral-950 mt-1 tabular-nums">
                    {metrics.likesCount}
                  </p>
                  <p className="text-[10px] text-neutral-500 mt-0.5">
                    Saved in wishlists
                  </p>
                </div>

                <div className="border border-neutral-200 p-3.5 bg-neutral-50/40">
                  <div className="flex items-center justify-between text-neutral-500">
                    <span className="text-[11px] font-medium">Added to Cart</span>
                    <ShoppingCart className="w-3.5 h-3.5 text-orange-600" />
                  </div>
                  <p className="font-display text-xl font-bold text-neutral-950 mt-1 tabular-nums">
                    {metrics.inCartUsers}
                  </p>
                  <p className="text-[10px] text-neutral-500 mt-0.5 tabular-nums">
                    {metrics.inCartUsers === 1 ? '1 shopper' : `${metrics.inCartUsers} shoppers`} · {metrics.inCartUnits} unit{metrics.inCartUnits === 1 ? '' : 's'}
                  </p>
                </div>
              </div>

              {/* 14-day Sales Trend */}
              <div className="border border-neutral-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h4 className="text-xs font-bold text-neutral-950">Last 14 Days Sales</h4>
                    <p className="text-[10px] text-neutral-500">Daily revenue from non-cancelled orders</p>
                  </div>
                  {activePoint ? (
                    <div className="text-[11px] font-semibold text-neutral-950 tabular-nums">
                      {activePoint.label}: ₹{Number(activePoint.revenue || 0).toLocaleString('en-IN')} · {activePoint.units} unit{activePoint.units === 1 ? '' : 's'}
                    </div>
                  ) : (
                    <div className="text-[10px] text-neutral-400">Hover a bar to inspect day</div>
                  )}
                </div>

                {series.every((s) => Number(s.revenue || 0) === 0) ? (
                  <div className="h-28 flex items-center justify-center bg-neutral-50 border border-dashed border-neutral-200 text-xs text-neutral-400">
                    No sales recorded for this product in the last 14 days.
                  </div>
                ) : (
                  <div className="h-28 flex items-end gap-1.5 pt-2">
                    {series.map((s, idx) => {
                      const pct = s.revenue > 0 ? Math.max(8, Math.round((Number(s.revenue) / maxRev) * 100)) : 2;
                      const isActive = hoverIdx === idx;
                      return (
                        <div
                          key={s.date}
                          className="flex-1 flex flex-col items-center gap-1 h-full justify-end cursor-pointer"
                          onMouseEnter={() => setHoverIdx(idx)}
                          onMouseLeave={() => setHoverIdx(null)}
                        >
                          <div
                            style={{ height: `${pct}%` }}
                            className={`w-full transition-colors ${
                              s.revenue > 0
                                ? isActive
                                  ? 'bg-orange-600'
                                  : 'bg-neutral-950'
                                : 'bg-neutral-200'
                            }`}
                          />
                          <span className="text-[9px] text-neutral-400 tabular-nums truncate w-full text-center">
                            {idx % 2 === 0 || idx === series.length - 1 ? s.label.split(' ')[0] : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Detail Tabs */}
              <div>
                <div className="flex items-center gap-1 border-b border-neutral-200 overflow-x-auto no-scrollbar">
                  {[
                    { id: 'variants', label: `Variants & Sizes` },
                    { id: 'likes', label: `Liked (${metrics.likesCount})` },
                    { id: 'carts', label: `In Cart (${metrics.inCartUsers})` },
                    { id: 'buyers', label: `Recent Orders (${(data?.recentBuyers || []).length})` },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`px-3.5 py-2 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors ${
                        detailTab === t.id
                          ? 'border-neutral-950 text-neutral-950'
                          : 'border-transparent text-neutral-500 hover:text-neutral-900'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="pt-4">
                  {detailTab === 'variants' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <p className="text-[11px] font-bold text-neutral-900 mb-2">By Color Variant</p>
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="border-b border-neutral-200 text-neutral-500 text-[11px]">
                              <th className="py-1.5 pr-2 font-semibold">Color</th>
                              <th className="py-1.5 pr-2 font-semibold text-right">Stock</th>
                              <th className="py-1.5 pr-2 font-semibold text-right">Sold</th>
                              <th className="py-1.5 font-semibold text-right">In Cart</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100">
                            {(data?.variantBreakdown || []).map((v) => (
                              <tr key={v.color}>
                                <td className="py-2 pr-2 font-medium text-neutral-900">{v.color}</td>
                                <td className={`py-2 pr-2 text-right tabular-nums font-semibold ${v.stockCount <= 5 ? 'text-orange-600' : 'text-neutral-700'}`}>
                                  {v.stockCount}
                                </td>
                                <td className="py-2 pr-2 text-right tabular-nums text-neutral-950 font-semibold">{v.unitsSold}</td>
                                <td className="py-2 text-right tabular-nums text-orange-600 font-semibold">{v.inCartUnits}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div>
                        <p className="text-[11px] font-bold text-neutral-900 mb-2">By Size</p>
                        {(data?.sizeBreakdown || []).length === 0 ? (
                          <p className="text-xs text-neutral-400 py-4">No size activity yet.</p>
                        ) : (
                          <table className="w-full text-xs text-left border-collapse">
                            <thead>
                              <tr className="border-b border-neutral-200 text-neutral-500 text-[11px]">
                                <th className="py-1.5 pr-2 font-semibold">Size</th>
                                <th className="py-1.5 pr-2 font-semibold text-right">Sold</th>
                                <th className="py-1.5 font-semibold text-right">In Cart</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-neutral-100">
                              {(data?.sizeBreakdown || []).map((sz) => (
                                <tr key={sz.size}>
                                  <td className="py-2 pr-2 font-medium text-neutral-900">{sz.size}</td>
                                  <td className="py-2 pr-2 text-right tabular-nums font-semibold text-neutral-950">{sz.unitsSold}</td>
                                  <td className="py-2 text-right tabular-nums font-semibold text-orange-600">{sz.inCartUnits}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </div>
                  )}

                  {detailTab === 'likes' && (
                    (data?.likedUsers || []).length === 0 ? (
                      <p className="text-xs text-neutral-400 py-6 text-center">No shoppers have wishlisted this item yet.</p>
                    ) : (
                      <div className="divide-y divide-neutral-100">
                        {data.likedUsers.map((u, idx) => (
                          <div key={`${u.userId}-${idx}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold text-neutral-950 truncate">{u.displayName}</p>
                              {u.email && <p className="text-[11px] text-neutral-500 truncate">{u.email}</p>}
                            </div>
                            <span className="text-[10px] text-neutral-400 shrink-0 tabular-nums">
                              {u.addedAt
                                ? new Date(u.addedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                                : 'Saved'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )
                  )}

                  {detailTab === 'carts' && (
                    (data?.cartUsers || []).length === 0 ? (
                      <p className="text-xs text-neutral-400 py-6 text-center">No shoppers currently have this item in their bag.</p>
                    ) : (
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="border-b border-neutral-200 text-neutral-500 text-[11px]">
                            <th className="py-1.5 pr-3 font-semibold">Shopper</th>
                            <th className="py-1.5 pr-3 font-semibold">Variant</th>
                            <th className="py-1.5 pr-3 font-semibold text-right">Qty</th>
                            <th className="py-1.5 font-semibold text-right">Updated</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {data.cartUsers.map((c, idx) => (
                            <tr key={`${c.userId}-${c.color}-${c.size}-${idx}`}>
                              <td className="py-2 pr-3">
                                <p className="font-semibold text-neutral-950">{c.displayName}</p>
                                {c.email && <p className="text-[10px] text-neutral-500">{c.email}</p>}
                              </td>
                              <td className="py-2 pr-3 text-neutral-700">{c.color} · {c.size}</td>
                              <td className="py-2 pr-3 text-right font-bold tabular-nums text-orange-600">{c.qty}</td>
                              <td className="py-2 text-right text-[10px] text-neutral-400 tabular-nums">
                                {c.updatedAt
                                  ? new Date(c.updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
                                  : 'Active'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )
                  )}

                  {detailTab === 'buyers' && (
                    (data?.recentBuyers || []).length === 0 ? (
                      <p className="text-xs text-neutral-400 py-6 text-center">No completed orders for this product yet.</p>
                    ) : (
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="border-b border-neutral-200 text-neutral-500 text-[11px]">
                            <th className="py-1.5 pr-3 font-semibold">Order</th>
                            <th className="py-1.5 pr-3 font-semibold">Customer</th>
                            <th className="py-1.5 pr-3 font-semibold">Variant</th>
                            <th className="py-1.5 pr-3 font-semibold text-right">Qty</th>
                            <th className="py-1.5 pr-3 font-semibold text-right">Amount</th>
                            <th className="py-1.5 font-semibold text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {data.recentBuyers.map((b, idx) => (
                            <tr key={`${b.orderId}-${idx}`}>
                              <td className="py-2 pr-3 font-mono font-bold text-neutral-950">{b.orderId}</td>
                              <td className="py-2 pr-3 text-neutral-700">{b.customerName}</td>
                              <td className="py-2 pr-3 text-neutral-600">{b.color} · {b.size}</td>
                              <td className="py-2 pr-3 text-right tabular-nums">{b.qty}</td>
                              <td className="py-2 pr-3 text-right font-semibold tabular-nums">₹{Number(b.amount || 0).toLocaleString('en-IN')}</td>
                              <td className="py-2 text-right font-semibold text-[11px] text-neutral-800">{b.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
