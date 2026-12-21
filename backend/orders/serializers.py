from rest_framework import serializers
from .models import Coupon, Order, OrderItem


class CouponSerializer(serializers.ModelSerializer):
    class Meta:
        model = Coupon
        fields = "__all__"


class OrderItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItem
        fields = "__all__"


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)

    class Meta:
        model = Order
        fields = "__all__"


def serialize_coupon(c: Coupon, used_codes=None):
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


def serialize_order(o: Order):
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
