from django.urls import path
from . import views

urlpatterns = [
    path("products/<int:pk>/reviews/", views.product_reviews_view),
    path("reviews/upload-image/", views.review_upload_image_view),
    path("reviews/<int:review_id>/vote/", views.vote_review_view),
]
