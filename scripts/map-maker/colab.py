"""Paste into Colab. Use a short public route and give the full width in km."""
import json, math, urllib.error, urllib.parse, urllib.request, zipfile
line = json.loads(input("Line as [[longitude, latitude], ...] "))
width = float(input("Width km "))
xs, ys = zip(*line)
dy = width / 220
dx = dy / math.cos(math.radians(max(map(abs, ys))))
w, s, e, n = min(xs)-dx, min(ys)-dy, max(xs)+dx, max(ys)+dy
query = f'[out:json][timeout:180];(way({s},{w},{n},{e});node[place]({s},{w},{n},{e});relation[type~"multipolygon|restriction"]({s},{w},{n},{e}););(._;>>;);out body qt;'
with zipfile.ZipFile("map.zip", "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("osm.json", urllib.request.urlopen("https://overpass-api.de/api/interpreter", urllib.parse.urlencode({"data":query}).encode()).read())
    for y in range(math.floor(s), math.ceil(n)):
        for x in range(math.floor(w), math.ceil(e)):
            key = f"Copernicus_DSM_COG_10_{'N' if y>=0 else 'S'}{abs(y):02}_00_{'E' if x>=0 else 'W'}{abs(x):03}_00_DEM"
            try:
                z.writestr(key+".tif", urllib.request.urlopen(f"https://copernicus-dem-30m.s3.amazonaws.com/{key}/{key}.tif").read())
            except urllib.error.HTTPError as error:
                if error.code != 404:
                    raise
                print("No heights for", y, x, "- open sea has none.")
    z.writestr("LICENSES.txt", "© OpenStreetMap contributors https://www.openstreetmap.org/copyright ODbL 1.0\nCopernicus DEM GLO-30, ESA free licence. © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH, provided under COPERNICUS by the European Union and ESA, all rights reserved. https://doi.org/10.5270/ESA-c5d3d65")
from google.colab import files
files.download("map.zip")
