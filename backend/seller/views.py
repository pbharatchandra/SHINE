import base64
import binascii
import re
import secrets
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from accounts.auth import require_seller
from cart.models import CartItem
from orders.models import Order, OrderItem
from orders.serializers import serialize_order
from orders.views import find_order_by_ref
from products.models import Brand, Category, InventoryLog, Product
from products.serializers import serialize_inventory_log, serialize_product
from products.utils import (
    MAX_PREVIEW_MEDIA_BYTES,
    MAX_REVIEW_IMAGE_BYTES,
    has_cloudinary,
    is_valid_magic_bytes,
    missing_cloudinary_vars,
    upload_to_cloudinary,
)
from reviews.models import Review
from wishlist.models import WishlistItem


@api_view(["GET"])
def seller_summary(request):
    _seller, err = require_seller(request)
    if err:
        return err
    revenue = Order.objects.filter(payment_status="PAID").aggregate(total=Sum("total"))["total"] or 0
    refunded_qs = Order.objects.filter(payment_status="REFUNDED")
    return Response({
        "revenue": float(revenue),
        "totalOrders": Order.objects.count(),
        "activeOrdersCount": Order.objects.exclude(order_status__in=["CANCELLED", "DELIVERED"]).count(),
        "refundedOrdersCount": refunded_qs.count(),
        "refundedAmount": float(refunded_qs.aggregate(total=Sum("total"))["total"] or 0),
        "totalProducts": Product.objects.count(),
        "totalBrands": Brand.objects.count(),
        "totalReviews": Review.objects.count(),
        "lowStockCount": Product.objects.filter(stock_count__lte=12).count(),
        "totalStockUnits": Product.objects.aggregate(units=Sum("stock_count"))["units"] or 0,
    })


def _first_image(product: Product):
    imgs = product.images if isinstance(product.images, list) else []
    if not imgs:
        return "", {}
    first = imgs[0]
    if isinstance(first, dict):
        return str(first.get("url") or ""), first.get("style") or {}
    return str(first or ""), {}


def _display_name(user):
    if not user:
        return "Customer"
    full = f"{user.first_name} {user.last_name}".strip()
    return full or user.screen_name or (user.email.split("@")[0] if user.email else "Customer")


@api_view(["GET"])
def seller_analytics_view(request):
    _seller, err = require_seller(request)
    if err:
        return err

    try:
        days = int(request.GET.get("days", 30))
    except (TypeError, ValueError):
        days = 30
    days = 7 if days <= 7 else 90 if days >= 60 else 30

    today = timezone.localdate()
    start_date = today - timedelta(days=days - 1)

    all_orders = list(Order.objects.prefetch_related("items").order_by("-created_at"))
    valid_orders = [o for o in all_orders if o.order_status != "CANCELLED"]
    paid_orders = [o for o in all_orders if o.payment_status == "PAID"]
    refunded_orders = [o for o in all_orders if o.payment_status == "REFUNDED"]
    cancelled_orders = [o for o in all_orders if o.order_status == "CANCELLED"]

    # Daily revenue/orders/units buckets
    daily = {}
    for offset in range(days):
        d = start_date + timedelta(days=offset)
        key = d.isoformat()
        daily[key] = {
            "date": key,
            "label": d.strftime("%d %b"),
            "revenue": 0.0,
            "orders": 0,
            "units": 0,
        }

    status_breakdown = {k: 0 for k in ("CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED")}
    product_sales = defaultdict(lambda: {"units": 0, "revenue": 0.0, "order_ids": set()})
    total_units_sold = 0

    for o in all_orders:
        st = o.order_status if o.order_status in status_breakdown else "CONFIRMED"
        status_breakdown[st] += 1
        if o.order_status == "CANCELLED":
            continue
        o_items = list(o.items.all())
        o_units = sum(int(it.qty or 0) for it in o_items)
        total_units_sold += o_units
        o_date = timezone.localtime(o.created_at).date().isoformat() if o.created_at else None
        if o_date and o_date in daily:
            daily[o_date]["revenue"] += float(o.total or 0)
            daily[o_date]["orders"] += 1
            daily[o_date]["units"] += o_units
        for it in o_items:
            if it.product_id:
                rec = product_sales[it.product_id]
                qty = int(it.qty or 0)
                rec["units"] += qty
                rec["revenue"] += float(it.unit_price or 0) * qty
                rec["order_ids"].add(o.id)

    # Likes (wishlist) per product
    wishlist_users = defaultdict(set)
    for w in WishlistItem.objects.values("product_id", "user_id"):
        wishlist_users[w["product_id"]].add(w["user_id"])

    # In-cart users & units per product
    cart_users = defaultdict(set)
    cart_units = defaultdict(int)
    all_cart_user_ids = set()
    for c in CartItem.objects.values("product_id", "user_id", "qty"):
        cart_users[c["product_id"]].add(c["user_id"])
        cart_units[c["product_id"]] += int(c["qty"] or 0)
        all_cart_user_ids.add(c["user_id"])

    products_qs = list(Product.objects.select_related("category").all())
    category_map = defaultdict(lambda: {"category": "", "revenue": 0.0, "units": 0, "products": 0, "likes": 0, "inCartUnits": 0})
    product_rows = []
    total_likes = 0
    total_cart_units = 0

    for p in products_qs:
        sales = product_sales[p.id]
        likes = len(wishlist_users[p.id])
        c_users = len(cart_users[p.id])
        c_units = int(cart_units[p.id])
        total_likes += likes
        total_cart_units += c_units

        img_url, img_style = _first_image(p)
        cat_name = p.category.name if p.category else "Uncategorized"
        cat_rec = category_map[cat_name]
        cat_rec["category"] = cat_name
        cat_rec["revenue"] += sales["revenue"]
        cat_rec["units"] += sales["units"]
        cat_rec["products"] += 1
        cat_rec["likes"] += likes
        cat_rec["inCartUnits"] += c_units

        # Transparent performance score for default ranking
        perf_score = round((sales["units"] * 10) + (likes * 3) + (c_units * 4) + (sales["revenue"] / 500.0), 1)
        product_rows.append({
            "id": str(p.id),
            "sku": p.sku,
            "name": p.name,
            "brand": p.brand,
            "category": cat_name,
            "image": img_url,
            "imageStyle": img_style,
            "price": float(p.price or 0),
            "mrp": float(p.mrp or 0),
            "stockCount": int(p.stock_count or 0),
            "rating": float(p.rating or 0),
            "reviewsCount": int(p.reviews_count or 0),
            "trending": bool(p.trending),
            "unitsSold": int(sales["units"]),
            "ordersCount": len(sales["order_ids"]),
            "revenue": round(sales["revenue"], 2),
            "likesCount": likes,
            "inCartUsers": c_users,
            "inCartUnits": c_units,
            "performanceScore": perf_score,
        })

    product_rows.sort(key=lambda r: (r["revenue"], r["unitsSold"], r["likesCount"], r["inCartUnits"]), reverse=True)
    category_rows = sorted(
        [
            {**v, "revenue": round(v["revenue"], 2)}
            for v in category_map.values()
        ],
        key=lambda r: (r["revenue"], r["units"], r["likes"]),
        reverse=True,
    )

    net_revenue = sum(float(o.total or 0) for o in paid_orders)
    gross_sales = sum(float(o.total or 0) for o in valid_orders)
    refunded_amount = sum(float(o.total or 0) for o in refunded_orders)
    avg_order_value = round(gross_sales / len(valid_orders), 2) if valid_orders else 0.0

    return Response({
        "days": days,
        "summary": {
            "netRevenue": round(net_revenue, 2),
            "grossSales": round(gross_sales, 2),
            "totalOrders": len(all_orders),
            "validOrdersCount": len(valid_orders),
            "paidOrdersCount": len(paid_orders),
            "codOrdersCount": sum(1 for o in valid_orders if o.payment_method == "COD"),
            "cancelledOrdersCount": len(cancelled_orders),
            "refundedOrdersCount": len(refunded_orders),
            "refundedAmount": round(refunded_amount, 2),
            "avgOrderValue": avg_order_value,
            "totalUnitsSold": total_units_sold,
            "totalWishlistLikes": total_likes,
            "totalCartUnits": total_cart_units,
            "totalCartUsers": len(all_cart_user_ids),
            "totalProducts": len(products_qs),
            "lowStockCount": sum(1 for p in products_qs if int(p.stock_count or 0) <= 12),
            "totalStockUnits": sum(int(p.stock_count or 0) for p in products_qs),
        },
        "salesSeries": [
            {**row, "revenue": round(row["revenue"], 2)}
            for row in daily.values()
        ],
        "statusBreakdown": status_breakdown,
        "categoryRevenue": category_rows,
        "products": product_rows,
    })


@api_view(["GET"])
def seller_product_analytics_view(request, pk):
    _seller, err = require_seller(request)
    if err:
        return err

    product = get_object_or_404(Product.objects.select_related("category"), pk=pk)

    order_items = list(
        OrderItem.objects.select_related("order", "order__user")
        .filter(product=product)
        .exclude(order__order_status="CANCELLED")
        .order_by("-order__created_at")
    )
    wishlist_rows = list(
        WishlistItem.objects.select_related("user")
        .filter(product=product)
        .order_by("-created_at")[:50]
    )
    wishlist_total = WishlistItem.objects.filter(product=product).count()
    cart_rows = list(
        CartItem.objects.select_related("user")
        .filter(product=product)
        .order_by("-updated_at")
    )

    total_units_sold = 0
    total_revenue = 0.0
    order_ids = set()
    variant_sales = defaultdict(lambda: {"unitsSold": 0, "revenue": 0.0, "inCartUnits": 0})
    size_stats = defaultdict(lambda: {"size": "", "unitsSold": 0, "inCartUnits": 0})

    today = timezone.localdate()
    start_date = today - timedelta(days=13)
    daily = {}
    for offset in range(14):
        d = start_date + timedelta(days=offset)
        key = d.isoformat()
        daily[key] = {"date": key, "label": d.strftime("%d %b"), "revenue": 0.0, "units": 0}

    recent_buyers = []
    for it in order_items:
        qty = int(it.qty or 0)
        amt = float(it.unit_price or 0) * qty
        total_units_sold += qty
        total_revenue += amt
        order_ids.add(it.order_id)
        color_key = (it.color or "Standard").strip()
        size_key = (it.size or "ONE SIZE").strip()
        variant_sales[color_key.lower()]["unitsSold"] += qty
        variant_sales[color_key.lower()]["revenue"] += amt
        size_stats[size_key]["size"] = size_key
        size_stats[size_key]["unitsSold"] += qty

        o_date = timezone.localtime(it.order.created_at).date().isoformat() if it.order.created_at else None
        if o_date and o_date in daily:
            daily[o_date]["revenue"] += amt
            daily[o_date]["units"] += qty

        if len(recent_buyers) < 20:
            recent_buyers.append({
                "orderId": it.order.order_number,
                "customerName": it.order.customer_name or _display_name(it.order.user),
                "color": color_key,
                "size": size_key,
                "qty": qty,
                "amount": round(amt, 2),
                "status": it.order.order_status,
                "paymentStatus": it.order.payment_status,
                "createdAt": it.order.created_at.isoformat() if it.order.created_at else None,
            })

    cart_user_ids = set()
    in_cart_units = 0
    cart_users_list = []
    for c in cart_rows:
        qty = int(c.qty or 0)
        in_cart_units += qty
        cart_user_ids.add(c.user_id)
        color_key = (c.color or "Standard").strip()
        size_key = (c.size or "ONE SIZE").strip()
        variant_sales[color_key.lower()]["inCartUnits"] += qty
        size_stats[size_key]["size"] = size_key
        size_stats[size_key]["inCartUnits"] += qty
        if len(cart_users_list) < 50:
            cart_users_list.append({
                "userId": str(c.user_id),
                "displayName": _display_name(c.user),
                "email": c.user.email if c.user else "",
                "color": color_key,
                "size": size_key,
                "qty": qty,
                "updatedAt": c.updated_at.isoformat() if c.updated_at else None,
            })

    liked_users_list = [
        {
            "userId": str(w.user_id),
            "displayName": _display_name(w.user),
            "email": w.user.email if w.user else "",
            "addedAt": w.created_at.isoformat() if w.created_at else None,
        }
        for w in wishlist_rows
    ]

    variant_breakdown = []
    raw_variants = product.color_variants if isinstance(product.color_variants, list) else []
    if raw_variants:
        for v in raw_variants:
            name = str(v.get("name") or "Standard").strip()
            s = variant_sales[name.lower()]
            variant_breakdown.append({
                "color": name,
                "price": float(v.get("price") or product.price or 0),
                "mrp": float(v.get("mrp") or product.mrp or 0),
                "stockCount": int(v.get("stockCount") or 0),
                "unitsSold": int(s["unitsSold"]),
                "revenue": round(s["revenue"], 2),
                "inCartUnits": int(s["inCartUnits"]),
            })
    else:
        colors = product.colors or ["Standard"]
        for cname in colors:
            s = variant_sales[str(cname).lower()]
            variant_breakdown.append({
                "color": str(cname),
                "price": float(product.price or 0),
                "mrp": float(product.mrp or 0),
                "stockCount": int(product.stock_count or 0),
                "unitsSold": int(s["unitsSold"]),
                "revenue": round(s["revenue"], 2),
                "inCartUnits": int(s["inCartUnits"]),
            })

    size_breakdown = sorted(
        size_stats.values(),
        key=lambda r: (r["unitsSold"], r["inCartUnits"]),
        reverse=True,
    )

    return Response({
        "product": serialize_product(product),
        "metrics": {
            "revenue": round(total_revenue, 2),
            "unitsSold": total_units_sold,
            "ordersCount": len(order_ids),
            "avgSellingPrice": round(total_revenue / total_units_sold, 2) if total_units_sold else float(product.price or 0),
            "likesCount": wishlist_total,
            "inCartUsers": len(cart_user_ids),
            "inCartUnits": in_cart_units,
            "stockCount": int(product.stock_count or 0),
            "rating": float(product.rating or 0),
            "reviewsCount": int(product.reviews_count or 0),
        },
        "salesSeries": [
            {**row, "revenue": round(row["revenue"], 2)}
            for row in daily.values()
        ],
        "variantBreakdown": variant_breakdown,
        "sizeBreakdown": size_breakdown,
        "recentBuyers": recent_buyers,
        "likedUsers": liked_users_list,
        "cartUsers": cart_users_list,
    })


@api_view(["POST"])
@transaction.atomic
def seller_products_view(request):
    _seller, err = require_seller(request)
    if err:
        return err
    body = request.data or {}
    name = str(body.get("name", "")).strip()
    cat_name = str(body.get("category", "")).strip()
    if not name or not cat_name:
        return Response({"error": "Name and category are required."}, status=status.HTTP_400_BAD_REQUEST)
    category, _ = Category.objects.get_or_create(
        name=cat_name,
        defaults={"slug": re.sub(r"[^a-z0-9]+", "-", cat_name.lower()).strip("-") or "category"},
    )
    color_variants = body.get("colorVariants") or []
    price = Decimal(str(body.get("price") or (color_variants[0].get("price", 999) if color_variants else 999)))
    mrp = Decimal(str(body.get("mrp") or (color_variants[0].get("mrp", price) if color_variants else price)))
    product = Product.objects.create(
        sku=str(body.get("sku") or f"SHN-{secrets.token_hex(3).upper()}"),
        name=name,
        brand=str(body.get("brand") or "SHINE Studio").strip(),
        category=category,
        subcategory=str(body.get("subcategory") or cat_name),
        gender=str(body.get("gender") or "Women"),
        description=str(body.get("description") or ""),
        price=price,
        mrp=max(price, mrp),
        stock_count=max(0, int(body.get("stockCount") or 0)),
        colors=body.get("colors") or ["Black"],
        color_variants=color_variants,
        sizes=body.get("sizes") or ["S", "M", "L", "XL"],
        images=body.get("images") or [],
        preview_media_url=str(body.get("previewMediaUrl") or ""),
        preview_media_type=str(body.get("previewMediaType") or ""),
        occasion=str(body.get("occasion") or "Casual"),
        fit=str(body.get("fit") or "Regular"),
        material=str(body.get("material") or "Cotton Blend"),
        usp=str(body.get("usp") or "New Studio Drop"),
        tags=["NEW", *(["TRENDING"] if body.get("trending") else [])],
        trending=bool(body.get("trending")),
        is_new=True,
    )
    InventoryLog.objects.create(
        product=product,
        action="SELLER_ADJUSTMENT",
        delta=product.stock_count,
        previous_stock=0,
        new_stock=product.stock_count,
        note="Initial stock created from Seller Portal",
    )
    brands = list(Brand.objects.values_list("name", flat=True).order_by("name"))
    return Response({"product": serialize_product(product), "brands": brands}, status=status.HTTP_201_CREATED)


@api_view(["PATCH", "DELETE"])
@transaction.atomic
def seller_product_detail_view(request, pk):
    _seller, err = require_seller(request)
    if err:
        return err
    product = get_object_or_404(Product, pk=pk)
    if request.method == "DELETE":
        product.delete()
        return Response({"deleted": True})
    old_stock = product.stock_count
    body = request.data or {}
    for src, dst in [
        ("name", "name"),
        ("brand", "brand"),
        ("subcategory", "subcategory"),
        ("gender", "gender"),
        ("description", "description"),
        ("occasion", "occasion"),
        ("fit", "fit"),
        ("material", "material"),
        ("usp", "usp"),
        ("trending", "trending"),
        ("sizes", "sizes"),
        ("previewMediaUrl", "preview_media_url"),
        ("previewMediaType", "preview_media_type"),
    ]:
        if src in body:
            setattr(product, dst, body[src])
    if "category" in body and body["category"]:
        cat_name = str(body["category"]).strip()
        product.category, _ = Category.objects.get_or_create(
            name=cat_name,
            defaults={"slug": re.sub(r"[^a-z0-9]+", "-", cat_name.lower()).strip("-") or "category"},
        )
    if isinstance(body.get("colorVariants"), list) and body["colorVariants"]:
        product.color_variants = body["colorVariants"]
    else:
        if "price" in body:
            product.price = Decimal(str(body["price"]))
        if "mrp" in body:
            product.mrp = Decimal(str(body["mrp"]))
        if "stockCount" in body:
            product.stock_count = max(0, int(body["stockCount"]))
    product.save()
    if product.stock_count != old_stock:
        InventoryLog.objects.create(
            product=product,
            action="SELLER_ADJUSTMENT",
            delta=product.stock_count - old_stock,
            previous_stock=old_stock,
            new_stock=product.stock_count,
            note="Updated from Seller Portal",
        )
    brands = list(Brand.objects.values_list("name", flat=True).order_by("name"))
    return Response({"product": serialize_product(product), "brands": brands})


@api_view(["POST"])
def seller_upload_media_view(request):
    _seller, err = require_seller(request)
    if err:
        return err
    if not has_cloudinary():
        missing = ", ".join(missing_cloudinary_vars())
        return Response(
            {"error": f"Cloudinary is not configured. Missing {missing} in backend/.env (restart Django after saving)."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    m = re.match(
        r"^data:(image/(?:gif|png|jpeg|webp)|video/(?:mp4|webm|quicktime));base64,([A-Za-z0-9+/=]+)$",
        str(request.data.get("dataUrl", "")),
    )
    if not m:
        return Response(
            {"error": "Only JPG, PNG, WEBP, GIF, MP4, WebM, or MOV files are supported."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    mime = m.group(1)
    is_video = mime.startswith("video/")
    is_gif = mime == "image/gif"
    purpose = request.data.get("purpose") or ("preview" if (is_video or is_gif) else "product")
    try:
        buf = base64.b64decode(m.group(2), validate=True)
    except (binascii.Error, ValueError):
        return Response({"error": "Invalid base64 media payload."}, status=status.HTTP_400_BAD_REQUEST)
    max_bytes = MAX_REVIEW_IMAGE_BYTES if purpose == "product" else MAX_PREVIEW_MEDIA_BYTES
    if not buf or len(buf) > max_bytes or not is_valid_magic_bytes(buf, mime):
        return Response(
            {"error": "Invalid media file or file exceeds allowed size limit."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    folder = "shine/products" if purpose == "product" else "shine/previews"
    filename = request.data.get("filename", purpose)
    try:
        uploaded = upload_to_cloudinary(
            buf,
            mime,
            folder,
            filename,
            "video" if is_video else "image",
        )
        return Response({
            **uploaded,
            "storage": "cloudinary",
            "mediaType": "video" if is_video else "gif" if is_gif else "image",
            "mime": mime,
        }, status=status.HTTP_201_CREATED)
    except Exception as exc:
        return Response({"error": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)


@api_view(["GET"])
def seller_orders_view(request):
    _seller, err = require_seller(request)
    if err:
        return err
    qs = Order.objects.prefetch_related("items__product").order_by("-created_at")
    return Response({"orders": [serialize_order(o) for o in qs]})


@api_view(["PATCH"])
def seller_order_status_view(request, pk):
    _seller, err = require_seller(request)
    if err:
        return err
    order = find_order_by_ref(pk)
    if not order:
        return Response({"error": "Order not found"}, status=status.HTTP_404_NOT_FOUND)
    next_status = request.data.get("status")
    if next_status not in ("CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"):
        return Response(
            {"error": "Invalid status. Use cancel-refund endpoint for cancellations."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if order.order_status == "CANCELLED":
        return Response({"error": "Cancelled orders cannot be reopened."}, status=status.HTTP_400_BAD_REQUEST)
    order.order_status = next_status
    if next_status == "DELIVERED" and order.payment_method == "COD":
        order.payment_status = "PAID"
    order.save()
    return Response({"order": serialize_order(order)})


@api_view(["GET"])
def seller_inventory_logs(request):
    _seller, err = require_seller(request)
    if err:
        return err
    qs = InventoryLog.objects.select_related("product")[:80]
    return Response({"logs": [serialize_inventory_log(l) for l in qs]})
