import http.client
import json
import math
import socket
import time
import urllib.parse
from datetime import date, datetime
from email.utils import parsedate_to_datetime
from typing import Any, Callable, Dict, Iterator, List, Mapping, Optional, Sequence, TypeVar, Union

from .errors import UserCueError, error_code, error_message
from .pagination import paginate
from .transport import Request, Response, Transport, urllib_transport

T = TypeVar("T")
JSON = Dict[str, Any]
Post = Dict[str, Any]
Task = Dict[str, Any]

API_PREFIX = "/api/v1"
IDEMPOTENT_METHODS = frozenset({"GET", "HEAD", "OPTIONS", "PUT", "DELETE"})
RETRY_STATUSES = frozenset({408, 425, 429})
MAX_RETRY_WAIT = 60.0


class _Unset:
    def __repr__(self) -> str:
        return "UNSET"

    def __bool__(self) -> bool:
        return False


UNSET: Any = _Unset()


def _query_value(value: Any) -> Optional[str]:
    if value is None or value is UNSET:
        return None
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, datetime):
        value = value.date()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (list, tuple, set, frozenset)):
        items = [str(item) for item in value]
        return ",".join(items) if items else None
    return str(value)


def encode_query(query: Optional[Mapping[str, Any]]) -> str:
    if not query:
        return ""
    pairs = []
    for key, value in query.items():
        encoded = _query_value(value)
        if encoded is not None:
            pairs.append((key, encoded))
    return f"?{urllib.parse.urlencode(pairs)}" if pairs else ""


def parse_retry_after(value: Optional[str], now: Optional[float] = None) -> Optional[int]:
    if not value:
        return None
    value = value.strip()
    if value.isascii() and value.isdigit():
        return int(value)
    try:
        when = parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    if when is None:
        return None
    current = time.time() if now is None else now
    return max(0, math.ceil(when.timestamp() - current))


def _compact(pairs: Mapping[str, Any], *, drop_none: bool = False) -> JSON:
    return {
        key: _json_value(value)
        for key, value in pairs.items()
        if value is not UNSET and not (drop_none and value is None)
    }


def _json_value(value: Any) -> Any:
    if isinstance(value, datetime):
        value = value.date()
    if isinstance(value, date):
        return value.isoformat()
    return value


def _segment(value: Union[str, int]) -> str:
    return urllib.parse.quote(str(value), safe="")


def _parse_body(response: Response) -> Any:
    if not response.body:
        return None
    text = response.body.decode("utf-8", errors="replace")
    if "json" not in (response.header("content-type") or ""):
        return text
    try:
        return json.loads(text)
    except ValueError:
        return text


def _is_timeout(error: BaseException) -> bool:
    if isinstance(error, (socket.timeout, TimeoutError)):
        return True
    reason = getattr(error, "reason", None)
    return isinstance(reason, (socket.timeout, TimeoutError))


class UserCue:
    """Client for the UserCue REST API."""

    def __init__(
        self,
        base_url: str,
        api_key: str,
        *,
        timeout: float = 30.0,
        retries: int = 2,
        retry_delay: float = 0.5,
        transport: Optional[Transport] = None,
    ) -> None:
        if not base_url:
            raise ValueError("UserCue needs a base_url.")
        if not api_key:
            raise ValueError("UserCue needs an api_key.")
        base = base_url.strip().rstrip("/")
        if base.endswith(API_PREFIX):
            base = base[: -len(API_PREFIX)]
        parts = urllib.parse.urlsplit(base)
        if parts.scheme not in ("http", "https") or not parts.netloc:
            raise ValueError("base_url must be an absolute URL, such as https://feedback.example.com.")
        self.base_url = base
        self._api_key = api_key
        self._timeout = timeout
        self._retries = max(0, int(retries))
        self._retry_delay = max(0.0, retry_delay)
        self._transport: Transport = transport or urllib_transport
        self._sleep: Callable[[float], None] = time.sleep
        self.posts = Posts(self)
        self.boards = Boards(self)
        self.tags = Tags(self)
        self.workflow = Workflow(self)
        self.changelog = Changelog(self)
        self.tasks = Tasks(self)
        self.reports = Reports(self)

    def __repr__(self) -> str:
        return f"UserCue(base_url={self.base_url!r})"

    def me(self) -> JSON:
        return self.request("GET", "/me")

    def paginate(
        self, fetch_page: Callable[..., Sequence[T]], *, page_size: int = 50, offset: int = 0
    ) -> Iterator[T]:
        return paginate(fetch_page, page_size=page_size, offset=offset)

    def url(self, path: str, query: Optional[Mapping[str, Any]] = None) -> str:
        clean = path if path.startswith("/") else f"/{path}"
        if not (clean == API_PREFIX or clean.startswith(f"{API_PREFIX}/")):
            clean = f"{API_PREFIX}{clean}"
        return f"{self.base_url}{clean}{encode_query(query)}"

    def request(
        self,
        method: str,
        path: str,
        *,
        query: Optional[Mapping[str, Any]] = None,
        body: Any = None,
        retry: Optional[bool] = None,
    ) -> Any:
        """Send a request to ``/api/v1`` and return the parsed JSON reply."""
        verb = method.upper()
        url = self.url(path, query)
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Accept": "application/json",
            "User-Agent": "usercue-python",
        }
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        can_repeat = verb in IDEMPOTENT_METHODS if retry is None else retry
        outgoing = Request(verb, url, headers, data, self._timeout)

        attempt = 0
        while True:
            may_retry = can_repeat and attempt < self._retries
            backoff = self._retry_delay * (2**attempt)
            attempt += 1
            try:
                response = self._transport(outgoing)
            except (OSError, http.client.HTTPException) as error:
                if may_retry:
                    self._sleep(backoff)
                    continue
                timed_out = _is_timeout(error)
                message = (
                    f"UserCue did not answer within {self._timeout:g} seconds."
                    if timed_out
                    else f"Could not reach UserCue: {getattr(error, 'reason', None) or error}"
                )
                raise UserCueError(
                    message,
                    status=0,
                    method=verb,
                    url=url,
                    code="timeout" if timed_out else "network_error",
                ) from error

            payload = _parse_body(response)
            if 200 <= response.status < 300:
                return payload

            retry_after = parse_retry_after(response.header("retry-after"))
            wait = backoff if retry_after is None else float(retry_after)
            should_retry = response.status in RETRY_STATUSES or response.status >= 500
            if may_retry and should_retry and wait <= MAX_RETRY_WAIT:
                self._sleep(wait)
                continue
            raise UserCueError(
                error_message(payload, response.status, response.reason),
                status=response.status,
                method=verb,
                url=url,
                code=error_code(payload),
                body=payload,
                retry_after=retry_after,
            )


class _Resource:
    def __init__(self, client: UserCue) -> None:
        self._client = client


class Posts(_Resource):
    def list(
        self,
        *,
        board: Optional[str] = None,
        status: Optional[str] = None,
        q: Optional[str] = None,
        tag: Union[int, Sequence[int], None] = None,
        tag_mode: Optional[str] = None,
        assignee: Union[int, str, None] = None,
        author: Union[int, str, None] = None,
        created_after: Union[str, date, None] = None,
        created_before: Union[str, date, None] = None,
        min_votes: Optional[int] = None,
        sort: Optional[str] = None,
        archived: Optional[str] = None,
        private_status: Optional[str] = None,
        visibility: Optional[str] = None,
        limit: Optional[int] = None,
        offset: Optional[int] = None,
    ) -> List[Post]:
        query = {
            "board": board,
            "status": status,
            "q": q,
            "tag": tag,
            "tagMode": tag_mode,
            "assignee": assignee,
            "author": author,
            "createdAfter": created_after,
            "createdBefore": created_before,
            "minVotes": min_votes,
            "sort": sort,
            "archived": archived,
            "privateStatus": private_status,
            "visibility": visibility,
            "limit": limit,
            "offset": offset,
        }
        return self._client.request("GET", "/posts", query=query)

    def iterate(self, *, page_size: int = 100, offset: int = 0, **filters: Any) -> Iterator[Post]:
        """Yield every post that matches the filters, one page at a time."""
        return paginate(
            lambda limit, offset: self.list(limit=limit, offset=offset, **filters),
            page_size=page_size,
            offset=offset,
        )

    def get(self, post_id: int) -> Post:
        return self._client.request("GET", f"/posts/{_segment(post_id)}")

    def create(
        self,
        board: str,
        title: Optional[str] = None,
        body: Optional[str] = None,
        *,
        fields: Optional[Mapping[str, Any]] = None,
        tag_ids: Optional[Sequence[int]] = None,
        visibility: Optional[str] = None,
        role_ids: Optional[Sequence[int]] = None,
    ) -> Post:
        payload = _compact(
            {
                "board": board,
                "title": title,
                "body": body,
                "fields": None if fields is None else {str(k): v for k, v in fields.items()},
                "tagIds": None if tag_ids is None else list(tag_ids),
                "visibility": visibility,
                "roleIds": None if role_ids is None else list(role_ids),
            },
            drop_none=True,
        )
        return self._client.request("POST", "/posts", body=payload)

    def update(
        self,
        post_id: int,
        *,
        board: str = UNSET,
        status: str = UNSET,
        private_status: Optional[str] = UNSET,
        title: str = UNSET,
        body: str = UNSET,
        assignee_id: Optional[int] = UNSET,
        tag_ids: Sequence[int] = UNSET,
        impact: Optional[int] = UNSET,
        effort: Optional[int] = UNSET,
    ) -> Post:
        """Change a post. Arguments left out are not sent; ``None`` sends ``null``."""
        payload = _compact(
            {
                "board": board,
                "status": status,
                "privateStatus": private_status,
                "title": title,
                "body": body,
                "assigneeId": assignee_id,
                "tagIds": tag_ids if tag_ids is UNSET else list(tag_ids),
                "impact": impact,
                "effort": effort,
            }
        )
        return self._client.request("PATCH", f"/posts/{_segment(post_id)}", body=payload)

    def delete(self, post_id: int, *, reason: Optional[str] = None) -> JSON:
        """Delete a post. A ``reason`` is sent to the author as a private message."""
        query = {"reason": reason} if reason else None
        return self._client.request("DELETE", f"/posts/{_segment(post_id)}", query=query)

    def delete_comment(self, post_id: int, comment_id: int) -> JSON:
        path = f"/posts/{_segment(post_id)}/comments/{_segment(comment_id)}"
        return self._client.request("DELETE", path)

    def pin(self, post_id: int, pinned: bool = True) -> JSON:
        path = f"/posts/{_segment(post_id)}/pin"
        return self._client.request("POST", path, body={"pinned": pinned})

    def archive(self, post_id: int, archived: bool = True) -> JSON:
        path = f"/posts/{_segment(post_id)}/archive"
        return self._client.request("POST", path, body={"archived": archived})

    def merge(self, post_id: int, target_id: int) -> JSON:
        path = f"/posts/{_segment(post_id)}/merge"
        return self._client.request("POST", path, body={"targetId": target_id})

    def get_follow(self, post_id: int) -> JSON:
        return self._client.request("GET", f"/posts/{_segment(post_id)}/follow")

    def follow(self, post_id: int) -> JSON:
        return self._client.request("POST", f"/posts/{_segment(post_id)}/follow")

    def unfollow(self, post_id: int) -> JSON:
        return self._client.request("DELETE", f"/posts/{_segment(post_id)}/follow")

    def similar(self, q: str) -> JSON:
        return self._client.request("GET", "/posts/similar", query={"q": q})

    def authors(self, *, board: Optional[str] = None) -> List[JSON]:
        return self._client.request("GET", "/posts/authors", query={"board": board})

    def get_visibility(self, post_id: int) -> JSON:
        return self._client.request("GET", f"/posts/{_segment(post_id)}/visibility")

    def set_visibility(
        self, post_id: int, visibility: str, role_ids: Optional[Sequence[int]] = None
    ) -> JSON:
        payload = _compact(
            {"visibility": visibility, "roleIds": None if role_ids is None else list(role_ids)},
            drop_none=True,
        )
        return self._client.request("PUT", f"/posts/{_segment(post_id)}/visibility", body=payload)

    def progress(self, post_id: int) -> JSON:
        return self._client.request("GET", f"/posts/{_segment(post_id)}/progress")


class Boards(_Resource):
    def list(self) -> List[JSON]:
        return self._client.request("GET", "/boards")

    def form(self, slug: str) -> JSON:
        return self._client.request("GET", f"/boards/{_segment(slug)}/form")

    def roles(self) -> List[JSON]:
        return self._client.request("GET", "/boards/roles")

    def set_guidelines(self, slug: str, guidelines: str) -> JSON:
        path = f"/boards/{_segment(slug)}/guidelines"
        return self._client.request("PUT", path, body={"guidelines": guidelines})

    def set_visibility(
        self, slug: str, visibility: str, role_ids: Optional[Sequence[int]] = None
    ) -> JSON:
        payload = _compact(
            {"visibility": visibility, "roleIds": None if role_ids is None else list(role_ids)},
            drop_none=True,
        )
        return self._client.request("PUT", f"/boards/{_segment(slug)}/visibility", body=payload)


class Tags(_Resource):
    def list(self) -> List[JSON]:
        return self._client.request("GET", "/tags")


class Workflow(_Resource):
    def list(self) -> List[JSON]:
        return self._client.request("GET", "/workflow")

    def create(
        self,
        name: str,
        icon: str,
        color: str,
        category: str,
        *,
        private: Optional[bool] = None,
        roadmap: Optional[bool] = None,
        description: Optional[str] = None,
    ) -> JSON:
        payload = _compact(
            {
                "name": name,
                "icon": icon,
                "color": color,
                "category": category,
                "private": private,
                "roadmap": roadmap,
                "description": description,
            },
            drop_none=True,
        )
        return self._client.request("POST", "/workflow", body=payload)

    def update(
        self,
        status_id: str,
        name: str,
        icon: str,
        color: str,
        *,
        private: Optional[bool] = None,
        roadmap: Optional[bool] = None,
        description: Optional[str] = None,
    ) -> JSON:
        payload = _compact(
            {
                "name": name,
                "icon": icon,
                "color": color,
                "private": private,
                "roadmap": roadmap,
                "description": description,
            },
            drop_none=True,
        )
        return self._client.request("PATCH", f"/workflow/{_segment(status_id)}", body=payload)

    def roadmap(self) -> JSON:
        return self._client.request("GET", "/workflow/roadmap")

    def set_roadmap(self, title: str, intro: str) -> JSON:
        body = {"title": title, "intro": intro}
        return self._client.request("PUT", "/workflow/roadmap", body=body)


class Changelog(_Resource):
    def list(self) -> JSON:
        return self._client.request("GET", "/changelog")


class Tasks(_Resource):
    @staticmethod
    def _filters(
        person: Union[int, str, None],
        status: Optional[str],
        priority: Optional[str],
        q: Optional[str],
        title: Optional[str],
        subtasks: Optional[bool],
    ) -> JSON:
        return {
            "person": person,
            "status": status,
            "priority": priority,
            "q": q,
            "title": title,
            "subtasks": subtasks,
        }

    def list(
        self,
        *,
        person: Union[int, str, None] = None,
        status: Optional[str] = None,
        priority: Optional[str] = None,
        q: Optional[str] = None,
        title: Optional[str] = None,
        subtasks: Optional[bool] = None,
        limit: Optional[int] = None,
        offset: Optional[int] = None,
    ) -> List[Task]:
        query = self._filters(person, status, priority, q, title, subtasks)
        query.update({"limit": limit, "offset": offset})
        return self._client.request("GET", "/tasks", query=query)

    def iterate(self, *, page_size: int = 200, offset: int = 0, **filters: Any) -> Iterator[Task]:
        """Yield every task that matches the filters, one page at a time."""
        return paginate(
            lambda limit, offset: self.list(limit=limit, offset=offset, **filters),
            page_size=page_size,
            offset=offset,
        )

    def counts(
        self,
        *,
        person: Union[int, str, None] = None,
        status: Optional[str] = None,
        priority: Optional[str] = None,
        q: Optional[str] = None,
        title: Optional[str] = None,
        subtasks: Optional[bool] = None,
    ) -> JSON:
        query = self._filters(person, status, priority, q, title, subtasks)
        return self._client.request("GET", "/tasks/counts", query=query)

    def create(
        self,
        title: str,
        *,
        description: Optional[str] = None,
        manager_id: Optional[int] = None,
        parent_id: Optional[int] = None,
        member_ids: Optional[Sequence[int]] = None,
        status: Optional[str] = None,
        priority: Optional[str] = None,
        due_date: Union[str, date, None] = None,
    ) -> Task:
        payload = _compact(
            {
                "title": title,
                "description": description,
                "managerId": manager_id,
                "parentId": parent_id,
                "memberIds": None if member_ids is None else list(member_ids),
                "status": status,
                "priority": priority,
                "dueDate": due_date,
            },
            drop_none=True,
        )
        return self._client.request("POST", "/tasks", body=payload)

    def update(
        self,
        task_id: int,
        *,
        title: str = UNSET,
        description: str = UNSET,
        manager_id: Optional[int] = UNSET,
        parent_id: Optional[int] = UNSET,
        status: str = UNSET,
        priority: str = UNSET,
        due_date: Union[str, date] = UNSET,
        health: str = UNSET,
        blocked_reason: str = UNSET,
    ) -> Task:
        """Change a task. Arguments left out are not sent; ``None`` sends ``null``."""
        payload = _compact(
            {
                "title": title,
                "description": description,
                "managerId": manager_id,
                "parentId": parent_id,
                "status": status,
                "priority": priority,
                "dueDate": due_date,
                "health": health,
                "blockedReason": blocked_reason,
            }
        )
        return self._client.request("PATCH", f"/tasks/{_segment(task_id)}", body=payload)

    def add_blocker(self, task_id: int, blocker_id: int) -> JSON:
        path = f"/tasks/{_segment(task_id)}/blockers/{_segment(blocker_id)}"
        return self._client.request("PUT", path)

    def add_member(self, task_id: int, user_id: int) -> JSON:
        path = f"/tasks/{_segment(task_id)}/members/{_segment(user_id)}"
        return self._client.request("PUT", path)


class Reports(_Resource):
    def create(
        self,
        post_id: int,
        reason: str,
        *,
        comment_id: Optional[int] = None,
        details: Optional[str] = None,
    ) -> JSON:
        payload = _compact(
            {"postId": post_id, "commentId": comment_id, "reason": reason, "details": details},
            drop_none=True,
        )
        return self._client.request("POST", "/reports", body=payload)

    def list(self) -> List[JSON]:
        return self._client.request("GET", "/reports")

    def count(self) -> JSON:
        return self._client.request("GET", "/reports/count")

    def resolve(self, post_id: int, action: str, *, comment_id: Optional[int] = None) -> JSON:
        payload = _compact(
            {"postId": post_id, "commentId": comment_id, "action": action}, drop_none=True
        )
        return self._client.request("POST", "/reports/resolve", body=payload)
