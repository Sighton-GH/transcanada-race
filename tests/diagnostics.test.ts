import {expect,it} from 'vitest';
import {stride,summarize} from '../src/diagnostics/journal';

it('counts only drawn intervals and attributes a gap to the preceding submission',()=>{
  const rows=new Float64Array(4*stride);
  rows[8]=22;
  rows[stride+1]=32;
  rows[stride+17]=1;
  rows[2*stride+1]=27;
  rows[3*stride+1]=20;
  expect(summarize(rows)).toMatchObject({count:3,total:79,p99:32,p999:32,stalls:[[0,0,32,4],[0,0,27,6]]});
});

it('keeps bounded history and the last four marked windows when storage is blocked',async()=>{
  const {vi}=await import('vitest');
  const output:Blob[]=[];
  vi.stubGlobal('self',{});
  vi.stubGlobal('indexedDB',{open:()=>{throw Error('blocked');}});
  vi.stubGlobal('postMessage',(data:unknown)=>{if(data instanceof Blob)output.push(data);});
  try{
    await import('../src/diagnostics/journal.worker');
    const send=(data:unknown)=>self.onmessage!({data} as MessageEvent);
    const rows=new Float64Array(stride);
    for(let n=0;n<7200;n++){
      rows[0]=n*1000;rows[1]=7;
      await send({rows,used:stride});
      if(n%1000===900)await send({at:n*1000,event:'mark',image:'picture'});
    }
    for(let i=0;i<300;i++)await send({at:7200000,event:'transfer'});
    await send('save');
    const file=JSON.parse(await output[0].text());
    expect(output[0].size).toBeLessThan(25e6);
    expect(file.entries.filter((e:{rows?:number[]})=>e.rows)).toHaveLength(244);
    expect(file.entries.at(-301).rows[0]).toBe(7199000);
    expect(file.entries[0].summary.total).toBe(7);
  }finally{vi.unstubAllGlobals();}
});
