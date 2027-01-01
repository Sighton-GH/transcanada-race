import {COLLECTOR_V13_ARCHIVE} from './generated/port-collector-v13';
export type CollectorV13Row=readonly [number,number,number,number,number,number,number,number,number,number,number];
export const COLLECTOR_V13_IDS=Object.keys(COLLECTOR_V13_ARCHIVE);
const cache=new Map<string,readonly CollectorV13Row[]>();
const scale=[1000,1000,1000,100000,100000,100000,1000,1000,1000,1000,1000] as const;
/** The archived old pavement is only decoded when an old nearby save/replay
 * needs it. Do not expand thousands of historical rows at game startup. */
export function collectorV13Rows(id:string):readonly CollectorV13Row[]{
 const known=cache.get(id);if(known)return known;
 const archive=COLLECTOR_V13_ARCHIVE[id];if(!archive)return [];
 const [count,encoded]=archive,bytes=atob(encoded),prev=Array<number>(11).fill(0),rows:CollectorV13Row[]=[];
 let k=0;
 for(let i=0;i<count;i++){
  const row:number[]=[];
  for(let j=0;j<scale.length;j++){
   let value=0,shift=0,b:number;
   do{if(k>=bytes.length||shift>28)throw Error('Invalid collector v13 archive');b=bytes.charCodeAt(k++);value|=(b&127)<<shift;shift+=7;}while(b&128);
   const delta=(value>>>1)^-(value&1),n=prev[j]!+delta;prev[j]=n;row.push(n/scale[j]!);
  }
  rows.push(row as unknown as CollectorV13Row);
 }
 if(k!==bytes.length)throw Error('Trailing collector v13 archive bytes');
 cache.set(id,rows);return rows;
}

type OldSegment={id:string;a:CollectorV13Row;b:CollectorV13Row};
const CELL_M=32;
let nearby:Map<string,OldSegment[]>|undefined;
const cell=(x:number,z:number)=>Math.floor(x/CELL_M)+':'+Math.floor(z/CELL_M);
/** Index the actual historical pavement footprint once. Long replays need
 * not scan seven thousand old cross-sections for each vehicle and frame. */
export function collectorV13Segments(x:number,z:number):readonly OldSegment[]{
 if(!nearby){
  nearby=new Map();
  for(const id of COLLECTOR_V13_IDS){const rows=collectorV13Rows(id);
   for(let i=1;i<rows.length;i++){const a=rows[i-1]!,b=rows[i]!,segment={id,a,b},reach=Math.max(Math.abs(a[6]),Math.abs(a[7]),Math.abs(b[6]),Math.abs(b[7]))+.2;
    for(let ix=Math.floor((Math.min(a[0],b[0])-reach)/CELL_M);ix<=Math.floor((Math.max(a[0],b[0])+reach)/CELL_M);ix++)for(let iz=Math.floor((Math.min(a[1],b[1])-reach)/CELL_M);iz<=Math.floor((Math.max(a[1],b[1])+reach)/CELL_M);iz++){
     const key=ix+':'+iz,list=nearby.get(key);if(list)list.push(segment);else nearby.set(key,[segment]);
    }
   }
  }
 }
 return nearby.get(cell(x,z))??[];
}
