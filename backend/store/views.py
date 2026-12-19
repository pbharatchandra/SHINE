import hmac
import hashlib
import random
import razorpay
from decimal import Decimal
from django.conf import settings
from django.db import transaction
from django.db.models import Q, Sum
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response
from .models import CustomerProfile, Address, Category, Product, Coupon, Order, OrderItem, InventoryLog
from .serializers import (
    CustomerProfileSerializer,
    AddressSerializer,
    CategorySerializer,
    ProductSerializer,
    CouponSerializer,
    OrderSerializer,
    InventoryLogSerializer,
)


def get_razorpay_client():
    if settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET:
        return razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
    return None


@api_view(["GET"])
def list_categories(_request):
    qs = Category.objects.all().order_by("name")
    return Response({"categories": CategorySerializer(qs, many=True).data})


@api_view(["GET"])
def list_products(request):
    qs = Product.objects.select_related("category").all()
    q = request.GET.get("q", "").strip()
    cat = request.GET.get("category", "").strip()
    gender = request.GET.get("gender", "").strip()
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
        qs = qs.filter(gender__in=[g.strip() for g in gender.split(",")])
    if trending == "true":
        qs = qs.filter(trending=True)

    if sort == "price_asc":
        qs = qs.order_by("price")
    elif sort == "price_desc":
        qs = qs.order_by("-price")
    elif sort == "rating":
        qs = qs.order_by("-rating")
    elif sort == "newest":
        qs = qs.order_by("-created_at")
    else:
        qs = qs.order_by("-trending", "-reviews_count")

    return Response({"products": ProductSerializer(qs, many=True).data, "total": qs.count()})


@api_view(["GET"])
def product_detail(_request, pk):
    product = get_object_or_404(Product, pk=pk)
    recommended = Product.objects.exclude(pk=pk).order_by("-trending")[:5]
    return Response({
        "product": ProductSerializer(product).data,
        "recommended": ProductSerializer(recommended, many=True).data,
    })


@api_view(["POST"])
def request_otp(request):
    role = request.data.get("role", "customer")
    identifier = request.data.get("phone") or request.data.get("email") or ""
    if not identifier.strip():
        return Response({"error": "Phone number or email is required."}, status=status.HTTP_400_BAD_REQUEST)
    # Demo OTP: replace with Twilio / MSG91 / AWS SNS in production
    return Response({
        "sent": True,
        "identifier": identifier,
        "role": role,
        "expiresInSeconds": 30,
        "demoOtp": "1234",
    })


@api_view(["POST"])
def verify_otp(request):
    role = request.data.get("role", "customer")
    identifier = (request.data.get("phone") or request.data.get("email") or "").strip()
    otp = str(request.data.get("otp", "")).strip()
    if otp != "1234":
        return Response({"error": "Invalid OTP. Use 1234 for demo login."}, status=status.HTTP_400_BAD_REQUEST)

    lookup = {"role": role, "email": identifier} if "@" in identifier else {"role": role, "phone": identifier}
    user, _created = CustomerProfile.objects.get_or_create(
        **lookup,
        defaults={
            "first_name": "Seller" if role == "seller" else "Shopper",
            "screen_name": "SHINE Seller" if role == "seller" else "SHINE Member",
            "wallet_balance": Decimal("250.00") if role == "customer" else Decimal("0.00"),
        },
    )
    return Response({"verified": True, "user": CustomerProfileSerializer(user).data})


@api_view(["GET", "PATCH"])
def profile_view(request, user_id):
    user = get_object_or_404(CustomerProfile, pk=user_id)
    if request.method == "PATCH":
        serializer = CustomerProfileSerializer(user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({"user": serializer.data})
    return Response({"user": CustomerProfileSerializer(user).data})


@api_view(["GET", "POST"])
def addresses_view(request):
    if request.method == "GET":
        user_id = request.GET.get("userId")
        qs = Address.objects.filter(user_id=user_id) if user_id else Address.objects.all()
        return Response({"addresses": AddressSerializer(qs, many=True).data})

    if request.data.get("is_default"):
        Address.objects.filter(user_id=request.data.get("user")).update(is_default=False)
    serializer = AddressSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response({"address": serializer.data}, status=status.HTTP_201_CREATED)


@api_view(["POST"])
def create_razorpay_order(request):
    items = request.data.get("items", [])
    coupon_code = request.data.get("couponCode", "").strip().upper()
    subtotal = Decimal("0.00")

    for it in items:
        product = get_object_or_404(Product, pk=it["productId"])
        qty = max(1, int(it.get("qty", 1)))
        if product.stock_count < qty:
            return Response({"error": f"Insufficient stock for {product.name}."}, status=status.HTTP_400_BAD_REQUEST)
        subtotal += product.price * qty

    discount = Decimal("0.00")
    if coupon_code:
        cp = Coupon.objects.filter(code=coupon_code, active=True).first()
        if cp and subtotal >= cp.min_cart_value:
            discount = min((subtotal * cp.discount_percent) / Decimal("100"), cp.max_discount)

    shipping = Decimal("0.00") if (subtotal - discount) >= Decimal("799.00") else Decimal("49.00")
    total = max(Decimal("0.00"), subtotal - discount + shipping)
    amount_paise = int(total * 100)

    client = get_razorpay_client()
    if client:
        rzp_order = client.order.create({
            "amount": amount_paise,
            "currency": "INR",
            "receipt": f"SHN-{random.randint(100000, 999999)}",
        })
        rzp_order_id = rzp_order["id"]
        mode = "live_test_sdk"
    else:
        rzp_order_id = f"order_test_{random.randint(100000, 999999)}"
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
    user = get_object_or_404(CustomerProfile, pk=request.data.get("userId"))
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

    order_number = f"ORD-{random.randint(1000, 9999)}"
    subtotal = Decimal("0.00")
    line_items = []

    for it in items:
        product = Product.objects.select_for_update().get(pk=it["productId"])
        qty = max(1, int(it.get("qty", 1)))
        if product.stock_count < qty:
            return Response({"error": f"Insufficient stock for {product.name}."}, status=status.HTTP_400_BAD_REQUEST)
        prev = product.stock_count
        product.stock_count = prev - qty
        product.save(update_fields=["stock_count"])
        subtotal += product.price * qty
        line_items.append((product, qty, it.get("size", "ONE SIZE"), it.get("color", "Standard")))
        InventoryLog.objects.create(
            product=product,
            action="SALE_DEDUCTION",
            delta=-qty,
            previous_stock=prev,
            new_stock=product.stock_count,
            order_ref=order_number,
            note="Confirmed via Razorpay payment verification",
        )

    shipping = Decimal("0.00") if subtotal >= Decimal("799.00") else Decimal("49.00")
    total = subtotal + shipping

    order = Order.objects.create(
        order_number=order_number,
        user=user,
        customer_name=address.get("name", user.first_name),
        customer_phone=address.get("phone", user.phone),
        address_snapshot=address,
        subtotal=subtotal,
        shipping_fee=shipping,
        total=total,
        payment_method="RAZORPAY",
        payment_mode_detail=request.data.get("paymentModeDetail", "Razorpay Test Mode"),
        payment_status="PAID",
        order_status="CONFIRMED",
        razorpay_order_id=rzp_order_id,
        razorpay_payment_id=rzp_payment_id,
        razorpay_signature=rzp_signature,
    )
    for product, qty, size, color in line_items:
        OrderItem.objects.create(
            order=order,
            product=product,
            sku=product.sku,
            name=product.name,
            size=size,
            color=color,
            unit_price=product.price,
            qty=qty,
        )

    return Response({"order": OrderSerializer(order).data, "verified": True}, status=status.HTTP_201_CREATED)


@api_view(["GET"])
def list_orders(request):
    user_id = request.GET.get("userId")
    qs = Order.objects.prefetch_related("items").filter(user_id=user_id) if user_id else Order.objects.prefetch_related("items").all()
    return Response({"orders": OrderSerializer(qs.order_by("-created_at"), many=True).data})


@api_view(["POST"])
def cancel_refund_order(_request, pk):
    order = get_object_or_404(Order, pk=pk)
    ok, info = order.cancel_and_refund(razorpay_client=get_razorpay_client())
    if not ok:
        return Response({"error": info}, status=status.HTTP_400_BAD_REQUEST)
    return Response({
        "order": OrderSerializer(order).data,
        "refunded": order.payment_status == "REFUNDED",
        "refundId": order.refund_id,
    })


@api_view(["GET"])
def list_coupons(_request):
    return Response({"coupons": CouponSerializer(Coupon.objects.filter(active=True), many=True).data})


@api_view(["GET"])
def seller_summary(_request):
    revenue = Order.objects.filter(payment_status="PAID").aggregate(total=Sum("total"))["total"] or 0
    refunded_qs = Order.objects.filter(payment_status="REFUNDED")
    return Response({
        "revenue": float(revenue),
        "totalOrders": Order.objects.count(),
        "activeOrdersCount": Order.objects.exclude(order_status__in=["CANCELLED", "DELIVERED"]).count(),
        "refundedOrdersCount": refunded_qs.count(),
        "refundedAmount": float(refunded_qs.aggregate(total=Sum("total"))["total"] or 0),
        "totalProducts": Product.objects.count(),
        "lowStockCount": Product.objects.filter(stock_count__lte=12).count(),
        "totalStockUnits": Product.objects.aggregate(units=Sum("stock_count"))["units"] or 0,
    })


@api_view(["GET"])
def seller_inventory_logs(_request):
    return Response({"logs": InventoryLogSerializer(InventoryLog.objects.select_related("product")[:80], many=True).data})
