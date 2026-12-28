import {expect} from 'vitest'
import {raceWorld,pilotSections} from './ground-tiles'
import {WorldStreamingPilot} from '../../src/app/world-streaming-pilot'
import {guardFacade,recoverFacadeNormals} from '../../src/render/facades'
import {surfacePieces} from '../../src/app/surface-pieces'
import type {SurfaceMesh} from '../../src/render/world'

// Serial walk. Release the old tile as the pilot advances instead of holding
// all route meshes. A failure includes the streaming ID for reproduction.
/** One of `parts` equal lengths of the race. The parts are test files of their own, so that they run side by side. */
export async function walkRace(part:number,parts:number){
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
    for(const tree of mesh.trees??[]){
     if(!Number.isFinite(tree.x+tree.y+tree.z)||!(tree.heightM>0))throw new Error('Invalid tree at '+key)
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
  const share=race.sections.at(-1)!.endM/parts
  for(const section of race.sections){
   for(let at=section.startM;;at=Math.min(section.endM,at+750)){
    // A part ends one step into the next, so nothing between two parts is missed.
    if(at<part*share-750||at>(part+1)*share+750){if(at>=section.endM)break;continue}
    const ready=await pilot.prepareCoverage({chainage:at,velocityMps:0,latencySeconds:0,brakingDecelerationMps2:6})
    if(!ready.ready)throw new Error('Coverage failed on '+section.leg.id+' at '+at)
    if(at>=section.endM)break
   }
  }
  expect(walls).toBeGreaterThan(0);expect(trees).toBeGreaterThan(0)
 }finally{pilot.dispose()}
}
