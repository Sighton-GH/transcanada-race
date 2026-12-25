import {SmartArray} from '@babylonjs/core/Misc/smartArray';
import type {ISmartArrayLike} from '@babylonjs/core/Misc/smartArray';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh';
import type {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Scene} from '@babylonjs/core/scene';

/** Meshes that stand together at one place on the route, such as a fuel stop (route-frame metres). */
export interface DrawPlace {readonly x:number;readonly z:number;readonly radiusM:number;readonly meshes:readonly AbstractMesh[]}

/** maxZ is measured along the view; the corners of the widest picture (95 degree view, ultra-wide screen) see this many times further. */
const CORNER_REACH=3;

/**
 * Hands Babylon only the meshes the camera could draw.
 *
 * Babylon otherwise visits every mesh in the scene on every frame: it checks that the mesh is ready,
 * works out where it is and then tests it against the view. Most of the scene cannot pass that test.
 * All the fuel stops from Horseshoe Bay to Banff are loaded at once, sparks and smoke wait hidden for a
 * crash, and small parts of far cars are switched off. This leaves out the ones that Babylon would leave
 * out itself, before that work: hidden meshes, meshes on another camera's layer, and places whose nearest
 * edge is past the camera's far plane. Everything else still goes through Babylon's own test, so the
 * picture is the same. Shadows, mirrors and the far view keep lists of their own and do not use this one.
 */
export class DrawCandidates {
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
  if(!this.around||this.known!==scene.meshes.length){this.around=scene.meshes.filter(mesh=>!beyond.has(mesh));this.known=scene.meshes.length;}
  const around=this.around;
  for(let i=0;i<around.length;i++){const mesh=around[i]!;if(mesh.isVisible&&mesh.visibility>0&&(mesh.layerMask&mask)!==0&&mesh.isEnabled())candidates.push(mesh);}
  return candidates;
 }
 private refreshPlaces(eye:{x:number;z:number},reachM:number):void{
  const x=eye.x-this.root.position.x,z=eye.z-this.root.position.z;
  this.places.forEach((place,i)=>{
   const hide=reachM>0&&Math.hypot(place.x-x,place.z-z)-place.radiusM>reachM*CORNER_REACH;
   if(hide===this.hidden[i])return;this.hidden[i]=hide;this.around=null;
   for(const mesh of place.meshes)if(hide)this.beyond.add(mesh);else this.beyond.delete(mesh);
  });
 }
 dispose():void{this.scene.onNewMeshAddedObservable.removeCallback(this.changed);this.scene.onMeshRemovedObservable.removeCallback(this.changed);this.around=null;this.scene.getActiveMeshCandidates=this.original;this.beyond.clear();this.candidates.dispose();}
}
