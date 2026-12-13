"""Bounded public Wikipedia categories and Wikidata descriptions. No user data."""
import json
import re
import sys
import time
from datetime import timedelta

import httpx

from app.services import trend_store as store
from app.services.public_signals import HEADERS, json_response
from app.services.pod_trends import clean

WIKIPEDIA = "https://en.wikipedia.org/w/api.php"
WIKIDATA = "https://www.wikidata.org/w/api.php"

# Labels are themes, never provider metrics. Only exact article titles match this index.
INDEX = {
    "Dog enthusiasts": ("Animals", ["Dog breeds originating in " + x for x in
        ["England","Scotland","Germany","Japan","France","Italy","the United States","China","Russia","Australia"]]),
    "Cat enthusiasts": ("Animals", ["Cat breeds"]),
    "Wildlife": ("Animals", ["Birds of North America","Mammals of North America","Fish of North America",
                              "Owls","Hummingbirds","Butterflies of North America","Sharks"]),
    "Coffee culture": ("Food & coffee", ["Coffee drinks","Coffee preparation"]),
    "Baking": ("Food & coffee", ["American desserts","Cakes","Cookies","Breads","Pastries","Pies"]),
    "Cooking": ("Food & coffee", ["Spices","Herbs","Vegetables","Edible fruits","Pasta types","Cheeses"]),
    "Art styles": ("Art styles", ["Art movements","Painting techniques","Visual arts genres","Printmaking techniques"]),
    "Music": ("Hobbies", ["Guitar techniques","Musical instruments","Music genres","Folk dances"]),
    "Crafts": ("Hobbies", ["Knitting stitches","Needlework","Handicrafts","Woodworking","Pottery","Textile arts"]),
    "Outdoor activities": ("Hobbies", ["Camping equipment","Fishing techniques","Hiking trails in the United States"]),
    "Stargazing": ("Astronomy & zodiac", ["Constellations","IAU constellations","Meteor showers","Types of stars","Zodiac signs","Moons of Jupiter"]),
    "Careers": ("Occupations", ["Healthcare occupations","Occupations","Construction trades","Computer occupations",
                              "Engineering occupations","Arts occupations","Science occupations","Transport occupations"]),
    "Athletics": ("Sports", ["Individual sports","Team sports","Winter sports","Water sports","Combat sports","Racket sports"]),
    "Tabletop games": ("Gaming", ["Card games","Board games","Dice games","Chess variants"]),
    "Gardening": ("Hobbies", ["Garden plants","House plants","Garden tools","Ornamental plants"]),
    "Celebrations": ("Seasonal", ["Public holidays in the United States","December observances","October observances",
                                    "November observances","February observances","May observances","April observances"]),
}


def setup():
    with store.connection(True) as db:
        db.execute("create table if not exists wiki_meta(key text primary key, fetched text, payload text)")
        db.execute("create table if not exists wiki_dictionary(label text primary key, fetched text, payload text)")


def request(client, url, **params):
    time.sleep(1.05)
    data = json_response(client.get(url, params=dict(format="json", maxlag=5, **params)))
    if "error" in data:
        raise ValueError("Wikipedia API error")
    return data


def dictionary(client):
    cutoff = (store.utcnow() - timedelta(days=30)).isoformat()
    with store.connection() as db:
        done = {r[0] for r in db.execute("select label from wiki_dictionary where fetched>=?", (cutoff,))}
    for _, (_, categories) in INDEX.items():
        for label in categories:
            if label in done:
                continue
            data = request(client, WIKIPEDIA, action="query", list="categorymembers",
                           cmtitle="Category:"+label, cmtype="page", cmnamespace=0, cmlimit=500)
            terms = [t for page in data["query"]["categorymembers"] if page.get("ns")==0
                     and (t := clean(page.get("title"),100)) and not t.startswith(("List of ", "History of "))]
            with store.connection(True) as db:
                if terms or not db.execute("select 1 from wiki_dictionary where label=?", (label,)).fetchone():
                    db.execute("insert or replace into wiki_dictionary values(?,?,?)",
                               (label,store.utcnow().isoformat(),json.dumps(terms)))
            print(label,len(terms),flush=True)


def metadata(client, batches):
    cutoff = (store.utcnow() - timedelta(days=30)).isoformat()
    with store.connection() as db:
        rows = db.execute("""select t.key,s.term,max(s.day) as last from topics t join sightings s using(id)
            left join wiki_meta w on t.key=w.key left join profiles p on p.id=t.id where source='wiki' and (w.fetched is null or w.fetched<?)
            and instr(s.term,'|')=0 group by t.id order by (last=(select period from sources where source='wiki')) desc,(p.niche is not null) desc,last desc, appearances desc,t.key limit ?""",
            (cutoff, batches*25)).fetchall()
    for i in range(0,len(rows),25):
        titles = {r["term"]:r["key"] for r in rows[i:i+25]}
        data = request(client,WIKIPEDIA,action="query",prop="categories|pageprops",ppprop="wikibase_item",
                       clshow="!hidden",cllimit=500,titles="|".join(titles),formatversion=2)
        pages = data["query"]["pages"]
        found = {}
        for page in pages:
            if page.get("title") not in titles or page.get("ns")!=0:
                continue
            qid = page.get("pageprops",{}).get("wikibase_item","")
            cats = [c for entry in page.get("categories",[]) if entry.get("ns")==14
                    and (c:=clean(entry["title"].removeprefix("Category:"),130))]
            found[titles[page["title"]]] = dict(categories=cats[:40], qid=qid if re.fullmatch(r"Q[0-9]+",qid) else None)
        ids = sorted({v["qid"] for v in found.values() if v["qid"]})
        if ids:
            entities = request(client,WIKIDATA,action="wbgetentities",ids="|".join(ids),
                               props="descriptions|labels",languages="en")["entities"]
            for info in found.values():
                entity = entities.get(info["qid"],{})
                for field in ("labels","descriptions"):
                    block = entity.get(field) or {}
                    info[field[:-1]] = clean(block.get("en",{}).get("value"),240)
        stamp = store.utcnow().isoformat()
        with store.connection(True) as db:
            db.executemany("insert or replace into wiki_meta values(?,?,?)",
                           [(k,stamp,json.dumps(v)) for k,v in found.items()])
        print("Metadata",len(found),"Wikidata",len(ids),flush=True)


def run(mode):
    setup()
    with httpx.Client(timeout=18,headers=HEADERS) as client:
        if mode=="dictionary":
            dictionary(client)
        else:
            metadata(client, 40 if mode=="bootstrap" else 12)


if __name__ == "__main__":
    run(sys.argv[1] if len(sys.argv)>1 else "hourly")
