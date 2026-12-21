import hashlib
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request

MAX_REVIEW_IMAGE_BYTES = 1024 * 1024
MAX_PREVIEW_MEDIA_BYTES = 10 * 1024 * 1024
CLOUDINARY_PUBLIC_ID_RE = re.compile(r"^shine/(products|reviews|previews)/[a-zA-Z0-9_/-]+$")
MIME_EXT_MAP = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
}


def get_cloudinary_creds():
    clean = lambda v: (v or "").strip().strip('"').strip("'")
    cloud_name = clean(os.getenv("CLOUDINARY_CLOUD_NAME"))
    api_key = clean(os.getenv("CLOUDINARY_API_KEY"))
    api_secret = clean(os.getenv("CLOUDINARY_API_SECRET"))
    if not (cloud_name and api_key and api_secret):
        raw_url = clean(os.getenv("CLOUDINARY_URL"))
        if raw_url.startswith("cloudinary://"):
            parsed = urllib.parse.urlparse(raw_url)
            cloud_name = cloud_name or clean(parsed.hostname)
            api_key = api_key or clean(urllib.parse.unquote(parsed.username or ""))
            api_secret = api_secret or clean(urllib.parse.unquote(parsed.password or ""))
    return cloud_name, api_key, api_secret


def missing_cloudinary_vars():
    cloud_name, api_key, api_secret = get_cloudinary_creds()
    missing = []
    if not cloud_name:
        missing.append("CLOUDINARY_CLOUD_NAME")
    if not api_key:
        missing.append("CLOUDINARY_API_KEY")
    if not api_secret:
        missing.append("CLOUDINARY_API_SECRET")
    return missing


def has_cloudinary():
    return all(get_cloudinary_creds())


def is_valid_magic_bytes(buf: bytes, mime: str) -> bool:
    if mime == "image/jpeg":
        return len(buf) >= 3 and buf[:3] == b"\xff\xd8\xff"
    if mime == "image/png":
        return len(buf) >= 4 and buf[:4] == b"\x89PNG"
    if mime == "image/webp":
        return len(buf) >= 12 and buf[:4] == b"RIFF" and buf[8:12] == b"WEBP"
    if mime == "image/gif":
        return len(buf) >= 6 and buf[:6] in (b"GIF87a", b"GIF89a")
    if mime in ("video/mp4", "video/quicktime"):
        return len(buf) >= 12 and buf[4:8] == b"ftyp"
    if mime == "video/webm":
        return len(buf) >= 4 and buf[:4] == b"\x1a\x45\xdf\xa3"
    return False


def upload_to_cloudinary(buf: bytes, mime: str, folder: str, filename: str, resource_type: str = "image"):
    cloud_name, api_key, api_secret = get_cloudinary_creds()
    timestamp = str(int(time.time()))
    sig_base = f"folder={folder}&timestamp={timestamp}{api_secret}".encode("utf-8")
    signature = hashlib.sha1(sig_base).hexdigest()
    ext = MIME_EXT_MAP.get(mime, "bin")
    safe_name = re.sub(r"[^a-zA-Z0-9_-]", "", str(filename or "media"))[:28] or "media"
    boundary = f"----SHINEBoundary{secrets.token_hex(8)}"

    def field(name, value):
        return (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{name}"\r\n\r\n'
            f"{value}\r\n"
        ).encode("utf-8")

    body = b"".join([
        field("api_key", api_key),
        field("timestamp", timestamp),
        field("folder", folder),
        field("signature", signature),
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{safe_name}.{ext}"\r\n'
            f"Content-Type: {mime}\r\n\r\n"
        ).encode("utf-8"),
        buf,
        f"\r\n--{boundary}--\r\n".encode("utf-8"),
    ])

    url = f"https://api.cloudinary.com/v1_1/{urllib.parse.quote(cloud_name)}/{resource_type}/upload"
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        err_msg = f"Cloudinary HTTP {exc.code}"
        try:
            payload = json.loads(exc.read().decode("utf-8"))
            if isinstance(payload, dict) and payload.get("error", {}).get("message"):
                err_msg = f"Cloudinary error: {payload['error']['message']}"
        except Exception:
            pass
        raise RuntimeError(err_msg) from exc
    if not data.get("secure_url"):
        raise RuntimeError(data.get("error", {}).get("message", "Cloudinary upload failed."))
    pid = str(data.get("public_id", ""))
    return {
        "url": str(data["secure_url"]),
        "publicId": pid if CLOUDINARY_PUBLIC_ID_RE.match(pid) else None,
        "sizeBytes": len(buf),
    }


def get_variant(product, color_name):
    variants = product.color_variants if isinstance(product.color_variants, list) else []
    if not variants:
        return None
    needle = str(color_name or "").strip().lower()
    if needle:
        match = next((v for v in variants if str(v.get("name", "")).strip().lower() == needle), None)
        if match:
            return match
    return next((v for v in variants if v.get("isDefault")), variants[0])
