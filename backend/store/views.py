import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.request
from decimal import Decimal

import razorpay
from django.conf import settings
from django.db import transaction
from django.db.models import Q, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import (
    Address,
    Brand,
    CartItem,
    Category,
    Coupon,
    CustomerProfile,
    InventoryLog,
    Order,
    OrderItem,
    Product,
    Review,
    ReviewVote,
    SavedCard,
    WishlistItem,
)

# ── Session Auth Helpers (HMAC token in HttpOnly cookie or Bearer header) ────
SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60
CUSTOMER_COOKIE = "shine_session"
SELLER_COOKIE = "shine_seller_session"
REVIEW_FEATURES = ["Colour", "Comfort", "Material Quality", "Light Weight", "True to Specs", "Fit"]
MAX_REVIEW_IMAGE_BYTES = 1024 * 1024
MAX_PREVIEW_MEDIA_BYTES = 10 * 1024 * 1024
CLOUDINARY_PUBLIC_ID_RE = re.compile(r"^shine/(products|reviews|previews)/[a-zA-Z0-9_/-]+$")


def _session_secret():
    return (os.getenv("SESSION_SECRET") or settings.SECRET_KEY).encode("utf-8")


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * ((4 - len(val) % 4) % 4)
    return base64.urlsafe_b64decode(val + pad)


def _sign_session_token(user: CustomerProfile) -> str:
    payload_bytes = json.dumps({
        "sub": str(user.id),
        "role": user.role,
        "iat": int(time.time()),
        "exp": int(time.time()) + SESSION_MAX_AGE_SEC,
    }).encode("utf-8")
    payload = _b64url_encode(payload_bytes)
    sig = _b64url_encode(hmac.new(_session_secret(), payload.encode("ascii"), hashlib.sha256).digest())
    return f"{payload}.{sig}"


def _verify_session_token(token):
    if not token or not isinstance(token, str) or "." not in token:
        return None
    parts = token.split(".")
    if len(parts) != 2:
        return None
    payload, sig = parts
    expected = _b64url_encode(hmac.new(_session_secret(), payload.encode("ascii"), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        data = json.loads(_b64url_decode(payload).decode("utf-8"))
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        return {"sub": str(data.get("sub", "")), "role": str(data.get("role", "customer"))}
    except Exception:
        return None


def _resolve_user_from_token(token):
    decoded = _verify_session_token(token)
    if not decoded or not decoded["sub"].isdigit():
        return None
    return CustomerProfile.objects.filter(pk=int(decoded["sub"]), role=decoded["role"]).first()


def _get_authenticated_user(request, prefer_role=None):
    auth_header = str(request.META.get("HTTP_AUTHORIZATION", ""))
    if auth_header.lower().startswith("bearer "):
        return _resolve_user_from_token(auth_header[7:].strip())
    if prefer_role == "seller":
        return _resolve_user_from_token(request.COOKIES.get(SELLER_COOKIE))
    if prefer_role == "customer":
        return _resolve_user_from_token(request.COOKIES.get(CUSTOMER_COOKIE))
    return (
        _resolve_user_from_token(request.COOKIES.get(CUSTOMER_COOKIE))
        or _resolve_user_from_token(request.COOKIES.get(SELLER_COOKIE))
    )


def _set_session_cookie(response, role, token):
    name = SELLER_COOKIE if role == "seller" else CUSTOMER_COOKIE
    response.set_cookie(
        name,
        token,
        max_age=SESSION_MAX_AGE_SEC,
        httponly=True,
        secure=True,
        samesite="None",
        path="/",
    )
    return response


def _clear_session_cookies(response, role=None):
    names = [SELLER_COOKIE] if role == "seller" else [CUSTOMER_COOKIE] if role == "customer" else [CUSTOMER_COOKIE, SELLER_COOKIE]
    for name in names:
        response.delete_cookie(name, path="/", samesite="None")
    return response


def _require_auth(request, prefer_role=None):
    user = _get_authenticated_user(request, prefer_role=prefer_role)
    if not user:
        return None, Response({"error": "Please sign in to continue."}, status=status.HTTP_401_UNAUTHORIZED)
    return user, None


def _require_seller(request):
    user = _get_authenticated_user(request, prefer_role="seller")
    if not user:
        return None, Response({"error": "Please sign in as an authorized seller."}, status=status.HTTP_401_UNAUTHORIZED)
    if user.role != "seller":
        return None, Response({"error": "Seller authorization required."}, status=status.HTTP_403_FORBIDDEN)
    return user, None


def _generate_order_number():
    date_part = timezone.now().strftime("%Y%m%d")
    while True:
        candidate = f"ORD-{date_part}-{secrets.token_hex(3).upper()}"
        if not Order.objects.filter(order_number=candidate).exists():
            return candidate


# ── CamelCase Serializers Matching Frontend Contract ─────────────────────────
def _serialize_user(user: CustomerProfile):
    return {
        "id": str(user.id),
        "role": user.role,
        "phone": user.phone,
        "email": user.email,
        "firstName": user.first_name,
        "lastName": user.last_name,
        "screenName": user.screen_name,
        "storeName": user.store_name,
        "gender": user.gender,
        "dob": user.dob.isoformat() if user.dob else "",
        "walletBalance": float(user.wallet_balance or 0),
        "createdAt": user.created_at.isoformat() if user.created_at else None,
    }


def _serialize_address(addr: Address):
    return {
        "id": str(addr.id),
        "userId": str(addr.user_id),
        "name": addr.name,
        "phone": addr.phone,
        "pincode": addr.pincode,
        "city": addr.city,
        "state": addr.state,
        "locality": addr.locality,
        "building": addr.building,
        "landmark": addr.landmark,
        "type": addr.address_type,
        "isDefault": bool(addr.is_default),
    }


def _serialize_card(card: SavedCard):
    return {
        "id": str(card.id),
        "brand": card.brand,
        "last4": card.last4,
        "holderName": card.holder_name,
        "expiry": card.expiry,
    }


def _serialize_category(cat: Category):
    return {
        "id": str(cat.id),
        "name": cat.name,
        "slug": cat.slug,
        "image": cat.image_url,
        "imageUrl": cat.image_url,
    }


def _serialize_product(p: Product):
    return {
        "id": str(p.id),
        "sku": p.sku,
        "name": p.name,
        "brand": p.brand,
        "category": p.category.name if p.category else "",
        "subcategory": p.subcategory,
        "gender": p.gender,
        "description": p.description,
        "price": float(p.price),
        "mrp": float(p.mrp),
        "discount": int(p.discount_percent or 0),
        "rating": float(p.rating or 0),
        "reviewsCount": int(p.reviews_count or 0),
        "stockCount": int(p.stock_count or 0),
        "colors": p.colors or [],
        "selectedColorDefault": p.selected_color_default or (p.colors[0] if p.colors else ""),
        "colorVariants": p.color_variants or [],
        "sizes": p.sizes or [],
        "images": p.images or [],
        "previewMediaUrl": p.preview_media_url or "",
        "previewMediaType": p.preview_media_type or "",
        "occasion": p.occasion,
        "fit": p.fit,
        "material": p.material,
        "usp": p.usp,
        "tags": p.tags or [],
        "trending": bool(p.trending),
        "isNew": bool(p.is_new),
        "origin": p.origin,
        "soldBy": p.sold_by,
        "createdAt": p.created_at.isoformat() if p.created_at else None,
        "updatedAt": p.updated_at.isoformat() if p.updated_at else None,
    }


def _serialize_coupon(c: Coupon, used_codes=None):
    used = bool(used_codes and c.code.upper() in used_codes)
    return {
        "id": str(c.id),
        "code": c.code,
        "label": c.label,
        "discountPercent": int(c.discount_percent or 0),
        "minCartValue": float(c.min_cart_value or 0),
        "maxDiscount": float(c.max_discount or 0),
        "active": bool(c.active),
        "oneTimePerUser": True,
        "usedByUser": used,
        "usedOrderId": None,
    }


def _serialize_order(o: Order):
    items = []
    for it in o.items.all():
        first_img = ""
        img_style = {}
        if it.product and isinstance(it.product.images, list) and it.product.images:
            raw_img = it.product.images[0]
            if isinstance(raw_img, dict):
                first_img = raw_img.get("url", "")
                img_style = raw_img.get("style", {})
            else:
                first_img = str(raw_img)
        items.append({
            "productId": str(it.product_id) if it.product_id else "",
            "sku": it.sku,
            "name": it.name,
            "image": first_img,
            "imageStyle": img_style,
            "size": it.size,
            "color": it.color,
            "unitPrice": float(it.unit_price),
            "qty": int(it.qty),
        })
    return {
        "id": o.order_number,
        "dbId": o.id,
        "orderNumber": o.order_number,
        "userId": str(o.user_id),
        "customerName": o.customer_name,
        "customerPhone": o.customer_phone,
        "items": items,
        "address": o.address_snapshot or {},
        "couponCode": o.coupon_code or None,
        "subtotal": float(o.subtotal),
        "discount": float(o.discount),
        "shippingFee": float(o.shipping_fee),
        "total": float(o.total),
        "paymentMethod": o.payment_method,
        "paymentModeDetail": o.payment_mode_detail,
        "paymentStatus": o.payment_status,
        "orderStatus": o.order_status,
        "razorpayOrderId": o.razorpay_order_id or None,
        "razorpayPaymentId": o.razorpay_payment_id or None,
        "refundId": o.refund_id or None,
        "refundedAt": o.refunded_at.isoformat() if o.refunded_at else None,
        "createdAt": o.created_at.isoformat() if o.created_at else None,
    }


def _serialize_inventory_log(log: InventoryLog):
    return {
        "id": str(log.id),
        "productId": str(log.product_id),
        "productName": log.product.name if log.product else "",
        "sku": log.product.sku if log.product else "",
        "action": log.action,
        "delta": int(log.delta),
        "previousStock": int(log.previous_stock),
        "newStock": int(log.new_stock),
        "orderRef": log.order_ref or None,
        "note": log.note or "",
        "createdAt": log.created_at.isoformat() if log.created_at else None,
    }


# ── Helpers: Razorpay, Cloudinary, Variants, Order lookup ───────────────────
def get_razorpay_client():
    if settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET:
        return razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
    return None


def _get_cloudinary_creds():
    clean = lambda v: (v or "").strip().strip('"').strip("'")
    return (
        clean(os.getenv("CLOUDINARY_CLOUD_NAME")),
        clean(os.getenv("CLOUDINARY_API_KEY")),
        clean(os.getenv("CLOUDINARY_API_SECRET")),
    )


def _has_cloudinary():
    return all(_get_cloudinary_creds())


def _is_valid_magic_bytes(buf: bytes, mime: str) -> bool:
    if mime == "image/jpeg":
        return len(buf) >= 3 and buf[:3] == b"\xff\xd8\xff"
    if mime == "image/png":
        return len(buf) >= 4 and buf[:4] == b"\x89PNG"
    if mime == "image/webp":
        return len(buf) >= 12 and buf[:4] == b"RIFF" and buf[8:12] == b"WEBP"
    if mime == "image/gif":
        return len(buf) >= 6 and buf[:6] in (b"GIF87a", b"GIF89a")
    if mime in ("video/mp4", "video/quicktime"):
        return len(buf) >= 12 and buf[4:8] == b"ftyp"
    if mime == "video/webm":
        return len(buf) >= 4 and buf[:4] == b"\x1a\x45\xdf\xa3"
    return False


def _upload_to_cloudinary(buf: bytes, mime: str, folder: str, filename: str, resource_type: str = "image"):
    cloud_name, api_key, api_secret = _get_cloudinary_creds()
    timestamp = str(int(time.time()))
    sig_base = f"folder={folder}&timestamp={timestamp}{api_secret}".encode("utf-8")
    signature = hashlib.sha1(sig_base).hexdigest()
    ext_map = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/gif": "gif",
        "video/mp4": "mp4",
        "video/webm": "webm",
        "video/quicktime": "mov",
    }
    ext = ext_map.get(mime, "bin")
    safe_name = re.sub(r"[^a-zA-Z0-9_-]", "", str(filename or "media"))[:28] or "media"
    boundary = f"----SHINEBoundary{secrets.token_hex(8)}"

    def field(name, value):
        return (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{name}"\r\n\r\n'
            f"{value}\r\n"
        ).encode("utf-8")

    body = b"".join([
        field("api_key", api_key),
        field("timestamp", timestamp),
        field("folder", folder),
        field("signature", signature),
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{safe_name}.{ext}"\r\n'
            f"Content-Type: {mime}\r\n\r\n"
        ).encode("utf-8"),
        buf,
        f"\r\n--{boundary}--\r\n".encode("utf-8"),
    ])

    url = f"https://api.cloudinary.com/v1_1/{cloud_name}/{resource_type}/upload"
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    if not data.get("secure_url"):
        raise RuntimeError(data.get("error", {}).get("message", "Cloudinary upload failed."))
    pid = str(data.get("public_id", ""))
    return {
        "url": str(data["secure_url"]),
        "publicId": pid if CLOUDINARY_PUBLIC_ID_RE.match(pid) else None,
        "sizeBytes": len(buf),
    }


def _get_variant(product, color_name):
    variants = product.color_variants if isinstance(product.color_variants, list) else []
    if not variants:
        return None
    needle = str(color_name or "").strip().lower()
    if needle:
        match = next((v for v in variants if str(v.get("name", "")).strip().lower() == needle), None)
        if match:
            return match
    return next((v for v in variants if v.get("isDefault")), variants[0])


def _find_order_by_ref(ref):
    ref_str = str(ref or "").strip()
    if ref_str.isdigit():
        found = Order.objects.filter(pk=int(ref_str)).first()
        if found:
            return found
    return Order.objects.filter(order_number=ref_str).first()


def _normalize_phone_digits(val):
    digits = re.sub(r"\D", "", str(val or ""))
    return digits[-10:] if len(digits) > 10 else digits


def _compute_and_reserve_items(raw_items, coupon_code="", user=None, deduct_stock=False, order_number=""):
    subtotal = Decimal("0.00")
    line_items = []
    for it in raw_items or []:
        pid = it.get("productId")
        product = (
            Product.objects.select_for_update().get(pk=pid)
            if deduct_stock
            else get_object_or_404(Product, pk=pid)
        )
        qty = max(1, int(it.get("qty", 1)))
        chosen_color = it.get("color", "Standard")
        variant = _get_variant(product, chosen_color)
        available_stock = int(variant.get("stockCount", 0)) if variant else product.stock_count
        unit_price = Decimal(str(variant.get("price", product.price))) if variant else product.price
        if available_stock < qty:
            raise ValueError(f"Insufficient stock for {product.name} ({chosen_color}). Only {available_stock} left.")
        if deduct_stock:
            prev = product.stock_count
            if variant:
                variant["stockCount"] = available_stock - qty
                product.save()
            else:
                product.stock_count = prev - qty
                product.save(update_fields=["stock_count"])
            InventoryLog.objects.create(
                product=product,
                action="SALE_DEDUCTION",
                delta=-qty,
                previous_stock=prev,
                new_stock=product.stock_count,
                order_ref=order_number,
                note=f"Order confirmed ({chosen_color})",
            )
        subtotal += unit_price * qty
        line_items.append((
            product,
            qty,
            it.get("size", "ONE SIZE"),
            variant.get("name", chosen_color) if variant else chosen_color,
            unit_price,
        ))

    discount = Decimal("0.00")
    applied_coupon = ""
    code = str(coupon_code or "").strip().upper()
    if code:
        cp = Coupon.objects.filter(code__iexact=code, active=True).first()
        if not cp:
            raise LookupError("Coupon code is invalid or expired.")
        if user and Order.objects.filter(user=user, coupon_code__iexact=cp.code).exclude(order_status="CANCELLED").exists():
            raise FileExistsError(f'You have already used coupon "{cp.code}" on this account (limit: 1 use per account).')
        if subtotal < cp.min_cart_value:
            raise ValueError(f"Minimum order value of ₹{cp.min_cart_value} required for {cp.code}.")
        discount = min((subtotal * cp.discount_percent) / Decimal("100"), cp.max_discount)
        applied_coupon = cp.code

    shipping = Decimal("0.00") if (subtotal - discount) >= Decimal("799.00") else Decimal("49.00")
    total = max(Decimal("0.00"), subtotal - discount + shipping)
    return line_items, subtotal, discount, shipping, total, applied_coupon


# ── Store Meta, Categories, Brands & Products ────────────────────────────────
@api_view(["GET"])
def meta_view(_request):
    return Response({
        "brand": "SHINE",
        "heroSlides": [],
        "razorpayMode": "live_test_sdk" if (settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET) else "simulated_test",
        "razorpayKeyId": settings.RAZORPAY_KEY_ID or None,
        "cloudinaryConfigured": _has_cloudinary(),
    })


@api_view(["GET"])
def list_categories(_request):
    qs = Category.objects.all().order_by("name")
    return Response({"categories": [_serialize_category(c) for c in qs]})


@api_view(["GET", "POST"])
def brands_view(request):
    if request.method == "POST":
        _seller, err = _require_seller(request)
        if err:
            return err
        clean = " ".join(str(request.data.get("name", "")).strip().split())[:60]
        if len(clean) < 2:
            return Response({"error": "Brand name must be at least 2 characters."}, status=status.HTTP_400_BAD_REQUEST)
        existing = Brand.objects.filter(name__iexact=clean).first()
        if existing:
            return Response(
                {"error": f'"{existing.name}" is already in the catalog.', "existingBrand": existing.name},
                status=status.HTTP_409_CONFLICT,
            )
        brand = Brand.objects.create(name=clean)
        names = list(Brand.objects.values_list("name", flat=True).order_by("name"))
        return Response({"brand": brand.name, "brands": names}, status=status.HTTP_201_CREATED)

    seen = {}
    for name in Brand.objects.values_list("name", flat=True):
        key = name.strip().lower()
        if key and key not in seen:
            seen[key] = name.strip()
    for name in Product.objects.values_list("brand", flat=True):
        if name:
            key = name.strip().lower()
            if key and key not in seen:
                seen[key] = name.strip()
    return Response({"brands": sorted(seen.values(), key=lambda x: x.lower())})


@api_view(["GET"])
def list_products(request):
    qs = Product.objects.select_related("category").all()
    q = request.GET.get("q", "").strip()
    cat = request.GET.get("category", "").strip()
    gender = request.GET.get("gender", "").strip()
    brand = request.GET.get("brand", "").strip()
    occasion = request.GET.get("occasion", "").strip()
    color = request.GET.get("color", "").strip()
    size = request.GET.get("size", "").strip()
    tag = request.GET.get("tag", "").strip()
    discount = request.GET.get("discount", "").strip()
    rating = request.GET.get("rating", "").strip()
    min_price = request.GET.get("minPrice", "").strip()
    max_price = request.GET.get("maxPrice", "").strip()
    trending = request.GET.get("trending", "").strip()
    sort = request.GET.get("sort", "recommended")

    if q:
        qs = qs.filter(
            Q(name__icontains=q)
            | Q(brand__icontains=q)
            | Q(subcategory__icontains=q)
            | Q(description__icontains=q)
        )
    if cat and cat != "All":
        qs = qs.filter(Q(category__name__iexact=cat) | Q(gender__iexact=cat) | Q(subcategory__iexact=cat))
    if gender:
        qs = qs.filter(gender__in=[g.strip() for g in gender.split(",") if g.strip()])
    if brand:
        brand_q = Q()
        for b in [x.strip() for x in brand.split(",") if x.strip()]:
            brand_q |= Q(brand__iexact=b)
        qs = qs.filter(brand_q)
    if occasion:
        occ_q = Q()
        for o in [x.strip() for x in occasion.split(",") if x.strip()]:
            occ_q |= Q(occasion__iexact=o)
        qs = qs.filter(occ_q)
    if rating:
        try:
            qs = qs.filter(rating__gte=Decimal(rating))
        except Exception:
            pass
    if trending == "true":
        qs = qs.filter(trending=True)

    products = list(qs)
    if color:
        c_set = {x.strip().lower() for x in color.split(",") if x.strip()}
        products = [p for p in products if any(str(c).strip().lower() in c_set for c in (p.colors or []))]
    if size:
        s_set = {x.strip().lower() for x in size.split(",") if x.strip()}
        products = [p for p in products if any(str(s).strip().lower() in s_set for s in (p.sizes or []))]
    if tag:
        t_set = {x.strip().upper() for x in tag.split(",") if x.strip()}
        products = [p for p in products if any(str(t).strip().upper() in t_set for t in (p.tags or []))]
    if discount:
        try:
            d = int(discount)
            def _matches_discount(p):
                if isinstance(p.color_variants, list) and p.color_variants:
                    for v in p.color_variants:
                        pr = Decimal(str(v.get("price", 0)))
                        mr = Decimal(str(v.get("mrp", pr)))
                        pct = int(round(((mr - pr) / mr) * 100)) if mr > pr else 0
                        if pct >= d:
                            return True
                    return False
                return int(p.discount_percent or 0) >= d
            products = [p for p in products if _matches_discount(p)]
        except Exception:
            pass
    if min_price:
        try:
            lo = Decimal(min_price)
            products = [
                p for p in products
                if (
                    any(Decimal(str(v.get("price", 0))) >= lo for v in p.color_variants)
                    if isinstance(p.color_variants, list) and p.color_variants
                    else p.price >= lo
                )
            ]
        except Exception:
            pass
    if max_price:
        try:
            hi = Decimal(max_price)
            products = [
                p for p in products
                if (
                    any(Decimal(str(v.get("price", 0))) <= hi for v in p.color_variants)
                    if isinstance(p.color_variants, list) and p.color_variants
                    else p.price <= hi
                )
            ]
        except Exception:
            pass

    def _sort_price(p):
        if isinstance(p.color_variants, list) and p.color_variants:
            return min(Decimal(str(v.get("price", 0))) for v in p.color_variants)
        return p.price

    if sort == "price_asc":
        products.sort(key=_sort_price)
    elif sort == "price_desc":
        products.sort(key=_sort_price, reverse=True)
    elif sort == "rating":
        products.sort(key=lambda p: p.rating, reverse=True)
    elif sort == "newest":
        products.sort(key=lambda p: p.created_at, reverse=True)
    else:
        products.sort(key=lambda p: (bool(p.trending), p.reviews_count), reverse=True)

    return Response({"products": [_serialize_product(p) for p in products], "total": len(products)})


@api_view(["GET"])
def product_detail(_request, pk):
    product = get_object_or_404(Product, pk=pk)
    recommended = Product.objects.exclude(pk=pk).order_by("-trending")[:5]
    return Response({
        "product": _serialize_product(product),
        "recommended": [_serialize_product(p) for p in recommended],
    })


# ── Auth & Profile ───────────────────────────────────────────────────────────
def _is_valid_email(val):
    return bool(re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", str(val or "").strip()))


def _sign_reg_token(channel: str, value: str) -> str:
    payload_bytes = json.dumps({
        "purpose": "reg_verify",
        "channel": channel,
        "value": value,
        "exp": int(time.time()) + 15 * 60,
    }).encode("utf-8")
    payload = _b64url_encode(payload_bytes)
    sig = _b64url_encode(hmac.new(_session_secret(), payload.encode("ascii"), hashlib.sha256).digest())
    return f"{payload}.{sig}"


def _verify_reg_token(token, expected_channel: str, expected_value: str) -> bool:
    if not token or not isinstance(token, str) or "." not in token:
        return False
    parts = token.split(".")
    if len(parts) != 2:
        return False
    payload, sig = parts
    expected = _b64url_encode(hmac.new(_session_secret(), payload.encode("ascii"), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, expected):
        return False
    try:
        data = json.loads(_b64url_decode(payload).decode("utf-8"))
        if data.get("purpose") != "reg_verify" or int(data.get("exp", 0)) < int(time.time()):
            return False
        return data.get("channel") == expected_channel and str(data.get("value", "")) == expected_value
    except Exception:
        return False


@api_view(["POST"])
def request_otp(request):
    role = request.data.get("role", "customer")
    if role not in ("customer", "seller"):
        return Response({"error": "Invalid account role."}, status=status.HTTP_400_BAD_REQUEST)
    identifier = (request.data.get("phone") or request.data.get("email") or "").strip()
    if not identifier:
        return Response({"error": "Phone number or email is required."}, status=status.HTTP_400_BAD_REQUEST)
    if role == "seller":
        seller_qs = CustomerProfile.objects.filter(role="seller")
        seller = seller_qs.filter(email__iexact=identifier).first() if "@" in identifier else seller_qs.filter(phone__endswith=_normalize_phone_digits(identifier)).first()
        if not seller:
            cust_qs = CustomerProfile.objects.filter(role="customer")
            is_cust = cust_qs.filter(email__iexact=identifier).exists() if "@" in identifier else cust_qs.filter(phone__endswith=_normalize_phone_digits(identifier)).exists()
            return Response(
                {
                    "error": (
                        "This account is registered as a customer and cannot access the Seller Portal."
                        if is_cust
                        else "No authorized seller account found for this mobile number or email."
                    )
                },
                status=status.HTTP_403_FORBIDDEN,
            )
    else:
        clean_phone = _normalize_phone_digits(identifier)
        if len(clean_phone) < 10:
            return Response({"error": "Please enter a valid 10-digit mobile number."}, status=status.HTTP_400_BAD_REQUEST)
        if not CustomerProfile.objects.filter(role="customer", phone__endswith=clean_phone).exists():
            return Response({
                "sent": False,
                "exists": False,
                "isNewUser": True,
                "phone": clean_phone,
                "message": "New number detected. Please complete registration to create your account.",
            })
    return Response({
        "sent": True,
        "exists": True,
        "isNewUser": False,
        "identifier": identifier,
        "role": role,
        "expiresInSeconds": 30,
        "demoOtp": "1234",
        "message": "OTP sent successfully. Demo OTP: 1234",
    })


@api_view(["POST"])
def verify_otp(request):
    role = request.data.get("role", "customer")
    if role not in ("customer", "seller"):
        return Response({"error": "Invalid account role."}, status=status.HTTP_400_BAD_REQUEST)
    identifier = (request.data.get("phone") or request.data.get("email") or "").strip()
    otp = str(request.data.get("otp", "")).strip()
    if otp != "1234":
        return Response({"error": "Invalid OTP. Use 1234 for demo login."}, status=status.HTTP_400_BAD_REQUEST)

    if role == "seller":
        seller_qs = CustomerProfile.objects.filter(role="seller")
        seller = seller_qs.filter(email__iexact=identifier).first() if "@" in identifier else seller_qs.filter(phone__endswith=_normalize_phone_digits(identifier)).first()
        if not seller:
            cust_qs = CustomerProfile.objects.filter(role="customer")
            is_cust = cust_qs.filter(email__iexact=identifier).exists() if "@" in identifier else cust_qs.filter(phone__endswith=_normalize_phone_digits(identifier)).exists()
            return Response(
                {
                    "error": (
                        "This account is registered as a customer and cannot access the Seller Portal."
                        if is_cust
                        else "No authorized seller account found for this mobile number or email."
                    )
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        token = _sign_session_token(seller)
        res = Response({"verified": True, "user": _serialize_user(seller), "token": token})
        return _set_session_cookie(res, "seller", token)

    clean_phone = _normalize_phone_digits(identifier)
    user = (
        CustomerProfile.objects.filter(role="customer", email__iexact=identifier).first()
        if "@" in identifier
        else CustomerProfile.objects.filter(role="customer", phone__endswith=clean_phone or identifier).first()
    )
    if not user:
        return Response({
            "verified": False,
            "exists": False,
            "isNewUser": True,
            "phone": clean_phone or identifier,
            "message": "No account found for this mobile number. Please complete registration.",
        })
    token = _sign_session_token(user)
    res = Response({"verified": True, "user": _serialize_user(user), "token": token})
    return _set_session_cookie(res, "customer", token)


@api_view(["POST"])
def register_request_otp_view(request):
    channel = request.data.get("channel")
    raw_value = str(request.data.get("value", "")).strip()
    if channel not in ("email", "phone") or not raw_value:
        return Response({"error": "Channel (email or phone) and value are required."}, status=status.HTTP_400_BAD_REQUEST)

    if channel == "email":
        normalized = raw_value.lower()
        if not _is_valid_email(normalized):
            return Response({"error": "Please enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST)
        if CustomerProfile.objects.filter(role="customer", email__iexact=normalized).exists():
            return Response({"error": "An account with this email already exists. Please sign in instead.", "alreadyExists": True}, status=status.HTTP_409_CONFLICT)
    else:
        normalized = _normalize_phone_digits(raw_value)
        if len(normalized) < 10:
            return Response({"error": "Please enter a valid 10-digit mobile number."}, status=status.HTTP_400_BAD_REQUEST)
        if CustomerProfile.objects.filter(role="customer", phone__endswith=normalized).exists():
            return Response({"error": "An account with this mobile number already exists. Please sign in instead.", "alreadyExists": True}, status=status.HTTP_409_CONFLICT)

    return Response({
        "sent": True,
        "channel": channel,
        "value": normalized,
        "expiresInSeconds": 30,
        "demoOtp": "1234",
        "message": f"OTP sent to {normalized if channel == 'email' else '+91 ' + normalized}. Demo OTP: 1234",
    })


@api_view(["POST"])
def register_verify_otp_view(request):
    channel = request.data.get("channel")
    raw_value = str(request.data.get("value", "")).strip()
    otp = str(request.data.get("otp", "")).strip()
    if channel not in ("email", "phone") or not raw_value or not otp:
        return Response({"error": "Channel, value, and 4-digit OTP are required."}, status=status.HTTP_400_BAD_REQUEST)
    normalized = raw_value.lower() if channel == "email" else _normalize_phone_digits(raw_value)
    if channel == "email" and not _is_valid_email(normalized):
        return Response({"error": "Please enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST)
    if channel == "phone" and len(normalized) < 10:
        return Response({"error": "Please enter a valid 10-digit mobile number."}, status=status.HTTP_400_BAD_REQUEST)
    if otp != "1234":
        return Response({"error": "Invalid OTP. Please enter 1234 for demo verification."}, status=status.HTTP_400_BAD_REQUEST)
    return Response({
        "verified": True,
        "channel": channel,
        "value": normalized,
        "verificationToken": _sign_reg_token(channel, normalized),
    })


@api_view(["POST"])
def register_view(request):
    raw_name = " ".join(str(request.data.get("name", "")).strip().split())[:100]
    email = str(request.data.get("email", "")).strip().lower()
    phone = _normalize_phone_digits(request.data.get("phone", ""))
    email_token = request.data.get("emailVerificationToken")
    phone_token = request.data.get("phoneVerificationToken")

    if len(raw_name) < 2:
        return Response({"error": "Please enter your full name."}, status=status.HTTP_400_BAD_REQUEST)
    if not _is_valid_email(email):
        return Response({"error": "Please enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST)
    if len(phone) < 10:
        return Response({"error": "Please enter a valid 10-digit mobile number."}, status=status.HTTP_400_BAD_REQUEST)
    if not _verify_reg_token(email_token, "email", email):
        return Response({"error": "Please verify your email address with OTP before creating your account."}, status=status.HTTP_400_BAD_REQUEST)
    if not _verify_reg_token(phone_token, "phone", phone):
        return Response({"error": "Please verify your mobile number with OTP before creating your account."}, status=status.HTTP_400_BAD_REQUEST)
    if CustomerProfile.objects.filter(role="customer", phone__endswith=phone).exists():
        return Response({"error": "An account with this mobile number already exists. Please sign in."}, status=status.HTTP_409_CONFLICT)
    if CustomerProfile.objects.filter(role="customer", email__iexact=email).exists():
        return Response({"error": "An account with this email already exists. Please sign in."}, status=status.HTTP_409_CONFLICT)

    parts = raw_name.split(" ")
    first_name = parts[0] or raw_name
    last_name = " ".join(parts[1:])
    user = CustomerProfile.objects.create(
        role="customer",
        phone=phone,
        email=email,
        first_name=first_name,
        last_name=last_name,
        screen_name=first_name,
        wallet_balance=Decimal("250.00"),
    )
    token = _sign_session_token(user)
    res = Response({"created": True, "user": _serialize_user(user), "token": token}, status=status.HTTP_201_CREATED)
    return _set_session_cookie(res, "customer", token)


def _verify_firebase_id_token(id_token: str):
    """
    Verify a Firebase ID token directly against Firebase Auth's accounts:lookup endpoint
    (zero extra Python dependencies). Uses FIREBASE_WEB_API_KEY env var.
    """
    if not id_token or not isinstance(id_token, str):
        raise ValueError("Missing Firebase authentication token.")
    api_key = (os.getenv("FIREBASE_WEB_API_KEY") or os.getenv("VITE_FIREBASE_API_KEY") or "").strip()
    if not api_key:
        raise ValueError("FIREBASE_WEB_API_KEY is not configured on the Django server.")
    url = f"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key={api_key}"
    payload = json.dumps({"idToken": id_token}).encode("utf-8")
    req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        raise ValueError(f"Firebase token verification failed: {exc}")
    users = data.get("users") or []
    if not users:
        raise ValueError("Invalid or expired Firebase token.")
    u = users[0]
    phone_raw = u.get("phoneNumber") or ""
    return {
        "uid": str(u.get("localId", "")),
        "phone": _normalize_phone_digits(phone_raw) if phone_raw else "",
        "email": str(u.get("email", "")).strip().lower(),
        "emailVerified": bool(u.get("emailVerified")),
    }


@api_view(["POST"])
def firebase_check_phone_view(request):
    clean_phone = _normalize_phone_digits(request.data.get("phone", ""))
    if len(clean_phone) < 10:
        return Response({"error": "Please enter a valid 10-digit mobile number."}, status=status.HTTP_400_BAD_REQUEST)
    role = "seller" if request.data.get("role") == "seller" else "customer"
    exists = CustomerProfile.objects.filter(role=role, phone__endswith=clean_phone).exists()
    if role == "seller" and not exists:
        is_cust = CustomerProfile.objects.filter(role="customer", phone__endswith=clean_phone).exists()
        return Response(
            {
                "exists": False,
                "error": (
                    "This account is registered as a customer and cannot access the Seller Portal."
                    if is_cust
                    else "No authorized seller account found for this mobile number."
                ),
            },
            status=status.HTTP_403_FORBIDDEN,
        )
    return Response({"exists": exists, "isNewUser": not exists, "phone": clean_phone})


@api_view(["POST"])
def firebase_login_view(request):
    role = request.data.get("role", "customer")
    if role not in ("customer", "seller"):
        return Response({"error": "Invalid account role."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        claims = _verify_firebase_id_token(request.data.get("idToken", ""))
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_401_UNAUTHORIZED)

    qs = CustomerProfile.objects.filter(role=role)
    user = None
    if claims["uid"]:
        user = qs.filter(firebase_uid=claims["uid"]).first()
    if not user and claims["email"]:
        user = qs.filter(email__iexact=claims["email"]).first()
    if not user and claims["phone"]:
        user = qs.filter(phone__endswith=claims["phone"]).first()

    if role == "seller":
        if not user:
            return Response({"error": "No authorized seller account found for this Firebase account."}, status=status.HTTP_403_FORBIDDEN)
        if claims["uid"] and not user.firebase_uid:
            user.firebase_uid = claims["uid"]
            user.save(update_fields=["firebase_uid"])
        token = _sign_session_token(user)
        res = Response({"authenticated": True, "verified": True, "user": _serialize_user(user), "token": token})
        return _set_session_cookie(res, "seller", token)

    if not user:
        return Response({
            "authenticated": False,
            "verified": False,
            "isNewUser": True,
            "phone": claims["phone"],
            "email": claims["email"],
            "message": "No SHINE account found yet. Please complete registration.",
        })
    if claims["uid"] and not user.firebase_uid:
        user.firebase_uid = claims["uid"]
        user.save(update_fields=["firebase_uid"])
    token = _sign_session_token(user)
    res = Response({"authenticated": True, "verified": True, "user": _serialize_user(user), "token": token})
    return _set_session_cookie(res, "customer", token)


@api_view(["POST"])
def firebase_register_view(request):
    raw_name = " ".join(str(request.data.get("name", "")).strip().split())[:100]
    email = str(request.data.get("email", "")).strip().lower()
    phone = _normalize_phone_digits(request.data.get("phone", ""))
    email_token = request.data.get("emailVerificationToken")
    phone_id_token = request.data.get("phoneIdToken", "")

    if len(raw_name) < 2:
        return Response({"error": "Please enter your full name."}, status=status.HTTP_400_BAD_REQUEST)
    if not _is_valid_email(email):
        return Response({"error": "Please enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST)
    if len(phone) < 10:
        return Response({"error": "Please enter a valid 10-digit mobile number."}, status=status.HTTP_400_BAD_REQUEST)
    if not _verify_reg_token(email_token, "email", email):
        return Response({"error": "Please verify your email address with OTP first."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        phone_claims = _verify_firebase_id_token(phone_id_token)
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_401_UNAUTHORIZED)
    if not phone_claims["phone"] or phone_claims["phone"] != phone:
        return Response({"error": "Firebase verified mobile number does not match the entered number."}, status=status.HTTP_400_BAD_REQUEST)
    if phone_claims["uid"] and CustomerProfile.objects.filter(firebase_uid=phone_claims["uid"]).exists():
        return Response({"error": "This Firebase account is already linked to a SHINE user. Please sign in."}, status=status.HTTP_409_CONFLICT)
    if CustomerProfile.objects.filter(role="customer", phone__endswith=phone).exists():
        return Response({"error": "An account with this mobile number already exists. Please sign in."}, status=status.HTTP_409_CONFLICT)
    if CustomerProfile.objects.filter(role="customer", email__iexact=email).exists():
        return Response({"error": "An account with this email already exists. Please sign in."}, status=status.HTTP_409_CONFLICT)

    parts = raw_name.split(" ")
    first_name = parts[0] or raw_name
    last_name = " ".join(parts[1:])
    user = CustomerProfile.objects.create(
        role="customer",
        firebase_uid=phone_claims["uid"] or None,
        phone=phone,
        email=email,
        first_name=first_name,
        last_name=last_name,
        screen_name=first_name,
        wallet_balance=Decimal("250.00"),
    )
    token = _sign_session_token(user)
    res = Response({"created": True, "user": _serialize_user(user), "token": token}, status=status.HTTP_201_CREATED)
    return _set_session_cookie(res, "customer", token)


@api_view(["GET"])
def auth_session_view(request):
    auth_header = str(request.META.get("HTTP_AUTHORIZATION", ""))
    bearer_user = _resolve_user_from_token(auth_header[7:].strip()) if auth_header.lower().startswith("bearer ") else None
    customer = bearer_user if (bearer_user and bearer_user.role == "customer") else _resolve_user_from_token(request.COOKIES.get(CUSTOMER_COOKIE))
    seller = bearer_user if (bearer_user and bearer_user.role == "seller") else _resolve_user_from_token(request.COOKIES.get(SELLER_COOKIE))
    return Response({
        "user": _serialize_user(customer or seller) if (customer or seller) else None,
        "customer": _serialize_user(customer) if customer else None,
        "seller": _serialize_user(seller) if seller else None,
    })


@api_view(["POST"])
def auth_logout_view(request):
    role = request.data.get("role")
    res = Response({"loggedOut": True})
    return _clear_session_cookies(res, role if role in ("customer", "seller") else None)


@api_view(["GET", "PATCH"])
def profile_view(request, user_id):
    auth_user, err = _require_auth(request)
    if err:
        return err
    if request.method == "PATCH":
        if auth_user.id != user_id:
            return Response({"error": "You can only update your own profile."}, status=status.HTTP_403_FORBIDDEN)
        user = get_object_or_404(CustomerProfile, pk=user_id)
        mapping = {
            "firstName": "first_name",
            "lastName": "last_name",
            "screenName": "screen_name",
            "storeName": "store_name",
            "email": "email",
            "phone": "phone",
            "gender": "gender",
            "dob": "dob",
        }
        for src, dst in mapping.items():
            if src in request.data:
                val = request.data[src]
                if dst == "dob" and not val:
                    val = None
                setattr(user, dst, val)
        user.save()
        return Response({"user": _serialize_user(user)})

    if auth_user.id != user_id and auth_user.role != "seller":
        return Response({"error": "You can only view your own profile."}, status=status.HTTP_403_FORBIDDEN)
    user = get_object_or_404(CustomerProfile, pk=user_id)
    return Response({"user": _serialize_user(user)})


# ── Addresses, Saved Cards & Wishlist ────────────────────────────────────────
@api_view(["GET", "POST"])
def addresses_view(request):
    auth_user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    if request.method == "GET":
        requested = request.GET.get("userId")
        if requested and str(requested) != str(auth_user.id) and auth_user.role != "seller":
            return Response({"error": "You can only view your own addresses."}, status=status.HTTP_403_FORBIDDEN)
        target_id = int(requested) if (requested and str(requested).isdigit() and auth_user.role == "seller") else auth_user.id
        qs = Address.objects.filter(user_id=target_id).order_by("-is_default", "-id")
        return Response({"addresses": [_serialize_address(a) for a in qs]})

    data = request.data or {}
    name = str(data.get("name", "")).strip()
    phone = str(data.get("phone", "")).strip()
    pincode = str(data.get("pincode", "")).strip()
    city = str(data.get("city", "")).strip().upper()
    if not (name and phone and pincode and city):
        return Response({"error": "Please complete all required address fields."}, status=status.HTTP_400_BAD_REQUEST)
    is_default = bool(data.get("isDefault") or data.get("is_default")) or not Address.objects.filter(user=auth_user).exists()
    if is_default:
        Address.objects.filter(user=auth_user).update(is_default=False)
    addr = Address.objects.create(
        user=auth_user,
        name=name,
        phone=phone,
        pincode=pincode,
        city=city,
        state=str(data.get("state", "")).strip().upper(),
        locality=str(data.get("locality", "")).strip(),
        building=str(data.get("building", "")).strip(),
        landmark=str(data.get("landmark", "")).strip(),
        address_type=data.get("type") or data.get("addressType") or data.get("address_type") or "Home",
        is_default=is_default,
    )
    return Response({"address": _serialize_address(addr)}, status=status.HTTP_201_CREATED)


@api_view(["PATCH", "DELETE"])
def address_detail_view(request, pk):
    auth_user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    addr = get_object_or_404(Address, pk=pk)
    if addr.user_id != auth_user.id:
        return Response({"error": "You can only modify your own addresses."}, status=status.HTTP_403_FORBIDDEN)
    if request.method == "DELETE":
        addr.delete()
        return Response({"deleted": True})
    data = request.data or {}
    if data.get("isDefault") or data.get("is_default"):
        Address.objects.filter(user=auth_user).update(is_default=False)
        addr.is_default = True
    for src, dst in [
        ("name", "name"),
        ("phone", "phone"),
        ("pincode", "pincode"),
        ("city", "city"),
        ("state", "state"),
        ("locality", "locality"),
        ("building", "building"),
        ("landmark", "landmark"),
        ("type", "address_type"),
        ("addressType", "address_type"),
    ]:
        if src in data:
            val = str(data[src]).strip()
            setattr(addr, dst, val.upper() if dst in ("city", "state") else val)
    addr.save()
    return Response({"address": _serialize_address(addr)})


@api_view(["GET", "POST"])
def saved_cards_view(request):
    auth_user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    if request.method == "GET":
        requested = request.GET.get("userId")
        if requested and str(requested) != str(auth_user.id):
            return Response({"error": "You can only view your own saved cards."}, status=status.HTTP_403_FORBIDDEN)
        cards = SavedCard.objects.filter(user=auth_user).order_by("-id")
        return Response({"cards": [_serialize_card(c) for c in cards]})

    last4 = str(request.data.get("last4", "")).strip()[-4:]
    if not last4:
        return Response({"error": "Card details incomplete."}, status=status.HTTP_400_BAD_REQUEST)
    card = SavedCard.objects.create(
        user=auth_user,
        brand=str(request.data.get("brand", "VISA")).strip()[:32],
        last4=last4,
        holder_name=str(request.data.get("holderName", "")).strip()[:120],
        expiry=str(request.data.get("expiry", "")).strip()[:16],
    )
    return Response({"card": _serialize_card(card)}, status=status.HTTP_201_CREATED)


@api_view(["GET"])
def wishlist_view(request):
    auth_user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    ids = [str(pid) for pid in WishlistItem.objects.filter(user=auth_user).values_list("product_id", flat=True)]
    return Response({"productIds": ids})


@api_view(["POST"])
def wishlist_toggle_view(request):
    auth_user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    product = get_object_or_404(Product, pk=request.data.get("productId"))
    existing = WishlistItem.objects.filter(user=auth_user, product=product).first()
    if existing:
        existing.delete()
        wishlisted = False
    else:
        WishlistItem.objects.create(user=auth_user, product=product)
        wishlisted = True
    ids = [str(pid) for pid in WishlistItem.objects.filter(user=auth_user).values_list("product_id", flat=True)]
    return Response({"productIds": ids, "wishlisted": wishlisted})


@api_view(["POST"])
@transaction.atomic
def wishlist_merge_view(request):
    auth_user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    for raw_id in request.data.get("productIds") or []:
        if str(raw_id).isdigit():
            product = Product.objects.filter(pk=int(raw_id)).first()
            if product:
                WishlistItem.objects.get_or_create(user=auth_user, product=product)
    ids = [str(pid) for pid in WishlistItem.objects.filter(user=auth_user).values_list("product_id", flat=True)]
    return Response({"productIds": ids})


# ── Coupons ──────────────────────────────────────────────────────────────────
@api_view(["GET"])
def list_coupons(request):
    user_id = request.GET.get("userId")
    used_codes = set()
    if user_id and str(user_id).isdigit():
        used_codes = {
            c.upper()
            for c in Order.objects.filter(user_id=int(user_id))
            .exclude(order_status="CANCELLED")
            .exclude(coupon_code="")
            .values_list("coupon_code", flat=True)
        }
    return Response({"coupons": [_serialize_coupon(c, used_codes) for c in Coupon.objects.filter(active=True)]})


@api_view(["POST"])
def validate_coupon_view(request):
    code = str(request.data.get("code", "")).strip().upper()
    subtotal = Decimal(str(request.data.get("subtotal", 0) or 0))
    user_id = request.data.get("userId")
    cp = Coupon.objects.filter(code__iexact=code, active=True).first()
    if not cp:
        return Response({"error": "Coupon code is invalid or expired."}, status=status.HTTP_404_NOT_FOUND)
    if user_id and str(user_id).isdigit():
        prior = Order.objects.filter(user_id=int(user_id), coupon_code__iexact=cp.code).exclude(order_status="CANCELLED").first()
        if prior:
            return Response(
                {
                    "error": f'You have already used coupon "{cp.code}" on this account (limit: 1 use per account).',
                    "alreadyUsed": True,
                    "orderId": prior.order_number,
                },
                status=status.HTTP_409_CONFLICT,
            )
    if subtotal < cp.min_cart_value:
        return Response(
            {"error": f"Minimum order value of ₹{cp.min_cart_value} required for {cp.code}."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    discount = min(round((subtotal * cp.discount_percent) / Decimal("100")), cp.max_discount)
    return Response({"valid": True, "coupon": _serialize_coupon(cp), "discount": float(discount)})


# ── Razorpay, COD Orders & Refunds ───────────────────────────────────────────
@api_view(["POST"])
def create_razorpay_order(request):
    user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    items = request.data.get("items", [])
    coupon_code = request.data.get("couponCode", "")
    try:
        _line_items, _sub, _disc, _ship, total, _applied = _compute_and_reserve_items(
            items, coupon_code=coupon_code, user=user, deduct_stock=False
        )
    except LookupError as e:
        return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
    except FileExistsError as e:
        return Response({"error": str(e)}, status=status.HTTP_409_CONFLICT)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)

    amount_paise = int(total * 100)
    client = get_razorpay_client()
    if client:
        rzp_order = client.order.create({
            "amount": amount_paise,
            "currency": "INR",
            "receipt": f"SHN-{secrets.token_hex(3).upper()}",
        })
        rzp_order_id = rzp_order["id"]
        mode = "live_test_sdk"
    else:
        rzp_order_id = f"order_test_{secrets.token_hex(4)}"
        mode = "simulated_test"

    return Response({
        "razorpayOrderId": rzp_order_id,
        "keyId": settings.RAZORPAY_KEY_ID or "rzp_test_SHINE_DEMO",
        "amount": amount_paise,
        "currency": "INR",
        "mode": mode,
    })


@api_view(["POST"])
@transaction.atomic
def verify_razorpay_payment(request):
    user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    items = request.data.get("items", [])
    address = request.data.get("address", {})
    rzp_order_id = request.data.get("razorpayOrderId", "")
    rzp_payment_id = request.data.get("razorpayPaymentId", "")
    rzp_signature = request.data.get("razorpaySignature", "")
    simulated = request.data.get("simulated", True)

    if not simulated and settings.RAZORPAY_KEY_SECRET:
        expected = hmac.new(
            settings.RAZORPAY_KEY_SECRET.encode(),
            f"{rzp_order_id}|{rzp_payment_id}".encode(),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, rzp_signature):
            return Response({"error": "Invalid Razorpay signature."}, status=status.HTTP_400_BAD_REQUEST)

    order_number = _generate_order_number()
    try:
        line_items, subtotal, discount, shipping, total, applied_coupon = _compute_and_reserve_items(
            items,
            coupon_code=request.data.get("couponCode", ""),
            user=user,
            deduct_stock=True,
            order_number=order_number,
        )
    except LookupError as e:
        return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
    except FileExistsError as e:
        return Response({"error": str(e)}, status=status.HTTP_409_CONFLICT)
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)

    order = Order.objects.create(
        order_number=order_number,
        user=user,
        customer_name=address.get("name", user.first_name),
        customer_phone=address.get("phone", user.phone),
        address_snapshot=address,
        coupon_code=applied_coupon,
        subtotal=subtotal,
        discount=discount,
        shipping_fee=shipping,
        total=total,
        payment_method="RAZORPAY",
        payment_mode_detail=request.data.get("paymentModeDetail", "Razorpay Test Mode"),
        payment_status="PAID",
        order_status="CONFIRMED",
        razorpay_order_id=rzp_order_id,
        razorpay_payment_id=rzp_payment_id or f"pay_test_{secrets.token_hex(4)}",
        razorpay_signature=rzp_signature,
    )
    for product, qty, size, color, unit_price in line_items:
        OrderItem.objects.create(
            order=order,
            product=product,
            sku=product.sku,
            name=product.name,
            size=size,
            color=color,
            unit_price=unit_price,
            qty=qty,
        )
    CartItem.objects.filter(user=user).delete()
    return Response({"order": _serialize_order(order), "verified": True}, status=status.HTTP_201_CREATED)


@api_view(["GET", "POST"])
@transaction.atomic
def orders_view(request):
    auth_user, err = _require_auth(request)
    if err:
        return err

    if request.method == "POST":
        if auth_user.role != "customer":
            return Response({"error": "Customer sign-in required to place an order."}, status=status.HTTP_403_FORBIDDEN)
        items = request.data.get("items", [])
        address = request.data.get("address", {})
        if not items or not address:
            return Response({"error": "Items and delivery address are required."}, status=status.HTTP_400_BAD_REQUEST)
        order_number = _generate_order_number()
        try:
            line_items, subtotal, discount, shipping, total, applied_coupon = _compute_and_reserve_items(
                items,
                coupon_code=request.data.get("couponCode", ""),
                user=auth_user,
                deduct_stock=True,
                order_number=order_number,
            )
        except LookupError as e:
            return Response({"error": str(e)}, status=status.HTTP_404_NOT_FOUND)
        except FileExistsError as e:
            return Response({"error": str(e)}, status=status.HTTP_409_CONFLICT)
        except ValueError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        order = Order.objects.create(
            order_number=order_number,
            user=auth_user,
            customer_name=address.get("name", auth_user.first_name),
            customer_phone=address.get("phone", auth_user.phone),
            address_snapshot=address,
            coupon_code=applied_coupon,
            subtotal=subtotal,
            discount=discount,
            shipping_fee=shipping,
            total=total,
            payment_method="COD",
            payment_mode_detail="Cash on Delivery",
            payment_status="PENDING",
            order_status="CONFIRMED",
        )
        for product, qty, size, color, unit_price in line_items:
            OrderItem.objects.create(
                order=order,
                product=product,
                sku=product.sku,
                name=product.name,
                size=size,
                color=color,
                unit_price=unit_price,
                qty=qty,
            )
        CartItem.objects.filter(user=auth_user).delete()
        return Response({"order": _serialize_order(order)}, status=status.HTTP_201_CREATED)

    requested = request.GET.get("userId")
    qs = Order.objects.prefetch_related("items__product").order_by("-created_at")
    if auth_user.role == "seller":
        if requested and str(requested).isdigit():
            qs = qs.filter(user_id=int(requested))
    else:
        if requested and str(requested) != str(auth_user.id):
            return Response({"error": "You can only view your own orders."}, status=status.HTTP_403_FORBIDDEN)
        qs = qs.filter(user=auth_user)
    return Response({"orders": [_serialize_order(o) for o in qs]})


@api_view(["POST"])
def cancel_refund_order(request, pk):
    auth_user, err = _require_auth(request)
    if err:
        return err
    order = _find_order_by_ref(pk)
    if not order:
        return Response({"error": "Order not found"}, status=status.HTTP_404_NOT_FOUND)
    if order.user_id != auth_user.id and auth_user.role != "seller":
        return Response({"error": "You are not authorized to cancel this order."}, status=status.HTTP_403_FORBIDDEN)
    ok, info = order.cancel_and_refund(razorpay_client=get_razorpay_client())
    if not ok:
        return Response({"error": info}, status=status.HTTP_400_BAD_REQUEST)
    return Response({
        "order": _serialize_order(order),
        "refunded": order.payment_status == "REFUNDED",
        "refundId": order.refund_id,
        "user": _serialize_user(order.user),
    })


# ── Persistent Cart & Live Stock Validation ──────────────────────────────────
def _enrich_and_validate_cart(raw_items):
    items = []
    issues = []
    subtotal = Decimal("0.00")

    for raw in raw_items or []:
        product_id = raw.get("productId") or raw.get("product_id")
        size = str(raw.get("size") or "ONE SIZE").strip() or "ONE SIZE"
        color = str(raw.get("color") or "Standard").strip() or "Standard"
        qty = max(1, min(99, int(raw.get("qty") or 1)))
        product = Product.objects.filter(pk=product_id).first() if (product_id and str(product_id).isdigit()) else None
        if not product:
            items.append({
                "productId": str(product_id or ""),
                "sku": "",
                "name": "Product unavailable",
                "image": "",
                "imageStyle": {},
                "size": size,
                "color": color,
                "price": 0,
                "mrp": 0,
                "qty": qty,
                "maxStock": 0,
                "availableStock": 0,
                "outOfStock": True,
                "insufficientStock": False,
                "unavailable": True,
            })
            issues.append({
                "productId": str(product_id or ""),
                "size": size,
                "color": color,
                "type": "unavailable",
                "availableStock": 0,
                "requestedQty": qty,
                "message": "One item in your bag is no longer available.",
            })
            continue

        variant = _get_variant(product, color)
        active_color = variant.get("name", color) if variant else color
        available_stock = max(0, int(variant.get("stockCount", 0)) if variant else int(product.stock_count or 0))
        unit_price = Decimal(str(variant.get("price", product.price))) if variant else product.price
        unit_mrp = Decimal(str(variant.get("mrp", product.mrp or unit_price))) if variant else product.mrp
        images = (variant.get("images") if variant else None) or product.images or []
        first_img = images[0] if isinstance(images, list) and images else {}
        out_of_stock = available_stock <= 0
        insufficient = (not out_of_stock) and qty > available_stock

        if out_of_stock:
            issues.append({
                "productId": str(product.id),
                "name": product.name,
                "size": size,
                "color": active_color,
                "type": "out_of_stock",
                "availableStock": 0,
                "requestedQty": qty,
                "message": f'"{product.name}" ({active_color}) is out of stock.',
            })
        elif insufficient:
            issues.append({
                "productId": str(product.id),
                "name": product.name,
                "size": size,
                "color": active_color,
                "type": "insufficient_stock",
                "availableStock": available_stock,
                "requestedQty": qty,
                "message": f'Only {available_stock} left for "{product.name}" ({active_color}).',
            })

        if not out_of_stock:
            subtotal += unit_price * qty

        items.append({
            "productId": str(product.id),
            "sku": product.sku,
            "name": product.name,
            "image": first_img.get("url", "") if isinstance(first_img, dict) else str(first_img),
            "imageStyle": first_img.get("style", {}) if isinstance(first_img, dict) else {},
            "size": size,
            "color": active_color,
            "price": float(unit_price),
            "mrp": float(unit_mrp),
            "qty": qty,
            "maxStock": available_stock,
            "availableStock": available_stock,
            "outOfStock": out_of_stock,
            "insufficientStock": insufficient,
            "unavailable": False,
        })

    return {
        "items": items,
        "issues": issues,
        "valid": len(issues) == 0,
        "hasOutOfStock": any(i["type"] in ("out_of_stock", "unavailable") for i in issues),
        "hasStockIssues": len(issues) > 0,
        "subtotal": float(subtotal),
    }


def _db_cart_raw_items(user_id):
    return [
        {"productId": ci.product_id, "size": ci.size, "color": ci.color, "qty": ci.qty}
        for ci in CartItem.objects.filter(user_id=user_id).order_by("id")
    ]


@api_view(["GET", "PUT", "DELETE"])
@transaction.atomic
def cart_view(request):
    user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    if request.method == "DELETE":
        CartItem.objects.filter(user=user).delete()
        return Response({"items": [], "issues": [], "valid": True, "hasOutOfStock": False, "hasStockIssues": False, "subtotal": 0})
    if request.method == "PUT":
        CartItem.objects.filter(user=user).delete()
        for raw in request.data.get("items", []) or []:
            pid = raw.get("productId")
            product = Product.objects.filter(pk=pid).first() if (pid and str(pid).isdigit()) else None
            if not product:
                continue
            size = str(raw.get("size") or "ONE SIZE").strip() or "ONE SIZE"
            color = str(raw.get("color") or "Standard").strip() or "Standard"
            qty = max(1, min(99, int(raw.get("qty") or 1)))
            CartItem.objects.update_or_create(
                user=user,
                product=product,
                size=size,
                color=color,
                defaults={"qty": qty},
            )
    return Response(_enrich_and_validate_cart(_db_cart_raw_items(user.id)))


@api_view(["POST"])
@transaction.atomic
def cart_merge_view(request):
    user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    for raw in request.data.get("items", []) or []:
        pid = raw.get("productId")
        product = Product.objects.filter(pk=pid).first() if (pid and str(pid).isdigit()) else None
        if not product:
            continue
        size = str(raw.get("size") or "ONE SIZE").strip() or "ONE SIZE"
        color = str(raw.get("color") or "Standard").strip() or "Standard"
        incoming_qty = max(1, min(99, int(raw.get("qty") or 1)))
        variant = _get_variant(product, color)
        available = max(0, int(variant.get("stockCount", 0)) if variant else int(product.stock_count or 0))
        existing = CartItem.objects.filter(user=user, product=product, size=size, color=color).first()
        if existing:
            combined = existing.qty + incoming_qty
            existing.qty = min(combined, available) if available > 0 else combined
            existing.save(update_fields=["qty", "updated_at"])
        else:
            CartItem.objects.create(user=user, product=product, size=size, color=color, qty=incoming_qty)
    return Response(_enrich_and_validate_cart(_db_cart_raw_items(user.id)))


@api_view(["POST"])
def cart_validate_view(request):
    raw_items = request.data.get("items")
    if not isinstance(raw_items, list):
        auth_user = _get_authenticated_user(request, prefer_role="customer")
        raw_items = _db_cart_raw_items(auth_user.id) if auth_user else []
    return Response(_enrich_and_validate_cart(raw_items))


# ── Reviews & Review Image Uploads ───────────────────────────────────────────
def _rating_label(avg):
    if avg >= 4.5:
        return "Awesome"
    if avg >= 4.0:
        return "Very Good"
    if avg >= 3.0:
        return "Good"
    if avg >= 2.0:
        return "Average"
    return "Fair"


def _voter_key(request, user_id=None):
    auth_user = _get_authenticated_user(request)
    if auth_user:
        return f"user:{auth_user.id}"[:80]
    uid = str(user_id or "").strip()
    if uid:
        return f"user:{uid}"[:80]
    ip = request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")[0].strip() or request.META.get("REMOTE_ADDR", "guest")
    return f"ip:{ip}"[:80]


@api_view(["POST"])
def review_upload_image_view(request):
    user, err = _require_auth(request, prefer_role="customer")
    if err:
        return err
    pid = request.data.get("productId")
    if not pid or not Order.objects.filter(user=user, items__product_id=pid).exclude(order_status="CANCELLED").exists():
        return Response({"error": "Only customers who placed an order for this item can upload review photos."}, status=status.HTTP_403_FORBIDDEN)
    if not _has_cloudinary():
        return Response({"error": "Cloudinary is not configured yet."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

    m = re.match(r"^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$", str(request.data.get("dataUrl", "")))
    if not m:
        return Response({"error": "Only JPG, PNG, or WEBP review images are supported."}, status=status.HTTP_400_BAD_REQUEST)
    mime = m.group(1)
    buf = base64.b64decode(m.group(2))
    if not buf or len(buf) > MAX_REVIEW_IMAGE_BYTES or not _is_valid_magic_bytes(buf, mime):
        return Response({"error": "Invalid image file or exceeds 1 MB limit."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        uploaded = _upload_to_cloudinary(buf, mime, "shine/reviews", request.data.get("filename", "review"), "image")
        return Response({**uploaded, "storage": "cloudinary"}, status=status.HTTP_201_CREATED)
    except Exception as exc:
        return Response({"error": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)


@api_view(["GET", "POST"])
@transaction.atomic
def product_reviews_view(request, pk):
    product = get_object_or_404(Product, pk=pk)

    if request.method == "POST":
        user, err = _require_auth(request, prefer_role="customer")
        if err:
            return err
        eligible_order = Order.objects.filter(user=user, items__product=product).exclude(order_status="CANCELLED").first()
        if not eligible_order:
            return Response({"error": "Only customers who have placed an order for this product can submit a review."}, status=status.HTTP_403_FORBIDDEN)
        if Review.objects.filter(product=product, user=user).exists():
            return Response({"error": "You have already submitted a review for this product."}, status=status.HTTP_409_CONFLICT)

        rating = int(request.data.get("rating") or 0)
        if rating < 1 or rating > 5:
            return Response({"error": "Please choose a rating between 1 and 5 stars."}, status=status.HTTP_400_BAD_REQUEST)
        comment = str(request.data.get("comment") or "").strip()[:1200]
        if len(comment) < 4:
            return Response({"error": "Please write at least a short review (4+ characters)."}, status=status.HTTP_400_BAD_REQUEST)
        title = str(request.data.get("title") or "").strip()[:80] or _rating_label(rating)
        purchased_item = eligible_order.items.filter(product=product).first()
        clean_features = [f for f in dict.fromkeys(str(x) for x in (request.data.get("features") or [])) if f in REVIEW_FEATURES]
        clean_images = [
            {"url": str(im.get("url", "")).strip(), "style": {}} if isinstance(im, dict) else {"url": str(im).strip(), "style": {}}
            for im in (request.data.get("images") or [])[:5]
            if (im.get("url") if isinstance(im, dict) else im)
        ]

        review = Review.objects.create(
            product=product,
            user=user,
            order=eligible_order,
            rating=rating,
            title=title,
            comment=comment,
            color=purchased_item.color if purchased_item else "",
            size=purchased_item.size if purchased_item else "",
            features=clean_features,
            images=clean_images,
        )
        qs_all = Review.objects.filter(product=product)
        total_cnt = qs_all.count()
        product.reviews_count = total_cnt
        product.rating = round(sum(r.rating for r in qs_all) / total_cnt, 1) if total_cnt else 0
        product.save(update_fields=["reviews_count", "rating"])
        return Response({
            "review": {
                "id": str(review.id),
                "productId": str(product.id),
                "orderId": eligible_order.order_number,
                "authorName": f"{user.first_name} {user.last_name}".strip() or user.screen_name or "SHINE Buyer",
                "city": eligible_order.address_snapshot.get("city", "") if isinstance(eligible_order.address_snapshot, dict) else "",
                "rating": review.rating,
                "title": review.title,
                "comment": review.comment,
                "variant": {"color": review.color, "size": review.size} if (review.color or review.size) else None,
                "features": review.features,
                "images": review.images,
                "helpfulCount": 0,
                "notHelpfulCount": 0,
                "verifiedPurchase": True,
                "createdAt": review.created_at.isoformat(),
                "userVote": None,
            },
            "product": _serialize_product(product),
        }, status=status.HTTP_201_CREATED)

    sort = request.GET.get("sort", "helpful")
    feature = str(request.GET.get("feature", "Overall")).strip()
    user_id = request.GET.get("userId", "")
    viewer_key = _voter_key(request, user_id)

    reviews_qs = list(Review.objects.select_related("user", "order").prefetch_related("votes").filter(product=product))
    breakdown = {5: 0, 4: 0, 3: 0, 2: 0, 1: 0}
    feature_counts = {f: 0 for f in REVIEW_FEATURES}
    all_images = []
    mapped = []

    for r in reviews_qs:
        star = min(5, max(1, int(r.rating or 5)))
        breakdown[star] += 1
        for f in (r.features or []):
            if f in feature_counts:
                feature_counts[f] += 1
        votes = list(r.votes.all())
        helpful_count = sum(1 for v in votes if v.vote_type == "helpful")
        not_helpful_count = sum(1 for v in votes if v.vote_type == "not_helpful")
        user_vote = next((v.vote_type for v in votes if v.voter_key == viewer_key), None)
        author_name = f"{r.user.first_name} {r.user.last_name}".strip() or r.user.screen_name if r.user else "SHINE Buyer"
        city = r.order.address_snapshot.get("city", "") if (r.order and isinstance(r.order.address_snapshot, dict)) else ""
        imgs = [im if isinstance(im, dict) else {"url": str(im), "style": {}} for im in (r.images or [])]
        for im in imgs:
            if im.get("url"):
                all_images.append({
                    "url": im["url"],
                    "style": im.get("style") or {},
                    "reviewId": str(r.id),
                    "authorName": author_name,
                    "city": city,
                    "rating": r.rating,
                    "title": r.title,
                    "comment": r.comment,
                    "variant": {"color": r.color, "size": r.size} if (r.color or r.size) else None,
                    "createdAt": r.created_at.isoformat(),
                })
        mapped.append({
            "id": str(r.id),
            "productId": str(product.id),
            "orderId": r.order.order_number if r.order else None,
            "authorName": author_name,
            "city": city,
            "rating": r.rating,
            "title": r.title,
            "comment": r.comment,
            "variant": {"color": r.color, "size": r.size} if (r.color or r.size) else None,
            "features": r.features or [],
            "images": imgs,
            "helpfulCount": helpful_count,
            "notHelpfulCount": not_helpful_count,
            "verifiedPurchase": bool(r.order_id),
            "createdAt": r.created_at.isoformat(),
            "userVote": user_vote,
        })

    if feature and feature.lower() != "overall":
        mapped = [r for r in mapped if any(f.lower() == feature.lower() for f in r["features"])]
    if sort == "latest":
        mapped.sort(key=lambda r: r["createdAt"], reverse=True)
    elif sort == "positive":
        mapped.sort(key=lambda r: (r["rating"], r["helpfulCount"]), reverse=True)
    elif sort == "negative":
        mapped.sort(key=lambda r: (r["rating"], r["createdAt"]))
    else:
        mapped.sort(key=lambda r: r["helpfulCount"] - r["notHelpfulCount"], reverse=True)

    total_reviews = len(reviews_qs)
    avg_rating = round(sum(r.rating for r in reviews_qs) / total_reviews, 1) if total_reviews else float(product.rating or 0)
    eligible_order = None
    already_reviewed = False
    if user_id and str(user_id).isdigit():
        eligible_order = Order.objects.filter(user_id=int(user_id), items__product=product).exclude(order_status="CANCELLED").first()
        already_reviewed = Review.objects.filter(product=product, user_id=int(user_id)).exists()
    purchased_item = eligible_order.items.filter(product=product).first() if eligible_order else None

    return Response({
        "reviews": mapped,
        "allImages": all_images,
        "stats": {
            "avgRating": avg_rating,
            "ratingLabel": _rating_label(avg_rating) if total_reviews > 0 else "New",
            "totalRatings": total_reviews,
            "totalReviews": total_reviews,
            "breakdown": breakdown,
        },
        "features": [{"name": name, "count": feature_counts[name]} for name in REVIEW_FEATURES],
        "cloudinaryConfigured": _has_cloudinary(),
        "eligibility": {
            "canReview": bool(eligible_order) and not already_reviewed,
            "hasOrdered": bool(eligible_order),
            "alreadyReviewed": already_reviewed,
            "orderId": eligible_order.order_number if eligible_order else None,
            "variant": {"color": purchased_item.color, "size": purchased_item.size} if purchased_item else None,
        },
    })


@api_view(["POST"])
@transaction.atomic
def vote_review_view(request, review_id):
    review = get_object_or_404(Review.objects.select_for_update(), pk=review_id)
    vote_type = request.data.get("type")
    if vote_type not in ("helpful", "not_helpful"):
        return Response({"error": "Invalid vote type."}, status=status.HTTP_400_BAD_REQUEST)

    auth_user = _get_authenticated_user(request)
    user_id = auth_user.id if auth_user else request.data.get("userId")
    voter_key = _voter_key(request, user_id)
    user = auth_user or (CustomerProfile.objects.filter(pk=int(user_id)).first() if (user_id and str(user_id).isdigit()) else None)

    existing = ReviewVote.objects.filter(review=review, voter_key=voter_key).first()
    user_vote = None
    if existing:
        if existing.vote_type == vote_type:
            existing.delete()
        else:
            existing.vote_type = vote_type
            existing.user = user
            existing.save(update_fields=["vote_type", "user"])
            user_vote = vote_type
    else:
        ReviewVote.objects.create(review=review, user=user, voter_key=voter_key, vote_type=vote_type)
        user_vote = vote_type

    helpful_count = ReviewVote.objects.filter(review=review, vote_type="helpful").count()
    not_helpful_count = ReviewVote.objects.filter(review=review, vote_type="not_helpful").count()
    review.helpful_count = helpful_count
    review.not_helpful_count = not_helpful_count
    review.save(update_fields=["helpful_count", "not_helpful_count"])
    return Response({
        "reviewId": str(review.id),
        "helpfulCount": helpful_count,
        "notHelpfulCount": not_helpful_count,
        "userVote": user_vote,
    })


# ── Seller Portal APIs (Strict Seller Authorization) ─────────────────────────
@api_view(["GET"])
def seller_summary(request):
    _seller, err = _require_seller(request)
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


@api_view(["POST"])
@transaction.atomic
def seller_products_view(request):
    _seller, err = _require_seller(request)
    if err:
        return err
    body = request.data or {}
    name = str(body.get("name", "")).strip()
    cat_name = str(body.get("category", "")).strip()
    if not name or not cat_name:
        return Response({"error": "Name and category are required."}, status=status.HTTP_400_BAD_REQUEST)
    category, _ = Category.objects.get_or_create(name=cat_name, defaults={"slug": re.sub(r"[^a-z0-9]+", "-", cat_name.lower()).strip("-") or "category"})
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
    return Response({"product": _serialize_product(product), "brands": brands}, status=status.HTTP_201_CREATED)


@api_view(["PATCH", "DELETE"])
@transaction.atomic
def seller_product_detail_view(request, pk):
    _seller, err = _require_seller(request)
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
        product.category, _ = Category.objects.get_or_create(name=cat_name, defaults={"slug": re.sub(r"[^a-z0-9]+", "-", cat_name.lower()).strip("-") or "category"})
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
    return Response({"product": _serialize_product(product), "brands": brands})


@api_view(["POST"])
def seller_upload_media_view(request):
    _seller, err = _require_seller(request)
    if err:
        return err
    if not _has_cloudinary():
        return Response({"error": "Cloudinary is not configured."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    m = re.match(r"^data:(image/(?:gif|png|jpeg|webp)|video/(?:mp4|webm|quicktime));base64,([A-Za-z0-9+/=]+)$", str(request.data.get("dataUrl", "")))
    if not m:
        return Response({"error": "Only JPG, PNG, WEBP, GIF, MP4, WebM, or MOV files are supported."}, status=status.HTTP_400_BAD_REQUEST)
    mime = m.group(1)
    is_video = mime.startswith("video/")
    is_gif = mime == "image/gif"
    purpose = request.data.get("purpose") or ("preview" if (is_video or is_gif) else "product")
    buf = base64.b64decode(m.group(2))
    max_bytes = MAX_REVIEW_IMAGE_BYTES if purpose == "product" else MAX_PREVIEW_MEDIA_BYTES
    if not buf or len(buf) > max_bytes or not _is_valid_magic_bytes(buf, mime):
        return Response({"error": "Invalid media file or file exceeds allowed size limit."}, status=status.HTTP_400_BAD_REQUEST)
    folder = "shine/products" if purpose == "product" else "shine/previews"
    try:
        uploaded = _upload_to_cloudinary(buf, mime, folder, request.data.get("filename", purpose), "video" if is_video else "image")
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
    _seller, err = _require_seller(request)
    if err:
        return err
    qs = Order.objects.prefetch_related("items__product").order_by("-created_at")
    return Response({"orders": [_serialize_order(o) for o in qs]})


@api_view(["PATCH"])
def seller_order_status_view(request, pk):
    _seller, err = _require_seller(request)
    if err:
        return err
    order = _find_order_by_ref(pk)
    if not order:
        return Response({"error": "Order not found"}, status=status.HTTP_404_NOT_FOUND)
    next_status = request.data.get("status")
    if next_status not in ("CONFIRMED", "PROCESSING", "SHIPPED", "DELIVERED"):
        return Response({"error": "Invalid status. Use cancel-refund endpoint for cancellations."}, status=status.HTTP_400_BAD_REQUEST)
    if order.order_status == "CANCELLED":
        return Response({"error": "Cancelled orders cannot be reopened."}, status=status.HTTP_400_BAD_REQUEST)
    order.order_status = next_status
    if next_status == "DELIVERED" and order.payment_method == "COD":
        order.payment_status = "PAID"
    order.save()
    return Response({"order": _serialize_order(order)})


@api_view(["GET"])
def seller_inventory_logs(request):
    _seller, err = _require_seller(request)
    if err:
        return err
    qs = InventoryLog.objects.select_related("product")[:80]
    return Response({"logs": [_serialize_inventory_log(l) for l in qs]})


# ── Gemini AI Style Assistant ────────────────────────────────────────────────
@api_view(["POST"])
def chat_view(request):
    message = str(request.data.get("message", "")).strip()
    if not message:
        return Response({"error": "Message cannot be empty."}, status=status.HTTP_400_BAD_REQUEST)
    if not settings.GEMINI_API_KEY:
        return Response({"error": "GEMINI_API_KEY is not configured."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    try:
        from google import genai
        client = genai.Client(api_key=settings.GEMINI_API_KEY)
        products = list(Product.objects.all()[:16])
        digest = "\n".join(
            f"- [{p.id}] {p.name} | Brand: {p.brand} | ₹{p.price} ({p.gender}, stock: {p.stock_count})"
            for p in products
        )
        history = request.data.get("history") or []
        convo = "\n".join(
            f"{'Shopper' if h.get('role') == 'user' else 'Stylist'}: {h.get('text', '')}"
            for h in history[-6:]
        )
        prompt = f"Catalog:\n{digest}\n\n{convo}\nShopper: {message}"
        resp = client.interactions.create(
            model="gemini-helium",
            input=prompt,
            system_instruction="You are SHINE's crisp fashion stylist. Keep answers to 2-4 short sentences and cite real catalog products and ₹ prices.",
            store=False,
        )
        reply = (resp.output_text or "").strip()
        suggested = [_serialize_product(p) for p in products if p.name.lower() in reply.lower()][:3]
        return Response({"reply": reply, "suggestedProducts": suggested})
    except Exception as exc:
        return Response({"error": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
