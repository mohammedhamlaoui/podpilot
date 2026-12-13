"""Generic, traceable themes only. Source text never becomes a generated statistic."""
import json
import re
from app.services.pod_trends import RULES
from scripts.wiki_metadata import INDEX

# Do not infer opportunities from tragedies, alleged misconduct, or diagnoses.
BLOCK = re.compile(r"\b(?:assassinat\w*|bomb\w*|war|mass shooting|controversy|rape|sexual|terror\w*|shooting\w*|death\w*|dead|died|dies|killed|killing\w*|suicide\w*|murder\w*|killer\w*|rape|sexual assault|abuse|abduction|missing|disappearance|obituary|crash\w*|attacks?|homicide|tragedy|disaster|arrest\w*|trial|election\w*|cancer|injur\w*|victims?|massacre|hate crime\w*|serial killer|fraud|criminal|scandal|genocide|flooding|earthquake|accident|funeral|recall|politician|outbreak|offender|hurricane|wildfire)\b",re.I)
UTILITY = re.compile(r"\b(?:odds|scores?|schedule|roster|standings|near me|tickets|forecast|lottery|results?|live stream)\b|^list of ",re.I)

# Each match stores the exact phrase and the field where it was found.
GROUPS = {
 "Seasonal": {
   "Christmas": r"christmas|santa claus|saint nicholas|st\.? nicholas|yuletide|yule|advent calendar|reindeer|stocking stuffers?",
   "Halloween": r"halloween|jack-o['’-]lantern|trick.or.treat",
   "Hanukkah": r"hanukkah|chanukah|menorah|dreidel",
   "Thanksgiving": r"thanksgiving|friendsgiving",
   "Winter celebrations": r"winter solstice|snowflake\w*|snowm[ae]n|winter festival\w*",
   "New Year": r"new year(?:['’]s)?|lunar new year",
   "Holiday traditions": r"diwali|kwanzaa|ramadan|eid al[\s-]\w+|valentine['’]?s day|easter|labor day|independence day|fourth of july|mardi gras|st\.? patrick['’]?s day|day of the dead|oktoberfest|mid.autumn festival",
   "Graduation": r"graduation|class of 20\d\d|homecoming",
 },
 "Astronomy & zodiac": {
   "Astronomy": r"astronom\w*|space telescopes?|telescopes?|stargazing|astronauts?|space exploration|space probes?|spaceflight|spacecraft|space station\w*|lunar mission\w*|mars exploration|planetary science|mars orbiters?|exoplanets?|space missions?",
   "Night sky": r"meteor showers?|comets?|asteroids?|aurora borealis|northern lights|geminids?|perseids?|supermoon|full moon|lunar eclipse|solar eclipse|constellations?|eclipses?",
   "Zodiac": r"zodiac|astrology|astrological signs?|horoscopes?",
 },
 "Hobbies": {
   "Chess":r"chess|chessplayers?|chessboards?|chess960|checkmate",
   "Fishing":r"fly fishing|fishing|angling|anglers?|bass fishing",
   "Camping & hiking":r"hiking|camping|backpacking|campsites?|campgrounds?|national parks?|trekking|hikers?",
   "Hunting":r"hunting|deer season|bowhunting",
   "Crafts":r"knitting|quilting|crochet|sewing|needlework|pottery|woodworking|origami|embroidery|handicrafts?",
   "Gardening":r"gardening|houseplants?|succulents?|gardeners?|horticulture|beekeep\w*|wildflowers?",
   "Photography":r"photograph(?:y|ers?)|astrophotography",
   "Books & reading":r"book clubs?|book lovers?|bibliophiles?|bookstores?|book fairs?",
   "Music":r"guitar(?:ists?)?|piano|pianists?|drummers?|saxophonists?|violinists?|songwriters?|singers?|musicians?|music festivals?|country music|jazz|heavy metal music|rock bands?|rappers?",
 },
 "Sports": {
   "American football":r"american football|college football|national football league|super bowl|nfl|quarterbacks?|wide receivers?|running backs?|football bowl games?",
   "Soccer":r"association football|soccer|footballers?|premier league|uefa|fifa world cup",
   "Football":r"football",
   "Basketball":r"basketball|nba|wnba",
   "Baseball":r"baseball|mlb|world series",
   "Motorsport":r"formula one|formula 1|motorsport\w*|racing drivers?|nascar|auto racing",
   "Ice hockey":r"ice hockey|nhl|hockey",
   "Racket sports":r"tennis|pickleball|badminton|padel",
   "Running":r"marathons?|half.marathons?|trail running|long.distance runners?|running club\w*",
   "Combat sports":r"boxing|boxers?|wrestling|wrestlers?|martial arts?|martial artists?|kickboxing|judo|karate",
   "Winter sports":r"skiing|snowboarding|ice skating|figure skaters?|winter olympics",
   "Golf":r"golf|golfers?",
   "Cricket":r"cricket|cricketers?",
   "Outdoor sports":r"cycling|cyclists?|skateboarding|surfing|kayaking|climbing|mountaineering|swimming|swimmers?",
   "Team sports":r"rugby|lacrosse|futsal|volleyball|softball",
 },
 "Gaming":{"Gaming":r"video games?|gamers?|gaming|esports|role.playing games?|board games?|tabletop games?|card games?"},
 "Animals":{
   "Dog enthusiasts":r"dog breeds?|domestic dogs?|dogs?|puppies|puppy|retrievers?|dachshunds?|corgis?|husky|poodles?|beagles?",
   "Cat enthusiasts":r"cat breeds?|domestic cats?|cats?|kittens?|felines?",
   "Birdwatching":r"birdwatching|birding|bird species|owls?|hummingbirds?|songbirds?",
   "Wildlife":r"wildlife|dinosaurs?|pandas?|otters?|capybaras?|sharks?|whales?|butterflies|raccoons?|frogs?|penguins?|wild animals?",
   "Equestrian":r"equestrian\w*|horse riding|horse racing|horse breeds?|horseback riding",
 },
 "Family & relationships":{"Family":r"mother['’]?s day|father['’]?s day|grandparents? day|motherhood|fatherhood|parenting|family reunion\w*|new parents?|moms?|dads?|grandmas?|grandpas?|siblings day",
 "Weddings":r"weddings?|bridal showers?|bridesmaids?|wedding anniversar\w*|honeymoons?"},
 "Food & coffee":{"Coffee culture":r"coffee|espresso|baristas?|cappuccino|lattes?|cold brew|caffeine",
 "Baking":r"sourdough|baking|bakers?|breads?|cookies?|pastr(?:y|ies)|cakes?|gingerbread",
 "Cooking":r"barbecue|grilling|smoked brisket|cooking|chefs?|culinary arts?|tacos?|pizza|sushi|ramen|chocolate|ice cream|food festivals?"},
 "Occupations":{"Teaching":r"teachers?|educators?|teaching|librarians?",
 "Healthcare careers":r"nurses?|nursing|physicians?|paramedics?|veterinarians?|dentists?|pharmacists?|midwives",
 "Skilled trades":r"electricians?|plumbers?|carpenters?|welders?|truck drivers?|farmers?|mechanics?|pilots?|firefighters?",
 "Engineering":r"engineers?|engineering|software developers?|programmers?|computer scientists?|mathematicians?"},
 "Awareness":{"Mental health awareness":r"mental health awareness|world mental health day|mental health month|self.care|mindfulness|stress awareness"},
 "Art styles":{"Vintage & retro":r"vintage|retro|art deco|art nouveau|mid.century modern|pop art|pixel art|synthwave",
 "Visual arts":r"watercolou?r|calligraphy|abstract art|street art|illustrators?|graphic designers?|painters?|printmaking|impressionism"},
 "Lifestyle":{"Fitness":r"yoga|pilates|weightlifting|bodybuilders?|fitness|powerlifting",
 "Travel":r"road trips?|camper vans?|van life|adventure travel|ecotourism"},
 "Fashion":{"Streetwear":r"streetwear|sneakers?|hoodies?|graphic tees?|t.shirts?"},
 "Humor":{"Humor":r"memes?|stand.up comedians?|comedy festivals?|satire|comedians?"},
}
CATEGORIES = sorted(set(RULES) | set(GROUPS))
PATTERNS = [(group,label,re.compile(r"\b(?:"+pattern+r")\b",re.I))
            for group, themes in GROUPS.items() for label,pattern in themes.items()]


def vocabulary(db):
    result = {}
    labels = {row["label"]: json.loads(row["payload"]) for row in db.execute("select * from wiki_dictionary")}
    for label,(group,pages) in INDEX.items():
        for page in pages:
            for term in labels.get(page,[]):
                result.setdefault(term.casefold(),(group,label,page))
    return result


MEDIA = re.compile(r"\b(?:film|tv series|television series|movie|franchise|album|song|novel|fictional|comic book|superhero|sitcom|episode|character|minigame|comics|musical|disambiguation)\b",re.I)
PERSON = re.compile(r"\b(?:born|politician|political candidate|actor|actress|president|monarch|businessman|entrepreneur|king of|queen of|personality|director|singer|author|writer|producer|model|players?|athlete|coach|manager|musician|comedian|rapper|artist|dancer|journalist|[12]\d{3}[\u2013-][12]\d{3})\b",re.I)
AMBIGUOUS = re.compile(r"\b(?:http cookie|nor.easter|zodiac killer|hot coffee|slow horses|political party|food poisoning|hunting wives|houston comets|american dad|doctor doom|black friday crash|football hooliganism)\b",re.I)


def extract(title, metadata, dictionary, generic=None):
    """Match only observed text. Descriptions and categories reference the exact article."""
    description = metadata.get("description") or ""
    if BLOCK.search(title+" "+description) or UTILITY.search(title):
        return None
    if AMBIGUOUS.search(title) or re.match(r"^(?:history of|timeline of|disappearance of|list of) ",title,re.I):
        return None
    signals = [("Title", title), ("Wikidata",description)]
    human = PERSON.search(description)
    media = MEDIA.search(description+" "+title)
    club = re.search(r"\b(?:baseball|basketball|ice hockey|association football|soccer|american football|rugby) (?:club|team)\b",description,re.I)
    if human or club:
        # Secondary activities of a notable person are poor evidence of a current niche.
        signals = [("Wikidata",description)]
    elif media:
        # A seasonal title can suggest a generic theme, never use its characters.
        signals = [("Title", title)]
    elif not description or not re.search(r"company|website|brand|organization|service|corporation",description,re.I):
        signals.extend(("Wikipedia category", c) for c in metadata.get("categories",[])
                       if not re.search(r"threatened|fiction|films|works about|depictions|people from|alumni|honorary|owners|investors|musicians from|incidents",c,re.I))
    if "news" in metadata:
        headlines = [r["title"] for r in metadata["news"]]
        if any(BLOCK.search(h) for h in headlines):
            return None
        for line in headlines:
            signals.append(("News headline",line))
    hits = []
    for field,text in signals:
        if not text or BLOCK.search(text):
            continue
        for group,label,pattern in PATTERNS:
            m = pattern.search(text)
            if not m:
                continue
            if media and group!="Seasonal":
                continue
            if field=="News headline" and (group!="Sports" or sum(bool(pattern.search(h)) for h in headlines)<2):
                continue
            if field=="Wikipedia category" and group in ("Occupations","Family & relationships","Food & coffee","Humor","Sports"):
                continue
            if group=="Family & relationships" and not (generic and generic[0]) and not re.search(r"day|wedding anniversary|family reunion",text,re.I):
                continue
            if label=="Astronomy" and re.search(r"fictional|film|series",text,re.I):
                continue
            if label in ("Dog enthusiasts","Cat enthusiasts","Wildlife") and title.casefold()!=m[0].casefold():
                if re.search(r"football|sports team|basketball|baseball|hockey|film|television|song|band|actor",title+" "+description,re.I):
                    continue
            if label=="Combat sports" and re.search(r"boxing day",text,re.I):
                continue
            hits.append((group,label,field,m[0],text))
        if hits and len(hits)>=4:
            break
    if title.casefold() in dictionary and not media and not (human or club):
        group,label,page=dictionary[title.casefold()]
        membership = (group,label,"Wikipedia category",page,page)
        if not hits or group=="Animals" and label in ("Dog enthusiasts","Cat enthusiasts"):
            hits.insert(0,membership)
        else:
            hits.append(membership)
    if not hits and not (human or club) and not media and generic and generic[0] and generic[1]:
        hits.append((generic[0],generic[1].title(),"Title",generic[1],title))
    if not hits:
        return None
    group,label,field,phrase,text=hits[0]
    if label=="Football":
        more=next((v for v in hits if v[1] in ("American football","Soccer")),None)
        if more:
            group,label,field,phrase,text=more
    related = list(dict.fromkeys(h[3].lower() for h in hits if h[0]==group))[:6]
    strength = 0 if title.casefold()==phrase.casefold() else 1 if field=="Title" else 2 if field=="Wikidata" else 3
    return dict(strength=strength,category=group,niche=label,keyword=phrase,matched_field=field,
                matched_text=text,related=related,qid=metadata.get("qid"),
                description=description,metadata_date=metadata.get("metadata_date"))
