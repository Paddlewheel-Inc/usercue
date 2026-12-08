from typing import Callable, Iterator, Sequence, TypeVar

T = TypeVar("T")


def paginate(
    fetch_page: Callable[..., Sequence[T]], *, page_size: int = 50, offset: int = 0
) -> Iterator[T]:
    """Yield every item of a limit and offset list.

    ``fetch_page`` is called with ``limit=`` and ``offset=`` keyword arguments, so list
    methods such as ``client.posts.list`` can be passed directly.
    """
    if not isinstance(page_size, int) or page_size < 1:
        raise ValueError("page_size must be a whole number above zero.")
    while True:
        items = fetch_page(limit=page_size, offset=offset)
        yield from items
        if len(items) < page_size:
            return
        offset += len(items)
