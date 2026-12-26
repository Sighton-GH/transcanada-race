// Work counts for the km 60 Extreme fixture. Sampling is deliberately separate
// from timing runs. Readiness uses installed data even behind the mirror plane.
import assert from 'node:assert/strict';

export function checkDrive(game, {onLand,SQUARE_M}) {
 const r=game.renderer, forest=r.world.forest, verge=forest.verge, land=r.world.land;
 const tiles=new Set(), peak={}, failures=new Set();
 let fastFrames=0, frames=0, blades=0, grass=0, trees=0, sky=0, signs=0;
 const hook=(o,key,count)=>{
  const original=o[key];
  o[key]=function(...args){count(...args);return original.apply(this,args);};
 };
 hook(r,'stageStreamedSurface',id=>tiles.add(id));
 hook(verge,'growBlades',()=>blades++);
 hook(verge,'grow',()=>grass++);
 hook(forest,'batch',()=>trees++);
 hook(r.atmosphere,'environment',()=>sky++);
 hook(r.engine,'updateDynamicTexture',texture=>{
  if(r.scene.textures.some(t=>t.name.startsWith('road-sign-page-')&&t.getInternalTexture()===texture))signs++;
 });
 const limit=(key,value,max)=>{
  peak[key]=Math.max(peak[key]??0,value);
  if(value>max)failures.add(key+' exceeds '+max);
 };
 hook(r,'drawFrame',()=>{
  frames++;
  limit('tiles',tiles.size,2);limit('blades',blades,4);limit('grass',grass,3);
  limit('trees',trees,8);limit('sky',sky,1);limit('signPages',signs,2);
  tiles.clear();blades=grass=trees=sky=signs=0;
  if(game.vehicle.speedMps<100)return;
  fastFrames++;
  const start=game.campaign.progressM, p=game.route.sample(start+250);
  if(!game.streamingPilot.hasInstalledCollision({startChainage:start,endChainage:start+500}))failures.add('road below 500 m');
  if(![...land.places.values()].some(place=>{
   const {x,z}=onLand(place,p.x,p.y,p.z);
   const square=land.squares.get([place.section,1,Math.floor(x/SQUARE_M),Math.floor(z/SQUARE_M)].join(':'));
   return square?.state==='ready'||square?.state==='blank';
  }))failures.add('land missing 250 m ahead');
  // A section of treeless road or bare ground has no vegetation to grow.
  // Require every eligible strip around the point ahead, including both shoulders.
  const at=game.route.sample(start+20);
  for(const tile of verge.tiles.values()){
   const n=Math.ceil((tile.rows-1)/2);
   for(let strip=0;strip<3;strip++)for(let i=0;i<n;i++){
    const k=((strip*tile.rows+2*i+1)*6+2)*3;
    if(Math.hypot(tile.points[k]-at.x,tile.points[k+2]-at.z)<15&&!tile.blades.has(strip*n+i))failures.add('grass missing 20 m ahead');
   }
  }
  for(const tile of forest.tiles.values()){
   if(tile.parts.length===forest.wantedParts)continue;
   for(let i=0;i<tile.list.length;i+=5)if(Math.hypot(tile.list[i]-p.x,tile.list[i+2]-p.z)<100){failures.add('unfinished forest 250 m ahead');break;}
  }
 });
 return events=>{
  const builds=events.filter(([,kind])=>['shader','pipeline','pipelineAsync'].includes(kind));
  assert.ok(frames>0&&fastFrames>0,'drive must reach 360 km/h');
  assert.deepEqual([...failures],[],JSON.stringify({frames,fastFrames,peak,failures:[...failures]}));
  assert.deepEqual(builds,[]);
  return {frames,fastFrames,peak};
 };
}
