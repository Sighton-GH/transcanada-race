// scripts/river-structures.mjs • © OpenStreetMap contributors ODbL 1.0, BC MOT_ROAD_STRUCTURE_SP OGL-BC
export const rivers: Readonly<Record<string, readonly {name:string;kind:string;lat:number;lon:number;from:number;to:number;source:string}[]>> = {
  "hwy1-hope-cache-creek-dev-v1": [
    {
      "name": "Jackass Mountain",
      "kind": "girder",
      "lat": 50.066177,
      "lon": -121.544794,
      "from": 88877,
      "to": 88961,
      "source": "OSM 1476348744"
    },
    {
      "name": "ALEXANDRA",
      "kind": "deck",
      "lat": 49.69914211,
      "lon": -121.41130162,
      "from": 42663,
      "to": 43150,
      "source": "BC 06557"
    },
    {
      "name": "SPENCES NEW",
      "kind": "deck",
      "lat": 50.41724848,
      "lon": -121.35622151,
      "from": 143486,
      "to": 143814,
      "source": "BC 00757"
    }
  ],
  "hwy1-kamloops-salmon-arm-dev-v1": [
    {
      "name": "Monte Creek",
      "kind": "girder",
      "lat": 50.64793,
      "lon": -119.98336,
      "from": 22527,
      "to": 22718,
      "source": "OSM 121055189/121055191"
    }
  ],
  "hwy1-salmon-arm-revelstoke-dev-v1": [
    {
      "name": "Clanwilliam",
      "kind": "girder",
      "lat": 50.968386,
      "lon": -118.358983,
      "from": 85498,
      "to": 85642,
      "source": "OSM 122574742/122574743"
    },
    {
      "name": "REVELSTOKE",
      "kind": "through",
      "lat": 51.00507884,
      "lon": -118.22188892,
      "from": 96478,
      "to": 96794,
      "source": "BC 01532"
    },
    {
      "name": "R.W. BRUHN",
      "kind": "through",
      "lat": 50.8352777,
      "lon": -118.99555942,
      "from": 24865,
      "to": 25106,
      "source": "BC 00897"
    }
  ],
  "hwy1-revelstoke-golden-dev-v1": [
    {
      "name": "Quartz Creek",
      "kind": "girder",
      "lat": 51.479878,
      "lon": -117.357903,
      "from": 103338,
      "to": 103728,
      "source": "OSM 1230740028/1230740031"
    },
    {
      "name": "DONALD",
      "kind": "girder",
      "lat": 51.48471794,
      "lon": -117.17872811,
      "from": 119829,
      "to": 120126,
      "source": "BC 01605"
    }
  ],
  "hwy1-golden-banff-dev-v1": [
    {
      "name": "Yoho",
      "kind": "girder",
      "lat": 51.294446,
      "lon": -116.851734,
      "from": 6790,
      "to": 6989,
      "source": "OSM 52039157/154714220"
    },
    {
      "name": "Kicking Horse cantilever",
      "kind": "girder",
      "lat": 51.288945,
      "lon": -116.830824,
      "from": 8588,
      "to": 8812,
      "source": "OSM 1364242352/1364242354"
    },
    {
      "name": "Park",
      "kind": "girder",
      "lat": 51.278639,
      "lon": -116.80996,
      "from": 10493,
      "to": 11025,
      "source": "OSM 154721986/154721987"
    }
  ],
  "hwy1-cache-creek-kamloops-dev-v1": [
    {
      "name": "SAVONA",
      "kind": "girder",
      "lat": 50.75727163,
      "lon": -120.87471608,
      "from": 35304,
      "to": 35640,
      "source": "BC 00704"
    }
  ]
};
