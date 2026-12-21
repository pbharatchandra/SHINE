from django.urls import path
from . import views

urlpatterns = [
    path("coupons/", views.list_coupons),
    path("coupons/validate/", views.validate_coupon_view),
    path("payments/razorpay/order/", views.create_razorpay_order),
    path("payments/razorpay/verify/", views.verify_razorpay_payment),
    path("orders/", views.orders_view),
    path("orders/<int:pk>/cancel-refund/", views.cancel_refund_order),
]
