# usercue for Python

A small Python client for the [UserCue API](../../docs/api.md). It needs Python 3.9 or later and uses only the standard library. Each helper sends the request the API guide describes and returns the JSON the API sends back, as plain dicts and lists.

> [!WARNING]
> An API key can do everything its permissions allow. Keep it out of source control and out of anything you hand to other people.

## Install

The package is not on PyPI yet. Install it from a checkout of this repository:

```sh
pip install ./usercue/sdks/python
```

Or straight from GitHub:

```sh
pip install "git+https://github.com/Paddlewheel-Inc/usercue.git#subdirectory=sdks/python"
```

## Quick start

```python
import os

from usercue import UserCue

usercue = UserCue("https://feedback.example.com", os.environ["USERCUE_API_KEY"])

me = usercue.me()
top = usercue.posts.list(board="feature-requests", sort="top", limit=20)
post = usercue.posts.create("feature-requests", "Dark mode", "Please add a dark theme.")
usercue.posts.update(post["id"], status="planned")
```

| Argument | Default | What it does |
| --- | --- | --- |
| `base_url` | | Your workspace address. A trailing `/api/v1` is fine |
| `api_key` | | A key from **Settings → API keys**, starting with `uc_` |
| `timeout` | `30.0` | Seconds to wait for the connection and for each read. A slow reply can take longer in total |
| `retries` | `2` | Extra attempts for requests that are safe to repeat |
| `retry_delay` | `0.5` | First wait in seconds between attempts when the reply has no `Retry-After`. It doubles each time |
| `transport` | `urllib_transport` | A function that takes a `Request` and returns a `Response`, for tests or proxies |

## Helpers

Every path is under `/api/v1`. The permission column is what the key needs, as listed in the [API guide](../../docs/api.md). Arguments are snake_case and are sent under the API's own names, so `tag_mode` becomes `tagMode`. Replies keep the API's field names, so a post has `post["voteCount"]`.

| Helper | Request | Permission |
| --- | --- | --- |
| `me()` | `GET /me` | none |
| `posts.list(**filters)` | `GET /posts` | none |
| `posts.iterate(page_size=100, offset=0, **filters)` | `GET /posts`, page by page | none |
| `posts.get(post_id)` | `GET /posts/:id` | none |
| `posts.create(board, title, body, fields=, tag_ids=, visibility=, role_ids=)` | `POST /posts` | none, or `manage_posts` for a `visibility` other than `public` |
| `posts.update(post_id, **changes)` | `PATCH /posts/:id` | `change_post_status` or `manage_posts` |
| `posts.delete(post_id, reason=None)` | `DELETE /posts/:id` | `delete_posts`. A reason is sent to the author as a private message |
| `posts.delete_comment(post_id, comment_id)` | `DELETE /posts/:id/comments/:commentId` | `delete_posts` |
| `posts.pin(post_id, pinned=True)` | `POST /posts/:id/pin` | `manage_posts` |
| `posts.archive(post_id, archived=True)` | `POST /posts/:id/archive` | `manage_posts` |
| `posts.merge(post_id, target_id)` | `POST /posts/:id/merge` | `manage_posts` |
| `posts.get_follow(post_id)` | `GET /posts/:id/follow` | none |
| `posts.follow(post_id)`, `posts.unfollow(post_id)` | `POST`, `DELETE /posts/:id/follow` | none |
| `posts.similar(q)` | `GET /posts/similar?q=` | none |
| `posts.authors(board=)` | `GET /posts/authors` | none |
| `posts.get_visibility(post_id)` | `GET /posts/:id/visibility` | `manage_posts` |
| `posts.set_visibility(post_id, visibility, role_ids=)` | `PUT /posts/:id/visibility` | `manage_posts` |
| `posts.progress(post_id)` | `GET /posts/:id/progress` | none |
| `boards.list()` | `GET /boards` | none |
| `boards.form(slug)` | `GET /boards/:slug/form` | none |
| `boards.roles()` | `GET /boards/roles` | `dashboard` |
| `boards.set_guidelines(slug, guidelines)` | `PUT /boards/:slug/guidelines` | `manage_boards` |
| `boards.set_visibility(slug, visibility, role_ids=)` | `PUT /boards/:slug/visibility` | `manage_boards` |
| `tags.list()` | `GET /tags` | none |
| `workflow.list()` | `GET /workflow` | none |
| `workflow.create(name, icon, color, category, private=, roadmap=, description=)` | `POST /workflow` | `manage_settings` |
| `workflow.update(status_id, name, icon, color, private=, roadmap=, description=)` | `PATCH /workflow/:id` | `manage_settings` |
| `workflow.roadmap()` | `GET /workflow/roadmap` | none |
| `workflow.set_roadmap(title, intro)` | `PUT /workflow/roadmap` | `manage_settings` |
| `changelog.list()` | `GET /changelog` | none |
| `tasks.list(**filters)` | `GET /tasks` | `dashboard` |
| `tasks.iterate(page_size=200, offset=0, **filters)` | `GET /tasks`, page by page | `dashboard` |
| `tasks.counts(**filters)` | `GET /tasks/counts` | `dashboard` |
| `tasks.create(title, description=, manager_id=, parent_id=, member_ids=, status=, priority=, due_date=)` | `POST /tasks` | `dashboard` |
| `tasks.update(task_id, **changes)` | `PATCH /tasks/:id` | `dashboard` |
| `tasks.add_blocker(task_id, blocker_id)` | `PUT /tasks/:id/blockers/:blockerId` | `dashboard` |
| `tasks.add_member(task_id, user_id)` | `PUT /tasks/:id/members/:userId` | `dashboard` |
| `reports.create(post_id, reason, comment_id=, details=)` | `POST /reports` | none |
| `reports.list()` | `GET /reports` | `dashboard` and `manage_posts` |
| `reports.count()` | `GET /reports/count` | `dashboard` and `manage_posts` |
| `reports.resolve(post_id, action, comment_id=)` | `POST /reports/resolve` | `dashboard` and `manage_posts`. `delete` also needs `delete_posts`, and `suspend` needs `manage_users` |

`posts.list` takes every filter in the API guide: `board`, `status`, `q`, `tag` (one id or a list of up to eight), `tag_mode`, `assignee`, `author`, `created_after`, `created_before`, `min_votes`, `sort`, `archived`, `private_status`, `visibility`, `limit`, and `offset`. Dates can be strings like `"2026-01-31"` or `datetime.date` objects. `tasks.list` and `tasks.counts` take `person`, `status`, `priority`, `q`, `title`, and `subtasks` (`False` for top-level tasks only).

`posts.update` and `tasks.update` only send the arguments you pass. Passing `None` sends `null`, which clears `assignee_id`, `private_status`, `impact`, `effort`, `manager_id`, or `parent_id`:

```python
usercue.posts.update(12, status="planned", assignee_id=None)
usercue.tasks.update(40, due_date="", health="")
```

For anything else, call `request`. It adds `/api/v1`, the key, and JSON handling:

```python
links = usercue.request("GET", f"/posts/{post['id']}/github")
usercue.request("PUT", "/staff-page/settings", body={"enabled": True})
```

`request(method, path, query=None, body=None, retry=None)` returns the parsed JSON, the text for other content types, or `None` for an empty reply.

## Pagination

`posts.iterate` and `tasks.iterate` walk `limit` and `offset` for you and stop at the first short page. Posts use pages of 100 and tasks pages of 200, the most each list allows.

```python
for post in usercue.posts.iterate(board="feature-requests", status="planned"):
    print(post["id"], post["title"])
```

`paginate` does the same for any function that takes `limit` and `offset` keyword arguments, including the list helpers themselves:

```python
from functools import partial

from usercue import paginate

for post in paginate(partial(usercue.posts.list, sort="new"), page_size=50):
    print(post["title"])
```

## Errors

A reply outside `2xx` raises `UserCueError`.

| Attribute | Contents |
| --- | --- |
| `status` | The HTTP status, or `0` when no reply arrived |
| `message` | The API's `error` text, or the status when there is none. Also `str(error)` |
| `code` | The API's `code` when it sends one, such as `vote_limit`. `timeout` or `network_error` when no reply arrived |
| `body` | The parsed reply |
| `retry_after` | Seconds from the `Retry-After` header, or `None` |
| `method`, `url` | The request that failed |

```python
from usercue import UserCueError

try:
    usercue.posts.delete(12)
except UserCueError as error:
    if error.status != 403:
        raise
    print("This key needs the delete_posts permission.")
```

## Retries and timeouts

`GET`, `PUT`, and `DELETE` requests are repeated up to `retries` times after a network failure, a timeout, or a `408`, `425`, `429`, or `5xx` reply. That is the same list UserCue uses when it retries webhook deliveries. The client waits as long as `Retry-After` says, or `retry_delay` doubled on each attempt when there is no header. When `Retry-After` asks for more than a minute, the error is raised at once with `retry_after` set, so you can decide what to do.

`POST` and `PATCH` requests are never repeated, because the first one may have gone through. Pass `retry=True` to `request` when you know a repeat is safe, such as an import batch that sends the same `importId` and `offset` (see Importing feedback in the API guide).

The default transport uses `urllib`. When the server redirects to another address, it drops the `Authorization` header so the key is not sent there.

## Webhooks

`verify_webhook(secret, headers, raw_body, tolerance=300, now=None)` checks the `X-UserCue-Signature` header the way the server signs it: an HMAC-SHA256 of `{timestamp}.{raw_body}` with the whole signing secret, `whsec_` included. It also refuses an `X-UserCue-Timestamp` more than five minutes away from the current time, and compares in constant time.

`headers` can be any mapping with `items()`, such as a dict or a framework's request headers. Pass the body exactly as it arrived, as bytes or text. JSON that has been parsed and turned back into text will not match.

```python
import os

from flask import Flask, abort, request

from usercue import verify_webhook

app = Flask(__name__)


@app.post("/usercue")
def usercue_webhook():
    if not verify_webhook(os.environ["USERCUE_WEBHOOK_SECRET"], request.headers, request.get_data()):
        abort(401)
    delivery = request.get_json()
    print(delivery["event"], delivery["data"])
    return "", 204
```

A delivery can arrive twice, so use its `id` to skip repeats.

## Develop

The tests use a fake transport and never touch the network.

```sh
cd sdks/python
python3 -m unittest -v
```

## Publishing

Nothing is published yet. The `Private :: Do Not Upload` classifier in `pyproject.toml` makes PyPI refuse an accidental upload. To publish a release:

1. Choose the licence the package ships under, add a `LICENSE` file to this folder, and declare it in `pyproject.toml`. The repository uses SLI-HR-1.0.
2. Set the version in `pyproject.toml` and `usercue/__init__.py`, and remove the `Private :: Do Not Upload` classifier.
3. Build with `python3 -m build` and check the wheel in `dist`.
4. Upload with `python3 -m twine upload dist/*`.
