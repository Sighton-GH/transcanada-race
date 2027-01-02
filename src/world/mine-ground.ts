import {LocalFrame, type Geodetic} from './geodesy';
import {insideRing} from './building-kinds';
import {LAND} from './land-classes';
import {NEW_AFTON_MINE_RING} from './generated/new-afton-mine';

/** The mapped industrial *mine* is not a paved industrial yard. Do not
 * grade its whole open ground as a parking lot; explicit parking and actual
 * building pads remain independently mapped. OSM way 843551594, v7. */
export function newAftonMineGround(routeId:string,origin:Geodetic):((x:number,z:number)=>boolean)|undefined{
 if(routeId!=='hwy1-cache-creek-kamloops-dev-v1')return undefined;
 const frame=new LocalFrame(origin),ring=NEW_AFTON_MINE_RING.map(([lat,lon])=>frame.toLocal({lat,lon,height:origin.height}));
 const x0=Math.min(...ring.map(p=>p.x)),x1=Math.max(...ring.map(p=>p.x)),z0=Math.min(...ring.map(p=>p.z)),z1=Math.max(...ring.map(p=>p.z));
 return (x,z)=>x>=x0&&x<=x1&&z>=z0&&z<=z1&&insideRing(ring,x,z);
}


// Explicit parking stays a lot even inside a mining property. Other source
// land-use classes keep their existing treatment.
export function pavedLotGround(kind:number|undefined,mappedMine:boolean):boolean{
 return kind===LAND.parking||kind===LAND.commercial||kind===LAND.industrial&&!mappedMine;
}
