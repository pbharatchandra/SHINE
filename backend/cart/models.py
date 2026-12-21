from django.db import models


class CartItem(models.Model):
    user = models.ForeignKey("accounts.CustomerProfile", on_delete=models.CASCADE, related_name="cart_items")
    product = models.ForeignKey("products.Product", on_delete=models.CASCADE, related_name="in_carts")
    size = models.CharField(max_length=32, default="ONE SIZE")
    color = models.CharField(max_length=40, default="Standard")
    qty = models.PositiveIntegerField(default=1)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("user", "product", "size", "color")

    def __str__(self):
        return f"{self.user_id} — {self.qty}× {self.product.sku} ({self.color}/{self.size})"
