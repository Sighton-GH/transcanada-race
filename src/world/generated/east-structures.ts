// scripts/east-structures.mjs • Contains information licensed under the Open Government Licence – British Columbia (MOT_ROAD_STRUCTURE_SP). © OpenStreetMap contributors, ODbL 1.0
import type { OverpassSpec } from '../highway-structures';
export const eastDecks: Readonly<Record<string, readonly OverpassSpec[]>> = {
  "hwy1-hope-cache-creek-dev-v1": [
    {
      "id": "mot-01418",
      "name": "Tank Hill Cpr U/P",
      "structureNumber": "01418",
      "kind": "rail",
      "chainageM": 120839,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 16,
      "alongFromM": 120828,
      "alongToM": 120850,
      "status": "modelled"
    },
    {
      "id": "mot-01490",
      "name": "Nicomen Cpr U/P",
      "structureNumber": "01490",
      "kind": "rail",
      "chainageM": 124557,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 16,
      "alongFromM": 124548,
      "alongToM": 124566,
      "status": "modelled"
    }
  ],
  "hwy1-cache-creek-kamloops-dev-v1": [
    {
      "id": "mot-02876",
      "name": "Afton O/P West",
      "structureNumber": "02876",
      "kind": "road",
      "chainageM": 71347,
      "skewDeg": 122.8,
      "lengthM": 31,
      "widthM": 9.2,
      "alongFromM": 71342,
      "alongToM": 71353,
      "status": "checked"
    },
    {
      "id": "mot-02876-2",
      "name": "Afton O/P East",
      "structureNumber": "02876",
      "kind": "road",
      "chainageM": 71381,
      "skewDeg": 120.1,
      "lengthM": 54,
      "widthM": 9.3,
      "alongFromM": 71369,
      "alongToM": 71379,
      "status": "checked"
    },
    {
      "id": "mot-02878",
      "name": "Copperhead Dr U/P",
      "structureNumber": "02878",
      "kind": "road",
      "chainageM": 75617,
      "skewDeg": 90.6,
      "lengthM": 52,
      "widthM": 19.9,
      "alongFromM": 75608,
      "alongToM": 75627,
      "status": "checked"
    },
    {
      "id": "mot-02879",
      "name": "Pacific Way U/P",
      "structureNumber": "02879",
      "kind": "road",
      "chainageM": 77266,
      "skewDeg": 89.7,
      "lengthM": 56,
      "widthM": 25.4,
      "alongFromM": 77243,
      "alongToM": 77269,
      "status": "checked"
    },
    {
      "id": "mot-02854",
      "name": "Aberdeen U/P",
      "structureNumber": "02854",
      "kind": "road",
      "chainageM": 78028,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 18.4,
      "alongFromM": 78019,
      "alongToM": 78038,
      "status": "modelled"
    },
    {
      "id": "mot-02910",
      "name": "Sagebrush O/P South",
      "structureNumber": "02910",
      "kind": "road",
      "chainageM": 79290,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 11.1,
      "alongFromM": 79285,
      "alongToM": 79296,
      "status": "modelled"
    },
    {
      "id": "mot-02379",
      "name": "Yellowhead Flyover",
      "structureNumber": "02379",
      "kind": "road",
      "chainageM": 83378,
      "skewDeg": 145.1,
      "lengthM": 94,
      "widthM": 9,
      "alongFromM": 83366,
      "alongToM": 83375,
      "status": "checked"
    }
  ],
  "hwy1-kamloops-salmon-arm-dev-v1": [
    {
      "id": "mot-02963",
      "name": "Kipp Road Ped O/P",
      "structureNumber": "02963",
      "kind": "pedestrian",
      "chainageM": 8537,
      "skewDeg": 95.3,
      "lengthM": 108,
      "widthM": 6,
      "alongFromM": 8525,
      "alongToM": 8546,
      "status": "checked"
    },
    {
      "id": "mot-02949",
      "name": "Pat Pedestrian O/P",
      "structureNumber": "02949",
      "kind": "pedestrian",
      "chainageM": 10851,
      "skewDeg": 96.4,
      "lengthM": 124,
      "widthM": 6,
      "alongFromM": 10853,
      "alongToM": 10860,
      "status": "checked"
    },
    {
      "id": "mot-02990",
      "name": "Tumbleweed U/P",
      "structureNumber": "02990",
      "kind": "road",
      "chainageM": 16611,
      "skewDeg": 104.9,
      "lengthM": 72,
      "widthM": 13.7,
      "alongFromM": 16593,
      "alongToM": 16607,
      "status": "checked"
    },
    {
      "id": "mot-01686",
      "name": "Lafarge Rr U/P",
      "structureNumber": "01686",
      "kind": "rail",
      "chainageM": 16946,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 31,
      "alongFromM": 16930,
      "alongToM": 16961,
      "status": "modelled"
    },
    {
      "id": "mot-00481",
      "name": "Squilax",
      "structureNumber": "00481",
      "kind": "road",
      "chainageM": 63527,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 11.9,
      "alongFromM": 63521,
      "alongToM": 63533,
      "status": "modelled"
    }
  ],
  "hwy1-salmon-arm-revelstoke-dev-v1": [],
  "hwy1-revelstoke-golden-dev-v1": [
    {
      "id": "mot-07884",
      "name": "Golden Donald Upper Rd U/P",
      "structureNumber": "07884",
      "kind": "road",
      "chainageM": 147597,
      "skewDeg": 76.6,
      "lengthM": 35,
      "widthM": 12.6,
      "alongFromM": 147590,
      "alongToM": 147603,
      "status": "checked"
    }
  ],
  "hwy1-golden-banff-dev-v1": [
    {
      "id": "mot-07896",
      "name": "Golden Hill Wildlife O/P",
      "structureNumber": "07896",
      "kind": "road",
      "chainageM": 745,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 9,
      "alongFromM": 741,
      "alongToM": 750,
      "status": "modelled"
    },
    {
      "id": "mot-03285",
      "name": "Glenogle Wildlife Op",
      "structureNumber": "03285",
      "kind": "road",
      "chainageM": 13688,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 9,
      "alongFromM": 13684,
      "alongToM": 13692,
      "status": "modelled"
    },
    {
      "id": "mot-03284",
      "name": "Palliser Wildlife Op",
      "structureNumber": "03284",
      "kind": "road",
      "chainageM": 20112,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 9,
      "alongFromM": 20108,
      "alongToM": 20115,
      "status": "modelled"
    },
    {
      "id": "osm-269994555",
      "name": "Banff wildlife crossing",
      "structureNumber": "269994555",
      "kind": "road",
      "chainageM": 96416,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 63,
      "alongFromM": 96384,
      "alongToM": 96447,
      "status": "modelled"
    },
    {
      "id": "osm-301944417",
      "name": "Banff wildlife crossing",
      "structureNumber": "301944417",
      "kind": "road",
      "chainageM": 101354,
      "skewDeg": 90,
      "lengthM": null,
      "widthM": 60,
      "alongFromM": 101324,
      "alongToM": 101384,
      "status": "modelled"
    }
  ]
};
