import hashlib
import hmac
import secrets
from decimal import Decimal

import razorpay
from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from accounts.auth import require_auth
from accounts.serializers import serialize_user
from cart.models import CartItem
from products.models import InventoryLog, Product
from products.utils import get_variant
from .models import Coupon, Order, OrderItem
from .serializers import serialize_coupon, serialize_order


def get_razorpay_client():
    if settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET:
        return razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
    return None


def find_order_by_ref(ref):
    ref_str = str(ref or "").strip()
    if ref_str.isdigit():
        found = Order.objects.filter(pk=int(ref_str)).first()
        if found:
            return found
    return Order.objects.filter(order_number=ref_str).first()


def _generate_order_number():
    date_part = timezone.now().strftime("%Y%m%d")
    while True:
        candidate = f"ORD-{date_part}-{secrets.token_hex(3).upper()}"
        if not Order.objects.filter(order_number=candidate).exists():
            return candidate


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
        variant = get_variant(product, chosen_color)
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
    return Response({"coupons": [serialize_coupon(c, used_codes) for c in Coupon.objects.filter(active=True)]})


@api_view(["POST"])
def validate_coupon_view(request):
    code = str(request.data.get("code", "")).strip().upper()
    subtotal = Decimal(str(request.data.get("subtotal", 0) or 0))
    user_id = request.data.get("userId")
    cp = Coupon.objects.filter(code__iexact=code, active=True).first()
    if not cp:
        return Response({"error": "Coupon code is invalid or expired."}, status=status.HTTP_404_NOT_FOUND)
    if user_id and str(user_id).isdigit():
        prior = (
            Order.objects.filter(user_id=int(user_id), coupon_code__iexact=cp.code)
            .exclude(order_status="CANCELLED")
            .first()
        )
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
    return Response({"valid": True, "coupon": serialize_coupon(cp), "discount": float(discount)})


@api_view(["POST"])
def create_razorpay_order(request):
    user, err = require_auth(request, prefer_role="customer")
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
    user, err = require_auth(request, prefer_role="customer")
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
    return Response({"order": serialize_order(order), "verified": True}, status=status.HTTP_201_CREATED)


@api_view(["GET", "POST"])
@transaction.atomic
def orders_view(request):
    auth_user, err = require_auth(request)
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
        return Response({"order": serialize_order(order)}, status=status.HTTP_201_CREATED)

    requested = request.GET.get("userId")
    qs = Order.objects.prefetch_related("items__product").order_by("-created_at")
    if auth_user.role == "seller":
        if requested and str(requested).isdigit():
            qs = qs.filter(user_id=int(requested))
    else:
        if requested and str(requested) != str(auth_user.id):
            return Response({"error": "You can only view your own orders."}, status=status.HTTP_403_FORBIDDEN)
        qs = qs.filter(user=auth_user)
    return Response({"orders": [serialize_order(o) for o in qs]})


@api_view(["POST"])
def cancel_refund_order(request, pk):
    auth_user, err = require_auth(request)
    if err:
        return err
    order = find_order_by_ref(pk)
    if not order:
        return Response({"error": "Order not found"}, status=status.HTTP_404_NOT_FOUND)
    if order.user_id != auth_user.id and auth_user.role != "seller":
        return Response({"error": "You are not authorized to cancel this order."}, status=status.HTTP_403_FORBIDDEN)
    ok, info = order.cancel_and_refund(razorpay_client=get_razorpay_client())
    if not ok:
        return Response({"error": info}, status=status.HTTP_400_BAD_REQUEST)
    return Response({
        "order": serialize_order(order),
        "refunded": order.payment_status == "REFUNDED",
        "refundId": order.refund_id,
        "user": serialize_user(order.user),
    })
