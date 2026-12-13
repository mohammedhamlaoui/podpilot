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
create table if not exists wiki_meta(key text primary key, fetched text, payload text);
create table if not exists wiki_dictionary(label text primary key, fetched text, payload text);
create table if not exists profiles(id text primary key, updated text, category text, niche text, payload text);
create table if not exists latest(id text primary key, day text, fetched text, term text);
create index if not exists latest_day on latest(day desc,fetched desc);
create index if not exists latest_fetch on latest(fetched);
create trigger if not exists latest_insert after insert on sightings begin
    insert into latest values(new.id,new.day,new.fetched,new.term)
    on conflict(id) do update set day=new.day,fetched=new.fetched,term=new.term
    where (new.day,new.fetched)>(latest.day,latest.fetched);
end;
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
        db.execute("""insert or ignore into latest
            select id,day,fetched,term from sightings s where not exists
            (select 1 from latest l where l.id=s.id) order by day desc,fetched desc""")
        db.commit()


@contextmanager
def connection(write=False):
    mode = "rw" if write else "ro"
    with closing(sqlite3.connect(path().as_uri() + "?mode=" + mode, uri=True, timeout=10)) as db:
        db.row_factory = sqlite3.Row
        db.execute("pragma foreign_keys=on")
        db.execute("pragma temp_store=memory")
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
        if source in ("calendar", "nasa") and row["period"] == now.date().isoformat():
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
        row = db.execute("select period from sources where source=?", (source,)).fetchone()
        return row[0] if row else None


def save(source, day, entries):
    if (not entries and source != "nasa") or len(entries) > 1000:
        raise ValueError("Invalid snapshot size")
    with connection(True) as db:
        stamp = utcnow().isoformat()
        period = day.isoformat()
        row = db.execute("select * from sources where source=?", (source,)).fetchone()
        if row["success"] and row["success"][:13] == stamp[:13]:
            return 0
        if source != "google" and row["period"] and row["period"] >= period:
            return 0
        events = json.dumps(entries) if source in ("calendar", "nasa") else None
        if events is None:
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
    if events is None:
        index_profiles()
    return len(entries)


def import_wiki_day(day, stamp, entries):
    """Late arrival must not move the newest snapshot or overwrite current evidence."""
    if not entries or len(entries)>1000 or not datetime.fromisoformat(stamp).tzinfo:
        raise ValueError("Invalid archive")
    period = day.isoformat()
    with connection(True) as db:
        latest = db.execute("select period from sources where source='wiki'").fetchone()[0]
        if period >= latest or db.execute("""select 1 from sightings join topics using(id)
                where source='wiki' and day=? limit 1""",(period,)).fetchone():
            return 0
        for row in entries:
            db.execute("""insert into topics(id,source,key,first_seen,appearances) values(?,'wiki',?,?,1)
                on conflict(source,key) do update set first_seen=min(first_seen,excluded.first_seen),
                appearances=appearances+1""",(str(uuid4()),row["term_key"],period))
            db.execute("""insert into sightings select id,?,?,?,?,? from topics
                where source='wiki' and key=?""",(stamp,period,row["term"],row["category"],
                json.dumps(row,ensure_ascii=False),row["term_key"]))
    return len(entries)


def index_profiles(rebuild=False):
    from app.services.niche_rules import vocabulary, extract
    from app.services.pod_trends import relevance
    with connection() as db:
        dictionary = vocabulary(db)
        rows = db.execute("""select t.id,t.key,l.term,w.payload,w.fetched,
          case when t.source='google' then (select evidence from sightings s where s.id=t.id and s.fetched=l.fetched) end as rss
          from topics t join latest l using(id)
          left join profiles p using(id) left join wiki_meta w on t.source='wiki' and t.key=w.key
          where ? or p.id is null or w.fetched>p.updated or l.fetched>p.updated""",(rebuild,)).fetchall()
    for start in range(0,len(rows),500):
        updates = []
        for row in rows[start:start+500]:
            meta = json.loads(row["payload"] or "{}")
            if row["rss"]:
                meta["news"] = json.loads(row["rss"]).get("news",[])
            meta["metadata_date"] = row["fetched"]
            info = extract(row["term"],meta,dictionary,relevance(row["key"])) or {}
            updates.append((row["id"],utcnow().isoformat(),info.get("category"),info.get("niche"),json.dumps(info)))
        with connection(True) as db:
            db.executemany("insert or replace into profiles values(?,?,?,?,?)", updates)
    return len(rows)


def evidence(row):
    return dict(json.loads(row["evidence"]), snapshot_day=row["day"], fetched_at=row["fetched"])


def read(source, days, category, trend_id, pod, offset, theme=None):
    with connection() as db:
        meta = db.execute("select * from sources where source=?", (source,)).fetchone()
        result = dict(items=[], total=0, matches=0, niches=0, new_topics=0, country="US",
                      last_success=None, failed=False, snapshot_day=None, events=[])
        if not meta:
            return result
        result.update(last_success=meta["success"], failed=bool(meta["failed"]),
                      snapshot_day=meta["period"], events=json.loads(meta["events"] or "[]"))
        if source in ("calendar","nasa") or not meta["success"]:
            return result
        end = datetime.fromisoformat(meta["period"]).date()
        start = (end-timedelta(days=max(0,days-1))).isoformat()
        if source=="wiki":
            dates = {r[0] for r in db.execute("""select distinct day from sightings join topics using(id)
                where source='wiki' and day>=?""",((end-timedelta(days=89)).isoformat(),))}
            result["missing_days"] = [(end-timedelta(days=i)).isoformat() for i in range(90)
                                      if (end-timedelta(days=i)).isoformat() not in dates]
            result["coverage"] = len(dates)
        where = "t.source=? and " + ("l.day>=?" if days else "l.fetched=?")
        args = [source, start if days else meta["success"]]
        if category:
            where += " and p.category=?"
            args.append(category)
        if theme:
            where += " and p.niche=?"
            args.append(theme)
        if trend_id:
            where += " and t.id=?"
            args.append(str(trend_id))
        base = " from latest l join topics t using(id) left join profiles p using(id) where " + where
        counts = db.execute("select count(*),count(p.niche),count(distinct p.niche),sum(t.appearances=1)"+base,args).fetchone()
        result.update(total=counts[0], matches=counts[1], niches=counts[2], new_topics=counts[3] or 0)
        query = "select t.id,t.first_seen,t.appearances,l.day,l.term,l.fetched,p.niche"
        if pod:
            query += """,row_number() over(partition by p.niche order by l.day desc,
                        json_extract(p.payload,'$.strength'),t.appearances desc,
                        l.fetched desc,l.term,t.id) as pos,count(*) over(partition by p.niche) as topic_count"""
            query = "select * from ("+query+base+" and p.niche is not null) where pos=1"
        else:
            query += base
        rows = db.execute(query+" order by day desc,fetched desc,term collate nocase,id limit 24 offset ?",[*args,offset])
        for row in rows:
            if trend_id:
                hist = db.execute("select * from sightings where id=? and day>=? order by day desc,fetched desc",(row["id"],start))
            else:
                hist = db.execute("select * from sightings where id=? and fetched=?",(row["id"],row["fetched"]))
            history = [evidence(h) for h in hist]
            profile = db.execute("select payload from profiles where id=?",(row["id"],)).fetchone()
            info = json.loads(profile[0]) if profile else {}
            history[0].update({"category":None,"keyword":None,**info})
            result["items"].append(dict(row, history=history))
        return result
