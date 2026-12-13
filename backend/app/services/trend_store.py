"""One shared SQLite file on a persistent local filesystem. No network storage."""
import json
import os
import sqlite3
from contextlib import contextmanager, closing
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

SCHEMA = """
create table if not exists sources(
 source text primary key, attempted text, success text, period text,
 failed integer not null default 0, events text);
create table if not exists topics(
 id text primary key, source text not null, key text not null,
 first_seen text not null, appearances integer not null default 0,
 unique(source,key));
create table if not exists sightings(
 id text references topics, fetched text not null, day text not null,
 term text not null, category text, evidence text not null,
 primary key(id,fetched));
create index if not exists trend_day on sightings(day,id);
create index if not exists trend_batch on sightings(fetched,id);
"""


def utcnow():
    return datetime.now(timezone.utc)


def path():
    return Path(os.getenv("POD_TRENDS_DB", "/var/lib/podpilot-trends/trends.sqlite3")).resolve()


def initialize():
    with closing(sqlite3.connect(path(), timeout=10)) as db:
        db.execute("pragma journal_mode=wal")
        db.executescript(SCHEMA)


@contextmanager
def connection(write=False):
    mode = "rw" if write else "ro"
    with closing(sqlite3.connect(path().as_uri() + "?mode=" + mode, uri=True, timeout=10)) as db:
        db.row_factory = sqlite3.Row
        db.execute("pragma foreign_keys=on")
        with db:
            db.execute("begin immediate" if write else "begin")
            yield db


def claim(source):
    with connection(True) as db:
        now = utcnow()
        db.execute("insert or ignore into sources(source) values(?)", (source,))
        row = db.execute("select * from sources where source=?", (source,)).fetchone()
        if row["attempted"] and row["attempted"][:13] == now.isoformat()[:13]:
            return False
        if source == "calendar" and row["period"] == now.date().isoformat():
            return False
        if source == "wiki" and row["period"] == (now.date()-timedelta(days=1)).isoformat():
            return False
        db.execute("update sources set attempted=? where source=?", (now.isoformat(), source))
        return True


def failed(source):
    with connection(True) as db:
        db.execute("update sources set failed=1 where source=?", (source,))


def previous(source):
    with connection() as db:
        return db.execute("select period from sources where source=?", (source,)).fetchone()[0]


def save(source, day, entries):
    if not entries or len(entries) > 1000:
        raise ValueError("Invalid snapshot size")
    with connection(True) as db:
        stamp = utcnow().isoformat()
        period = day.isoformat()
        row = db.execute("select * from sources where source=?", (source,)).fetchone()
        if row["success"] and row["success"][:13] == stamp[:13]:
            return 0
        if source != "google" and row["period"] and row["period"] >= period:
            return 0
        events = json.dumps(entries) if source == "calendar" else None
        if source != "calendar":
            for entry in entries:
                key = entry["term_key"]
                db.execute("""insert into topics(id,source,key,first_seen,appearances) values(?,?,?,?,1)
                    on conflict(source,key) do update set appearances=appearances+1""",
                    (str(uuid4()), source, key, period))
                db.execute("""insert into sightings select id,?,?,?,?,? from topics
                    where source=? and key=?""", (stamp, period, entry["term"], entry["category"],
                    json.dumps(entry, ensure_ascii=False), source, key))
        db.execute("update sources set success=?,period=?,failed=0,events=? where source=?",
                   (stamp, period, events, source))
        return len(entries)


def evidence(row):
    return dict(json.loads(row["evidence"]), snapshot_day=row["day"], fetched_at=row["fetched"])


def read(source, days, category, trend_id, pod, offset):
    with connection() as db:
        meta = db.execute("select * from sources where source=?", (source,)).fetchone()
        result = dict(items=[], total=0, matches=0, new_topics=0, country="US",
                      last_success=None, failed=False, snapshot_day=None, events=[])
        if not meta:
            return result
        result.update(last_success=meta["success"], failed=bool(meta["failed"]),
                      snapshot_day=meta["period"], events=json.loads(meta["events"] or "[]"))
        if source == "calendar" or not meta["success"]:
            return result
        start = (datetime.fromisoformat(meta["period"]).date()-timedelta(days=max(0,days-1))).isoformat()
        period = "s.day >= ?" if days else "s.fetched = ?"
        args = [source, start if days else meta["success"]]
        if trend_id:
            period += " and s.id=?"
            args.append(str(trend_id))
        # One latest observation per topic. Keep full news payloads off the count query.
        query = f"""with recent as (
            select s.id, max(s.fetched) as latest from sightings s join topics t on t.id=s.id
            where t.source=? and {period} group by s.id)
            select t.id,t.first_seen,t.appearances,s.term,s.fetched,s.category
            from recent r join topics t on t.id=r.id join sightings s on s.id=r.id and s.fetched=r.latest
            where (? is null or s.category=?)"""
        args.extend([category or None, category or None])
        counts = db.execute("select count(*), count(category), count(*) filter(where appearances=1) from ("+query+")", args).fetchone()
        result.update(total=counts[0], matches=counts[1], new_topics=counts[2])
        if pod:
            query += " and s.category is not null"
        rows = db.execute(query+" order by s.fetched desc, s.term collate nocase,t.id limit 24 offset ?", [*args,offset])
        for row in rows:
            if trend_id:
                hist = db.execute("select * from sightings where id=? and day>=? order by fetched desc", (row["id"],start))
            else:
                hist = db.execute("select * from sightings where id=? and fetched=?", (row["id"],row["fetched"]))
            result["items"].append(dict(row, history=[evidence(h) for h in hist]))
        return result
