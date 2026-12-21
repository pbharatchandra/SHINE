from django.contrib import admin
from .models import Coupon, Order, OrderItem


class OrderItemInline(admin.TabularInline):
    model = OrderItem
    extra = 0
    readonly_fields = ("sku", "name", "size", "color", "unit_price", "qty")


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = (
        "order_number",
        "customer_name",
        "total",
        "payment_method",
        "payment_status",
        "order_status",
        "refund_id",
        "created_at",
    )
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


@admin.register(Coupon)
class CouponAdmin(admin.ModelAdmin):
    list_display = ("code", "discount_percent", "min_cart_value", "max_discount", "active")
    list_filter = ("active",)
    search_fields = ("code", "label")
