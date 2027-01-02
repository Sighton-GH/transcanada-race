import {expect,it,vi} from 'vitest';
import {stride} from '../src/diagnostics/journal';

it('erases the journal and the copy the browser kept',async()=>{
  const output:Blob[]=[],deleted:string[]=[];
  vi.stubGlobal('self',{});
  vi.stubGlobal('indexedDB',{open:()=>{throw Error('blocked');},deleteDatabase:(name:string)=>{deleted.push(name);}});
  vi.stubGlobal('postMessage',(data:unknown)=>{if(data instanceof Blob)output.push(data);});
  try{
    await import('../src/diagnostics/journal.worker');
    const send=(data:unknown)=>self.onmessage!({data} as MessageEvent);
    const rows=new Float64Array(stride);
    rows[0]=1000;rows[1]=7;
    await send({rows,used:stride});
    await send({at:1500,event:'mark',image:'picture'});
    await send('save');
    expect(JSON.parse(await output[0]!.text()).entries.length).toBeGreaterThan(0);
    await send('clear');
    expect(deleted).toEqual(['tcr-flight-v1']);
    await send('save');
    expect(JSON.parse(await output[1]!.text()).entries).toHaveLength(0);
  }finally{vi.unstubAllGlobals();}
});
