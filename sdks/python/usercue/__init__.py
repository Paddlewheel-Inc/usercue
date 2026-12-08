"""Client for the UserCue REST API."""

from .client import UNSET, UserCue
from .errors import UserCueError
from .pagination import paginate
from .transport import Request, Response, Transport, urllib_transport
from .webhooks import verify_webhook

__version__ = "0.1.0"

__all__ = [
    "UNSET",
    "Request",
    "Response",
    "Transport",
    "UserCue",
    "UserCueError",
    "paginate",
    "urllib_transport",
    "verify_webhook",
]
