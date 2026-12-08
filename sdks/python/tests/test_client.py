import io
import json
import socket
import unittest
import urllib.error
import urllib.request
from datetime import date
from email.message import Message
from typing import Any, Dict, List, Optional, Union
from unittest import mock
from urllib.parse import parse_qsl, urlsplit

from usercue import Request, Response, UserCue, UserCueError, paginate, transport
from usercue.client import encode_query, parse_retry_after

Reply = Union[Response, BaseException]


class FakeTransport:
    def __init__(self, *replies: Reply) -> None:
        self.replies: List[Reply] = list(replies)
        self.requests: List[Request] = []

    def __call__(self, request: Request) -> Response:
        self.requests.append(request)
        if not self.replies:
            raise AssertionError("No reply left in the fake transport")
        reply = self.replies.pop(0)
        if isinstance(reply, BaseException):
            raise reply
        return reply

    def query(self, index: int) -> Dict[str, str]:
        return dict(parse_qsl(urlsplit(self.requests[index].url).query))

    def body(self, index: int) -> Any:
        data = self.requests[index].body
        return None if data is None else json.loads(data)


def reply(data: Any, status: int = 200, headers: Optional[Dict[str, str]] = None) -> Response:
    return Response(
        status=status,
        headers={"Content-Type": "application/json", **(headers or {})},
        body=json.dumps(data).encode(),
    )


def make_client(fake: FakeTransport, **options: Any) -> UserCue:
    options.setdefault("retry_delay", 0)
    client = UserCue("https://feedback.example.com", "uc_test", transport=fake, **options)
    client._sleep = lambda seconds: None
    return client


class RequestTest(unittest.TestCase):
    def test_sends_the_key_as_a_bearer_token_to_api_v1(self) -> None:
        fake = FakeTransport(reply({"id": 1, "name": "Ana"}))
        self.assertEqual(make_client(fake).me(), {"id": 1, "name": "Ana"})
        request = fake.requests[0]
        self.assertEqual(request.url, "https://feedback.example.com/api/v1/me")
        self.assertEqual(request.method, "GET")
        self.assertEqual(request.headers["Authorization"], "Bearer uc_test")
        self.assertEqual(request.headers["User-Agent"], "usercue-python")
        self.assertEqual(request.headers["Accept"], "application/json")
        self.assertNotIn("Content-Type", request.headers)
        self.assertIsNone(request.body)
        self.assertEqual(request.timeout, 30.0)

    def test_accepts_a_base_url_that_ends_in_api_v1(self) -> None:
        fake = FakeTransport(reply([]), reply([]))
        client = UserCue("https://feedback.example.com/api/v1/", "uc_x", transport=fake)
        self.assertEqual(client.base_url, "https://feedback.example.com")
        client.boards.list()
        client.request("GET", "/api/v1/tags")
        self.assertEqual(
            [request.url for request in fake.requests],
            [
                "https://feedback.example.com/api/v1/boards",
                "https://feedback.example.com/api/v1/tags",
            ],
        )

    def test_encodes_json_bodies(self) -> None:
        fake = FakeTransport(reply({"id": 7}, 201))
        created = make_client(fake).posts.create(
            "ideas", "Dark mode", "Please", fields={3: True}, tag_ids=(1, 2)
        )
        self.assertEqual(created, {"id": 7})
        self.assertEqual(fake.requests[0].method, "POST")
        self.assertEqual(fake.requests[0].headers["Content-Type"], "application/json")
        self.assertEqual(
            fake.body(0),
            {
                "board": "ideas",
                "title": "Dark mode",
                "body": "Please",
                "fields": {"3": True},
                "tagIds": [1, 2],
            },
        )

    def test_update_sends_only_what_was_passed(self) -> None:
        fake = FakeTransport(reply({}), reply({}))
        client = make_client(fake)
        client.posts.update(4, status="planned", assignee_id=None, tag_ids=[2])
        client.tasks.update(9, due_date=date(2027, 1, 31), health="")
        self.assertEqual(fake.requests[0].method, "PATCH")
        self.assertEqual(fake.body(0), {"status": "planned", "assigneeId": None, "tagIds": [2]})
        self.assertEqual(fake.body(1), {"dueDate": "2027-01-31", "health": ""})

    def test_sends_roadmap_options(self) -> None:
        page = {"title": "What's next", "intro": "", "custom": True}
        fake = FakeTransport(reply({}), reply(page), reply(page))
        client = make_client(fake)
        client.workflow.update("planned", "Planned", "default", "#0ea5e9", roadmap=False)
        self.assertEqual(client.workflow.roadmap(), page)
        client.workflow.set_roadmap("What's next", "")
        self.assertEqual(
            fake.body(0),
            {"name": "Planned", "icon": "default", "color": "#0ea5e9", "roadmap": False},
        )
        self.assertTrue(fake.requests[1].url.endswith("/api/v1/workflow/roadmap"))
        self.assertEqual(fake.requests[2].method, "PUT")
        self.assertEqual(fake.body(2), {"title": "What's next", "intro": ""})

    def test_sends_a_removal_reason_only_when_one_is_given(self) -> None:
        fake = FakeTransport(reply({"ok": True, "messaged": True}), reply({"ok": True}))
        client = make_client(fake)
        self.assertEqual(
            client.posts.delete(3, reason="Duplicate of #2"), {"ok": True, "messaged": True}
        )
        client.posts.delete(4)
        self.assertEqual(fake.query(0), {"reason": "Duplicate of #2"})
        self.assertEqual(fake.requests[1].url, "https://feedback.example.com/api/v1/posts/4")

    def test_encodes_path_segments(self) -> None:
        fake = FakeTransport(reply({}), reply({"ok": True}))
        client = make_client(fake)
        client.boards.form("feature requests/2")
        client.tasks.add_member(4, 9)
        self.assertEqual(
            fake.requests[0].url,
            "https://feedback.example.com/api/v1/boards/feature%20requests%2F2/form",
        )
        self.assertEqual(fake.requests[1].method, "PUT")
        self.assertEqual(
            fake.requests[1].url, "https://feedback.example.com/api/v1/tasks/4/members/9"
        )

    def test_encodes_list_filters(self) -> None:
        fake = FakeTransport(reply([]), reply([]), reply({}))
        client = make_client(fake)
        client.posts.list(
            board="ideas",
            q="dark mode & more",
            tag=[3, 4],
            tag_mode="all",
            created_after=date(2026, 1, 1),
            min_votes=2,
            sort="trending",
            archived=None,
        )
        client.tasks.list(person="me", status="open", subtasks=False, limit=20)
        client.tasks.counts(priority="high")
        self.assertEqual(
            fake.query(0),
            {
                "board": "ideas",
                "q": "dark mode & more",
                "tag": "3,4",
                "tagMode": "all",
                "createdAfter": "2026-01-01",
                "minVotes": "2",
                "sort": "trending",
            },
        )
        self.assertEqual(
            fake.query(1), {"person": "me", "status": "open", "subtasks": "false", "limit": "20"}
        )
        self.assertEqual(
            fake.requests[2].url, "https://feedback.example.com/api/v1/tasks/counts?priority=high"
        )

    def test_leaves_out_empty_query_values(self) -> None:
        self.assertEqual(encode_query({"a": None, "b": [], "c": True, "d": ""}), "?c=true&d=")
        self.assertEqual(encode_query({}), "")
        self.assertEqual(encode_query(None), "")

    def test_returns_none_for_an_empty_reply(self) -> None:
        fake = FakeTransport(Response(status=204))
        self.assertIsNone(make_client(fake).request("DELETE", "/posts/1/follow"))

    def test_rejects_a_missing_key_or_a_relative_base_url(self) -> None:
        with self.assertRaises(ValueError):
            UserCue("https://feedback.example.com", "")
        with self.assertRaises(ValueError):
            UserCue("/feedback", "uc_x")


class ErrorTest(unittest.TestCase):
    def test_maps_error_bodies(self) -> None:
        fake = FakeTransport(reply({"error": "Forbidden"}, 403))
        with self.assertRaises(UserCueError) as caught:
            make_client(fake).posts.delete(3)
        error = caught.exception
        self.assertEqual(error.status, 403)
        self.assertEqual(str(error), "Forbidden")
        self.assertIsNone(error.code)
        self.assertEqual(error.body, {"error": "Forbidden"})
        self.assertEqual(error.method, "DELETE")
        self.assertEqual(error.url, "https://feedback.example.com/api/v1/posts/3")

    def test_keeps_the_error_code(self) -> None:
        body = {"error": "You are out of votes.", "code": "vote_limit"}
        fake = FakeTransport(reply(body, 409))
        with self.assertRaises(UserCueError) as caught:
            make_client(fake).request("POST", "/posts/1/vote")
        self.assertEqual(caught.exception.status, 409)
        self.assertEqual(caught.exception.code, "vote_limit")

    def test_reads_validation_issues(self) -> None:
        body = {"success": False, "issues": [{"message": "Invalid length"}, {"message": "Bad"}]}
        fake = FakeTransport(reply(body, 400))
        with self.assertRaises(UserCueError) as caught:
            make_client(fake).posts.list(limit=500)
        self.assertEqual(caught.exception.message, "Invalid length; Bad")

    def test_falls_back_to_the_status_for_html_pages(self) -> None:
        page = Response(
            status=502,
            headers={"Content-Type": "text/html"},
            body=b"<html>Bad gateway</html>",
            reason="Bad Gateway",
        )
        with self.assertRaises(UserCueError) as caught:
            make_client(FakeTransport(page), retries=0).me()
        self.assertEqual(caught.exception.status, 502)
        self.assertEqual(caught.exception.message, "HTTP 502 Bad Gateway")

    def test_reports_network_failures_with_status_0(self) -> None:
        cause = urllib.error.URLError(ConnectionRefusedError("refused"))
        with self.assertRaises(UserCueError) as caught:
            make_client(FakeTransport(cause), retries=0).me()
        self.assertEqual(caught.exception.status, 0)
        self.assertEqual(caught.exception.code, "network_error")
        self.assertIs(caught.exception.__cause__, cause)

    def test_reports_timeouts(self) -> None:
        for cause in (socket.timeout("timed out"), urllib.error.URLError(socket.timeout())):
            with self.subTest(cause=cause), self.assertRaises(UserCueError) as caught:
                make_client(FakeTransport(cause), retries=0, timeout=5).me()
            self.assertEqual(caught.exception.code, "timeout")
            self.assertEqual(caught.exception.message, "UserCue did not answer within 5 seconds.")


class RetryTest(unittest.TestCase):
    def test_retries_a_get_after_a_server_error(self) -> None:
        fake = FakeTransport(reply({"error": "Down"}, 503), reply([{"id": 1}]))
        self.assertEqual(make_client(fake).tags.list(), [{"id": 1}])
        self.assertEqual(len(fake.requests), 2)

    def test_waits_for_retry_after_on_429(self) -> None:
        fake = FakeTransport(
            reply({"error": "Too many requests"}, 429, {"Retry-After": "7"}), reply({"open": 2})
        )
        client = make_client(fake)
        waits: List[float] = []
        client._sleep = waits.append
        self.assertEqual(client.reports.count(), {"open": 2})
        self.assertEqual(waits, [7.0])

    def test_backs_off_without_retry_after(self) -> None:
        down = reply({"error": "Down"}, 500)
        fake = FakeTransport(down, down, reply({}))
        client = make_client(fake, retry_delay=0.5)
        waits: List[float] = []
        client._sleep = waits.append
        client.me()
        self.assertEqual(waits, [0.5, 1.0])

    def test_gives_up_when_retry_after_is_too_long(self) -> None:
        fake = FakeTransport(reply({"error": "Too many requests"}, 429, {"Retry-After": "3600"}))
        with self.assertRaises(UserCueError) as caught:
            make_client(fake).me()
        self.assertEqual(caught.exception.status, 429)
        self.assertEqual(caught.exception.retry_after, 3600)
        self.assertEqual(len(fake.requests), 1)

    def test_stops_after_the_retry_budget(self) -> None:
        down = reply({"error": "Internal server error"}, 500)
        fake = FakeTransport(down, down, down, down)
        with self.assertRaises(UserCueError):
            make_client(fake, retries=2).me()
        self.assertEqual(len(fake.requests), 3)

    def test_retries_network_failures_on_idempotent_requests(self) -> None:
        fake = FakeTransport(
            urllib.error.URLError("reset"), socket.timeout("timed out"), reply({"ok": True})
        )
        self.assertEqual(make_client(fake).boards.set_guidelines("ideas", "Be kind"), {"ok": True})
        self.assertEqual([request.method for request in fake.requests], ["PUT", "PUT", "PUT"])

    def test_does_not_retry_client_errors(self) -> None:
        fake = FakeTransport(reply({"error": "Not found"}, 404))
        with self.assertRaises(UserCueError):
            make_client(fake).posts.get(99)
        self.assertEqual(len(fake.requests), 1)

    def test_never_retries_a_post_or_patch_by_default(self) -> None:
        fake = FakeTransport(
            reply({"error": "Down"}, 503),
            reply({"error": "Too many requests"}, 429, {"Retry-After": "0"}),
            urllib.error.URLError("reset"),
        )
        client = make_client(fake)
        with self.assertRaises(UserCueError):
            client.posts.create("ideas", "Hi")
        with self.assertRaises(UserCueError):
            client.reports.create(1, "spam")
        with self.assertRaises(UserCueError):
            client.posts.update(1, status="planned")
        self.assertEqual(len(fake.requests), 3)

    def test_retries_a_post_when_the_caller_says_it_is_safe(self) -> None:
        fake = FakeTransport(reply({"error": "Down"}, 503), reply({"imported": 2}))
        body = {"importId": "batch-1", "offset": 0, "rows": []}
        result = make_client(fake).request(
            "POST", "/integrations/import/posts", body=body, retry=True
        )
        self.assertEqual(result, {"imported": 2})
        self.assertEqual(fake.requests[0].body, fake.requests[1].body)

    def test_parses_retry_after(self) -> None:
        now = 1_796_731_200.0
        self.assertEqual(parse_retry_after("120", now), 120)
        self.assertEqual(parse_retry_after("Tue, 08 Dec 2026 12:00:30 GMT", now), 30)
        self.assertEqual(parse_retry_after("Tue, 08 Dec 2026 11:00:00 GMT", now), 0)
        self.assertIsNone(parse_retry_after("soon", now))
        self.assertIsNone(parse_retry_after(None, now))


class PaginationTest(unittest.TestCase):
    def test_walks_limit_and_offset_until_a_short_page(self) -> None:
        fake = FakeTransport(
            reply([{"id": 1}, {"id": 2}]), reply([{"id": 3}, {"id": 4}]), reply([{"id": 5}])
        )
        posts = make_client(fake).posts.iterate(board="ideas", page_size=2)
        self.assertEqual([post["id"] for post in posts], [1, 2, 3, 4, 5])
        self.assertEqual(
            [fake.query(index) for index in range(3)],
            [
                {"board": "ideas", "limit": "2", "offset": "0"},
                {"board": "ideas", "limit": "2", "offset": "2"},
                {"board": "ideas", "limit": "2", "offset": "4"},
            ],
        )

    def test_stops_on_an_empty_page(self) -> None:
        fake = FakeTransport(reply([{"id": 1}, {"id": 2}]), reply([]))
        tasks = list(make_client(fake).tasks.iterate(page_size=2, offset=10, status="open"))
        self.assertEqual(len(tasks), 2)
        self.assertEqual([fake.query(index)["offset"] for index in range(2)], ["10", "12"])

    def test_uses_the_largest_page_each_list_allows_by_default(self) -> None:
        fake = FakeTransport(reply([]), reply([]))
        client = make_client(fake)
        list(client.posts.iterate())
        list(client.tasks.iterate())
        self.assertEqual([fake.query(index)["limit"] for index in range(2)], ["100", "200"])

    def test_takes_a_list_method_directly(self) -> None:
        fake = FakeTransport(reply([{"id": 1}, {"id": 2}]), reply([{"id": 3}]))
        client = make_client(fake)
        items = list(client.paginate(client.posts.list, page_size=2))
        self.assertEqual([item["id"] for item in items], [1, 2, 3])

    def test_works_with_any_page_function(self) -> None:
        pages = [["a", "b"], ["c"]]
        seen = []

        def fetch_page(limit: int, offset: int) -> List[str]:
            seen.append((limit, offset))
            return pages.pop(0)

        self.assertEqual(list(paginate(fetch_page, page_size=2)), ["a", "b", "c"])
        self.assertEqual(seen, [(2, 0), (2, 2)])

    def test_rejects_a_page_size_below_one(self) -> None:
        with self.assertRaises(ValueError):
            next(paginate(lambda limit, offset: [], page_size=0))


class UrllibTransportTest(unittest.TestCase):
    def request(self) -> Request:
        return Request("GET", "https://feedback.example.com/api/v1/me", {}, None, 3.0)

    def test_turns_http_errors_into_responses(self) -> None:
        headers = Message()
        headers["Content-Type"] = "application/json"
        error = urllib.error.HTTPError(
            "https://feedback.example.com/api/v1/me",
            401,
            "Unauthorized",
            headers,
            io.BytesIO(b'{"error":"Invalid API key"}'),
        )
        with mock.patch.object(transport._opener, "open", side_effect=error) as opened:
            response = transport.urllib_transport(self.request())
        self.assertEqual(opened.call_args.kwargs["timeout"], 3.0)
        self.assertEqual(response.status, 401)
        self.assertEqual(response.header("content-type"), "application/json")
        self.assertEqual(response.body, b'{"error":"Invalid API key"}')

    def test_drops_the_key_on_a_redirect_to_another_origin(self) -> None:
        handler = transport._StripKeyAcrossOrigins()
        original = urllib.request.Request(
            "https://feedback.example.com/api/v1/me",
            headers={"Authorization": "Bearer uc_test"},
        )
        same = handler.redirect_request(
            original, None, 302, "Found", Message(), "https://feedback.example.com/api/v1/me/"
        )
        other = handler.redirect_request(
            original, None, 302, "Found", Message(), "https://elsewhere.example.net/"
        )
        assert same is not None and other is not None
        self.assertEqual(same.get_header("Authorization"), "Bearer uc_test")
        self.assertIsNone(other.get_header("Authorization"))


if __name__ == "__main__":
    unittest.main()
