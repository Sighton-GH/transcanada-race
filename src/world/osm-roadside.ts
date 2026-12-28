import {pack4} from '../trials/pack-4';
import {Footprints,outline} from './outline.mjs';
/**
 * What OpenStreetMap shows beside the Hope drive, compiled offline by
 * scripts/osm/build-roadside.mjs from saved Overpass responses (docs/OSM-ROADSIDE.md):
 *
 * - planting overrides per stretch and side (forest, farmland, residential...), bundled in a
 *   generated module because the tree planner needs them synchronously;
 * - mapped water beside the road and building footprints near it, in a hashed file under the
 *   world folder, loaded once per drive.
 *
 * Data © OpenStreetMap contributors, Open Database License (ODbL) 1.0.
 */
import { fetchVerifiedJson, type WorldAssetDescriptor } from './route';

export interface OsmVegetationOverride {
  readonly fromM: number;
  readonly toM: number;
  /** -1 left, 1 right of the direction of travel. */
  readonly side: -1 | 1;
  /** A profile of the route's vegetation file. */
  readonly profile: string;
  /** The mapped land use the profile stands for. */
  readonly osmClass: string;
}

export interface OsmRoadsideIndex {
  readonly routeId: string;
  /** False until roadside data (saved OpenStreetMap responses or other open building footprints) has been compiled. */
  readonly available: boolean;
  /** Whether OpenStreetMap responses are part of it (planting overrides and water need them). */
  readonly osm: boolean;
  readonly attribution: string;
  /** Oldest and newest OSM database timestamp of the saved responses. */
  readonly osmBase: readonly [string, string] | null;
  readonly asset: WorldAssetDescriptor | null;
  readonly counts: { readonly overrides: number; readonly waterRows: number; readonly buildings: number };
  readonly overrides: readonly OsmVegetationOverride[];
}

/** [OSM id, centroid chainage, height m, ring as lon, lat, lon, lat... counter-clockwise from above, 'use/land use/m' hints for its look]. */
export type OsmBuildingRecord = readonly [string, number, number, readonly number[], string?];

export interface OsmRoadsideData {
  readonly schema: 'tcr-osm-roadside/1';
  readonly routeId: string;
  readonly attribution: string;
  readonly licence: string;
  /** Where the data came from, with each source's own attribution and licence. */
  readonly sources: readonly { readonly name: string; readonly attribution: string; readonly licence: string }[];
  readonly osmBase: readonly [string, string] | null;
  readonly water: { readonly rowStepM: number; readonly lateralStepM: number; readonly rows: readonly (readonly number[])[] };
  readonly buildings: readonly OsmBuildingRecord[];
}

export interface OsmBuilding {
  readonly id: string;
  readonly chainage: number;
  readonly heightM: number;
  /** What its OpenStreetMap tags say it is (src/world/building-kinds.ts BUILDING_USES), '' when they do not. */
  readonly fabric?:string;readonly service?:string;
  readonly use?: string;
  /** Mapped land use class at its centroid ('residential', 'built', 'farmland'...), '' when unmapped. */
  readonly land?: string;
  /** The height is a default for its type rather than measured or mapped. */
  readonly modelledHeight?: boolean;
  /** Footprint vertices (not closed), counter-clockwise seen from above. */
  readonly ring: readonly { readonly lon: number; readonly lat: number }[];
}

const MAX_BUILDING_HEIGHT_M = 120;

/** Throws unless the roadside file is well formed for the route. */
export function validateOsmRoadside(data: OsmRoadsideData, routeId: string): void {
  if (data?.schema !== 'tcr-osm-roadside/1') throw new Error('Roadside file has the wrong schema');
  if (data.routeId !== routeId) throw new Error(`Roadside file is for ${data.routeId}, not ${routeId}`);
  if (!Array.isArray(data.sources) || !data.sources.length || typeof data.attribution !== 'string') throw new Error('Roadside file lacks its sources and attribution');
  for (const source of data.sources) {
    if (typeof source.attribution !== 'string' || !source.attribution.trim() || !data.attribution.includes(source.attribution)) throw new Error(`Roadside file lacks the attribution of ${source.name}`);
    if (source.licence === 'ODbL-1.0' && !/OpenStreetMap contributors/.test(source.attribution)) throw new Error('Roadside file lacks its OpenStreetMap attribution');
  }
  const { rowStepM, lateralStepM, rows } = data.water;
  if (!(rowStepM > 0 && lateralStepM > 0) || !Array.isArray(rows)) throw new Error('Roadside water rows are malformed');
  let previous = -1;
  for (const row of rows) {
    if (!Number.isInteger(row[0]) || row[0]! <= previous || row.length < 3 || row.length % 2 !== 1) throw new Error('Roadside water row is malformed');
    previous = row[0]!;
    for (let i = 1; i < row.length; i += 2) if (!(Number.isFinite(row[i]) && row[i + 1]! > row[i]!)) throw new Error('Roadside water interval is malformed');
  }
  let chainage = -Infinity;
  for (const [id, at, height, ring, hint] of data.buildings) {
    if (typeof id !== 'string' || !(at >= chainage) || !(height > 0 && height <= MAX_BUILDING_HEIGHT_M)) throw new Error(`Roadside building ${id} is malformed`);
    if (!Array.isArray(ring) || ring.length < 6 || ring.length % 2 || !ring.every(Number.isFinite)) throw new Error(`Roadside building ${id} has a malformed footprint`);
    if (hint !== undefined && (typeof hint !== 'string' || !/^[a-z]*\/[a-z]*\/m?(?:\/[a-z]*(?:;[a-z]+){0,3}\/[a-z]*)?$/.test(hint))) throw new Error(`Roadside building ${id} has malformed hints`);
    chainage = at;
  }
}

/** The loaded roadside file: water and building lookups by chainage. */
export class OsmRoadside {
  private readonly water = new Map<number, readonly number[]>();
  private readonly suppressed?:Uint8Array;
  private readonly buildingChainages: number[];
  constructor(readonly data: OsmRoadsideData) {
    for (const row of data.water.rows) this.water.set(row[0]!, row);
    this.buildingChainages = data.buildings.map(b => b[1]);
    if(pack4.review==='a')this.suppressed=duplicateRows(data.buildings);
  }
  /** Whether OpenStreetMap maps water at this point (lateral: metres right of the centreline). */
  waterAt(chainage: number, lateral: number): boolean {
    const row = this.water.get(Math.round(chainage / this.data.water.rowStepM));
    if (!row) return false;
    for (let i = 1; i < row.length; i += 2) if (lateral >= row[i]! && lateral <= row[i + 1]!) return true;
    return false;
  }
  /** Buildings whose centroid lies in [fromM, toM). */
  buildingsIn(fromM: number, toM: number): OsmBuilding[] {
    const list = this.buildingChainages;
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (list[mid]! < fromM) lo = mid + 1; else hi = mid; }
    const out: OsmBuilding[] = [];
    for (let i = lo; i < list.length && list[i]! < toM; i++) {
      if(this.suppressed?.[i])continue;
      const [id, chainage, heightM, flat, hint] = this.data.buildings[i]!, ring = [], [use = '', land = '', modelled = '',fabric='',service=''] = hint?.split('/') ?? [];
      for (let k = 0; k < flat.length; k += 2) ring.push({ lon: flat[k]!, lat: flat[k + 1]! });
      out.push({ id, chainage, heightM, ring, use, land,...(fabric?{fabric}:{}),...(service?{service}:{}), modelledHeight: modelled === 'm' });
    }
    return out;
  }
}

/** Loads and checks the roadside file of an index, or resolves null when it has none. */
export async function loadOsmRoadside(index: OsmRoadsideIndex, fetcher: typeof fetch): Promise<OsmRoadside | null> {
  if (!index.available || !index.asset) return null;
  const data = await fetchVerifiedJson<OsmRoadsideData>(index.asset, fetcher);
  validateOsmRoadside(data, index.routeId);
  return new OsmRoadside(data);
}

/** Filter the entire package before slicing by chainage. Overlap ratios are
 * invariant under this affine conversion of the source lon/lat coordinates. */
export function duplicateRows(rows:OsmRoadsideData['buildings']){
  const index=new Footprints(96),mask=new Uint8Array(rows.length);
  const order=rows.map((_,i)=>i).sort((i,j)=>{
    const a=rows[i],b=rows[j];
    const model=(hint?:string)=>Number(hint?.split('/')[2]==='m');
    return model(a[4])-model(b[4])||b[3].length-a[3].length||(a[0]<b[0]?-1:a[0]>b[0]?1:i-j);
  });
  for(const i of order){
    const flat=rows[i][3],ring=[];
    for(let k=0;k<flat.length;k+=2)ring.push({x:flat[k]*80000,z:flat[k+1]*110000});
    if(!index.add(outline(ring),.5))mask[i]=1;
  }
  return mask;
}
