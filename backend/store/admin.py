from django.contrib import admin
from .models import CustomerProfile, Address, Category, Brand, Product, Coupon, Order, OrderItem, InventoryLog, CartItem, Review, ReviewVote, SavedCard, WishlistItem


class OrderItemInline(admin.TabularInline):
    model = OrderItem
    extra = 0
    readonly_fields = ("sku", "name", "size", "color", "unit_price", "qty")


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ("sku", "name", "brand", "category", "gender", "price", "mrp", "stock_count", "trending", "is_new")
    list_filter = ("brand", "category", "gender", "trending", "is_new", "occasion")
    search_fields = ("sku", "name", "brand")
    list_editable = ("price", "stock_count", "trending")


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ("order_number", "customer_name", "total", "payment_method", "payment_status", "order_status", "refund_id", "created_at")
    list_filter = ("order_status", "payment_status", "payment_method")
    search_fields = ("order_number", "customer_name", "customer_phone", "razorpay_payment_id", "refund_id")
    inlines = [OrderItemInline]
    actions = ["cancel_and_refund_orders"]

    @admin.action(description="Cancel selected orders, mark REFUNDED & auto-restore stock")
    def cancel_and_refund_orders(self, request, queryset):
        count = 0
        for order in queryset:
            ok, _ = order.cancel_and_refund()
            if ok:
                count += 1
        self.message_user(request, f"{count} order(s) cancelled, refunded, and inventory restocked.")


@admin.register(InventoryLog)
class InventoryLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "product", "action", "delta", "previous_stock", "new_stock", "order_ref")
    list_filter = ("action",)
    search_fields = ("product__name", "product__sku", "order_ref")
    readonly_fields = ("product", "action", "delta", "previous_stock", "new_stock", "order_ref", "note", "created_at")


admin.site.register(CustomerProfile)
admin.site.register(Address)
admin.site.register(Category)
admin.site.register(Brand)
admin.site.register(Coupon)
admin.site.register(CartItem)
admin.site.register(Review)
admin.site.register(ReviewVote)
admin.site.register(SavedCard)
admin.site.register(WishlistItem)
