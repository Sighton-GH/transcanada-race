import {TANK_HILL} from './generated/tank-hill';
import type {LandCell} from './land-map';
/** Exact source-cell rail replacement after verifying the original published
 * cell digest. Both terrain painting and the physical/visual rail builder
 * consume the same corrected packed geometry; train line identifiers and
 * global along-distance fields remain intact. */
export function withTankHillRails(routeId:string,sha256:string,cell:LandCell):LandCell{
 if(routeId!==TANK_HILL.routeId)return cell;
 const source=TANK_HILL.railCells.find(c=>c.i===cell.i&&c.j===cell.j&&c.sha256===sha256);
 if(!source)return cell;
 const rails=[...cell.rails];
 for(const change of source.changes){
  if(JSON.stringify(rails[change.index])!==JSON.stringify(change.expected))throw Error('Tank Hill source rail cell changed');
  rails[change.index]=change.replacement;
 }
 return {...cell,rails};
}
