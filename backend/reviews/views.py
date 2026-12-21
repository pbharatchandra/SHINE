import base64
import binascii
import re

from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from accounts.auth import get_authenticated_user, require_auth
from accounts.models import CustomerProfile
from orders.models import Order
from products.models import Product
from products.serializers import serialize_product
from products.utils import (
    MAX_REVIEW_IMAGE_BYTES,
    has_cloudinary,
    is_valid_magic_bytes,
    missing_cloudinary_vars,
    upload_to_cloudinary,
)
from .models import Review, ReviewVote

REVIEW_FEATURES = ["Colour", "Comfort", "Material Quality", "Light Weight", "True to Specs", "Fit"]


def _rating_label(avg):
    if avg >= 4.5:
        return "Awesome"
    if avg >= 4.0:
        return "Very Good"
    if avg >= 3.0:
        return "Good"
    if avg >= 2.0:
        return "Average"
    return "Fair"


def _voter_key(request, user_id=None):
    auth_user = get_authenticated_user(request)
    if auth_user:
        return f"user:{auth_user.id}"[:80]
    uid = str(user_id or "").strip()
    if uid:
        return f"user:{uid}"[:80]
    ip = request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")[0].strip() or request.META.get("REMOTE_ADDR", "guest")
    return f"ip:{ip}"[:80]


@api_view(["POST"])
def review_upload_image_view(request):
    user, err = require_auth(request, prefer_role="customer")
    if err:
        return err
    pid = request.data.get("productId")
    if not pid or not Order.objects.filter(user=user, items__product_id=pid).exclude(order_status="CANCELLED").exists():
        return Response(
            {"error": "Only customers who placed an order for this item can upload review photos."},
            status=status.HTTP_403_FORBIDDEN,
        )
    if not has_cloudinary():
        missing = ", ".join(missing_cloudinary_vars())
        return Response(
            {"error": f"Cloudinary is not configured. Missing {missing} in backend/.env (restart Django after saving)."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    m = re.match(r"^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$", str(request.data.get("dataUrl", "")))
    if not m:
        return Response({"error": "Only JPG, PNG, or WEBP review images are supported."}, status=status.HTTP_400_BAD_REQUEST)
    mime = m.group(1)
    try:
        buf = base64.b64decode(m.group(2), validate=True)
    except (binascii.Error, ValueError):
        return Response({"error": "Invalid base64 image payload."}, status=status.HTTP_400_BAD_REQUEST)
    if not buf or len(buf) > MAX_REVIEW_IMAGE_BYTES or not is_valid_magic_bytes(buf, mime):
        return Response({"error": "Invalid image file or exceeds 1 MB limit."}, status=status.HTTP_400_BAD_REQUEST)
    filename = request.data.get("filename", "review")
    try:
        uploaded = upload_to_cloudinary(buf, mime, "shine/reviews", filename, "image")
        return Response({**uploaded, "storage": "cloudinary"}, status=status.HTTP_201_CREATED)
    except Exception as exc:
        return Response({"error": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)


@api_view(["GET", "POST"])
@transaction.atomic
def product_reviews_view(request, pk):
    product = get_object_or_404(Product, pk=pk)

    if request.method == "POST":
        user, err = require_auth(request, prefer_role="customer")
        if err:
            return err
        eligible_order = (
            Order.objects.filter(user=user, items__product=product).exclude(order_status="CANCELLED").first()
        )
        if not eligible_order:
            return Response(
                {"error": "Only customers who have placed an order for this product can submit a review."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if Review.objects.filter(product=product, user=user).exists():
            return Response(
                {"error": "You have already submitted a review for this product."},
                status=status.HTTP_409_CONFLICT,
            )

        rating = int(request.data.get("rating") or 0)
        if rating < 1 or rating > 5:
            return Response({"error": "Please choose a rating between 1 and 5 stars."}, status=status.HTTP_400_BAD_REQUEST)
        comment = str(request.data.get("comment") or "").strip()[:1200]
        if len(comment) < 4:
            return Response({"error": "Please write at least a short review (4+ characters)."}, status=status.HTTP_400_BAD_REQUEST)
        title = str(request.data.get("title") or "").strip()[:80] or _rating_label(rating)
        purchased_item = eligible_order.items.filter(product=product).first()
        clean_features = [f for f in dict.fromkeys(str(x) for x in (request.data.get("features") or [])) if f in REVIEW_FEATURES]
        clean_images = [
            {"url": str(im.get("url", "")).strip(), "style": {}} if isinstance(im, dict) else {"url": str(im).strip(), "style": {}}
            for im in (request.data.get("images") or [])[:5]
            if (im.get("url") if isinstance(im, dict) else im)
        ]

        review = Review.objects.create(
            product=product,
            user=user,
            order=eligible_order,
            rating=rating,
            title=title,
            comment=comment,
            color=purchased_item.color if purchased_item else "",
            size=purchased_item.size if purchased_item else "",
            features=clean_features,
            images=clean_images,
        )
        qs_all = Review.objects.filter(product=product)
        total_cnt = qs_all.count()
        product.reviews_count = total_cnt
        product.rating = round(sum(r.rating for r in qs_all) / total_cnt, 1) if total_cnt else 0
        product.save(update_fields=["reviews_count", "rating"])
        return Response({
            "review": {
                "id": str(review.id),
                "productId": str(product.id),
                "orderId": eligible_order.order_number,
                "authorName": f"{user.first_name} {user.last_name}".strip() or user.screen_name or "SHINE Buyer",
                "city": eligible_order.address_snapshot.get("city", "") if isinstance(eligible_order.address_snapshot, dict) else "",
                "rating": review.rating,
                "title": review.title,
                "comment": review.comment,
                "variant": {"color": review.color, "size": review.size} if (review.color or review.size) else None,
                "features": review.features,
                "images": review.images,
                "helpfulCount": 0,
                "notHelpfulCount": 0,
                "verifiedPurchase": True,
                "createdAt": review.created_at.isoformat(),
                "userVote": None,
            },
            "product": serialize_product(product),
        }, status=status.HTTP_201_CREATED)

    sort = request.GET.get("sort", "helpful")
    feature = str(request.GET.get("feature", "Overall")).strip()
    user_id = request.GET.get("userId", "")
    viewer_key = _voter_key(request, user_id)

    reviews_qs = list(Review.objects.select_related("user", "order").prefetch_related("votes").filter(product=product))
    breakdown = {5: 0, 4: 0, 3: 0, 2: 0, 1: 0}
    feature_counts = {f: 0 for f in REVIEW_FEATURES}
    all_images = []
    mapped = []

    for r in reviews_qs:
        star = min(5, max(1, int(r.rating or 5)))
        breakdown[star] += 1
        for f in (r.features or []):
            if f in feature_counts:
                feature_counts[f] += 1
        votes = list(r.votes.all())
        helpful_count = sum(1 for v in votes if v.vote_type == "helpful")
        not_helpful_count = sum(1 for v in votes if v.vote_type == "not_helpful")
        user_vote = next((v.vote_type for v in votes if v.voter_key == viewer_key), None)
        author_name = f"{r.user.first_name} {r.user.last_name}".strip() or r.user.screen_name if r.user else "SHINE Buyer"
        city = r.order.address_snapshot.get("city", "") if (r.order and isinstance(r.order.address_snapshot, dict)) else ""
        imgs = [im if isinstance(im, dict) else {"url": str(im), "style": {}} for im in (r.images or [])]
        for im in imgs:
            if im.get("url"):
                all_images.append({
                    "url": im["url"],
                    "style": im.get("style") or {},
                    "reviewId": str(r.id),
                    "authorName": author_name,
                    "city": city,
                    "rating": r.rating,
                    "title": r.title,
                    "comment": r.comment,
                    "variant": {"color": r.color, "size": r.size} if (r.color or r.size) else None,
                    "createdAt": r.created_at.isoformat(),
                })
        mapped.append({
            "id": str(r.id),
            "productId": str(product.id),
            "orderId": r.order.order_number if r.order else None,
            "authorName": author_name,
            "city": city,
            "rating": r.rating,
            "title": r.title,
            "comment": r.comment,
            "variant": {"color": r.color, "size": r.size} if (r.color or r.size) else None,
            "features": r.features or [],
            "images": imgs,
            "helpfulCount": helpful_count,
            "notHelpfulCount": not_helpful_count,
            "verifiedPurchase": bool(r.order_id),
            "createdAt": r.created_at.isoformat(),
            "userVote": user_vote,
        })

    if feature and feature.lower() != "overall":
        mapped = [r for r in mapped if any(f.lower() == feature.lower() for f in r["features"])]
    if sort == "latest":
        mapped.sort(key=lambda r: r["createdAt"], reverse=True)
    elif sort == "positive":
        mapped.sort(key=lambda r: (r["rating"], r["helpfulCount"]), reverse=True)
    elif sort == "negative":
        mapped.sort(key=lambda r: (r["rating"], r["createdAt"]))
    else:
        mapped.sort(key=lambda r: r["helpfulCount"] - r["notHelpfulCount"], reverse=True)

    total_reviews = len(reviews_qs)
    avg_rating = round(sum(r.rating for r in reviews_qs) / total_reviews, 1) if total_reviews else float(product.rating or 0)
    eligible_order = None
    already_reviewed = False
    if user_id and str(user_id).isdigit():
        eligible_order = (
            Order.objects.filter(user_id=int(user_id), items__product=product).exclude(order_status="CANCELLED").first()
        )
        already_reviewed = Review.objects.filter(product=product, user_id=int(user_id)).exists()
    purchased_item = eligible_order.items.filter(product=product).first() if eligible_order else None

    return Response({
        "reviews": mapped,
        "allImages": all_images,
        "stats": {
            "avgRating": avg_rating,
            "ratingLabel": _rating_label(avg_rating) if total_reviews > 0 else "New",
            "totalRatings": total_reviews,
            "totalReviews": total_reviews,
            "breakdown": breakdown,
        },
        "features": [{"name": name, "count": feature_counts[name]} for name in REVIEW_FEATURES],
        "cloudinaryConfigured": has_cloudinary(),
        "eligibility": {
            "canReview": bool(eligible_order) and not already_reviewed,
            "hasOrdered": bool(eligible_order),
            "alreadyReviewed": already_reviewed,
            "orderId": eligible_order.order_number if eligible_order else None,
            "variant": {"color": purchased_item.color, "size": purchased_item.size} if purchased_item else None,
        },
    })


@api_view(["POST"])
@transaction.atomic
def vote_review_view(request, review_id):
    review = get_object_or_404(Review.objects.select_for_update(), pk=review_id)
    vote_type = request.data.get("type")
    if vote_type not in ("helpful", "not_helpful"):
        return Response({"error": "Invalid vote type."}, status=status.HTTP_400_BAD_REQUEST)

    auth_user = get_authenticated_user(request)
    user_id = auth_user.id if auth_user else request.data.get("userId")
    voter_key = _voter_key(request, user_id)
    user = auth_user or (
        CustomerProfile.objects.filter(pk=int(user_id)).first() if (user_id and str(user_id).isdigit()) else None
    )

    existing = ReviewVote.objects.filter(review=review, voter_key=voter_key).first()
    user_vote = None
    if existing:
        if existing.vote_type == vote_type:
            existing.delete()
        else:
            existing.vote_type = vote_type
            existing.user = user
            existing.save(update_fields=["vote_type", "user"])
            user_vote = vote_type
    else:
        ReviewVote.objects.create(review=review, user=user, voter_key=voter_key, vote_type=vote_type)
        user_vote = vote_type

    helpful_count = ReviewVote.objects.filter(review=review, vote_type="helpful").count()
    not_helpful_count = ReviewVote.objects.filter(review=review, vote_type="not_helpful").count()
    review.helpful_count = helpful_count
    review.not_helpful_count = not_helpful_count
    review.save(update_fields=["helpful_count", "not_helpful_count"])
    return Response({
        "reviewId": str(review.id),
        "helpfulCount": helpful_count,
        "notHelpfulCount": not_helpful_count,
        "userVote": user_vote,
    })
