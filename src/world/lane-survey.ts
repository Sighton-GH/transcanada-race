import {tankHillLaneWidth,tankHillSection,type TankHillRoute} from './tank-hill';
import { HOPE_ROUTE_ID } from './highway-lanes';
import { carriagewayWidthForLanes } from './carriageway';
import { SURVEY } from './generated/lane-survey';
import { sectionChainage } from './route-sections';
import type { RouteCoordinate, RoutePackage } from './route';

type Road = TankHillRoute;
type Counts = readonly [number, number][];
type Transfers=readonly [number,number,number,number,"joins"|"leaves"|"through",number][];
export type SourceLaneTransfer=readonly [fromM:number,toM:number,combinedWidthM:number];
const WIDENING = .02; // One 3.6 m lane over 180 m.
const TWO = carriagewayWidthForLanes(2);

/** Width of the mapped lane block, including the approaches to changes.
 * Take the upper envelope of tapers so that short adjacent sections do not
 * acquire a sudden step. No transition from one to five lanes reaches 721 m. */
function width(counts: Counts, s: number,transfers?:Transfers): number {
  let i = 0;
  while (i + 1 < counts.length && counts[i+1]![0] <= s) i++;
  let w = carriagewayWidthForLanes(counts[i]![1]);
  for (let j=i+1;j<counts.length && counts[j]![0]-s<721;j++)
    w = Math.max(w, carriagewayWidthForLanes(counts[j]![1]) - WIDENING * (counts[j]![0]-s));
  for (let j=i;j>0 && s-counts[j]![0]<721;j--)
    w = Math.max(w, carriagewayWidthForLanes(counts[j-1]![1]) - WIDENING * (s-counts[j]![0]));
  return sourceTransferWidth(transfers,s)??w;
}

/** Width of the connected surveyed block, without the separately drawn auxiliary lanes.
 * Keep the same profile at original and adaptively inserted road stations. */
function sourceTransferWidth(transfers:Transfers|undefined,s:number):number|undefined {
  if(!transfers?.length)return;
  const first=transfers[0]!,last=transfers.at(-1)!;
  if(s<first[0]-Math.abs(first[3]-first[2])*3.6/WIDENING||s>last[1]+Math.abs(last[3]-last[2])*3.6/WIDENING)return;
  let lanes=first[2];
  for(const [from,to,before,after] of transfers){
    if(s<from)break;
    if(s<=to){const t=(s-from)/(to-from);return carriagewayWidthForLanes(before+((after-before)*t));}
    lanes=after;
  }
  return carriagewayWidthForLanes(lanes);
}
/**
 * A short mapped five-lane apex can fall between two baked 12m stations.
 * Add width-only knots AFTER the centreline has been eased, using that
 * existing line and heights. This leaves source tile sections and the
 * physical alignment untouched, but makes geometry and paint share the
 * exact surveyed taper boundaries. Recompute widths at the eased stations
 * so a newly inserted curve row doesn't inherit the old interpolation.
 */
export function sourceLaneTransferStations(routeId:string,points:RouteCoordinate[]):RouteCoordinate[]{
  const transfers=SURVEY[routeId]?.eastTransfers;
  if(!transfers?.length||points.length<2)return points;
  const first=points[0]!.chainage,last=points.at(-1)!.chainage;
  const knots=[...new Set(transfers.flatMap(t=>[t[0],t[1]]))].filter(s=>s>first&&s<last&&s>800&&s<last-1800).sort((a,b)=>a-b);
  const result:RouteCoordinate[]=[];
  let k=0;
  for(let i=0;i<points.length;i++){
    const p=points[i]!,a=points[i-1];
    while(a&&k<knots.length&&knots[k]!<=p.chainage){
      const s=knots[k++]!;
      // Do not duplicate an existing source station.
      if(s<=a.chainage+1e-6||s>=p.chainage-1e-6)continue;
      const t=(s-a.chainage)/(p.chainage-a.chainage),lerp=(x:number,y:number)=>x+(y-x)*t;
      result.push({...a,chainage:s,lat:lerp(a.lat,p.lat),lon:lerp(a.lon,p.lon),height:lerp(a.height,p.height),width:sourceTransferWidth(transfers,s)!});
    }
    const w=p.chainage>800&&p.chainage<last-1800?sourceTransferWidth(transfers,p.chainage):undefined;
    result.push(w===undefined?p:{...p,width:w});
  }
  return result;
}

/** Exact transition endpoints shared by the surveyed mainline and generated connector. */
export function sourceLaneTransferForWay(way:number,connection:"joins"|"leaves"):SourceLaneTransfer|undefined{
  const t=SURVEY[HOPE_ROUTE_ID]?.eastTransfers?.find(row=>row[4]===connection&&row[5]===way);
  return t?[t[0],t[1],carriagewayWidthForLanes(Math.max(t[2],t[3]))]:undefined;
}

/** The odd lane on a two-way road defaults east unless directional tags
 * assign it west. The same decision is used for centre paint and drivers. */
export function eastHasExtra(route: Road, s: number): boolean {
  if (!route.id) return true;
  if(tankHillSection(route,s)!==undefined)return false;
  const { routeId, chainage } = sectionChainage(route.id, s);
  return !SURVEY[routeId]?.pass.some(([from,to]) => chainage >= from && chainage < to);
}

/** The separate westbound carriageway's own lane width, including its tapers. */
export function westWidth(route: Road, s: number, fallback: number): number {
  if (!route.id) return fallback;
  const { routeId, chainage } = sectionChainage(route.id, s);
  const table = SURVEY[routeId];
  return table ? width(table.west, chainage) : fallback;
}

/** Apply only to the original stations of each streamed package. The Hope
 * start grid and the surveyed approach to the Water Avenue scoring line
 * retain their checked geometry. No point moves along or across the road. */
export function applyLaneSurvey(data: RoutePackage): void {
  const table = SURVEY[data.id];
  if (!table || data.eased) return;
  if (data.undivided) data.dividedSpans = table.divided.map(([from,to]) => [from,to]);
  const end = data.points.at(-1)!.chainage;
  for (const point of data.points) {
    const s = point.chainage;
    let w = width(table.east,s,table.eastTransfers);
    // A centre line can only swap sides of a passing lane where the third
    // lane has ended. Taper to two lanes at a direct change of direction.
    for (const [a,b] of table.pass) {
      const d = Math.min(Math.abs(a-s), Math.abs(b-s));
      if (d < 360) w = Math.min(w, TWO + d * WIDENING);
    }
    // One-lane split roads still need space for both directions at the noses.
    if (w < TWO) {
      const span = table.divided.find(([a,b]) => s >= a && s <= b);
      w = span ? Math.max(w, TWO - WIDENING * Math.min(s-span[0],span[1]-s)) : TWO;
    }
    if (data.id === HOPE_ROUTE_ID) {
      const blend = Math.min(1, Math.max(0, Math.min(s-200,end-s-1200)/600));
      w = point.width + blend*(w-point.width);
    }
    point.width = data.tankHillModel?(tankHillLaneWidth(s)??w):w;
  }
}
