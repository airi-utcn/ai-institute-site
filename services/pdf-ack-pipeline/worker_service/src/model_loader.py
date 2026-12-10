import logging
from typing import Any, Callable, TypeVar

logger = logging.getLogger(__name__)

T = TypeVar("T")


def load_local_or_download(loader: Callable[..., T], label: str, *args: Any, **kwargs: Any) -> T:
    """Loads a model/tokenizer from local cache first, falling back to downloading once on cache miss."""
    logger.info("Loading %s...", label)
    try:
        return loader(*args, local_files_only=True, **kwargs)
    except Exception:
        logger.info("Downloading %s to cache...", label)
        return loader(*args, local_files_only=False, **kwargs)
