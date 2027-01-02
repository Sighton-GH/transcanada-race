import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { LocalFrame } from '../src/world/geodesy';
import { TerrainGrid, type TerrainPackage } from '../src/world/terrain';
import { SurfaceSampler } from '../src/world/surface-sampler';
import { sectionMeeting } from '../src/world/section-meeting';
import { drawnTiles, raceWorld } from './support/ground-tiles';

const paths = ['assets/geodata/hwy1-hope-cache-creek/world/terrain-ea8aa7e2a930eada.json', 'assets/geodata/hwy1-cache-creek-kamloops/world/terrain-44240bbb9fa05576.json'];
// Same MRDEM native-30 m source point, converted from CGVD2013 with CGG2013a.
// Actual baseline sampled 564.52 m and 523.40 m final overlapping surfaces here.
const site = { lat: 50.80526828, lon: -121.31676376, height: 560.45473 };
const grid = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as TerrainPackage;

describe('Cache Creek source-backed fallback', () => {
  it('uses common native elevations in both independently compiled frames', () => {
    const heights = paths.map(path => {
      const data = grid(path), frame = new LocalFrame(data.origin), p = frame.toLocal(site);
      const height = new TerrainGrid(data).sampleHeight(p.x,p.z)!;
      expect(height).toBeDefined();
      return frame.toGlobal({...p,y:height}).height;
    });
    expect(Math.abs(heights[0]!-heights[1]!)).toBeLessThan(0.15);
    for(const h of heights)expect(Math.abs(h-site.height)).toBeLessThan(1.5);
  });
  it('does not change terrain outside the bounded patch or an unrelated package', () => {
    for(const path of paths){
      const data=grid(path),frame=new LocalFrame(data.origin),base=new TerrainGrid({...data,id:'unrelated'}),candidate=new TerrainGrid(data);
      const p=frame.toLocal({lat:50.82,lon:-121.29,height:600});
      const raw=base.sampleHeight(p.x,p.z);expect(raw).toBeDefined();expect(candidate.sampleHeight(p.x,p.z)).toBe(raw);
      const at=frame.toLocal(site);expect(new TerrainGrid({...data,sourceId:'not-mrdem'}).sampleHeight(at.x,at.z)).toBe(base.sampleHeight(at.x,at.z));
    }
  });
  it('selects one physical transverse boundary on the far hillside',async()=>{
    const race=await raceWorld(),before=race.sections.find(s=>s.world.route.id==='hwy1-hope-cache-creek-dev-v1')!,after=race.sections.find(s=>s.world.route.id==='hwy1-cache-creek-kamloops-dev-v1')!;
    const a={route:before.world.route,offsetM:before.offsetM,startM:before.startM},b={route:after.world.route,offsetM:after.offsetM,startM:after.startM};
    const p=a.route.frame.toLocal(site),meeting=sectionMeeting(a,b,a,[1443,2206]);
    const line=meeting.line(p.x,p.z,p.y);expect(line.near).toBe(true);expect(line.aside).toBeGreaterThan(600);expect(Math.abs(meeting.past(p.x,p.z)-line.past)).toBeLessThan(.1);
  });
  it('reduces the actual streamed overlap error without changing the road datum', async()=>{
    const {race,tiles}=await drawnTiles([[363400,365000]]),route=race.route;
    const join=race.sections.find(s=>s.world.route.id==='hwy1-cache-creek-kamloops-dev-v1')!.startM;
    const samplers=tiles.filter(t=>['hwy1-hope-cache-creek-087','hwy1-cache-creek-kamloops-000'].includes(t.id)).map(t=>({anchor:t.anchor,sampler:new SurfaceSampler(t.surfaces.filter(s=>s.kind==='terrain'),24)}));
    expect(samplers).toHaveLength(2);
    for(const [ds,d,source] of [[420,645,560.45473],[-390,690,562.54147],[-390,705,563.20505]]){
      const p=route.sample(join+ds!),x=p.x+Math.cos(p.heading)*d!,z=p.z-Math.sin(p.heading)*d!;
      const h=samplers.map(t=>{const y=t.sampler.sampleHeight(x-t.anchor.x,z-t.anchor.z);return y===undefined?undefined:route.frame.toGlobal({x,y:y+t.anchor.y,z}).height;});
      const hits=h.filter((v):v is number=>v!==undefined);expect(hits.length).toBeGreaterThan(0);
      if(hits.length===2)expect(Math.abs(hits[0]!-hits[1]!)).toBeLessThan(2);
      for(const y of hits)expect(Math.abs(y-source!)).toBeLessThan(3);
    }
    // A bounding 15 m transect grid catches lost coverage and doubled terrain,
    // including far samples on either side of the bend. The original grid has
    // one unsupported outer-rim point (-150, -780) and 155 doubled samples.
    let overlaps=0,farWorst=0;const missing:number[][]=[];
    for(let d=-780;d<=780;d+=15)for(let ds=-510;ds<=510;ds+=15){
      const p=route.sample(join+ds),x=p.x+Math.cos(p.heading)*d,z=p.z-Math.sin(p.heading)*d;
      const hits=samplers.map(t=>t.sampler.sampleHeight(x-t.anchor.x,z-t.anchor.z)).map((h,i)=>h===undefined?undefined:h+samplers[i]!.anchor.y).filter((h):h is number=>h!==undefined);
      if(!hits.length)missing.push([ds,d]);if(hits.length===2){overlaps++;if(Math.abs(d)>=600)farWorst=Math.max(farWorst,Math.abs(hits[0]!-hits[1]!));}
    }
    expect(missing).toEqual([[-150,-780]]);expect(overlaps).toBeLessThanOrEqual(40);expect(farWorst).toBeLessThan(2);
    const p=route.sample(join),g=route.frame.toGlobal(p);expect(Math.abs(g.lat-50.811754)).toBeLessThan(.00001);expect(Math.abs(g.lon+121.3195056)).toBeLessThan(.00001);
  },120000);
});
