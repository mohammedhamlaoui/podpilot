"""Run once on the API host. Verify every imported field, without printing content."""
from datetime import datetime
from uuid import UUID

from psycopg.types.json import Jsonb

from app.services.doctor_history import session
from app.services.supabase_service import admin_client


def migrate():
    total = 0
    while True:
        rows = (admin_client().table("listing_analyses").select("*").order("id")
                .range(total, total + 99).execute().data)
        if not rows:
            break
        for row in rows:
            row.update(id=UUID(row["id"]), user_id=UUID(row["user_id"]),
                       created_at=datetime.fromisoformat(row["created_at"]))
            with session(row["user_id"]) as db:
                db.execute("""
                    insert into listing_analyses(id,user_id,marketplace,original_title,
                      original_description,original_tags,overall_score,analysis_result,created_at,imported)
                    values (%(id)s,%(user_id)s,%(marketplace)s,%(original_title)s,%(original_description)s,
                      %(original_tags)s,%(overall_score)s,%(analysis_result)s,%(created_at)s,true)
                    on conflict (id) do nothing
                """, {**row, "analysis_result": Jsonb(row["analysis_result"])})
                actual = db.execute("select * from listing_analyses where id=%s", (row["id"],)).fetchone()
                if not actual or not actual["imported"] or any(actual[k] != v for k, v in row.items()):
                    raise RuntimeError("Report verification failed")
            total += 1
    print("Verified reports:", total)


if __name__ == "__main__":
    migrate()
