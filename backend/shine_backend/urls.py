from django.contrib import admin
from django.db import connection
from django.http import JsonResponse
from django.urls import path, include

admin.site.site_header = "SHINE Admin Dashboard"
admin.site.site_title = "SHINE Store Administration"
admin.site.index_title = "Catalog, Orders, Refunds & Inventory Management"


def health_check(_request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    except Exception:
        return JsonResponse({"status": "error"}, status=503)
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health_check),
    path("api/", include("accounts.urls")),
    path("api/", include("products.urls")),
    path("api/", include("cart.urls")),
    path("api/", include("wishlist.urls")),
    path("api/", include("orders.urls")),
    path("api/", include("reviews.urls")),
    path("api/", include("seller.urls")),
    path("api/", include("assistant.urls")),
]
