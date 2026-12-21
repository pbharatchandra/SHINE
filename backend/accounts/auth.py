import base64
import hashlib
import hmac
import json
import os
import re
import time

from django.conf import settings
from rest_framework import status
from rest_framework.response import Response

from .models import CustomerProfile

SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60
CUSTOMER_COOKIE = "shine_session"
SELLER_COOKIE = "shine_seller_session"


def _session_secret():
    return (os.getenv("SESSION_SECRET") or settings.SECRET_KEY).encode("utf-8")


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * ((4 - len(val) % 4) % 4)
    return base64.urlsafe_b64decode(val + pad)


def normalize_phone_digits(val) -> str:
    digits = re.sub(r"\D", "", str(val or ""))
    return digits[-10:] if len(digits) > 10 else digits


def is_valid_email(val) -> bool:
    return bool(re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", str(val or "").strip()))


def sign_session_token(user: CustomerProfile) -> str:
    payload_bytes = json.dumps({
        "sub": str(user.id),
        "role": user.role,
        "iat": int(time.time()),
        "exp": int(time.time()) + SESSION_MAX_AGE_SEC,
    }).encode("utf-8")
    payload = _b64url_encode(payload_bytes)
    sig = _b64url_encode(hmac.new(_session_secret(), payload.encode("ascii"), hashlib.sha256).digest())
    return f"{payload}.{sig}"


def verify_session_token(token):
    if not token or not isinstance(token, str) or "." not in token:
        return None
    parts = token.split(".")
    if len(parts) != 2:
        return None
    payload, sig = parts
    expected = _b64url_encode(hmac.new(_session_secret(), payload.encode("ascii"), hashlib.sha256).digest())
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        data = json.loads(_b64url_decode(payload).decode("utf-8"))
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        return {"sub": str(data.get("sub", "")), "role": str(data.get("role", "customer"))}
    except Exception:
        return None


def resolve_user_from_token(token):
    decoded = verify_session_token(token)
    if not decoded or not decoded["sub"].isdigit():
        return None
    return CustomerProfile.objects.filter(
        pk=int(decoded["sub"]),
        role=decoded["role"],
        is_active=True,
    ).first()


def _is_https_request(request) -> bool:
    if request is None:
        return not settings.DEBUG
    forwarded = str(request.META.get("HTTP_X_FORWARDED_PROTO", "")).split(",")[0].strip().lower()
    if forwarded:
        return forwarded == "https"
    return bool(request.is_secure())


def get_authenticated_user(request, prefer_role=None):
    auth_header = str(request.META.get("HTTP_AUTHORIZATION", ""))
    if auth_header.lower().startswith("bearer "):
        return resolve_user_from_token(auth_header[7:].strip())
    role_hint = prefer_role or str(request.META.get("HTTP_X_AUTH_ROLE") or request.GET.get("role") or "").strip().lower()
    if role_hint == "seller":
        return resolve_user_from_token(request.COOKIES.get(SELLER_COOKIE))
    if role_hint == "customer":
        return resolve_user_from_token(request.COOKIES.get(CUSTOMER_COOKIE))
    return (
        resolve_user_from_token(request.COOKIES.get(CUSTOMER_COOKIE))
        or resolve_user_from_token(request.COOKIES.get(SELLER_COOKIE))
    )


def set_session_cookie(response, role, token, request=None):
    name = SELLER_COOKIE if role == "seller" else CUSTOMER_COOKIE
    is_https = _is_https_request(request)
    response.set_cookie(
        name,
        token,
        max_age=SESSION_MAX_AGE_SEC,
        httponly=True,
        secure=is_https,
        samesite="None" if is_https else "Lax",
        path="/",
    )
    return response


def clear_session_cookies(response, role=None, request=None):
    is_https = _is_https_request(request)
    names = (
        [SELLER_COOKIE]
        if role == "seller"
        else [CUSTOMER_COOKIE]
        if role == "customer"
        else [CUSTOMER_COOKIE, SELLER_COOKIE]
    )
    for name in names:
        response.delete_cookie(name, path="/", samesite="None" if is_https else "Lax")
    return response


def require_auth(request, prefer_role=None):
    user = get_authenticated_user(request, prefer_role=prefer_role)
    if not user:
        return None, Response({"error": "Please sign in to continue."}, status=status.HTTP_401_UNAUTHORIZED)
    return user, None


def require_seller(request):
    user = get_authenticated_user(request, prefer_role="seller")
    if not user:
        return None, Response({"error": "Please sign in as an authorized seller."}, status=status.HTTP_401_UNAUTHORIZED)
    if user.role != "seller":
        return None, Response({"error": "Seller authorization required."}, status=status.HTTP_403_FORBIDDEN)
    return user, None
