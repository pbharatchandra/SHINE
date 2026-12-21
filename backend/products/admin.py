from django.contrib import admin

from .models import Brand, Category, InventoryLog, Product


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ("sku", "name", "brand", "category", "gender", "price", "mrp", "stock_count", "trending", "is_new")
    list_filter = ("brand", "category", "gender", "trending", "is_new", "occasion")
    search_fields = ("sku", "name", "brand")
    list_editable = ("price", "stock_count", "trending")


@admin.register(InventoryLog)
class InventoryLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "product", "action", "delta", "previous_stock", "new_stock", "order_ref")
    list_filter = ("action",)
    search_fields = ("product__name", "product__sku", "order_ref")
    readonly_fields = ("product", "action", "delta", "previous_stock", "new_stock", "order_ref", "note", "created_at")


admin.site.register(Category)
admin.site.register(Brand)
