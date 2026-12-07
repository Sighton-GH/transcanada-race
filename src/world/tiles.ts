import { LocalFrame } from './geodesy';
import type { Geodetic } from './geodesy';
import { WorldRoute } from './route';
import type { RoutePackage, RouteSample, RouteProjection } from './route';
import { WorldPackageCache } from './streaming';
import type { CriticalPackage } from './streaming';
export interface RouteTileManifest {
  schemaVersion: 1;
  id: string;
  fullRouteComplete: boolean;
  totalLength: number;
  origin: Geodetic;
  tiles: CriticalPackage[];
}
export function validateTileManifest(manifest: RouteTileManifest): void {
  if (manifest.schemaVersion !== 1 || !Number.isFinite(manifest.totalLength) || manifest.totalLength <= 0 || !Array.isArray(manifest.tiles) || !manifest.tiles.length) throw new Error('Invalid tiled route manifest');
  const ids=new Set<string>(); let end=0;
  for(const tile of manifest.tiles) {
    if(ids.has(tile.id) || !tile.id || !Number.isFinite(tile.start) || !Number.isFinite(tile.end) || tile.end <= tile.start || Math.abs(tile.start-end)>0.01) throw new Error('Gap, overlap or duplicate in route tile coverage');
    ids.add(tile.id);end=tile.end;
  }
  if(Math.abs(end-manifest.totalLength)>0.01)throw new Error('Route tile coverage does not reach declared endpoint');
}
/**
 * Streaming route data and collision installation are distinct states. Consumers may
 * only advance when canAdvance is true; loading geometry alone never grants access.
 */
export class RouteTileManager {
  readonly cache: WorldPackageCache;
  private readonly routes=new Map<string,WorldRoute>();
  private readonly collisionReady=new Set<string>();
  private frame: LocalFrame;
  constructor(readonly manifest: RouteTileManifest, fetcher: typeof fetch=fetch, budgetBytes=32*1024*1024) {
    validateTileManifest(manifest);this.frame=new LocalFrame(manifest.origin);this.cache=new WorldPackageCache(budgetBytes,fetcher);
  }
  required(chainage:number,speed:number,latencySeconds=2):CriticalPackage[] {
    if(![chainage,speed,latencySeconds].every(Number.isFinite)||latencySeconds<0)throw new Error('Invalid streaming demand');
    const front=Math.min(this.manifest.totalLength,chainage+Math.max(200,Math.abs(speed)*(latencySeconds+3)));
    return this.manifest.tiles.filter(t=>t.end>=Math.max(0,chainage-150)&&t.start<=front);
  }
  async prepare(chainage:number,speed:number,latencySeconds=2):Promise<string[]> {
    if(chainage<0||chainage>this.manifest.totalLength)throw new Error('Requested position outside covered route');
    const required=this.required(chainage,speed,latencySeconds);this.cache.pin(required.map(t=>t.id));
    const added:string[]=[];
    // Fetch in manifest order: mandatory near collision coverage is prioritized first.
    for(const tile of required) {
      if(this.routes.has(tile.id))continue;
      const bytes=await this.cache.load(tile);
      let data:RoutePackage;
      try { data=JSON.parse(new TextDecoder().decode(bytes)) as RoutePackage; } catch { throw new Error('Malformed route tile JSON'); }
      const route=new WorldRoute(data);
      if(Math.abs(route.points[0]!.chainage-tile.start)>0.01||Math.abs(route.length-tile.end)>0.01)throw new Error('Route tile chainage disagrees with manifest');
      route.rebase(this.frame.origin);
      const previous=this.manifest.tiles[this.manifest.tiles.indexOf(tile)-1];
      const prevRoute=previous?this.routes.get(previous.id):undefined;
      if(prevRoute) {
        const a=prevRoute.points[prevRoute.points.length-1]!,b=route.points[0]!;
        if(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>0.02)throw new Error('Route tile seam mismatch');
      }
      const next=this.manifest.tiles[this.manifest.tiles.indexOf(tile)+1];
      const nextRoute=next?this.routes.get(next.id):undefined;
      if(nextRoute) {
        const a=route.points[route.points.length-1]!,b=nextRoute.points[0]!;
        if(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>0.02)throw new Error('Route tile seam mismatch');
      }
      this.routes.set(tile.id,route);added.push(tile.id);
    }
    // Match parsed-object residency to the bounded byte cache. Never keep the world in RAM.
    for(const id of this.routes.keys()) if(!this.cache.has(id)){this.routes.delete(id);this.collisionReady.delete(id);}
    return added;
  }
  /** Call only after the actual physics colliders for this tile have been installed. */
  markCollisionReady(id:string):void {
    if(!this.routes.has(id))throw new Error('Cannot mark unloaded collision geometry ready');
    this.collisionReady.add(id);
  }
  canAdvance(chainage:number,speed:number,latencySeconds=2):boolean {
    if(chainage<0||chainage>this.manifest.totalLength)return false;
    const required=this.required(chainage,speed,latencySeconds);
    return required.length>0 && required.every(t=>this.routes.has(t.id)&&this.collisionReady.has(t.id));
  }
  sample(chainage:number):RouteSample {
    if(!Number.isFinite(chainage)||chainage<0||chainage>this.manifest.totalLength)throw new Error('Outside source route coverage');
    const tile=this.manifest.tiles.find(t=>t.start<=chainage&&t.end>=chainage);
    const route=tile?this.routes.get(tile.id):undefined;
    if(!route)throw new Error('Critical route tile not loaded');
    return route.sample(chainage);
  }
  project(x:number,z:number,previousChainage:number):RouteProjection {
    let best:RouteProjection|undefined;
    for(const route of this.routes.values()) {
      if(route.length<previousChainage-250||route.points[0]!.chainage>previousChainage+250)continue;
      const projection=route.project(x,z,previousChainage,250);
      if(!best||projection.distance<best.distance)best=projection;
    }
    if(!best)throw new Error('No loaded adjacent route geometry');return best;
  }
  rebase(origin:Geodetic):{oldFrame:LocalFrame;newFrame:LocalFrame} {
    const oldFrame=this.frame;this.frame=new LocalFrame(origin);
    for(const route of this.routes.values())route.rebase(origin);
    return {oldFrame,newFrame:this.frame};
  }
  clear():void {this.cache.clear();this.routes.clear();this.collisionReady.clear();}
  get loadedTileCount():number{return this.routes.size;}
}
