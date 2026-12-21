from django.db import models


class Review(models.Model):
    product = models.ForeignKey("products.Product", on_delete=models.CASCADE, related_name="reviews")
    user = models.ForeignKey("accounts.CustomerProfile", on_delete=models.SET_NULL, null=True, related_name="reviews")
    order = models.ForeignKey("orders.Order", on_delete=models.SET_NULL, null=True, blank=True, related_name="reviews")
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
        sku = self.product.sku if self.product_id and self.product else f"product:{self.product_id}"
        return f"{sku} — {self.rating}★ ({self.title})"


class ReviewVote(models.Model):
    VOTE_CHOICES = [
        ("helpful", "Helpful"),
        ("not_helpful", "Not Helpful"),
    ]

    review = models.ForeignKey(Review, on_delete=models.CASCADE, related_name="votes")
    user = models.ForeignKey(
        "accounts.CustomerProfile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="review_votes",
    )
    voter_key = models.CharField(max_length=80)
    vote_type = models.CharField(max_length=16, choices=VOTE_CHOICES)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("review", "voter_key")

    def __str__(self):
        return f"{self.review_id} — {self.voter_key}: {self.vote_type}"
