"""Host-side SQLite online backup. Keep seven daily copies outside the container."""
import os
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

os.umask(0o077)
dest = Path("/var/backups/podpilot-trends")
dest.mkdir(mode=0o700, exist_ok=True)
target = dest / (datetime.now(timezone.utc).date().isoformat() + ".sqlite3")
if not target.exists():
    tmp = target.with_suffix(".partial")
    with closing(sqlite3.connect("file:/var/lib/podpilot-trends/trends.sqlite3?mode=ro", uri=True)) as src:
        with closing(sqlite3.connect(tmp)) as copy:
            src.backup(copy)
            if copy.execute("pragma integrity_check").fetchone()[0] != "ok":
                raise RuntimeError("Backup integrity check failed")
    tmp.replace(target)
    for old in sorted(dest.glob("????-??-??.sqlite3"))[:-7]:
        old.unlink()
