from django.contrib.auth.hashers import check_password as django_check_password
from django.contrib.auth.hashers import make_password as django_make_password
from django.db import models, transaction
from django.utils import timezone


class CustomerProfile(models.Model):
    ROLE_CHOICES = [("customer", "Customer"), ("seller", "Seller")]

    role = models.CharField(max_length=16, choices=ROLE_CHOICES, default="customer")
    email = models.EmailField(unique=True)
    password = models.CharField(max_length=128, blank=True, default="")
    phone = models.CharField(max_length=20, blank=True, default="")
    first_name = models.CharField(max_length=80, blank=True, default="")
    last_name = models.CharField(max_length=80, blank=True, default="")
    screen_name = models.CharField(max_length=80, blank=True, default="")
    store_name = models.CharField(max_length=120, blank=True, default="")
    gender = models.CharField(max_length=16, blank=True, default="Female")
    dob = models.DateField(null=True, blank=True)
    wallet_balance = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def set_password(self, raw_password: str):
        self.password = django_make_password(raw_password)

    def check_password(self, raw_password: str) -> bool:
        if not self.password or not raw_password:
            return False
        return django_check_password(raw_password, self.password)

    def save(self, *args, **kwargs):
        if self.email:
            self.email = self.email.strip().lower()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.email} ({self.role})"


class Address(models.Model):
    TYPE_CHOICES = [("Home", "Home"), ("Office", "Office"), ("Other", "Other")]

    user = models.ForeignKey(CustomerProfile, on_delete=models.CASCADE, related_name="addresses")
    name = models.CharField(max_length=120)
    phone = models.CharField(max_length=20)
    pincode = models.CharField(max_length=10)
    city = models.CharField(max_length=80)
    state = models.CharField(max_length=80)
    locality = models.CharField(max_length=255)
    building = models.CharField(max_length=160)
    landmark = models.CharField(max_length=160, blank=True, default="")
    address_type = models.CharField(max_length=16, choices=TYPE_CHOICES, default="Home")
    is_default = models.BooleanField(default=False)

    def __str__(self):
        return f"{self.name} — {self.city} ({self.pincode})"


class Category(models.Model):
    name = models.CharField(max_length=80, unique=True)
    slug = models.SlugField(max_length=80, unique=True)
    image_url = models.CharField(max_length=500, blank=True, default="")

    class Meta:
        verbose_name_plural = "Categories"

    def __str__(self):
        return self.name


class Brand(models.Model):
    name = models.CharField(max_length=80, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Product(models.Model):
    sku = models.CharField(max_length=64, unique=True)
    name = models.CharField(max_length=220)
    brand = models.CharField(max_length=100, default="SHINE")
    category = models.ForeignKey(Category, on_delete=models.SET_NULL, null=True, related_name="products")
    subcategory = models.CharField(max_length=80, blank=True, default="")
    gender = models.CharField(max_length=20, default="Women")
    description = models.TextField(blank=True, default="")
    price = models.DecimalField(max_digits=10, decimal_places=2)
    mrp = models.DecimalField(max_digits=10, decimal_places=2)
    discount_percent = models.PositiveIntegerField(default=0)
    rating = models.DecimalField(max_digits=3, decimal_places=2, default=4.5)
    reviews_count = models.PositiveIntegerField(default=0)
    stock_count = models.PositiveIntegerField(default=0)
    colors = models.JSONField(default=list)
    selected_color_default = models.CharField(max_length=40, blank=True, default="")
    color_variants = models.JSONField(default=list)
    sizes = models.JSONField(default=list)
    images = models.JSONField(default=list)
    preview_media_url = models.CharField(max_length=500, blank=True, default="")
    preview_media_type = models.CharField(max_length=16, blank=True, default="")
    occasion = models.CharField(max_length=60, default="Casual")
    fit = models.CharField(max_length=60, default="Regular")
    material = models.CharField(max_length=140, blank=True, default="")
    usp = models.CharField(max_length=140, blank=True, default="")
    tags = models.JSONField(default=list)
    trending = models.BooleanField(default=False)
    is_new = models.BooleanField(default=False)
    origin = models.CharField(max_length=60, default="INDIA")
    sold_by = models.CharField(max_length=220, default="SHINE Fast Fashion Pvt Ltd, Mumbai")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def save(self, *args, **kwargs):
        if isinstance(self.color_variants, list) and len(self.color_variants) > 0:
            default_var = next((v for v in self.color_variants if v.get("isDefault")), self.color_variants[0])
            self.price = default_var.get("price", self.price)
            self.mrp = max(self.price, default_var.get("mrp", self.mrp or self.price))
            self.stock_count = sum(max(0, int(v.get("stockCount", 0))) for v in self.color_variants)
            self.colors = [str(v.get("name", "")).strip() for v in self.color_variants if str(v.get("name", "")).strip()]
            self.selected_color_default = default_var.get("name", self.colors[0] if self.colors else "")
            if default_var.get("images"):
                self.images = default_var["images"]
        if self.mrp and self.price and self.mrp > self.price:
            self.discount_percent = int(round(((self.mrp - self.price) / self.mrp) * 100))
        if self.brand:
            existing_brand = Brand.objects.filter(name__iexact=self.brand.strip()).first()
            if existing_brand:
                self.brand = existing_brand.name
            else:
                Brand.objects.get_or_create(name=self.brand.strip())
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.sku}) — Stock: {self.stock_count}"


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
    user = models.ForeignKey(CustomerProfile, on_delete=models.CASCADE, related_name="orders")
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
        if self.order_status == "CANCELLED":
            return False, "Order is already cancelled and refunded."
        if self.order_status == "DELIVERED":
            return False, "Delivered orders cannot be auto-cancelled."

        was_paid_online = self.payment_status == "PAID"
        self.order_status = "CANCELLED"

        if was_paid_online:
            if razorpay_client and self.razorpay_payment_id and not self.razorpay_payment_id.startswith("pay_test_"):
                rfnd = razorpay_client.payment.refund(
                    self.razorpay_payment_id,
                    {"amount": int(self.total * 100)},
                )
                self.refund_id = rfnd.get("id", f"rfnd_{self.order_number}")
            else:
                self.refund_id = f"rfnd_{self.order_number}_{int(timezone.now().timestamp())}"

            self.payment_status = "REFUNDED"
            self.refunded_at = timezone.now()
            self.user.wallet_balance += self.total
            self.user.save(update_fields=["wallet_balance"])
        else:
            self.payment_status = "CANCELLED"

        self.save()

        # Restore inventory atomically with row locks (color-variant aware)
        for item in self.items.select_related("product").all():
            if item.product_id:
                product = Product.objects.select_for_update().get(pk=item.product_id)
                prev = product.stock_count
                if isinstance(product.color_variants, list) and len(product.color_variants) > 0:
                    needle = str(item.color or "").strip().lower()
                    matched = next((v for v in product.color_variants if str(v.get("name", "")).strip().lower() == needle), None)
                    if matched is None:
                        matched = next((v for v in product.color_variants if v.get("isDefault")), product.color_variants[0])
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
    product = models.ForeignKey(Product, on_delete=models.SET_NULL, null=True)
    sku = models.CharField(max_length=64)
    name = models.CharField(max_length=220)
    size = models.CharField(max_length=32, default="ONE SIZE")
    color = models.CharField(max_length=40, default="Standard")
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    qty = models.PositiveIntegerField(default=1)

    def __str__(self):
        return f"{self.qty}× {self.name} ({self.size})"


class InventoryLog(models.Model):
    ACTION_CHOICES = [
        ("SALE_DEDUCTION", "Sale Deduction"),
        ("CANCEL_RESTOCK", "Cancellation Restock"),
        ("SELLER_ADJUSTMENT", "Seller Adjustment"),
    ]

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="inventory_logs")
    action = models.CharField(max_length=32, choices=ACTION_CHOICES)
    delta = models.IntegerField()
    previous_stock = models.PositiveIntegerField()
    new_stock = models.PositiveIntegerField()
    order_ref = models.CharField(max_length=64, blank=True, default="")
    note = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.product.sku} {self.action} ({self.delta:+d})"


class CartItem(models.Model):
    user = models.ForeignKey(CustomerProfile, on_delete=models.CASCADE, related_name="cart_items")
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="in_carts")
    size = models.CharField(max_length=32, default="ONE SIZE")
    color = models.CharField(max_length=40, default="Standard")
    qty = models.PositiveIntegerField(default=1)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("user", "product", "size", "color")

    def __str__(self):
        return f"{self.user_id} — {self.qty}× {self.product.sku} ({self.color}/{self.size})"


class Review(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="reviews")
    user = models.ForeignKey(CustomerProfile, on_delete=models.SET_NULL, null=True, related_name="reviews")
    order = models.ForeignKey(Order, on_delete=models.SET_NULL, null=True, blank=True, related_name="reviews")
    rating = models.PositiveSmallIntegerField(default=5)
    title = models.CharField(max_length=140)
    comment = models.TextField()
    color = models.CharField(max_length=40, blank=True, default="")
    size = models.CharField(max_length=32, blank=True, default="")
    features = models.JSONField(default=list)
    images = models.JSONField(default=list)
    helpful_count = models.PositiveIntegerField(default=0)
    not_helpful_count = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.product.sku} — {self.rating}★ ({self.title})"


class ReviewVote(models.Model):
    VOTE_CHOICES = [
        ("helpful", "Helpful"),
        ("not_helpful", "Not Helpful"),
    ]

    review = models.ForeignKey(Review, on_delete=models.CASCADE, related_name="votes")
    user = models.ForeignKey(CustomerProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name="review_votes")
    voter_key = models.CharField(max_length=80)
    vote_type = models.CharField(max_length=16, choices=VOTE_CHOICES)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("review", "voter_key")

    def __str__(self):
        return f"{self.review_id} — {self.voter_key}: {self.vote_type}"


class SavedCard(models.Model):
    user = models.ForeignKey(CustomerProfile, on_delete=models.CASCADE, related_name="saved_cards")
    brand = models.CharField(max_length=32, default="VISA")
    last4 = models.CharField(max_length=4)
    holder_name = models.CharField(max_length=120, blank=True, default="")
    expiry = models.CharField(max_length=16, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.user_id} — {self.brand} •••• {self.last4}"


class WishlistItem(models.Model):
    user = models.ForeignKey(CustomerProfile, on_delete=models.CASCADE, related_name="wishlist_items")
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="wishlisted_by")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "product")
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.user_id} — {self.product.sku}"
