// scripts/river-structures.mjs • © OpenStreetMap contributors ODbL 1.0, BC MOT_ROAD_STRUCTURE_SP OGL-BC
export const rivers: Readonly<Record<string, readonly {name:string;kind:string;lat:number;lon:number;from:number;to:number;source:string;replaceRaw?:readonly [number,number];concreteMedian?:readonly [number,number]}[]>> = {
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
    },
    {
      "name": "Highway 1 · 1469475565",
      "kind": "girder",
      "lat": 50.246478,
      "lon": -121.485383,
      "from": 117271,
      "to": 117305,
      "source": "OSM 1469475565"
    },
    {
      "name": "Highway 1 · 298365612",
      "kind": "girder",
      "lat": 50.16075,
      "lon": -121.578771,
      "from": 100312,
      "to": 100331,
      "source": "OSM 298365612"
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
      "from": 85511,
      "to": 85643,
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
      "kind": "girder",
      "lat": 50.836666,
      "lon": -118.992764,
      "from": 24896,
      "to": 25115,
      "source": "OSM 30574904"
    }
  ],
  "hwy1-revelstoke-golden-dev-v1": [
    {
      "name": "Quartz Creek",
      "kind": "girder",
      "lat": 51.479878,
      "lon": -117.357903,
      "from": 103433.59,
      "to": 103618.59,
      "source": "OSM 1230740028/1230740031",
      "replaceRaw": [
        103430,
        103660.95
      ],
      "concreteMedian": [
        101711.167866,
        106120.365041
      ]
    },
    {
      "name": "DONALD",
      "kind": "girder",
      "lat": 51.48471794,
      "lon": -117.17872811,
      "from": 119865,
      "to": 120172,
      "source": "BC 01605"
    },
    {
      "name": "DONALD O/H",
      "kind": "girder",
      "lat": 51.486357,
      "lon": -117.172415,
      "from": 120525,
      "to": 120669,
      "source": "OSM 135466539/53025763"
    },
    {
      "name": "Highway 1 · 208347273",
      "kind": "girder",
      "lat": 51.086908,
      "lon": -117.921917,
      "from": 24846,
      "to": 24895,
      "source": "OSM 208347273"
    },
    {
      "name": "Highway 1 · 270272512",
      "kind": "girder",
      "lat": 51.192865,
      "lon": -117.748264,
      "from": 43156,
      "to": 43181,
      "source": "OSM 270272512"
    }
  ],
  "hwy1-golden-banff-dev-v1": [
    {
      "name": "Yoho",
      "kind": "girder",
      "lat": 51.294446,
      "lon": -116.851734,
      "from": 6707,
      "to": 6908,
      "source": "OSM 52039157/154714220"
    },
    {
      "name": "Kicking Horse cantilever",
      "kind": "girder",
      "lat": 51.288945,
      "lon": -116.830824,
      "from": 8518,
      "to": 8740,
      "source": "OSM 1364242352/1364242354"
    },
    {
      "name": "Park",
      "kind": "girder",
      "lat": 51.278639,
      "lon": -116.80996,
      "from": 10432,
      "to": 10948,
      "source": "OSM 154721986/154721987"
    },
    {
      "name": "Highway 1/93 · 269994549",
      "kind": "girder",
      "lat": 51.293819,
      "lon": -116.004067,
      "from": 97417,
      "to": 97443,
      "source": "OSM 269994549/269994556"
    },
    {
      "name": "Highway 1 · 1028559017",
      "kind": "girder",
      "lat": 51.443437,
      "lon": -116.232478,
      "from": 73176,
      "to": 73268,
      "source": "OSM 1028559017/1028559015"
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
export const directionalBridges: Readonly<Record<string, readonly {from:number;to:number;east:{way:number;from:number;to:number};west:{way:number;from:number;to:number};material:'steel'|'concrete';outerCapRail?:true;rail:readonly (readonly [number,number,number,number])[]}[]>> = {
  "hwy1-golden-banff-dev-v1": [
    {
      "from": 73176.41,
      "to": 73283.92,
      "east": {
        "way": 1028559017,
        "from": 73196.99,
        "to": 73268.32
      },
      "west": {
        "way": 1028559015,
        "from": 73176.42,
        "to": 73244.93
      },
      "material": "steel",
      "rail": [
        [
          3633.5,
          -1247,
          3596.5,
          -1221.5
        ],
        [
          3596.5,
          -1221.5,
          3561.5,
          -1193.5
        ],
        [
          3561.5,
          -1193.5,
          3529,
          -1163
        ],
        [
          3529,
          -1163,
          3456,
          -1084
        ],
        [
          3456,
          -1084,
          3430,
          -1059
        ],
        [
          3430,
          -1059,
          3402.5,
          -1036.5
        ],
        [
          3638,
          -1141.5,
          3614.5,
          -1128
        ],
        [
          3614.5,
          -1128,
          3386,
          -980
        ]
      ]
    },
    {
      "from": 80683.96,
      "to": 80823.09,
      "east": {
        "way": 53026839,
        "from": 80683.96,
        "to": 80775.75
      },
      "west": {
        "way": 53026847,
        "from": 80735.33,
        "to": 80823.08
      },
      "material": "concrete",
      "outerCapRail": true,
      "rail": [
        [
          8914.5,
          -5673.5,
          8693,
          -5550
        ],
        [
          8693,
          -5550,
          8319,
          -5343.5
        ]
      ]
    },
    {
      "from": 86226.65,
      "to": 86279.49,
      "east": {
        "way": 269994566,
        "from": 86239.43,
        "to": 86274.98
      },
      "west": {
        "way": 269994543,
        "from": 86226.66,
        "to": 86271.19
      },
      "material": "concrete",
      "rail": []
    }
  ]
};
