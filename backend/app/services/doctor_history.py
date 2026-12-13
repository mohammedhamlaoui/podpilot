"""Use the private Oracle socket when configured. Never mix stores on an outage."""
import logging
import os
from contextlib import contextmanager
from uuid import UUID

from fastapi import HTTPException

log = logging.getLogger(__name__)
enabled = "DOCTOR_DB_PASSWORD" in os.environ


@contextmanager
def session(owner):
    try:
        import psycopg
        from psycopg.rows import dict_row
        with psycopg.connect(host="/run/doctor", dbname="postgres", user="doctor_api",
                             password=os.environ["DOCTOR_DB_PASSWORD"], connect_timeout=3,
                             options="-c statement_timeout=5000 -c lock_timeout=2000",
                             row_factory=dict_row) as db:
            db.execute("select set_config('doctor.owner', %s, true)", (str(UUID(str(owner))),))
            yield db
    except HTTPException:
        raise
    except Exception as exc:
        log.error("doctor_history_unavailable type=%s", type(exc).__name__)
        raise HTTPException(503, "Listing history unavailable. Please try again later.") from None


def insert(row):
    with session(row["user_id"]) as db:
        from psycopg.types.json import Jsonb
        return db.execute("""
            insert into listing_analyses(user_id,marketplace,original_title,original_description,
                original_tags,overall_score,analysis_result,design_id,image_revision)
            values (%(user_id)s,%(marketplace)s,%(original_title)s,%(original_description)s,
                %(original_tags)s,%(overall_score)s,%(analysis_result)s,%(design_id)s,%(image_revision)s) returning id
        """, {"design_id": None, "image_revision": None, **row, "analysis_result": Jsonb(row["analysis_result"])}).fetchone()["id"]


def page(owner, offset, search, marketplace):
    with session(owner) as db:
        return db.execute("""
            select id,design_id,original_title,marketplace,overall_score,created_at from listing_analyses
            where user_id=%s and (%s::text is null or marketplace=%s)
            and strpos(lower(original_title),lower(%s)) > 0
            order by created_at desc,id desc limit 10 offset %s
        """, (owner, marketplace, marketplace, search.strip(), offset)).fetchall()


def detail(owner, item):
    with session(owner) as db:
        row = db.execute("select * from listing_analyses where user_id=%s and id=%s",
                         (owner, item)).fetchone()
        if not row:
            raise HTTPException(404, "Analysis not found.")
        row.pop("imported")
        return row


def remove(owner, item, delete_original):
    with session(owner) as db:
        row = db.execute("delete from listing_analyses where user_id=%s and id=%s returning imported",
                         (owner, item)).fetchone()
        if row and row["imported"]:
            delete_original()

def latest(owner):
    with session(owner) as db:
        return db.execute("""
            select distinct on (design_id) design_id,id,marketplace,overall_score,
                   original_title,original_description,original_tags,image_revision
            from listing_analyses where user_id=%s and design_id is not null
            order by design_id,created_at desc,id desc
        """, (owner,)).fetchall()
