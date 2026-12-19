from django.urls import path
from . import views

urlpatterns = [
    path("categories/", views.list_categories),
    path("products/", views.list_products),
    path("products/<int:pk>/", views.product_detail),
    path("auth/request-otp/", views.request_otp),
    path("auth/verify-otp/", views.verify_otp),
    path("profile/<int:user_id>/", views.profile_view),
    path("addresses/", views.addresses_view),
    path("coupons/", views.list_coupons),
    path("payments/razorpay/order/", views.create_razorpay_order),
    path("payments/razorpay/verify/", views.verify_razorpay_payment),
    path("orders/", views.list_orders),
    path("orders/<int:pk>/cancel-refund/", views.cancel_refund_order),
    path("seller/summary/", views.seller_summary),
    path("seller/inventory-logs/", views.seller_inventory_logs),
]
