from decimal import Decimal

from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import (
    REFRESH_COOKIE,
    clear_auth_cookies,
    get_authenticated_user,
    is_valid_email,
    issue_token_pair,
    normalize_phone_digits,
    require_auth,
    resolve_user_from_token,
    revoke_request_tokens,
    revoke_token,
    set_auth_cookies,
    verify_token,
)
from .models import Address, CustomerProfile, SavedCard
from .serializers import serialize_address, serialize_card, serialize_user


@api_view(["POST"])
def login_view(request):
    role = str(request.data.get("role", "customer")).strip().lower()
    if role not in ("customer", "seller"):
        return Response({"error": "Invalid account role."}, status=status.HTTP_400_BAD_REQUEST)

    email = str(request.data.get("email", "")).strip().lower()
    password = str(request.data.get("password", ""))
    if not is_valid_email(email) or not password:
        return Response(
            {"error": "Please enter a valid email address and password."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = CustomerProfile.objects.filter(email__iexact=email).first()
    if not user or not user.check_password(password):
        return Response({"error": "Invalid email or password."}, status=status.HTTP_401_UNAUTHORIZED)
    if not user.is_active:
        return Response(
            {"error": "This account has been deactivated. Please contact support."},
            status=status.HTTP_403_FORBIDDEN,
        )
    if user.role != role:
        msg = (
            "This account is registered as a customer and cannot access the Seller Portal."
            if role == "seller"
            else "This is a seller account. Please sign in through the Seller Login page."
        )
        return Response({"error": msg}, status=status.HTTP_403_FORBIDDEN)

    # Single active account per browser: revoke any prior customer/seller tokens on login.
    revoke_request_tokens(request)
    pair = issue_token_pair(user)
    res = Response({
        "authenticated": True,
        "user": serialize_user(user),
        "token": pair["access"],
        "accessToken": pair["access"],
    })
    return set_auth_cookies(res, pair["access"], pair["refresh"], request=request)


@api_view(["POST"])
def register_view(request):
    raw_name = " ".join(str(request.data.get("name", "")).strip().split())[:100]
    email = str(request.data.get("email", "")).strip().lower()
    password = str(request.data.get("password", ""))
    confirm_password = request.data.get("confirmPassword")
    raw_phone = str(request.data.get("phone", "")).strip()
    phone = normalize_phone_digits(raw_phone) if raw_phone else ""

    if len(raw_name) < 2:
        return Response({"error": "Please enter your full name."}, status=status.HTTP_400_BAD_REQUEST)
    if not is_valid_email(email):
        return Response({"error": "Please enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST)
    if len(password) < 8:
        return Response({"error": "Password must be at least 8 characters long."}, status=status.HTTP_400_BAD_REQUEST)
    if confirm_password is not None and password != str(confirm_password):
        return Response({"error": "Passwords do not match."}, status=status.HTTP_400_BAD_REQUEST)
    if raw_phone and len(phone) < 10:
        return Response(
            {"error": "Please enter a valid 10-digit mobile number or leave it blank."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if CustomerProfile.objects.filter(email__iexact=email).exists():
        return Response(
            {"error": "An account with this email already exists. Please sign in instead."},
            status=status.HTTP_409_CONFLICT,
        )

    parts = raw_name.split(" ")
    first_name = parts[0] or raw_name
    last_name = " ".join(parts[1:])
    user = CustomerProfile(
        role="customer",
        email=email,
        phone=phone,
        first_name=first_name,
        last_name=last_name,
        screen_name=first_name,
        wallet_balance=Decimal("250.00"),
        is_active=True,
    )
    user.set_password(password)
    user.save()

    revoke_request_tokens(request)
    pair = issue_token_pair(user)
    res = Response(
        {
            "created": True,
            "user": serialize_user(user),
            "token": pair["access"],
            "accessToken": pair["access"],
        },
        status=status.HTTP_201_CREATED,
    )
    return set_auth_cookies(res, pair["access"], pair["refresh"], request=request)


@api_view(["POST"])
def refresh_view(request):
    refresh_token = request.COOKIES.get(REFRESH_COOKIE) or str(request.data.get("refreshToken", "")).strip()
    user = resolve_user_from_token(refresh_token, expected_type="refresh") if refresh_token else None
    if not user:
        res = Response(
            {"error": "Your session has expired. Please sign in again."},
            status=status.HTTP_401_UNAUTHORIZED,
        )
        return clear_auth_cookies(res, request=request)

    # Rotate refresh token: blacklist the old refresh token immediately.
    revoke_token(refresh_token, fallback_type="refresh")
    pair = issue_token_pair(user)
    res = Response({
        "refreshed": True,
        "user": serialize_user(user),
        "token": pair["access"],
        "accessToken": pair["access"],
    })
    return set_auth_cookies(res, pair["access"], pair["refresh"], request=request)


@api_view(["GET"])
def auth_session_view(request):
    user = get_authenticated_user(request)
    if user:
        data = serialize_user(user)
        return Response({
            "user": data,
            "customer": data if user.role == "customer" else None,
            "seller": data if user.role == "seller" else None,
            "needsRefresh": False,
        })
    refresh_cookie = request.COOKIES.get(REFRESH_COOKIE)
    has_valid_refresh = bool(refresh_cookie and verify_token(refresh_cookie, expected_type="refresh"))
    return Response({
        "user": None,
        "customer": None,
        "seller": None,
        "needsRefresh": has_valid_refresh,
    })


@api_view(["POST"])
def auth_logout_view(request):
    revoked_count = revoke_request_tokens(request)
    res = Response({"loggedOut": True, "revokedCount": revoked_count})
    return clear_auth_cookies(res, request=request)


@api_view(["GET", "PATCH"])
def profile_view(request, user_id):
    role_hint = str(request.META.get("HTTP_X_AUTH_ROLE") or request.GET.get("role") or "").strip().lower() or None
    auth_user, err = require_auth(request, prefer_role=role_hint if role_hint in ("customer", "seller") else None)
    if err:
        return err
    if request.method == "PATCH":
        if auth_user.id != user_id:
            return Response({"error": "You can only update your own profile."}, status=status.HTTP_403_FORBIDDEN)
        user = get_object_or_404(CustomerProfile, pk=user_id)
        mapping = {
            "firstName": "first_name",
            "lastName": "last_name",
            "screenName": "screen_name",
            "phone": "phone",
            "gender": "gender",
            "dob": "dob",
        }
        if auth_user.role == "seller":
            mapping["storeName"] = "store_name"
        if "email" in request.data:
            new_email = str(request.data["email"] or "").strip().lower()
            if not is_valid_email(new_email):
                return Response({"error": "Please enter a valid email address."}, status=status.HTTP_400_BAD_REQUEST)
            if CustomerProfile.objects.filter(email__iexact=new_email).exclude(pk=user.id).exists():
                return Response({"error": "Another account already uses this email address."}, status=status.HTTP_409_CONFLICT)
            user.email = new_email
        for src, dst in mapping.items():
            if src in request.data:
                val = request.data[src]
                if dst == "dob":
                    raw_dob = str(val or "").strip()
                    if not raw_dob:
                        val = None
                    else:
                        from datetime import date as _date
                        try:
                            val = _date.fromisoformat(raw_dob[:10])
                        except ValueError:
                            return Response(
                                {"error": "Please enter a valid date of birth (YYYY-MM-DD)."},
                                status=status.HTTP_400_BAD_REQUEST,
                            )
                setattr(user, dst, val)
        user.save()
        return Response({"user": serialize_user(user)})

    if auth_user.id != user_id and auth_user.role != "seller":
        return Response({"error": "You can only view your own profile."}, status=status.HTTP_403_FORBIDDEN)
    user = get_object_or_404(CustomerProfile, pk=user_id)
    return Response({"user": serialize_user(user)})


@api_view(["GET", "POST"])
def addresses_view(request):
    auth_user, err = require_auth(request, prefer_role="customer")
    if err:
        return err
    if request.method == "GET":
        requested = request.GET.get("userId")
        if requested and str(requested) != str(auth_user.id) and auth_user.role != "seller":
            return Response({"error": "You can only view your own addresses."}, status=status.HTTP_403_FORBIDDEN)
        target_id = int(requested) if (requested and str(requested).isdigit() and auth_user.role == "seller") else auth_user.id
        qs = Address.objects.filter(user_id=target_id).order_by("-is_default", "-id")
        return Response({"addresses": [serialize_address(a) for a in qs]})

    data = request.data or {}
    name = str(data.get("name", "")).strip()
    phone = str(data.get("phone", "")).strip()
    pincode = str(data.get("pincode", "")).strip()
    city = str(data.get("city", "")).strip().upper()
    if not (name and phone and pincode and city):
        return Response({"error": "Please complete all required address fields."}, status=status.HTTP_400_BAD_REQUEST)
    is_default = bool(data.get("isDefault") or data.get("is_default")) or not Address.objects.filter(user=auth_user).exists()
    if is_default:
        Address.objects.filter(user=auth_user).update(is_default=False)
    addr = Address.objects.create(
        user=auth_user,
        name=name,
        phone=phone,
        pincode=pincode,
        city=city,
        state=str(data.get("state", "")).strip().upper(),
        locality=str(data.get("locality", "")).strip(),
        building=str(data.get("building", "")).strip(),
        landmark=str(data.get("landmark", "")).strip(),
        address_type=data.get("type") or data.get("addressType") or data.get("address_type") or "Home",
        is_default=is_default,
    )
    return Response({"address": serialize_address(addr)}, status=status.HTTP_201_CREATED)


@api_view(["PATCH", "DELETE"])
def address_detail_view(request, pk):
    auth_user, err = require_auth(request, prefer_role="customer")
    if err:
        return err
    addr = get_object_or_404(Address, pk=pk)
    if addr.user_id != auth_user.id:
        return Response({"error": "You can only modify your own addresses."}, status=status.HTTP_403_FORBIDDEN)
    if request.method == "DELETE":
        addr.delete()
        return Response({"deleted": True})
    data = request.data or {}
    if data.get("isDefault") or data.get("is_default"):
        Address.objects.filter(user=auth_user).update(is_default=False)
        addr.is_default = True
    for src, dst in [
        ("name", "name"),
        ("phone", "phone"),
        ("pincode", "pincode"),
        ("city", "city"),
        ("state", "state"),
        ("locality", "locality"),
        ("building", "building"),
        ("landmark", "landmark"),
        ("type", "address_type"),
        ("addressType", "address_type"),
    ]:
        if src in data:
            val = str(data[src]).strip()
            setattr(addr, dst, val.upper() if dst in ("city", "state") else val)
    addr.save()
    return Response({"address": serialize_address(addr)})


@api_view(["GET", "POST"])
def saved_cards_view(request):
    auth_user, err = require_auth(request, prefer_role="customer")
    if err:
        return err
    if request.method == "GET":
        requested = request.GET.get("userId")
        if requested and str(requested) != str(auth_user.id):
            return Response({"error": "You can only view your own saved cards."}, status=status.HTTP_403_FORBIDDEN)
        cards = SavedCard.objects.filter(user=auth_user).order_by("-id")
        return Response({"cards": [serialize_card(c) for c in cards]})

    last4 = str(request.data.get("last4", "")).strip()[-4:]
    if not last4:
        return Response({"error": "Card details incomplete."}, status=status.HTTP_400_BAD_REQUEST)
    card = SavedCard.objects.create(
        user=auth_user,
        brand=str(request.data.get("brand", "VISA")).strip()[:32],
        last4=last4,
        holder_name=str(request.data.get("holderName", "")).strip()[:120],
        expiry=str(request.data.get("expiry", "")).strip()[:16],
    )
    return Response({"card": serialize_card(card)}, status=status.HTTP_201_CREATED)
