from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view
from rest_framework.response import Response

from accounts.auth import require_auth
from products.models import Product
from .models import WishlistItem


@api_view(["GET"])
def wishlist_view(request):
    auth_user, err = require_auth(request, prefer_role="customer")
    if err:
        return err
    ids = [str(pid) for pid in WishlistItem.objects.filter(user=auth_user).values_list("product_id", flat=True)]
    return Response({"productIds": ids})


@api_view(["POST"])
def wishlist_toggle_view(request):
    auth_user, err = require_auth(request, prefer_role="customer")
    if err:
        return err
    product = get_object_or_404(Product, pk=request.data.get("productId"))
    existing = WishlistItem.objects.filter(user=auth_user, product=product).first()
    if existing:
        existing.delete()
        wishlisted = False
    else:
        WishlistItem.objects.create(user=auth_user, product=product)
        wishlisted = True
    ids = [str(pid) for pid in WishlistItem.objects.filter(user=auth_user).values_list("product_id", flat=True)]
    return Response({"productIds": ids, "wishlisted": wishlisted})


@api_view(["POST"])
@transaction.atomic
def wishlist_merge_view(request):
    auth_user, err = require_auth(request, prefer_role="customer")
    if err:
        return err
    for raw_id in request.data.get("productIds") or []:
        if str(raw_id).isdigit():
            product = Product.objects.filter(pk=int(raw_id)).first()
            if product:
                WishlistItem.objects.get_or_create(user=auth_user, product=product)
    ids = [str(pid) for pid in WishlistItem.objects.filter(user=auth_user).values_list("product_id", flat=True)]
    return Response({"productIds": ids})
