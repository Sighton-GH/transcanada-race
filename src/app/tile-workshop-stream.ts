/** Split backing stores before structured clone. Preserve typed subviews sharing
 * the same buffer and keep the worker's copy alive for neighbouring tiles. */
export const BLOCK_BYTES=256*1024;
export type Packet={slot:number;offset:number;size:number;bytes:Uint8Array};
const views={Float64Array,Float32Array,Uint32Array,Int32Array,Uint16Array,Int16Array,Uint8Array,Int8Array,Uint8ClampedArray,DataView};
export function encodePacket(value:unknown){
 const ids=new Map<ArrayBufferLike,number>();
 const slot=(b:ArrayBufferLike)=>{
   if(!ids.has(b))ids.set(b,ids.size);
   return ids.get(b)!;
 };
 function visit(v:unknown):unknown{
   if(!v||typeof v!=='object')return v;
   if(ArrayBuffer.isView(v))return {transferSlot:slot(v.buffer),view:v.constructor.name,offset:v.byteOffset,bytes:v.byteLength};
   if(v instanceof ArrayBuffer)return {transferSlot:slot(v)};
   if(Array.isArray(v)){
     if(v.length>4096&&typeof v[0]==='number')return {transferSlot:slot(Float64Array.from(v).buffer),view:'array'};
     return v.length&&typeof v[0]==='object'?v.map(visit):v;
   }
   if(Object.getPrototypeOf(v)!==Object.prototype)return v;
   return Object.fromEntries(Object.entries(v).map(([k,a])=>[k,visit(a)]));
 }
 const header=visit(value);
 function* blocks():Generator<Packet>{
   for(const [buffer,slot] of ids){
     const size=buffer.byteLength;
     for(let offset=0;offset<Math.max(1,size);offset+=BLOCK_BYTES)
       yield {slot,offset,size,bytes:new Uint8Array(buffer,offset,Math.min(BLOCK_BYTES,size-offset)).slice()};
   }
 }
 return {header,blocks};
}
export class Receiver{
 private buffers:ArrayBuffer[]=[];
 append(p:Packet){
   if(p.offset===0&&p.size===p.bytes.byteLength&&p.bytes.buffer instanceof ArrayBuffer&&p.size===p.bytes.buffer.byteLength){
     this.buffers[p.slot]=p.bytes.buffer;
     return;
   }
   const b=this.buffers[p.slot]??=new ArrayBuffer(p.size);
   new Uint8Array(b,p.offset,p.bytes.length).set(p.bytes);
 }
 finish<T>(header:unknown):T{
   const visit=(value:unknown):unknown=>{
     if(!value||typeof value!=='object')return value;
     const v=value as Record<string,unknown>&{transferSlot?:number;view?:string;byteOffset?:number;length?:number};
     if(typeof v.transferSlot==='number'){
       const b=this.buffers[v.transferSlot];
       if(!v.view)return b;
       if(v.view==='array')return Array.from(new Float64Array(b));
       if(v.view==='DataView')return new DataView(b,v.offset,v.bytes);
       const C=views[v.view as Exclude<keyof typeof views,'DataView'>];
       return new C(b,v.offset,v.bytes/C.BYTES_PER_ELEMENT);
     }
     if(Array.isArray(v))return v.length&&typeof v[0]==='object'?v.map(visit):v;
     if(Object.getPrototypeOf(v)!==Object.prototype)return v;
     for(const key in v)v[key]=visit(v[key]);
     return v;
   };
   const result=visit(header) as T;
   this.buffers=[];
   return result;
 }
}
