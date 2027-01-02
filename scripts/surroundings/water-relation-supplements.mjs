/** Recover complete, independently pinned source water relations where the
 * older area extract contained partial outlines. Never guess a missing bank:
 * stitch exact matching endpoints, require complete outer/inner rings and
 * replace only the independently verified, fingerprinted old area rows. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {ROOT} from '../osm/roadside-common.mjs';
import {SECTIONS,SectionRoad,CELL_M,thin,clampOutline,packPoints,areaOf} from './land-common.mjs';
import {LAND} from '../../src/world/land-classes.ts';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
/** OSM relations need not order their ways or orient all ways alike. */
export function stitchWaterRings(members){
 const pending=members.map(m=>{
  if(m.type!=='way'||!m.geometry||m.geometry.length<2||m.geometry.some(p=>!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)))throw Error('Incomplete water relation member '+m.ref);
  return m.geometry.map(p=>[p.lat,p.lon]);
 }),rings=[];
 while(pending.length){
  const ring=pending.shift();
  while(!same(ring[0],ring.at(-1))){
   const at=pending.findIndex(p=>same(p[0],ring.at(-1))||same(p.at(-1),ring.at(-1)));
   if(at<0)throw Error('Water relation has a missing ring segment');
   const next=pending.splice(at,1)[0];if(!same(next[0],ring.at(-1)))next.reverse();ring.push(...next.slice(1));
  }
  if(ring.length<4||!same(ring[0],ring.at(-1)))throw Error('Invalid closed water ring');
  rings.push(ring);
 }
 return rings;
}
export function supplementWaterRelations(route,cells,records){
 const changes=[];
 for(const record of records){
  if(route.id!==record.routeId)continue;
  const bytes=readFileSync(resolve(ROOT,record.sourceFile));
  if(sha(bytes)!==record.sourceSha256)throw Error('Water relation source digest changed '+record.relationId);
  const relation=JSON.parse(gunzipSync(bytes)).elements.find(e=>e.type==='relation'&&e.id===record.relationId);
  if(relation?.tags?.natural!=='water'||relation.tags.type!=='multipolygon'||relation.members?.length!==record.members||relation.members.some(m=>m.role!=='outer'&&m.role!=='inner'))throw Error('Invalid pinned water relation '+record.relationId);
  const outer=stitchWaterRings(relation.members.filter(m=>m.role==='outer')),inner=stitchWaterRings(relation.members.filter(m=>m.role==='inner'));
  if(outer.length!==record.outerRings||inner.length!==record.innerRings)throw Error('Water relation ring count changed '+record.relationId);
  // Use the same raw route projection and 0.8m water-ring simplification as
  // build-surroundings; the generator does not move a river from its source.
  const section=SECTIONS.find(s=>s.id===record.sectionId);
  if(!section)throw Error('Missing water relation section '+route.id);
  const road=new SectionRoad(section);if(road.routeId!==route.id)throw Error('Wrong water relation section '+route.id);
  const rings=[...outer,...inner].map(r=>thin(r.map(([lat,lon])=>road.place(lat,lon)),.8));
  for(const [key,digest] of Object.entries(record.replace)){
   const c=cells[key];if(!c)throw Error('Missing water relation cell '+key);
   const x=c.i*CELL_M,z=c.j*CELL_M,cut=rings.map(l=>clampOutline(l,x-32,z-32,x+CELL_M+32,z+CELL_M+32)).filter(l=>l.length>1&&!(l.every(p=>p[0]===x+CELL_M+32)||l.every(p=>p[1]===z-32)||l.every(p=>p[1]===z+CELL_M+32)));
   // Clipping a closed ring must not reopen it. Boundary-only lines cancel
   // under the even-odd rule; the new polygon still has all mapped holes.
   const closed=cut.map(l=>same(l[0],l.at(-1))?l:[...l,l[0]]).filter(l=>l.length>=4&&Math.abs(areaOf(l))>=.25);
   if(!closed.length)throw Error('Water relation has no area in '+key);
   const replacement=[LAND.water,closed.map(l=>packPoints(l,x,z))];
   const matches=c.land.map((row,i)=>row[0]===LAND.water&&sha(JSON.stringify(row))===digest?i:-1).filter(i=>i>=0);
   if(matches.length!==1){if(matches.length===0&&c.land.some(row=>sha(JSON.stringify(row))===sha(JSON.stringify(replacement))))continue;throw Error('Water relation replacement fingerprint missing or ambiguous: '+key);}
   c.land[matches[0]]=replacement;changes.push({relation:record.relationId,key,rings:closed.length});
  }
 }
 return changes;
}
