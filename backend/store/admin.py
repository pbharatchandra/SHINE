from django import forms
from django.contrib import admin
from .models import CustomerProfile, Address, Category, Brand, Product, Coupon, Order, OrderItem, InventoryLog, CartItem, Review, ReviewVote, SavedCard, WishlistItem


class CustomerProfileAdminForm(forms.ModelForm):
    new_password = forms.CharField(
        label="Password",
        required=False,
        widget=forms.PasswordInput(render_value=False),
        help_text="Minimum 8 characters. Required when creating a user; leave blank when editing to keep the current password.",
    )
    confirm_password = forms.CharField(
        label="Confirm password",
        required=False,
        widget=forms.PasswordInput(render_value=False),
    )

    class Meta:
        model = CustomerProfile
        exclude = ("password",)

    def clean_email(self):
        email = (self.cleaned_data.get("email") or "").strip().lower()
        if not email:
            raise forms.ValidationError("Email address is required.")
        qs = CustomerProfile.objects.filter(email__iexact=email)
        if self.instance and self.instance.pk:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise forms.ValidationError("An account with this email already exists.")
        return email

    def clean(self):
        cleaned = super().clean()
        pw = cleaned.get("new_password") or ""
        pw2 = cleaned.get("confirm_password") or ""
        is_new = not (self.instance and self.instance.pk)
        if is_new and not pw:
            self.add_error("new_password", "Password is required for new accounts.")
        if pw or pw2:
            if len(pw) < 8:
                self.add_error("new_password", "Password must be at least 8 characters long.")
            if pw != pw2:
                self.add_error("confirm_password", "Passwords do not match.")
        return cleaned

    def save(self, commit=True):
        instance = super().save(commit=False)
        pw = self.cleaned_data.get("new_password")
        if pw:
            instance.set_password(pw)
        if commit:
            instance.save()
        return instance


@admin.register(CustomerProfile)
class CustomerProfileAdmin(admin.ModelAdmin):
    form = CustomerProfileAdminForm
    list_display = ("email", "screen_name", "first_name", "role", "store_name", "phone", "wallet_balance", "is_active", "created_at")
    list_filter = ("role", "is_active")
    search_fields = ("email", "first_name", "last_name", "screen_name", "store_name", "phone")
    ordering = ("-created_at",)
    readonly_fields = ("created_at",)
    actions = ["activate_users", "deactivate_users"]
    fieldsets = (
        ("Account & Auth", {
            "fields": ("email", "role", "is_active", "new_password", "confirm_password"),
        }),
        ("Profile Details", {
            "fields": ("first_name", "last_name", "screen_name", "store_name", "phone", "gender", "dob", "wallet_balance"),
        }),
        ("Metadata", {
            "fields": ("created_at",),
        }),
    )

    @admin.action(description="Activate selected accounts")
    def activate_users(self, request, queryset):
        updated = queryset.update(is_active=True)
        self.message_user(request, f"{updated} account(s) activated.")

    @admin.action(description="Deactivate selected accounts")
    def deactivate_users(self, request, queryset):
        updated = queryset.update(is_active=False)
        self.message_user(request, f"{updated} account(s) deactivated.")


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


admin.site.register(Address)
admin.site.register(Category)
admin.site.register(Brand)
admin.site.register(Coupon)
admin.site.register(CartItem)
admin.site.register(Review)
admin.site.register(ReviewVote)
admin.site.register(SavedCard)
admin.site.register(WishlistItem)
