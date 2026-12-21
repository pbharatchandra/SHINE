from django.contrib import admin
from django.urls import path, include

admin.site.site_header = "SHINE Admin Dashboard"
admin.site.site_title = "SHINE Store Administration"
admin.site.index_title = "Catalog, Orders, Refunds & Inventory Management"

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("accounts.urls")),
    path("api/", include("products.urls")),
    path("api/", include("cart.urls")),
    path("api/", include("wishlist.urls")),
    path("api/", include("orders.urls")),
    path("api/", include("reviews.urls")),
    path("api/", include("seller.urls")),
    path("api/", include("assistant.urls")),
]
