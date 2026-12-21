import base64
import hashlib
import hmac
import json
import os
import re
import time
import uuid
from datetime import datetime, timedelta, timezone as dt_timezone

from django.conf import settings
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response

from .models import CustomerProfile, RevokedToken

ACCESS_MAX_AGE_SEC = 15 * 60            # 15 minutes
REFRESH_MAX_AGE_SEC = 7 * 24 * 60 * 60  # 7 days

ACCESS_COOKIE = "shine_access"
REFRESH_COOKIE = "shine_refresh"
# Legacy cookie names cleared on login/logout so stale browser cookies cannot linger.
LEGACY_CUSTOMER_COOKIE = "shine_session"
LEGACY_SELLER_COOKIE = "shine_seller_session"
ALL_AUTH_COOKIES = (ACCESS_COOKIE, REFRESH_COOKIE, LEGACY_CUSTOMER_COOKIE, LEGACY_SELLER_COOKIE)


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


def sign_token(user: CustomerProfile, token_type: str = "access") -> str:
    now = int(time.time())
    ttl = REFRESH_MAX_AGE_SEC if token_type == "refresh" else ACCESS_MAX_AGE_SEC
    payload_bytes = json.dumps({
        "sub": str(user.id),
        "role": user.role,
        "type": token_type,
        "jti": uuid.uuid4().hex,
        "iat": now,
        "exp": now + ttl,
    }).encode("utf-8")
    payload = _b64url_encode(payload_bytes)
    sig = _b64url_encode(hmac.new(_session_secret(), payload.encode("ascii"), hashlib.sha256).digest())
    return f"{payload}.{sig}"


def issue_token_pair(user: CustomerProfile) -> dict:
    return {
        "access": sign_token(user, "access"),
        "refresh": sign_token(user, "refresh"),
    }


def _decode_signed_payload(token):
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
        return {
            "sub": str(data.get("sub", "")),
            "role": str(data.get("role", "customer")),
            "type": str(data.get("type", "access")),
            "jti": str(data.get("jti", "")),
            "iat": int(data.get("iat", 0)),
            "exp": int(data.get("exp", 0)),
        }
    except Exception:
        return None


def verify_token(token, expected_type: str = "access", check_blacklist: bool = True):
    decoded = _decode_signed_payload(token)
    if not decoded:
        return None
    if decoded["exp"] < int(time.time()):
        return None
    if expected_type and decoded["type"] != expected_type:
        return None
    if not decoded["jti"]:
        return None
    if check_blacklist and RevokedToken.objects.filter(jti=decoded["jti"]).exists():
        return None
    return decoded


def _purge_expired_revocations():
    try:
        cutoff = timezone.now() - timedelta(days=1)
        RevokedToken.objects.filter(expires_at__lt=cutoff).delete()
    except Exception:
        pass


def revoke_token(token, fallback_type: str = "access") -> bool:
    decoded = _decode_signed_payload(token)
    if not decoded:
        return False
    jti = decoded.get("jti")
    if not jti:
        # Legacy tokens signed before jti existed cannot be blacklisted by jti,
        # but the cookie clearing path still removes them and requiring jti rejects them immediately.
        return False
    exp_ts = decoded.get("exp") or int(time.time()) + ACCESS_MAX_AGE_SEC
    expires_at = datetime.fromtimestamp(exp_ts, tz=dt_timezone.utc)
    if expires_at <= timezone.now():
        return False
    user_id = int(decoded["sub"]) if decoded["sub"].isdigit() else None
    user_obj = CustomerProfile.objects.filter(pk=user_id).first() if user_id else None
    token_type = decoded["type"] if decoded["type"] in ("access", "refresh") else fallback_type
    RevokedToken.objects.get_or_create(
        jti=jti,
        defaults={
            "user": user_obj,
            "token_type": token_type,
            "role": decoded["role"][:16],
            "expires_at": expires_at,
        },
    )
    return True


def revoke_request_tokens(request) -> int:
    _purge_expired_revocations()
    candidates = []
    auth_header = str(request.META.get("HTTP_AUTHORIZATION", ""))
    if auth_header.lower().startswith("bearer "):
        candidates.append((auth_header[7:].strip(), "access"))
    for cookie_name, ttype in (
        (ACCESS_COOKIE, "access"),
        (REFRESH_COOKIE, "refresh"),
        (LEGACY_CUSTOMER_COOKIE, "access"),
        (LEGACY_SELLER_COOKIE, "access"),
    ):
        val = request.COOKIES.get(cookie_name)
        if val:
            candidates.append((val, ttype))
    if hasattr(request, "data") and isinstance(request.data, dict):
        body_refresh = request.data.get("refreshToken")
        if body_refresh:
            candidates.append((str(body_refresh), "refresh"))

    revoked = 0
    seen = set()
    for token, fallback_type in candidates:
        if not token or token in seen:
            continue
        seen.add(token)
        if revoke_token(token, fallback_type=fallback_type):
            revoked += 1
    return revoked


def resolve_user_from_token(token, expected_type: str = "access"):
    decoded = verify_token(token, expected_type=expected_type, check_blacklist=True)
    if not decoded or not decoded["sub"].isdigit():
        return None
    user = CustomerProfile.objects.filter(
        pk=int(decoded["sub"]),
        role=decoded["role"],
        is_active=True,
    ).first()
    if not user:
        return None
    if user.tokens_valid_after and decoded["iat"] < int(user.tokens_valid_after.timestamp()):
        return None
    return user


def _is_https_request(request) -> bool:
    if request is None:
        return not settings.DEBUG
    forwarded = str(request.META.get("HTTP_X_FORWARDED_PROTO", "")).split(",")[0].strip().lower()
    if forwarded:
        return forwarded == "https"
    return bool(request.is_secure())


def get_authenticated_user(request, prefer_role=None):
    user = None
    auth_header = str(request.META.get("HTTP_AUTHORIZATION", ""))
    if auth_header.lower().startswith("bearer "):
        user = resolve_user_from_token(auth_header[7:].strip(), expected_type="access")
    else:
        user = resolve_user_from_token(request.COOKIES.get(ACCESS_COOKIE), expected_type="access")
    if not user:
        return None
    if prefer_role and user.role != prefer_role:
        return None
    return user


def set_auth_cookies(response, access_token: str, refresh_token: str, request=None):
    is_https = _is_https_request(request)
    samesite = "None" if is_https else "Lax"
    # Always clear legacy dual-session cookies so they cannot resurrect old sessions.
    for legacy in (LEGACY_CUSTOMER_COOKIE, LEGACY_SELLER_COOKIE):
        response.delete_cookie(legacy, path="/", samesite=samesite)
    response.set_cookie(
        ACCESS_COOKIE,
        access_token,
        max_age=ACCESS_MAX_AGE_SEC,
        httponly=True,
        secure=is_https,
        samesite=samesite,
        path="/",
    )
    response.set_cookie(
        REFRESH_COOKIE,
        refresh_token,
        max_age=REFRESH_MAX_AGE_SEC,
        httponly=True,
        secure=is_https,
        samesite=samesite,
        path="/",
    )
    return response


def clear_auth_cookies(response, request=None):
    is_https = _is_https_request(request)
    samesite = "None" if is_https else "Lax"
    for name in ALL_AUTH_COOKIES:
        response.delete_cookie(name, path="/", samesite=samesite)
    return response


def require_auth(request, prefer_role=None):
    user = get_authenticated_user(request, prefer_role=prefer_role)
    if not user:
        return None, Response({"error": "Please sign in to continue."}, status=status.HTTP_401_UNAUTHORIZED)
    return user, None


def require_seller(request):
    user = get_authenticated_user(request, prefer_role=None)
    if not user:
        return None, Response({"error": "Please sign in as an authorized seller."}, status=status.HTTP_401_UNAUTHORIZED)
    if user.role != "seller":
        return None, Response({"error": "Seller authorization required."}, status=status.HTTP_403_FORBIDDEN)
    return user, None
