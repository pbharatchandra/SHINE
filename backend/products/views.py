from decimal import Decimal

from django.conf import settings
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from accounts.auth import require_seller
from .models import Brand, Category, Product
from .serializers import serialize_category, serialize_product
from .utils import has_cloudinary


@api_view(["GET"])
def meta_view(_request):
    return Response({
        "brand": "SHINE",
        "heroSlides": [],
        "razorpayMode": "live_test_sdk" if (settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET) else "simulated_test",
        "razorpayKeyId": settings.RAZORPAY_KEY_ID or None,
        "cloudinaryConfigured": has_cloudinary(),
    })


@api_view(["GET"])
def list_categories(_request):
    qs = Category.objects.all().order_by("name")
    return Response({"categories": [serialize_category(c) for c in qs]})


@api_view(["GET", "POST"])
def brands_view(request):
    if request.method == "POST":
        _seller, err = require_seller(request)
        if err:
            return err
        clean = " ".join(str(request.data.get("name", "")).strip().split())[:60]
        if len(clean) < 2:
            return Response({"error": "Brand name must be at least 2 characters."}, status=status.HTTP_400_BAD_REQUEST)
        existing = Brand.objects.filter(name__iexact=clean).first()
        if existing:
            return Response(
                {"error": f'"{existing.name}" is already in the catalog.', "existingBrand": existing.name},
                status=status.HTTP_409_CONFLICT,
            )
        brand = Brand.objects.create(name=clean)
        names = list(Brand.objects.values_list("name", flat=True).order_by("name"))
        return Response({"brand": brand.name, "brands": names}, status=status.HTTP_201_CREATED)

    seen = {}
    for name in Brand.objects.values_list("name", flat=True):
        key = name.strip().lower()
        if key and key not in seen:
            seen[key] = name.strip()
    for name in Product.objects.values_list("brand", flat=True):
        if name:
            key = name.strip().lower()
            if key and key not in seen:
                seen[key] = name.strip()
    return Response({"brands": sorted(seen.values(), key=lambda x: x.lower())})


@api_view(["GET"])
def list_products(request):
    qs = Product.objects.select_related("category").all()
    q = request.GET.get("q", "").strip()
    cat = request.GET.get("category", "").strip()
    gender = request.GET.get("gender", "").strip()
    brand = request.GET.get("brand", "").strip()
    occasion = request.GET.get("occasion", "").strip()
    color = request.GET.get("color", "").strip()
    size = request.GET.get("size", "").strip()
    tag = request.GET.get("tag", "").strip()
    discount = request.GET.get("discount", "").strip()
    rating = request.GET.get("rating", "").strip()
    min_price = request.GET.get("minPrice", "").strip()
    max_price = request.GET.get("maxPrice", "").strip()
    trending = request.GET.get("trending", "").strip()
    sort = request.GET.get("sort", "recommended")

    if q:
        qs = qs.filter(
            Q(name__icontains=q)
            | Q(brand__icontains=q)
            | Q(subcategory__icontains=q)
            | Q(description__icontains=q)
        )
    if cat and cat != "All":
        qs = qs.filter(Q(category__name__iexact=cat) | Q(gender__iexact=cat) | Q(subcategory__iexact=cat))
    if gender:
        qs = qs.filter(gender__in=[g.strip() for g in gender.split(",") if g.strip()])
    if brand:
        brand_q = Q()
        for b in [x.strip() for x in brand.split(",") if x.strip()]:
            brand_q |= Q(brand__iexact=b)
        qs = qs.filter(brand_q)
    if occasion:
        occ_q = Q()
        for o in [x.strip() for x in occasion.split(",") if x.strip()]:
            occ_q |= Q(occasion__iexact=o)
        qs = qs.filter(occ_q)
    if rating:
        try:
            qs = qs.filter(rating__gte=Decimal(rating))
        except Exception:
            pass
    if trending == "true":
        qs = qs.filter(trending=True)

    products = list(qs)
    if color:
        c_set = {x.strip().lower() for x in color.split(",") if x.strip()}
        products = [p for p in products if any(str(c).strip().lower() in c_set for c in (p.colors or []))]
    if size:
        s_set = {x.strip().lower() for x in size.split(",") if x.strip()}
        products = [p for p in products if any(str(s).strip().lower() in s_set for s in (p.sizes or []))]
    if tag:
        t_set = {x.strip().upper() for x in tag.split(",") if x.strip()}
        products = [p for p in products if any(str(t).strip().upper() in t_set for t in (p.tags or []))]
    if discount:
        try:
            d = int(discount)

            def _matches_discount(p):
                if isinstance(p.color_variants, list) and p.color_variants:
                    for v in p.color_variants:
                        pr = Decimal(str(v.get("price", 0)))
                        mr = Decimal(str(v.get("mrp", pr)))
                        pct = int(round(((mr - pr) / mr) * 100)) if mr > pr else 0
                        if pct >= d:
                            return True
                    return False
                return int(p.discount_percent or 0) >= d

            products = [p for p in products if _matches_discount(p)]
        except Exception:
            pass
    if min_price:
        try:
            lo = Decimal(min_price)
            products = [
                p for p in products
                if (
                    any(Decimal(str(v.get("price", 0))) >= lo for v in p.color_variants)
                    if isinstance(p.color_variants, list) and p.color_variants
                    else p.price >= lo
                )
            ]
        except Exception:
            pass
    if max_price:
        try:
            hi = Decimal(max_price)
            products = [
                p for p in products
                if (
                    any(Decimal(str(v.get("price", 0))) <= hi for v in p.color_variants)
                    if isinstance(p.color_variants, list) and p.color_variants
                    else p.price <= hi
                )
            ]
        except Exception:
            pass

    def _sort_price(p):
        if isinstance(p.color_variants, list) and p.color_variants:
            return min(Decimal(str(v.get("price", 0))) for v in p.color_variants)
        return p.price

    if sort == "price_asc":
        products.sort(key=_sort_price)
    elif sort == "price_desc":
        products.sort(key=_sort_price, reverse=True)
    elif sort == "rating":
        products.sort(key=lambda p: p.rating, reverse=True)
    elif sort == "newest":
        products.sort(key=lambda p: p.created_at, reverse=True)
    else:
        products.sort(key=lambda p: (bool(p.trending), p.reviews_count), reverse=True)

    return Response({"products": [serialize_product(p) for p in products], "total": len(products)})


@api_view(["GET"])
def product_detail(_request, pk):
    product = get_object_or_404(Product, pk=pk)
    recommended = Product.objects.exclude(pk=pk).order_by("-trending")[:5]
    return Response({
        "product": serialize_product(product),
        "recommended": [serialize_product(p) for p in recommended],
    })
