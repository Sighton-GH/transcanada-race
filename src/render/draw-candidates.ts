import {trials} from '../trials/pack-1'
import {StaticGroups} from './static-groups'
import {SmartArray} from '@babylonjs/core/Misc/smartArray';
import {Camera} from '@babylonjs/core/Cameras/camera';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {ISmartArrayLike} from '@babylonjs/core/Misc/smartArray';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Scene} from '@babylonjs/core/scene';

/** Meshes that stand together at one place on the route, such as a fuel stop (route-frame metres). */
export interface DrawPlace {readonly x:number;readonly z:number;readonly radiusM:number;readonly meshes:readonly AbstractMesh[]}

/** maxZ is measured along the view; the corners of the widest picture (95 degree view, ultra-wide screen) see this many times further. */
const CORNER_REACH=3;

/**
 * The route uses a single null LOD for things which disappear beyond a set
 * distance (draw-range.ts). Compare the same centre as Mesh.getLOD, without
 * making a Vector3 for every test. Call only with current world bounds.
 */
export function beyondDrawRange(mesh:AbstractMesh,camera:Camera):boolean{
 if(!(mesh instanceof Mesh)||!mesh.hasLODLevels||mesh.useLODScreenCoverage||mesh.onLODLevelSelection!=null||
    camera.mode!==Camera.PERSPECTIVE_CAMERA||mesh.getScene().customLODSelector!=null)return false;
 const levels=mesh.getLODLevels();
 if(levels.length!==1||levels[0]!.mesh!==null)return false;
 const limit=levels[0]!.distanceOrScreenCoverage,c=mesh.getBoundingInfo().boundingSphere.centerWorld,eye=camera.globalPosition;
 const x=c.x-eye.x,y=c.y-eye.y,z=c.z-eye.z;
 // Babylon keeps the mesh at the exact limit, including rounding of the square root.
 return Math.sqrt(x*x+y*y+z*z)>limit;
}

/**
 * Hands Babylon only the meshes the camera could draw.
 *
 * Babylon otherwise visits every mesh in the scene on every frame: it checks that the mesh is ready,
 * works out where it is and then tests it against the view. Most of the scene cannot pass that test.
 * All the fuel stops from Horseshoe Bay to Banff are loaded at once, sparks and smoke wait hidden for a
 * crash, and small parts of far cars are switched off. This leaves out the ones that Babylon would leave
 * out itself, before that work: hidden meshes, meshes on another camera's layer, and places whose nearest
 * edge is past the camera's far plane. Streamed tile meshes have current bounds even before the
 * engine visits them, so reject distant and off-screen ones here too. Everything else still goes through Babylon's own test, so the
 * picture is the same. Shadows, mirrors and the far view keep lists of their own and do not use this one.
 */
function rootPoint(){return {x:NaN,y:NaN,z:NaN}}
export class DrawCandidates {
 private reduced=false
 setDetail(detail:number){
  const next=trials.low==='a'&&detail<=1
  if(next!==this.reduced){this.reduced=next;this.changed()}
 }
 private readonly groups=new StaticGroups()
 private readonly origin=rootPoint()
 private readonly candidates=new SmartArray<AbstractMesh>(1024);
 private readonly beyond=new Set<AbstractMesh>();
 /** The scene's meshes without those of the places out of reach: made again when either changes, so that a frame does not pass them all. */
 private around:AbstractMesh[]|null=null;private known=0;private readonly changed=()=>{this.around=null;};
 private readonly hidden:boolean[];
 private readonly original:Scene['getActiveMeshCandidates'];
 /** `root` holds the route frame: its position is minus the floating origin. The draw list goes back to Babylon's own when it is disposed. */
 constructor(private readonly scene:Scene,private readonly root:TransformNode,private readonly places:readonly DrawPlace[]){
  this.hidden=places.map(()=>false);this.original=scene.getActiveMeshCandidates;
  scene.getActiveMeshCandidates=()=>this.collect();
  scene.onNewMeshAddedObservable.add(this.changed);scene.onMeshRemovedObservable.add(this.changed);
  root.onDisposeObservable.addOnce(()=>this.dispose());
 }
 private collect():ISmartArrayLike<AbstractMesh>{
  const {scene,candidates,beyond}=this,camera=scene.activeCamera;
  if(!camera)return this.original.call(scene);
  this.refreshPlaces(camera.globalPosition,camera.maxZ);
  const mask=camera.layerMask;candidates.reset();
  // Babylon tells of a new mesh a moment later, so the count tells of those made in this very frame.
  const p=this.root.position,o=this.origin
  if((this.reduced||trials.record!=='now')&&(o.x!==p.x||o.y!==p.y||o.z!==p.z)){this.around=null;o.x=p.x;o.y=p.y;o.z=p.z}
  if(!this.around||this.known!==scene.meshes.length){this.around=scene.meshes.filter(mesh=>!beyond.has(mesh));this.known=scene.meshes.length;
   if((this.reduced||trials.record!=='now'))this.groups.reset(this.around);}
  const around=this.around,planes=scene.skipFrustumClipping||scene.customLODSelector!=null?null:scene.frustumPlanes;
  if(planes&&(this.reduced||trials.record!=='now'))this.groups.update(planes)
  for(let i=0;i<around.length;i++){
   const mesh=around[i]!;
   if(!mesh.isVisible||!(mesh.visibility>0)||!(mesh.layerMask&mask)||!mesh.isEnabled())continue;
   // Always-selected meshes include the pipeline rehearsal. Dynamic objects,
   // instance sources and their transforms still go through the normal path.
   if(planes&&mesh.isWorldMatrixFrozen&&!mesh.alwaysSelectAsActiveMesh&&!mesh.infiniteDistance&&!mesh.hasInstances&&!mesh.actionManager&&
      (((this.reduced||trials.record!=='now')&&this.groups.outside(mesh))||!mesh.getBoundingInfo().boundingSphere.isInFrustum(planes)||beyondDrawRange(mesh,camera)))continue;
   candidates.push(mesh);
  }
  return candidates;
 }
 private refreshPlaces(eye:{x:number;z:number},reachM:number):void{
  const x=eye.x-this.root.position.x,z=eye.z-this.root.position.z;
  for(let i=0;i<this.places.length;i++){
   const place=this.places[i]!
   const hide=reachM>0&&Math.hypot(place.x-x,place.z-z)-place.radiusM>reachM*CORNER_REACH;
   if(hide===this.hidden[i])continue;this.hidden[i]=hide;this.around=null;
   for(const mesh of place.meshes)if(hide)this.beyond.add(mesh);else this.beyond.delete(mesh);
  }
 }
 dispose():void{this.scene.onNewMeshAddedObservable.removeCallback(this.changed);this.scene.onMeshRemovedObservable.removeCallback(this.changed);this.around=null;this.scene.getActiveMeshCandidates=this.original;this.beyond.clear();this.candidates.dispose();}
}
