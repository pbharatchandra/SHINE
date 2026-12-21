from decimal import Decimal

from django.db import transaction
from rest_framework.decorators import api_view
from rest_framework.response import Response

from accounts.auth import get_authenticated_user, require_auth
from products.models import Product
from products.utils import get_variant
from .models import CartItem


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

        variant = get_variant(product, color)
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
    user, err = require_auth(request, prefer_role="customer")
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
    user, err = require_auth(request, prefer_role="customer")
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
        variant = get_variant(product, color)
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
        auth_user = get_authenticated_user(request, prefer_role="customer")
        raw_items = _db_cart_raw_items(auth_user.id) if auth_user else []
    return Response(_enrich_and_validate_cart(raw_items))
