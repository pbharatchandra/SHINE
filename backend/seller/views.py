import base64
import binascii
import re
import secrets
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from accounts.auth import require_seller
from orders.models import Order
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
