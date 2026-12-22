"""Alias `api` package directly to `server` module so `patch.object(api, ...)` works seamlessly."""
import sys
import server

server.__path__ = __path__  # type: ignore[attr-defined]
sys.modules[__name__] = server
