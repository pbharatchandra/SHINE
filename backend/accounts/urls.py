from django.urls import path
from . import views

urlpatterns = [
    path("auth/login/", views.login_view),
    path("auth/register/", views.register_view),
    path("auth/refresh/", views.refresh_view),
    path("auth/session/", views.auth_session_view),
    path("auth/logout/", views.auth_logout_view),
    path("profile/<int:user_id>/", views.profile_view),
    path("addresses/", views.addresses_view),
    path("addresses/<int:pk>/", views.address_detail_view),
    path("saved-cards/", views.saved_cards_view),
]
