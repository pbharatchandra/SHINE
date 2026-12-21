import React, { useMemo, useState } from 'react';
import {
  TrendingUp,
  Heart,
  ShoppingCart,
  Package,
  RefreshCw,
  ChevronRight,
  Star,
  IndianRupee,
} from 'lucide-react';
import SafeImage from './SafeImage.jsx';

const SORT_OPTIONS = [
  { id: 'revenue', label: 'Top Revenue' },
  { id: 'sold', label: 'Most Sold' },
  { id: 'likes', label: 'Most Liked' },
  { id: 'cart', label: 'Most in Cart' },
];

const STATUS_META = [
  { key: 'CONFIRMED', label: 'Confirmed', bar: 'bg-neutral-400' },
  { key: 'PROCESSING', label: 'Processing', bar: 'bg-neutral-600' },
  { key: 'SHIPPED', label: 'Shipped', bar: 'bg-blue-600' },
  { key: 'DELIVERED', label: 'Delivered', bar: 'bg-emerald-600' },
  { key: 'CANCELLED', label: 'Cancelled', bar: 'bg-red-500' },
];

export default function SellerAnalytics({
  analytics,
  days,
  onChangeDays,
  onRefresh,
  loading,
  orders,
  onManageOrders,
  onSelectProduct,
}) {
  const [chartMetric, setChartMetric] = useState('revenue'); // 'revenue' | 'orders'
  const [hoverIdx, setHoverIdx] = useState(null);
  const [sortBy, setSortBy] = useState('revenue'); // 'revenue' | 'sold' | 'likes' | 'cart'
  const [query, setQuery] = useState('');

  const summary = analytics?.summary || {};
  const series = Array.isArray(analytics?.salesSeries) ? analytics.salesSeries : [];
  const statusBreakdown = analytics?.statusBreakdown || {};
  const categoryRevenue = Array.isArray(analytics?.categoryRevenue) ? analytics.categoryRevenue : [];
  const rawProducts = Array.isArray(analytics?.products) ? analytics.products : [];

  const maxChartValue = useMemo(() => {
    const vals = series.map((d) => Number(chartMetric === 'orders' ? d.orders : d.revenue) || 0);
    return Math.max(1, ...vals);
  }, [series, chartMetric]);

  const totalPipelineOrders = Math.max(
    1,
    STATUS_META.reduce((acc, s) => acc + Number(statusBreakdown[s.key] || 0), 0)
  );
  const maxCategoryValue = useMemo(
    () => Math.max(1, ...categoryRevenue.map((c) => Number(c.revenue || c.likes || c.units || 0))),
    [categoryRevenue]
  );

  const rankedProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? rawProducts.filter(
          (p) =>
            String(p.name || '').toLowerCase().includes(q) ||
            String(p.sku || '').toLowerCase().includes(q) ||
            String(p.brand || '').toLowerCase().includes(q) ||
            String(p.category || '').toLowerCase().includes(q)
        )
      : [...rawProducts];
    filtered.sort((a, b) => {
      if (sortBy === 'sold') return b.unitsSold - a.unitsSold || b.revenue - a.revenue;
      if (sortBy === 'likes') return b.likesCount - a.likesCount || b.inCartUnits - a.inCartUnits;
      if (sortBy === 'cart') return b.inCartUnits - a.inCartUnits || b.inCartUsers - a.inCartUsers;
      return b.revenue - a.revenue || b.unitsSold - a.unitsSold || b.likesCount - a.likesCount;
    });
    return filtered;
  }, [rawProducts, sortBy, query]);

  const activePoint = hoverIdx !== null && series[hoverIdx] ? series[hoverIdx] : null;
  const hasSalesInWindow = series.some((d) => Number(chartMetric === 'orders' ? d.orders : d.revenue) > 0);
  const labelStride = days <= 7 ? 1 : days <= 30 ? 5 : 15;

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-neutral-950">Sales &amp; Demand Analytics</h2>
          <p className="text-[11px] text-neutral-500">
            Live revenue, wishlist likes, and active shopping bag demand. Click any product for full insights.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex border border-neutral-300 bg-white">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onChangeDays(d)}
                className={`px-3 h-8 text-[11px] font-semibold transition-colors ${
                  days === d ? 'bg-neutral-950 text-white' : 'text-neutral-700 hover:bg-neutral-100'
                }`}
              >
                {d}D
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh analytics"
            className="h-8 px-2.5 border border-neutral-300 bg-white text-neutral-700 hover:border-neutral-950 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white border border-neutral-200 p-4">
          <div className="flex items-center justify-between text-neutral-500">
            <span className="text-[11px] font-medium">Net Revenue</span>
            <IndianRupee className="w-3.5 h-3.5 text-neutral-900" />
          </div>
          <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
            ₹{Number(summary.netRevenue || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-neutral-500 mt-1 tabular-nums">
            Gross ₹{Number(summary.grossSales || 0).toLocaleString('en-IN')}
          </p>
        </div>

        <div className="bg-white border border-neutral-200 p-4">
          <div className="flex items-center justify-between text-neutral-500">
            <span className="text-[11px] font-medium">Units Sold</span>
            <Package className="w-3.5 h-3.5 text-neutral-900" />
          </div>
          <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
            {Number(summary.totalUnitsSold || 0)}
          </p>
          <p className="text-[11px] text-neutral-500 mt-1 tabular-nums">
            {Number(summary.validOrdersCount || 0)} active/done orders
          </p>
        </div>

        <div className="bg-white border border-neutral-200 p-4">
          <div className="flex items-center justify-between text-neutral-500">
            <span className="text-[11px] font-medium">Avg. Order Value</span>
            <TrendingUp className="w-3.5 h-3.5 text-neutral-900" />
          </div>
          <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
            ₹{Number(summary.avgOrderValue || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-neutral-500 mt-1 tabular-nums">
            {Number(summary.paidOrdersCount || 0)} paid · {Number(summary.codOrdersCount || 0)} COD
          </p>
        </div>

        <div className="bg-white border border-neutral-200 p-4">
          <div className="flex items-center justify-between text-neutral-500">
            <span className="text-[11px] font-medium">Wishlist Likes</span>
            <Heart className="w-3.5 h-3.5 text-red-500 fill-red-500" />
          </div>
          <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
            {Number(summary.totalWishlistLikes || 0)}
          </p>
          <p className="text-[11px] text-neutral-500 mt-1">
            Total product saves
          </p>
        </div>

        <div className="bg-white border border-neutral-200 p-4 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-neutral-500">
            <span className="text-[11px] font-medium">In Customer Bags</span>
            <ShoppingCart className="w-3.5 h-3.5 text-orange-600" />
          </div>
          <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">
            {Number(summary.totalCartUnits || 0)}
          </p>
          <p className="text-[11px] text-orange-600 font-medium mt-1 tabular-nums">
            {Number(summary.totalCartUsers || 0)} active shopper{summary.totalCartUsers === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Main Analytics Grid: Sales Chart + Pipeline/Category */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-5 items-stretch">
        {/* Daily Sales Chart */}
        <div className="bg-white border border-neutral-200 p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="font-display text-sm font-bold text-neutral-950">
                Daily {chartMetric === 'revenue' ? 'Sales Revenue' : 'Orders'} ({days} Days)
              </h3>
              <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                {activePoint
                  ? `${activePoint.label}: ₹${Number(activePoint.revenue || 0).toLocaleString('en-IN')} · ${activePoint.orders} order${activePoint.orders === 1 ? '' : 's'} · ${activePoint.units} unit${activePoint.units === 1 ? '' : 's'}`
                  : 'Hover any bar for exact daily figures'}
              </p>
            </div>
            <div className="flex border border-neutral-300">
              <button
                type="button"
                onClick={() => setChartMetric('revenue')}
                className={`px-3 h-7 text-[11px] font-semibold ${
                  chartMetric === 'revenue' ? 'bg-neutral-950 text-white' : 'text-neutral-600 hover:bg-neutral-100'
                }`}
              >
                Revenue
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('orders')}
                className={`px-3 h-7 text-[11px] font-semibold ${
                  chartMetric === 'orders' ? 'bg-neutral-950 text-white' : 'text-neutral-600 hover:bg-neutral-100'
                }`}
              >
                Orders
              </button>
            </div>
          </div>

          {!hasSalesInWindow ? (
            <div className="flex-1 min-h-[200px] flex flex-col items-center justify-center bg-neutral-50 border border-dashed border-neutral-200 text-center px-6">
              <p className="text-xs font-semibold text-neutral-700">No orders in the last {days} days yet</p>
              <p className="text-[11px] text-neutral-400 mt-1">
                Once customers place orders, daily revenue and unit velocity will appear here.
              </p>
            </div>
          ) : (
            <div className="flex-1 min-h-[210px] flex flex-col justify-end">
              <div className="h-[180px] flex items-end gap-[2px] sm:gap-1 border-b border-neutral-200 pb-0.5">
                {series.map((d, idx) => {
                  const val = Number(chartMetric === 'orders' ? d.orders : d.revenue) || 0;
                  const pct = val > 0 ? Math.max(6, Math.round((val / maxChartValue) * 100)) : 2;
                  const isActive = hoverIdx === idx;
                  return (
                    <div
                      key={d.date}
                      onMouseEnter={() => setHoverIdx(idx)}
                      onMouseLeave={() => setHoverIdx(null)}
                      className="flex-1 h-full flex items-end justify-center cursor-pointer group"
                    >
                      <div
                        style={{ height: `${pct}%` }}
                        className={`w-full transition-colors ${
                          val > 0
                            ? isActive
                              ? 'bg-orange-600'
                              : 'bg-neutral-950'
                            : 'bg-neutral-100 group-hover:bg-neutral-200'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between pt-2 text-[10px] text-neutral-400 tabular-nums">
                {series.map((d, idx) => {
                  const show = idx === 0 || idx === series.length - 1 || idx % labelStride === 0;
                  return (
                    <span key={d.date} className="flex-1 text-center truncate">
                      {show ? d.label : ''}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right Side: Order Pipeline & Category Breakdown */}
        <div className="space-y-5 flex flex-col">
          <div className="bg-white border border-neutral-200 p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-neutral-950">Order Pipeline</h3>
            <div className="space-y-2.5">
              {STATUS_META.map((s) => {
                const count = Number(statusBreakdown[s.key] || 0);
                const pct = Math.round((count / totalPipelineOrders) * 100);
                return (
                  <div key={s.key} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-neutral-700">{s.label}</span>
                      <span className="font-bold text-neutral-950 tabular-nums">{count}</span>
                    </div>
                    <div className="h-1.5 w-full bg-neutral-100 overflow-hidden">
                      <div className={`h-full ${s.bar} transition-all`} style={{ width: `${count > 0 ? Math.max(4, pct) : 0}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-neutral-200 p-5 space-y-3 flex-1">
            <h3 className="font-display text-sm font-bold text-neutral-950">By Category</h3>
            {categoryRevenue.length === 0 ? (
              <p className="text-xs text-neutral-400">Add products to see category breakdown.</p>
            ) : (
              <div className="space-y-2.5">
                {categoryRevenue.slice(0, 6).map((c) => {
                  const metricVal = Number(c.revenue || c.likes || c.units || 0);
                  const pct = metricVal > 0 ? Math.max(6, Math.round((metricVal / maxCategoryValue) * 100)) : 0;
                  return (
                    <div key={c.category} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] gap-2">
                        <span className="font-medium text-neutral-800 truncate">{c.category}</span>
                        <span className="font-bold text-neutral-950 tabular-nums shrink-0">
                          ₹{Number(c.revenue || 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-neutral-100 overflow-hidden">
                        <div className="h-full bg-orange-600 transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-[10px] text-neutral-400 tabular-nums">
                        {c.products} item{c.products === 1 ? '' : 's'} · {c.units} sold · {c.likes} liked · {c.inCartUnits} in cart
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* High-Performing Products Leaderboard */}
      <div className="bg-white border border-neutral-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-neutral-950">High-Performing Products</h3>
            <p className="text-[11px] text-neutral-500">
              Click any product to inspect sales history, wishlist shoppers, and active carts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter product..."
              className="h-8 px-3 border border-neutral-300 text-xs w-44 focus:outline-none focus:border-neutral-950"
            />
            <div className="flex border border-neutral-300 overflow-x-auto no-scrollbar">
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSortBy(opt.id)}
                  className={`px-2.5 h-8 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    sortBy === opt.id ? 'bg-neutral-950 text-white' : 'text-neutral-600 hover:bg-neutral-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {rankedProducts.length === 0 ? (
          <div className="py-10 text-center text-xs text-neutral-400">
            No products match your view yet. Publish products in the Products &amp; Stock tab to start tracking performance.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-neutral-500 text-[11px]">
                  <th className="py-2 pr-3 font-semibold w-8">#</th>
                  <th className="py-2 pr-4 font-semibold">Product</th>
                  <th className="py-2 pr-4 font-semibold text-right">Revenue</th>
                  <th className="py-2 pr-4 font-semibold text-right">Sold</th>
                  <th className="py-2 pr-4 font-semibold text-right">Liked</th>
                  <th className="py-2 pr-4 font-semibold text-right">In Cart</th>
                  <th className="py-2 pr-4 font-semibold text-right">Stock</th>
                  <th className="py-2 pr-2 font-semibold text-right">Rating</th>
                  <th className="py-2 w-6" />
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {rankedProducts.slice(0, 20).map((p, idx) => (
                  <tr
                    key={p.id}
                    onClick={() => onSelectProduct(p)}
                    className="hover:bg-neutral-50 cursor-pointer transition-colors group"
                  >
                    <td className="py-3 pr-3 font-mono text-[11px] font-bold text-neutral-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-3 min-w-[210px]">
                        <div className="w-9 h-12 bg-neutral-100 overflow-hidden shrink-0">
                          <SafeImage
                            src={p.image}
                            alt={p.name}
                            width={140}
                            className="w-full h-full object-cover"
                            style={p.imageStyle}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-neutral-950 truncate max-w-[240px] group-hover:underline">
                            {p.name}
                          </p>
                          <p className="text-[10px] text-neutral-400 font-mono">
                            {p.category} · {p.sku}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-right font-bold text-neutral-950 tabular-nums whitespace-nowrap">
                      ₹{Number(p.revenue || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 pr-4 text-right font-semibold text-neutral-800 tabular-nums">
                      {p.unitsSold}
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums whitespace-nowrap">
                      <span className={`inline-flex items-center justify-end gap-1 font-semibold ${p.likesCount > 0 ? 'text-red-600' : 'text-neutral-400'}`}>
                        <Heart className={`w-3 h-3 ${p.likesCount > 0 ? 'fill-red-500 text-red-500' : ''}`} />
                        {p.likesCount}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums whitespace-nowrap">
                      <span className={`inline-flex items-center justify-end gap-1 font-semibold ${p.inCartUnits > 0 ? 'text-orange-600' : 'text-neutral-400'}`}>
                        <ShoppingCart className="w-3 h-3" />
                        {p.inCartUnits}
                        {p.inCartUsers > 0 && (
                          <span className="text-[10px] text-neutral-400 font-normal">({p.inCartUsers})</span>
                        )}
                      </span>
                    </td>
                    <td className={`py-3 pr-4 text-right font-bold tabular-nums ${p.stockCount <= 12 ? 'text-orange-600' : 'text-emerald-700'}`}>
                      {p.stockCount}
                    </td>
                    <td className="py-3 pr-2 text-right tabular-nums whitespace-nowrap text-neutral-700">
                      <span className="inline-flex items-center gap-0.5">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        {Number(p.rating || 0).toFixed(1)}
                      </span>
                    </td>
                    <td className="py-3 text-right text-neutral-300 group-hover:text-neutral-950">
                      <ChevronRight className="w-4 h-4 ml-auto" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Orders */}
      <div className="bg-white border border-neutral-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-neutral-950">Recent Orders</h3>
          <button
            type="button"
            onClick={onManageOrders}
            className="text-xs font-semibold text-neutral-700 hover:underline"
          >
            Manage All
          </button>
        </div>
        {(orders || []).length === 0 ? (
          <p className="text-xs text-neutral-400 py-4 text-center">No orders placed yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 text-neutral-500 text-[11px]">
                  <th className="py-2 pr-4 font-semibold">Order ID</th>
                  <th className="py-2 pr-4 font-semibold">Customer</th>
                  <th className="py-2 pr-4 font-semibold">Total</th>
                  <th className="py-2 pr-4 font-semibold">Payment</th>
                  <th className="py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {orders.slice(0, 6).map((o) => (
                  <tr key={o.id}>
                    <td className="py-2.5 pr-4 font-mono font-bold text-neutral-950">{o.id}</td>
                    <td className="py-2.5 pr-4 text-neutral-700">{o.customerName}</td>
                    <td className="py-2.5 pr-4 font-bold tabular-nums">₹{Number(o.total || 0).toLocaleString('en-IN')}</td>
                    <td className="py-2.5 pr-4">{o.paymentStatus}</td>
                    <td className="py-2.5 font-semibold">{o.orderStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
