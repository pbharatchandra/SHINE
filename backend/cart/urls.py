from django.urls import path
from . import views

urlpatterns = [
    path("cart/", views.cart_view),
    path("cart/merge/", views.cart_merge_view),
    path("cart/validate/", views.cart_validate_view),
]
