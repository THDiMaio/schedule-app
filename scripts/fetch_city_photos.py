"""Download one freely licensed landscape photo per city from Wikimedia Commons.
Writes web/img/cities/<key>.jpg and web/img/cities/credits.json. Skips cities that already have a photo."""
import json, os, re, sys, time, urllib.parse, urllib.request

CITIES = {
    "madrid": ["Gran Via Madrid night", "Madrid Gran Via", "Palacio Real Madrid"],
    "lisbon": ["Lisbon Alfama view", "Praca do Comercio Lisbon", "Lisbon panorama"],
    "prague": ["Charles Bridge Prague", "Prague Castle Vltava", "Prague panorama"],
    "amsterdam": ["Amsterdam canal houses", "Amsterdam Herengracht", "Amsterdam canal"],
    "dublin": ["Ha'penny Bridge night", "River Liffey Dublin night", "Samuel Beckett Bridge Dublin", "Temple Bar Dublin", "Custom House Dublin", "O'Connell Bridge Dublin", "Dublin"],
    "alpe-dhuez": ["Alpe d'Huez", "Alpe d'Huez ski resort", "Oisans mountains"],
}
SKIES = {
    "clear-day": ["Midtown Manhattan skyline blue sky", "Manhattan skyline from Brooklyn day", "Lower Manhattan skyline daytime"],
    "dawn": ["Manhattan sunrise", "Brooklyn Bridge sunrise", "New York sunrise skyline", "East River sunrise", "Lower Manhattan dawn"],
    "dusk": ["Manhattan skyline sunset", "New York City skyline sunset", "Midtown Manhattan sunset"],
    "clear-night": ["Manhattan skyline at night", "Midtown Manhattan night skyline", "New York City skyline night"],
    "clouds-day": ["Lower Manhattan skyline cloudy sky", "Manhattan skyline overcast day", "Manhattan skyline from Brooklyn Bridge Park clouds", "Manhattan skyline gray sky"],
    "clouds-night": ["Manhattan skyline night clouds", "Empire State Building night clouds", "New York skyline dusk clouds"],
    "rain": ["New York rain street", "Manhattan rainy day", "Times Square rain"],
    "snow": ["New York City snow street", "Central Park snow Manhattan", "Manhattan snowstorm"],
    "fog": ["Manhattan fog skyline", "New York fog skyline", "Empire State Building fog"],
    "storm": ["lightning Manhattan", "lightning New York City", "Lightning Pritzerbe"],
}
OUT = "web/img/cities"
UA = {"User-Agent": "MasterScheduleApp/1.0 (personal schedule; https://github.com/THDiMaio/schedule-app)"}
BAD = re.compile(r"painting|drawing|engraving|watercolou?r|lithograph|brocas|\b1[5-8]\d\d\b|collage|montage|composite|mosaic|map|flag|locator|logo|coat|\.svg|\.tif|\.png", re.I)

def get(url):
    for i in range(4):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()
        except Exception as e:
            print("  retry", i, e); time.sleep(5 * (i + 1))
    raise RuntimeError("failed " + url)

def search(q):
    for extra in [" incategory:Featured_pictures", " incategory:Quality_images", ""]:
        params = {"action": "query", "format": "json", "generator": "search", "gsrsearch": q + extra, "gsrnamespace": "6",
                  "gsrlimit": "15", "prop": "imageinfo", "iiprop": "url|size|extmetadata", "iiurlwidth": "1920"}
        d = json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params)))
        pages = sorted((d.get("query", {}).get("pages") or {}).values(), key=lambda p: p.get("index", 99))
        for p in pages:
            ii = p["imageinfo"][0]
            if BAD.search(p["title"]) or ii["width"] < 1600 or ii["width"] < ii["height"] * 1.25:
                continue
            m = ii.get("extmetadata", {})
            val = lambda k: re.sub(r"<[^>]+>", "", (m.get(k) or {}).get("value", "")).strip()
            return {"title": p["title"], "thumb": ii["thumburl"], "page": ii["descriptionurl"],
                    "artist": val("Artist")[:120], "license": val("LicenseShortName")}
        time.sleep(1)
    return None

def run(items, OUT):
  os.makedirs(OUT, exist_ok=True)
  credits_path = os.path.join(OUT, "credits.json")
  credits = json.load(open(credits_path)) if os.path.exists(credits_path) else {}
  only = set(sys.argv[1:])
  for key, queries in items.items():
      if (only and key not in only) or (not only and key in credits and os.path.exists(f"{OUT}/{key}.jpg")):
          continue
      for q in queries:
          hit = search(q)
          if hit:
              open(f"{OUT}/{key}.jpg", "wb").write(get(hit["thumb"]))
              credits[key] = {k: hit[k] for k in ("title", "page", "artist", "license")}
              print(key, "->", hit["title"], hit["license"]); break
          time.sleep(1)
      else:
          print(key, "-> nothing found")
      time.sleep(2)
  json.dump(credits, open(credits_path, "w"), indent=2, ensure_ascii=False)

run(CITIES, "web/img/cities")
run(SKIES, "web/img/sky")
