import {it,expect} from 'vitest'
import {raceWorld,pilotSections} from './support/ground-tiles'
import {WorldStreamingPilot} from '../src/app/world-streaming-pilot'
import {RACE_SECTIONS} from '../src/race/legs'
import {roadSignsFor} from '../src/world/road-signs'
import {slotUvRect} from '../src/render/road-sign-atlas'
import {guardFacade,recoverFacadeNormals} from '../src/render/facades'
import {smooth} from '../src/render/look/cloud-noise'
import {surfacePieces} from '../src/app/surface-pieces'
import {Canopy} from '../src/render/canopy'
import type {SurfaceMesh} from '../src/render/world'

const noise=Float32Array.from({length:64*64},(_,i)=>Math.sin(i))
for(const section of RACE_SECTIONS){
 it('checks sign rectangles and cloud periodicity on '+section.leg.id,async()=>{
  const {sections}=await raceWorld()
  const {route}=sections.find(s=>s.leg.id===section.leg.id)!.world
  for(const sign of roadSignsFor(route)){
   const {u0,u1,v0,v1}=slotUvRect(0,sign.widthM,sign.heightM)
   expect(u0>=0&&u0<u1&&u1<=1&&v0>=0&&v0<v1&&v1<=1,sign.id).toBe(true)
  }
  for(let at=0;at<route.length;at+=5000){
   const {x,z}=route.sample(at)
   for(const width of [2,4,8]){
    const period=width*8,u=x/1000,v=z/1000
    const here=smooth(noise,period,u,v,width)
    expect(smooth(noise,period,u+width,v,width)).toBeCloseTo(here,6)
    expect(smooth(noise,period,u,v+period,width)).toBeCloseTo(here,6)
   }
  }
 },120000)
}

// Serial walk. Release the old tile as the pilot advances instead of holding
// all route meshes. A failure includes the streaming ID for reproduction.
it('G02 G03 inspects render inputs across the joined race',async()=>{
 const race=await raceWorld(),{route,manifest}=race
 type Install=Parameters<typeof WorldStreamingPilot.install>
 const physics={addSurface:()=>({}),removeSurface(){},trees:{addTile(){},removeTile(){}}} as unknown as Install[3]
 const seen=new Set<string>()
 let walls=0,trees=0
 const renderer={
  useStreamedSurfaces(){},
  installStreamedSurface(id:string,kind:string,mesh:SurfaceMesh){
   const key=id+'/'+kind
   if(seen.has(key))return ()=>{}
   seen.add(key)
   for(const part of mesh.facades??[]){
    const normals=part.normals.slice(),tints=part.tints.slice()
    const codes=part.codes.slice()
    recoverFacadeNormals({indices:part.indices,positions:part.positions,normals})
    guardFacade(normals,tints,codes)
    for(let k=0;k<part.coords.length;k++)if(!Number.isFinite(part.coords[k]))throw Error('Bad facade coordinate '+key+' '+part.key+' component '+k)
    for(let k=0;k<codes.length;k+=4)if(codes[k]>=11||codes[k+1]+Math.max(1,codes[k+3]&15)>29)throw Error('Invalid facade layer '+key+' '+part.key)
    for(let i=0;i<normals.length;i+=4){
     if(!tints[i+3]||!(normals[i]||normals[i+1]||normals[i+2])||!(tints[i]||tints[i+1]||tints[i+2]))
       throw new Error('Blank facade '+key+' '+part.key+' vertex '+i/4)
    }
    walls++
   }
   if(kind==='terrain'){
    const canopy=new Canopy(mesh.trees??[])
    for(const tree of mesh.trees??[]){
     const light=canopy.visibility(tree.x,tree.z)
     if(!(light>0&&light<1))throw new Error('Missing canopy at '+key)
     trees++
    }
    let count=0
    for(const piece of surfacePieces(mesh,640)){
     count+=piece.indices.length
     if(piece.indices.length>1920||piece.indices.some(i=>i*3>=piece.positions.length))
       throw new Error('Invalid collision piece '+key)
    }
    if(count!==mesh.indices.length)throw new Error('Missing collision triangles '+key)
   }
   return ()=>{}
  }
 }
 const pilot=await WorldStreamingPilot.install(route,manifest.route.sha256,manifest.terrain!.sha256,physics,
  renderer,new AbortController().signal,undefined,'handoff',undefined,{waterLevelLocal:race.terrain.waterLevelLocal},undefined,pilotSections(race))
 try{
  for(const section of race.sections){
   for(let at=section.startM;;at=Math.min(section.endM,at+750)){
    const ready=await pilot.prepareCoverage({chainage:at,velocityMps:0,latencySeconds:0,brakingDecelerationMps2:6})
    if(!ready.ready)throw new Error('Coverage failed on '+section.leg.id+' at '+at)
    if(at>=section.endM)break
   }
  }
  expect(walls).toBeGreaterThan(0);expect(trees).toBeGreaterThan(0)
 }finally{pilot.dispose()}
},1800000)
