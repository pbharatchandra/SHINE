from django.urls import path
from . import views

urlpatterns = [
    path("seller/summary/", views.seller_summary),
    path("seller/analytics/", views.seller_analytics_view),
    path("seller/products/", views.seller_products_view),
    path("seller/products/<int:pk>/", views.seller_product_detail_view),
    path("seller/products/<int:pk>/analytics/", views.seller_product_analytics_view),
    path("seller/upload-media/", views.seller_upload_media_view),
    path("seller/orders/", views.seller_orders_view),
    path("seller/orders/<str:pk>/status/", views.seller_order_status_view),
    path("seller/inventory-logs/", views.seller_inventory_logs),
]
