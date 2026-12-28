import {writeFileSync} from 'node:fs';
import {m,fetcher} from './map-source.mjs';
const race=await m.loadRaceWorld(fetcher);
const sections=race.sections.map(s=>({...s,route:s.world.route,grading:{ground:(x,z)=>s.world.terrain.sampleHeight(x,z)}}));
const grids={};
for(let i=1;i<sections.length;i++){
 const a=sections[i-1],b=sections[i],field=m.joinField(a,b,a,'b');
 const raw=Buffer.alloc(2*33*513);
 let gaps=0;
 for(let j=0;j<33*513;j++){
   const h=field.read((j%33-16)*16,(Math.floor(j/33)-256)*16);
   const v=Math.round(h*10),valid=Number.isFinite(v)&&Math.abs(v)<32767;
   if(!valid)gaps++;
   raw.writeInt16LE(valid?v:-32768,j*2);
 }
 console.log(field.key,'omitted',gaps,'outside both DEMs or height encoding range');
 grids[field.key]=raw.toString('base64');
}
writeFileSync('src/world/generated/join-grids.ts','// Generated from package terrain by scripts/join-grids.mjs\nexport const joinGrids:Record<string,string>='+JSON.stringify(grids)+';\n');
