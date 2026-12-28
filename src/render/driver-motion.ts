import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {CarKit} from './car-kit';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';

export function pivot(kit:CarKit,name:string,at:Vector3){
 const node=new TransformNode(name,kit.scene);
 node.parent=kit.root;
 node.position.copyFrom(at);
 return node;
}
export function mountHelmet(kit:CarKit,start:number,at:Vector3){
 const neck=pivot(kit,'head-restraint',at);
 for(const mesh of kit.meshes.slice(start)){
  mesh.parent=neck;
  mesh.position.subtractInPlace(at);
 }
}
export function steeringRim(kit:CarKit,centre:Vector3,material:PBRMaterial,road:boolean){
 const node=pivot(kit,road?'road-rim':'rival-rim',centre);
 const steps=kit.grade?16:10;
 const path=Array.from({length:steps+1},(_,i)=>{
  const a=2*Math.PI*i/steps;
  return new Vector3((road?.185:.172)*Math.cos(a),road?.184*Math.sin(a):Math.max(-.128,.16*Math.sin(a)),0);
 });
 kit.tube('steering-ring',path,.014,material,node,4);
 kit.box('steering-crossbar',[road?.37:.344,.025,.026],[0,0,0],material,{parent:node});
 kit.box('steering-boss',[.105,.074,.078],[0,0,.018],material,{parent:node});
}

/** Only the pivots are cloned by the traffic template. Bind by name once,
 * independently of the order in which the template also adds the wheels. */
export function bindDriver(nodes:readonly TransformNode[]){
 const neck=nodes.find(n=>n.name==='head-restraint');
 if(!neck)return;
 const wheel=nodes.find(n=>n.name==='road-rim'||n.name==='rival-rim');
 const road=wheel?.name==='road-rim',tilt=road?Math.atan2(.07,.17):.30;
 const radius=road?.185:.172,cos=Math.cos(tilt),sin=Math.sin(tilt);
 const forearms=nodes.filter(n=>n.name==='forearm');
 const arms=nodes.filter(n=>n.name==='grip').map((glove,i)=>({glove,forearm:forearms[i]!,side:i===0?-1:1}));
 const {x,y,z}=wheel?.position??new Vector3(neck.position.x,neck.position.y-.244,neck.position.z+.475);
 const posed={release:0,turn:Infinity,nod:Infinity};
 const pose=(angle:number,braking:number,still:boolean,release=0)=>{
  if(still)release=0;
  const turn=still?0:angle,nod=still?0:Math.min(1,Math.max(0,(braking-4)/6))*.055;
  // Moving a node makes the engine place it again, for every car on the road.
  // A change that shifts the hands by less than a millimetre waits.
  if(Math.abs(release-posed.release)<.002&&Math.abs(turn-posed.turn)<.004&&Math.abs(nod-posed.nod)<.002&&(nod===0)===(posed.nod===0))return;
  posed.release=release;posed.turn=turn;posed.nod=nod;
  if(wheel)wheel.rotation.set(tilt,0,turn);
  neck.rotation.z=.045*Math.tanh(turn);
  neck.rotation.x=nod;
  // Once the elbows reach their limit, slide along the rotating rim.
  // Compute contact in wheel space, including the flattened bottom.
  const grip=Math.max(-1,Math.min(1,turn)),offset=grip-turn;
  const c=Math.cos(turn),s=Math.sin(turn);
  for(const {side,forearm,glove} of arms){
   const u=side*radius*Math.cos(offset),v=side*(road?.184:.16)*Math.sin(offset);
   const rise=road?v:Math.max(-.128,v),h=u*s+rise*c;
   glove.position.set(x+u*c-rise*s,y+h*cos,z+h*sin);
   glove.position.x+=release*side*.104;
   glove.position.y-=release*.135;glove.position.z-=release*.16;
   glove.rotation.set(tilt-release*.5,side*release*.58,grip*(1-release));
   const dx=glove.position.x-forearm.position.x,dy=glove.position.y-forearm.position.y,dz=glove.position.z-forearm.position.z;
   forearm.rotation.set(-Math.atan2(dy,Math.hypot(dx,dz)),Math.atan2(dx,dz),0);
   forearm.scaling.z=Math.hypot(dx,dy,dz)/.33;
  }
 };
 pose(0,0,false);
 return pose;
}
export function driverNodes(kit:CarKit){
 return kit.root.getChildTransformNodes(true).filter(node=>/^(head-restraint|grip|forearm|road-rim|rival-rim)$/.test(node.name));
}

export function releaseHands(age:number){
 if(age<0||age>2.4)return 0;
 return Math.min(1,age/.09,(2.4-age)/.84);
}
