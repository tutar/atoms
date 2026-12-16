"""Runs inside the Demo, rooted at /workspace/app."""
import json
import os
import stat
import sys

path = sys.argv[1]
if not path:
    files = []
    for root, dirs, names, fd in os.fwalk("."):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in {
            "node_modules", "__pycache__", "dist", "build", "venv"
        })
        for name in sorted(names):
            if name.startswith(".") or not stat.S_ISREG(os.stat(name, dir_fd=fd, follow_symlinks=False).st_mode):
                continue
            files.append(os.path.relpath(os.path.join(root, name)))
            if len(files) == 1000:
                break
        if len(files) == 1000:
            break
    print(json.dumps(files))
else:
    # Walk by descriptor so concurrent edits cannot redirect reads via symlinks.
    fd = os.open(".", os.O_DIRECTORY)
    for part in path.split("/"):
        if not part or part.startswith("."):
            raise ValueError("invalid path")
        fd = os.open(part, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        raise ValueError("not a file")
    with os.fdopen(fd, "rb") as source:
        data = source.read(262145)
    if len(data) > 262144 or b"\x00" in data:
        raise ValueError("unsupported file")
    print(json.dumps(data.decode(), ensure_ascii=False))
