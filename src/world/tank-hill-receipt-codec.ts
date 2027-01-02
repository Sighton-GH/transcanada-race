import type {TankHillReceipt} from './tank-hill-pose-migration';
type Kind='terrain'|'road'|'shoulder';
interface Packed {
 readonly rawSha256:string;
 readonly metadata:Omit<TankHillReceipt,'surfaces'>;
 readonly offset:readonly number[];
 readonly surfaces:Readonly<Record<Kind,{readonly p:string;readonly f:string;readonly indexBytes:number}>>;
}
function bytes(text:string):DataView{
 const raw=atob(text),buffer=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)buffer[i]=raw.charCodeAt(i);
 return new DataView(buffer.buffer);
}
type PackedSurface={readonly p:string;readonly f:string;readonly indexBytes:number};
export function decodeTankHillSurface(surface:PackedSurface,offset:readonly number[]){
 const p=bytes(surface.p),f=bytes(surface.f),width=surface.indexBytes;
 if(p.byteLength%12||(width!==2&&width!==4)||f.byteLength%(3*width))throw Error('Invalid Tank Hill packed receipt');
 const positions=new Float64Array(p.byteLength/4),indices=width===2?new Uint16Array(f.byteLength/2):new Uint32Array(f.byteLength/4);
 for(let i=0;i<positions.length;i++)positions[i]=p.getInt32(i*4,true)/1000+offset[i%3]!;
 for(let i=0;i<indices.length;i++){const n=width===2?f.getUint16(i*2,true):f.getUint32(i*4,true);if(n>=positions.length/3)throw Error('Invalid Tank Hill triangle index');indices[i]=n;}
 return {positions,indices};
}
export function decodeTankHillSolids(encoded:string):Float64Array{
 const p=bytes(encoded);if(p.byteLength%32)throw Error('Invalid Tank Hill solids');
 const out=new Float64Array(p.byteLength/4);for(let i=0;i<out.length;i++)out[i]=p.getInt32(i*4,true)/1000;return out;
}
/** Decode only for historical files near the affected native rectangle. A
 * regular new/continuing game never builds these triangle buffers. */
export function decodeTankHillReceipt(packed:Packed):TankHillReceipt{
 const out={} as Record<Kind,ReturnType<typeof decodeTankHillSurface>>;
 for(const kind of ['terrain','road','shoulder'] as const)out[kind]=decodeTankHillSurface(packed.surfaces[kind],packed.offset);
 return {...packed.metadata,surfaces:out};
}
