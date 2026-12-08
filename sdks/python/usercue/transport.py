import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from email.message import Message as HTTPMessage
from typing import IO, Callable, Dict, Optional


@dataclass(frozen=True)
class Request:
    method: str
    url: str
    headers: Dict[str, str]
    body: Optional[bytes]
    timeout: float


@dataclass(frozen=True)
class Response:
    status: int
    headers: Dict[str, str] = field(default_factory=dict)
    body: bytes = b""
    reason: str = ""

    def header(self, name: str) -> Optional[str]:
        wanted = name.lower()
        for key, value in self.headers.items():
            if key.lower() == wanted:
                return value
        return None


Transport = Callable[[Request], Response]


def _origin(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}".lower()


class _StripKeyAcrossOrigins(urllib.request.HTTPRedirectHandler):
    def redirect_request(
        self,
        req: urllib.request.Request,
        fp: IO[bytes],
        code: int,
        msg: str,
        headers: HTTPMessage,
        newurl: str,
    ) -> Optional[urllib.request.Request]:
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None and _origin(new.full_url) != _origin(req.full_url):
            new.remove_header("Authorization")
        return new


_opener = urllib.request.build_opener(_StripKeyAcrossOrigins)


def urllib_transport(request: Request) -> Response:
    """Send a request with the standard library. Network failures raise ``OSError``."""
    outgoing = urllib.request.Request(
        request.url, data=request.body, headers=request.headers, method=request.method
    )
    try:
        with _opener.open(outgoing, timeout=request.timeout) as reply:
            return Response(
                status=reply.status,
                headers=dict(reply.headers.items()),
                body=reply.read(),
                reason=reply.reason or "",
            )
    except urllib.error.HTTPError as error:
        try:
            body = error.read()
        finally:
            error.close()
        return Response(
            status=error.code,
            headers=dict(error.headers.items()) if error.headers else {},
            body=body,
            reason=str(error.reason or ""),
        )
