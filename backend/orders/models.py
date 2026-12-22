from django.db import models, transaction
from django.utils import timezone


class Coupon(models.Model):
    code = models.CharField(max_length=32, unique=True)
    label = models.CharField(max_length=160)
    discount_percent = models.PositiveIntegerField(default=10)
    min_cart_value = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    max_discount = models.DecimalField(max_digits=10, decimal_places=2, default=500)
    active = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.code} ({self.discount_percent}% off)"


class Order(models.Model):
    ORDER_STATUS_CHOICES = [
        ("CONFIRMED", "Confirmed"),
        ("PROCESSING", "Processing"),
        ("SHIPPED", "Shipped"),
        ("DELIVERED", "Delivered"),
        ("CANCELLED", "Cancelled"),
    ]
    PAYMENT_STATUS_CHOICES = [
        ("PENDING", "Pending"),
        ("PAID", "Paid"),
        ("FAILED", "Failed"),
        ("REFUNDED", "Refunded"),
        ("CANCELLED", "Cancelled"),
    ]
    PAYMENT_METHOD_CHOICES = [
        ("RAZORPAY", "Razorpay Test Mode"),
        ("COD", "Cash on Delivery"),
    ]

    order_number = models.CharField(max_length=32, unique=True)
    user = models.ForeignKey("accounts.CustomerProfile", on_delete=models.CASCADE, related_name="orders")
    customer_name = models.CharField(max_length=120)
    customer_phone = models.CharField(max_length=20)
    address_snapshot = models.JSONField(default=dict)
    coupon_code = models.CharField(max_length=32, blank=True, default="")
    subtotal = models.DecimalField(max_digits=10, decimal_places=2)
    discount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    shipping_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    total = models.DecimalField(max_digits=10, decimal_places=2)

    payment_method = models.CharField(max_length=16, choices=PAYMENT_METHOD_CHOICES, default="RAZORPAY")
    payment_mode_detail = models.CharField(max_length=80, blank=True, default="")
    payment_status = models.CharField(max_length=16, choices=PAYMENT_STATUS_CHOICES, default="PENDING")
    order_status = models.CharField(max_length=16, choices=ORDER_STATUS_CHOICES, default="CONFIRMED")

    razorpay_order_id = models.CharField(max_length=120, blank=True, default="")
    razorpay_payment_id = models.CharField(max_length=120, blank=True, default="")
    razorpay_signature = models.CharField(max_length=255, blank=True, default="")
    refund_id = models.CharField(max_length=120, blank=True, default="")
    refunded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    @transaction.atomic
    def cancel_and_refund(self, razorpay_client=None):
        """
        Atomically cancels this order, marks payment REFUNDED, triggers a Razorpay
        test refund if keys & payment_id exist, credits wallet, and restores stock.
        """
        from products.models import InventoryLog, Product

        if self.order_status == "CANCELLED":
            return False, "Order is already cancelled and refunded."
        if self.order_status == "DELIVERED":
            return False, "Delivered orders cannot be auto-cancelled."

        was_paid_online = self.payment_status == "PAID"
        self.order_status = "CANCELLED"

        if was_paid_online:
            if razorpay_client and self.razorpay_payment_id and not self.razorpay_payment_id.startswith("pay_test_"):
                try:
                    rfnd = razorpay_client.payment.refund(
                        self.razorpay_payment_id,
                        {"amount": int(self.total * 100)},
                    )
                    self.refund_id = rfnd.get("id", f"rfnd_{self.order_number}")
                except Exception as exc:
                    msg = str(exc)
                    if "already been fully refunded" in msg.lower():
                        self.refund_id = f"rfnd_{self.order_number}_{int(timezone.now().timestamp())}"
                    else:
                        return False, f"Razorpay refund failed: {msg}"
            else:
                self.refund_id = f"rfnd_{self.order_number}_{int(timezone.now().timestamp())}"

            self.payment_status = "REFUNDED"
            self.refunded_at = timezone.now()
            self.user.wallet_balance += self.total
            self.user.save(update_fields=["wallet_balance"])
        else:
            self.payment_status = "CANCELLED"

        self.save()

        for item in self.items.select_related("product").all():
            if item.product_id:
                product = Product.objects.select_for_update().get(pk=item.product_id)
                prev = product.stock_count
                if isinstance(product.color_variants, list) and len(product.color_variants) > 0:
                    needle = str(item.color or "").strip().lower()
                    matched = next(
                        (v for v in product.color_variants if str(v.get("name", "")).strip().lower() == needle),
                        None,
                    )
                    if matched is None:
                        matched = next(
                            (v for v in product.color_variants if v.get("isDefault")),
                            product.color_variants[0],
                        )
                    matched["stockCount"] = max(0, int(matched.get("stockCount", 0))) + item.qty
                    product.save()
                else:
                    product.stock_count = prev + item.qty
                    product.save(update_fields=["stock_count"])
                InventoryLog.objects.create(
                    product=product,
                    action="CANCEL_RESTOCK",
                    delta=item.qty,
                    previous_stock=prev,
                    new_stock=product.stock_count,
                    order_ref=self.order_number,
                    note=f"Auto-restocked {item.color} on order cancellation ({self.refund_id or 'COD'})",
                )

        return True, self.refund_id

    def __str__(self):
        return f"{self.order_number} — {self.order_status} / {self.payment_status}"


class OrderItem(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey("products.Product", on_delete=models.SET_NULL, null=True)
    sku = models.CharField(max_length=64)
    name = models.CharField(max_length=220)
    size = models.CharField(max_length=32, default="ONE SIZE")
    color = models.CharField(max_length=40, default="Standard")
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    qty = models.PositiveIntegerField(default=1)

    def __str__(self):
        return f"{self.qty}× {self.name} ({self.size})"
