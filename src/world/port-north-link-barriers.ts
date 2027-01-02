/** Positive, source-verified concrete guardrail inventories for the north
 * Cape Horn / Port Mann collector split. These are reference-centreline
 * intervals, not independently surveyed lateral barrier positions.
 *
 * The unfiltered BC MOTT inventory deliberately includes records whose
 * HIGHWAY_NUMBER is null. Their source centreline geometry matches r309 or
 * r310, not the Highway 1 through road. See DATA-PROVENANCE.md. The renderer
 * must apply them only on the named link's exposed recorded shoulder, never
 * across a joining lane, hidden/shared edge or duplicate bridge parapet.
 */
export interface NorthLinkBarrierRecord {
  readonly link:'r309'|'r310';readonly side:1|-1;
  readonly id:number;readonly source:string;readonly anchor:number;
  readonly fromM:number;readonly toM:number;readonly fromU:number;readonly toU:number;
  readonly height:.69;readonly lengthM:number;
}
export const PORT_NORTH_LINK_BARRIER_RECORDS:readonly NorthLinkBarrierRecord[]=[
  {link:'r309',side:1,id:31694830,source:'3213869',anchor:3205138,fromM:43557.22,toM:43819.31,fromU:12.46,toU:281.75,height:.69,lengthM:271.9826},
  {link:'r309',side:-1,id:31694832,source:'3213871',anchor:3205138,fromM:43720.97,toM:43757.28,fromU:184.26,toU:220.15,height:.69,lengthM:35.9241},
  {link:'r310',side:-1,id:31694557,source:'3213672',anchor:3205024,fromM:43766.19,toM:43866.73,fromU:261.34,toU:361.73,height:.69,lengthM:100.4476},
  {link:'r310',side:-1,id:31694558,source:'3213672',anchor:3205027,fromM:43866.73,toM:44328.90,fromU:361.73,toU:820.51,height:.69,lengthM:459.4519},
  {link:'r310',side:1,id:31694560,source:'3213673',anchor:3205024,fromM:43766.19,toM:43866.73,fromU:261.34,toU:361.73,height:.69,lengthM:100.4476},
  {link:'r310',side:1,id:31694561,source:'3213673',anchor:3205027,fromM:43866.73,toM:44088.37,fromU:361.73,toU:584.47,height:.69,lengthM:222.9576},
  {link:'r310',side:1,id:31694562,source:'3213674',anchor:3205027,fromM:43940.47,toM:44091.38,fromU:436.41,toU:587.47,height:.69,lengthM:151.2226},
  {link:'r310',side:1,id:31694563,source:'3213675',anchor:3205027,fromM:44097.41,toM:44328.90,fromU:593.46,toU:820.51,height:.69,lengthM:227.5},
];
export interface NorthLinkBarrierRun {
  readonly link:NorthLinkBarrierRecord['link'];readonly side:1|-1;
  readonly fromM:number;readonly toM:number;readonly height:.69;
  readonly source:readonly string[];readonly ids:readonly number[];
}
/** Adjacent or overlapping records describe a single physical strip. Keep
 * genuine positive-length gaps, including the 6.03m right shoulder gap. */
export function northLinkBarrierRuns(records=PORT_NORTH_LINK_BARRIER_RECORDS):readonly NorthLinkBarrierRun[]{
  const runs:NorthLinkBarrierRun[]=[];
  for(const r of [...records].sort((a,b)=>a.link.localeCompare(b.link)||a.side-b.side||a.fromM-b.fromM)){
    const prev=runs.at(-1);
    if(prev&&prev.link===r.link&&prev.side===r.side&&r.fromM<=prev.toM+1e-6){
      runs[runs.length-1]={...prev,toM:Math.max(prev.toM,r.toM),source:[...new Set([...prev.source,r.source])],ids:[...prev.ids,r.id]};
    }else runs.push({link:r.link,side:r.side,fromM:r.fromM,toM:r.toM,height:r.height,source:[r.source],ids:[r.id]});
  }
  return runs;
}
export const PORT_NORTH_LINK_BARRIER_RUNS=northLinkBarrierRuns();
