import hashlib
import hmac
import re
import time
from typing import Any, Optional, Union

_TIMESTAMP = re.compile(r"[0-9]+")
_SIGNATURE = re.compile(r"sha256=[0-9a-fA-F]{64}")


def _header(headers: Any, name: str) -> str:
    for key, value in headers.items():
        if key.lower() == name:
            if isinstance(value, (list, tuple)):
                value = value[0] if value else ""
            return str(value).strip()
    return ""


def verify_webhook(
    secret: str,
    headers: Any,
    raw_body: Union[bytes, bytearray, str],
    *,
    tolerance: int = 300,
    now: Optional[float] = None,
) -> bool:
    """Check that a webhook delivery came from UserCue.

    ``headers`` is any mapping with ``items()``, such as a dict or a framework's request
    headers. ``raw_body`` must be the body exactly as received, before any JSON parsing.
    """
    timestamp = _header(headers, "x-usercue-timestamp")
    signature = _header(headers, "x-usercue-signature")
    if not secret or not _TIMESTAMP.fullmatch(timestamp):
        return False
    current = time.time() if now is None else now
    if abs(int(current) - int(timestamp)) > tolerance:
        return False
    if not _SIGNATURE.fullmatch(signature):
        return False
    body = raw_body.encode("utf-8") if isinstance(raw_body, str) else bytes(raw_body)
    digest = hmac.new(
        secret.encode("utf-8"), timestamp.encode("ascii") + b"." + body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(f"sha256={digest}".encode("ascii"), signature.lower().encode("ascii"))
