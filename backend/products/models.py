from django.db import models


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
        from decimal import Decimal, InvalidOperation

        def _to_dec(val, fallback):
            try:
                return Decimal(str(val))
            except (InvalidOperation, TypeError, ValueError):
                return Decimal(str(fallback))

        if isinstance(self.color_variants, list) and len(self.color_variants) > 0:
            default_var = next((v for v in self.color_variants if v.get("isDefault")), self.color_variants[0])
            self.price = _to_dec(default_var.get("price"), self.price or 0)
            self.mrp = max(self.price, _to_dec(default_var.get("mrp"), self.mrp or self.price))
            self.stock_count = sum(max(0, int(float(v.get("stockCount") or 0))) for v in self.color_variants)
            self.colors = [
                str(v.get("name", "")).strip()
                for v in self.color_variants
                if str(v.get("name", "")).strip()
            ]
            self.selected_color_default = default_var.get("name", self.colors[0] if self.colors else "")
            if default_var.get("images"):
                self.images = default_var["images"]
        price_dec = _to_dec(self.price, 0)
        mrp_dec = _to_dec(self.mrp, price_dec)
        if mrp_dec > price_dec and mrp_dec > 0:
            self.discount_percent = int(round(((mrp_dec - price_dec) / mrp_dec) * 100))
        else:
            self.discount_percent = 0
        if self.brand:
            existing_brand = Brand.objects.filter(name__iexact=self.brand.strip()).first()
            if existing_brand:
                self.brand = existing_brand.name
            else:
                Brand.objects.get_or_create(name=self.brand.strip())
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.sku}) — Stock: {self.stock_count}"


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
