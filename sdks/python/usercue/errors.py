from typing import Any, Optional


class UserCueError(Exception):
    """A request to the UserCue API failed. ``status`` is 0 when no response arrived."""

    def __init__(
        self,
        message: str,
        *,
        status: int,
        method: str,
        url: str,
        code: Optional[str] = None,
        body: Any = None,
        retry_after: Optional[int] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status = status
        self.method = method
        self.url = url
        self.code = code
        self.body = body
        self.retry_after = retry_after

    def __repr__(self) -> str:
        return f"UserCueError(status={self.status}, code={self.code!r}, message={self.message!r})"


def error_message(body: Any, status: int, reason: str) -> str:
    if isinstance(body, dict):
        error = body.get("error")
        if isinstance(error, str) and error:
            return error
        issues = body.get("issues")
        if isinstance(issues, list):
            messages = [
                issue["message"]
                for issue in issues
                if isinstance(issue, dict) and isinstance(issue.get("message"), str)
            ]
            if messages:
                return "; ".join(messages)
    if isinstance(body, str) and body.strip() and not body.lstrip().startswith("<"):
        return body.strip()[:300]
    return f"HTTP {status} {reason}".strip()


def error_code(body: Any) -> Optional[str]:
    if isinstance(body, dict) and isinstance(body.get("code"), str):
        return body["code"]
    return None
