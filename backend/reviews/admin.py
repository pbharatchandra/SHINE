from django.contrib import admin
from .models import Review, ReviewVote


@admin.register(Review)
class ReviewAdmin(admin.ModelAdmin):
    list_display = ("product", "user", "rating", "title", "helpful_count", "not_helpful_count", "created_at")
    list_filter = ("rating",)
    search_fields = ("product__name", "product__sku", "title", "comment", "user__email")


admin.site.register(ReviewVote)
