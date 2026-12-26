/* eslint-disable */
// js=scripts/speed-drive/scenery.js. Sample installed work, including off-screen meshes.
const f=r.world.forest,land=r.world.land,counts={};
const proto=r.player.meshes.find(m=>m.thinInstanceRefreshBoundingInfo);
let base=proto;
while(base&&!Object.hasOwn(base,'thinInstanceRefreshBoundingInfo'))base=Object.getPrototypeOf(base);
if(base){
 const refresh=base.thinInstanceRefreshBoundingInfo;
 base.thinInstanceRefreshBoundingInfo=function(...args){
  const key=this.name.replace(/\d+/g,'#').slice(0,25);
  counts[key]=(counts[key]??0)+this.thinInstanceCount;
  return refresh.apply(this,args);
 };
}
setInterval(()=>{
 const tiles=[...f.tiles.values()],grass=[...f.verge.tiles.values()],p=game.vehicle.position;
 const ahead=m=>{const q=m.getBoundingInfo().boundingBox.centerWorld;
  return (q.x+r.origin.x-p.x)*Math.sin(game.vehicle.heading)+(q.z+r.origin.z-p.z)*Math.cos(game.vehicle.heading);};
 const reach=re=>Math.round(Math.max(0,...r.scene.meshes.filter(m=>m.isEnabled()&&m.isVisible&&re.test(m.name+' '+m.material?.name)).map(ahead)));
 log('scenery',JSON.stringify({kmh:Math.round(game.vehicle.speedMps*3.6),forestPending:tiles.filter(t=>t.parts.length<f.wantedParts).length,treesM:reach(/forest-tile|forest-far/),grassM:reach(/verge-blades/),buildingsM:reach(/building-facades/),bladeChunks:grass.reduce((n,t)=>n+t.blades.size,0),land:land?.diagnostics,bounds:Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,4)}));
},1000);
