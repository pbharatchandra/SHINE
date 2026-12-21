from django.urls import path
from . import views

urlpatterns = [
    path("meta/", views.meta_view),
    path("categories/", views.list_categories),
    path("brands/", views.brands_view),
    path("products/", views.list_products),
    path("products/<int:pk>/", views.product_detail),
]
