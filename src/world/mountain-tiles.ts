/**
 * The land within about 32 km of the highway (scripts/mountain-tiles.mjs): heights every 97 m and
 * what covers them where OpenStreetMap says so. One packed file for each zoom 10 map tile (about
 * 25 km across), read as the drive comes near. The far land and the hillsides both ask here.
 */
import {MOUNTAIN_TILES} from '../render/generated/mountain-tiles';
import {readBoundedBytes} from './bounded-bytes';
import {sha256} from './route';
import {stallLimited} from './steady-fetch';

export const MOUNTAIN_ZOOM=10,MOUNTAIN_SAMPLES=257,MOUNTAIN_CELLS=MOUNTAIN_SAMPLES-1;
const UNIT_M=2,WORLD=256*2**MOUNTAIN_ZOOM;
/** Cover classes, as scripts/mountain-tiles.mjs writes them. */
export const COVER={unknown:0,town:1,farm:2,wood:3,open:4,bare:5,wet:6,ice:7,water:8} as const;
/** What a class means to the land shader: ice (+1) or water (-1), how far the map is known, and wood (+1), open (0) or town (-1). */
export const COVER_SHARES:ReadonlyArray<readonly [number,number,number]>=[[0,0,0],[0,1,-1],[0,1,0],[0,1,1],[0,.8,0],[0,1,0],[0,.7,.1],[1,1,0],[-1,1,0]];

export interface MountainTile {readonly x:number;readonly y:number;/** Metres above the sea. */readonly heights:Uint16Array;readonly cover:Uint8Array}
export type MountainTileInfo=(typeof MOUNTAIN_TILES)[number];
const listed=new Map(MOUNTAIN_TILES.map(t=>[`${t[0]}/${t[1]}`,t]));
export const mountainTileAt=(x:number,y:number):MountainTileInfo|undefined=>listed.get(`${x}/${y}`);
export const mountainTileUrl=(t:MountainTileInfo)=>`/art/mountain-tiles/${MOUNTAIN_ZOOM}-${t[0]}-${t[1]}-${t[2]}.bin`;

/** Sample column and row (over the whole map) of a place, and back. */
export const mountainColumn=(lon:number)=>(lon+180)/360*WORLD-.5;
export const mountainRow=(lat:number)=>{const r=lat*Math.PI/180;return (1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*WORLD-.5;};
export const mountainLon=(column:number)=>(column+.5)/WORLD*360-180;
export const mountainLat=(row:number)=>Math.atan(Math.sinh(Math.PI*(1-2*(row+.5)/WORLD)))*180/Math.PI;

export function unpackMountainTile(info:Pick<MountainTileInfo,0|1>,bytes:Uint8Array):MountainTile{
 const n=MOUNTAIN_SAMPLES*MOUNTAIN_SAMPLES;if(bytes.length!==n*3)throw new Error('Mountain tile has the wrong size');
 const heights=new Uint16Array(n);
 for(let y=0,i=0;y<MOUNTAIN_SAMPLES;y++)for(let x=0;x<MOUNTAIN_SAMPLES;x++,i++){
  const u=bytes[i]!|bytes[n+i]!<<8,d=(u>>>1)^-(u&1),guess=x&&y?heights[i-1]!+heights[i-MOUNTAIN_SAMPLES]!-heights[i-MOUNTAIN_SAMPLES-1]!:x?heights[i-1]!:y?heights[i-MOUNTAIN_SAMPLES]!:0;heights[i]=guess+d;
 }
 for(let i=0;i<n;i++)heights[i]=heights[i]!*UNIT_M;
 return {x:info[0],y:info[1],heights,cover:bytes.slice(n*2)};
}
/** Old browsers cannot unpack the tiles; the coarser far land then stands everywhere. */
export const canUnpackMountains=()=>typeof DecompressionStream!=='undefined';

/** The tiles in memory, shared by everything that asks, the least used dropped first. */
export class MountainTiles {
 private readonly held=new Map<string,MountainTile>();private readonly asked=new Map<string,Promise<MountainTile|null>>();
 constructor(private readonly fetcher:typeof fetch=(input,init)=>fetch(input,init),private readonly room=64){}
 get(x:number,y:number):MountainTile|undefined{const key=`${x}/${y}`,t=this.held.get(key);if(t){this.held.delete(key);this.held.set(key,t);}return t;}
 load(info:MountainTileInfo):Promise<MountainTile|null>{
  const key=`${info[0]}/${info[1]}`,have=this.get(info[0],info[1]);if(have)return Promise.resolve(have);
  if(!canUnpackMountains())return Promise.resolve(null);
  let p=this.asked.get(key);
  if(!p){p=(async()=>{try{
    const res=await stallLimited(this.fetcher)(mountainTileUrl(info));if(!res.ok||!res.body||!canUnpackMountains()){void res.body?.cancel().catch(()=>undefined);return null;}
    const packed=await readBoundedBytes(res.body,info[3]);if((await sha256(packed.buffer)).slice(0,12)!==info[2])return null;
    const stream=new Response(packed).body!.pipeThrough(new DecompressionStream('gzip'));
    const bytes=await readBoundedBytes(stream,MOUNTAIN_SAMPLES*MOUNTAIN_SAMPLES*3),tile=unpackMountainTile(info,bytes);
    this.held.set(key,tile);for(const k of this.held.keys()){if(this.held.size<=this.room)break;this.held.delete(k);}return tile;
   }catch{return null;}finally{this.asked.delete(key);}})();this.asked.set(key,p);}
  return p;
 }
 /** Cover shares at a place, blended between samples; null where no tile is in memory. */
 coverAt(lat:number,lon:number):[number,number,number]|null{
  const fx=mountainColumn(lon),fy=mountainRow(lat),ix=Math.floor(fx),iy=Math.floor(fy),t=this.get(ix>>8,iy>>8);if(!t)return null;
  const u=fx-ix,v=fy-iy,at=((iy&255)*MOUNTAIN_SAMPLES)+(ix&255),out:[number,number,number]=[0,0,0];
  for(const [i,w] of [[at,(1-u)*(1-v)],[at+1,u*(1-v)],[at+MOUNTAIN_SAMPLES,(1-u)*v],[at+MOUNTAIN_SAMPLES+1,u*v]] as const){const s=COVER_SHARES[t.cover[i]!]!;out[0]+=s[0]*w;out[1]+=s[1]*w;out[2]+=s[2]*w;}
  return out;
 }
}
