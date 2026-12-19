from django.contrib import admin
from django.urls import path, include

admin.site.site_header = "SHINE Admin Dashboard"
admin.site.site_title = "SHINE Store Administration"
admin.site.index_title = "Catalog, Orders, Refunds & Inventory Management"

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("store.urls")),
]
