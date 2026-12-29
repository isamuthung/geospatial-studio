"""Job folder names and request paths.

run_id must match ^[A-Za-z0-9_-]{1,64}$.
Paths in request.json are relative to PLUGIN_JOBS_ROOT and use forward slashes
on every operating system. Filesystem paths use pathlib.
"""

from __future__ import annotations

import re
from pathlib import Path, PurePosixPath

RUN_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def validate_run_id(run_id: str) -> str:
    """Reject a run id before any folder is created."""
    if not isinstance(run_id, str) or RUN_ID_RE.fullmatch(run_id) is None:
        raise ValueError("run_id must match ^[A-Za-z0-9_-]{1,64}$")
    return run_id


def request_relpath(*parts: str) -> str:
    """Serialize a jobs-root-relative path with forward slashes only."""
    if not parts:
        raise ValueError("request path is empty")
    for part in parts:
        if not isinstance(part, str) or part == "":
            raise ValueError("request path has an empty segment")
        if "\\" in part or ":" in part:
            raise ValueError("request path must use forward slashes")
    posix = PurePosixPath(*parts)
    if posix.is_absolute() or ".." in posix.parts:
        raise ValueError("request path must stay inside the jobs root")
    return posix.as_posix()


def run_directory(root: Path, run_id: str) -> Path:
    """Filesystem directory for one run. Does not create it."""
    validate_run_id(run_id)
    base = Path(root).resolve()
    path = (base / run_id).resolve()
    if path != base and base not in path.parents:
        raise ValueError("run folder escapes PLUGIN_JOBS_ROOT")
    return path
