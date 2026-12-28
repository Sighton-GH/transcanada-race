import type {WorkshopPort,WorkshopRequest,WorkshopReply} from './tile-workshop';
export function owner(key:string){
  let h=0;
  for(let i=0;i<key.length;i++)h=Math.imul(31,h)+key.charCodeAt(i)|0;
  return (h^(h>>>8))&1;
}
/** Requests keep their original id. A neighbour copy uses a negative id. */
export class Pair implements WorkshopPort{
  onmessage:WorkshopPort['onmessage']=null;
  onerror:WorkshopPort['onerror']=null;
  private ready=0;
  private pending=new Map<number,string>();
  constructor(private ports:[WorkshopPort,WorkshopPort]){
    for(const port of ports){
      port.onerror=e=>this.onerror?.(e);
      port.onmessage=e=>{
        const reply:WorkshopReply=e.data;
        if(reply.type==='ready'&&++this.ready<2)return;
        if('id' in reply&&(reply.type==='done'||reply.type==='near'||reply.type==='failed')){
          const tileId=this.pending.get(reply.id);
          this.pending.delete(reply.id);
          if(tileId&&reply.type!=='failed')
            ports[1-owner(tileId)].postMessage({type:'stand',tileId,id:-reply.id});
        }
        this.onmessage?.(e);
      };
    }
  }
  postMessage(m:WorkshopRequest){
    if(m.type==='release'){
      this.pending.delete(m.id);
      for(const p of this.ports){p.postMessage(m);p.postMessage({type:'release',id:-m.id});}
    }else if(m.type==='stand'||m.type==='open'){
      for(const p of this.ports)p.postMessage(m);
    }else{
      if(m.type==='prepare')this.pending.set(m.id,m.tileId);
      this.ports[owner(m.tileId)].postMessage(m);
    }
  }
  terminate(){this.pending.clear();for(const p of this.ports)p.terminate();}
}
