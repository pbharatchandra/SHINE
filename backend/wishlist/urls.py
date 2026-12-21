from django.urls import path
from . import views

urlpatterns = [
    path("wishlist/", views.wishlist_view),
    path("wishlist/toggle/", views.wishlist_toggle_view),
    path("wishlist/merge/", views.wishlist_merge_view),
]
