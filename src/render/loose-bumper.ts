import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData';
import type {Scene} from '@babylonjs/core/scene';
import type {CarShape} from './car-body';
import {smoothNormals,type CarKit} from './car-kit';
import {gridSurface,type SurfaceData} from './car-surfaces';
import {deformBody,looseBumper,looseBumperPose,raiseParts,type BodyFrame,type DamageZones} from './damage-shape';

export type End='front'|'rear';
/** What shows where a bumper has torn loose: its painted shell, its dark inside with the scrapes, and the bare place on the car. */
export const TORN_PARTS=['bumper','scrape','gap'] as const;
export type TornPart=typeof TORN_PARTS[number];

/** The lower skin of one end, from one wheel arch round the corners to the other (`s` -1 to 1), at a height over the sill. */
function skin(kit:CarKit,shape:CarShape,end:End):(s:number,height:number,lift:number)=>Vector3{
 const sign=end==='front'?1:-1,tip=sign*(shape.length*.5-.012),half=shape.width(tip)*.80;
 return(s,height,lift)=>{
  const across=Math.abs(s),y=shape.sill(tip)+height;
  if(across<=.72){const at=kit.on(end,s/.72*half,y,lift);if(at)return at;}
  const z=tip-sign*Math.max(0,across-.72)/.28*.30,low=Math.max(y,shape.sill(z)+.012),[x,yy,zz]=shape.at(shape.downTo(low,z),z);
  return kit.local(Math.sign(s)*(x+lift),yy,zz);
 };
}
/** Bent where something struck it, and buckled along its length. */
function bent(p:Vector3,s:number,height:number,sign:number):Vector3{
 const kink=Math.exp(-(((s+.24)/.11)**2)),second=Math.exp(-(((s-.36)/.09)**2));
 p.z-=sign*(.105*kink+.045*second);p.y+=.030*Math.sin(s*8.5+.6)+.035*kink*(height-.09)/.09;p.z+=sign*.10*Math.max(0,-s-.45)**1.4;p.x-=.05*Math.max(0,-s-.6);return p;
}
/** Parts are raised off a crushed end along their normals (`raiseParts`); this one, made longer, clears the plate it covers. */
const PROUD=4;
function vertices(data:SurfaceData,normals=smoothNormals(data)):VertexData{const v=new VertexData();v.positions=data.positions;v.indices=data.indices;v.uvs=data.uvs;v.normals=normals;return v;}
/** Shapes of the three parts at one end. The bumper and its scrapes are given from the hinge they hang on; the bare place in the car's own frame. */
export function tornShapes(kit:CarKit,shape:CarShape,end:End,frame:BodyFrame):Record<TornPart,VertexData>{
 const sign=end==='front'?1:-1,at=skin(kit,shape,end),columns=kit.grade===2?22:12,hinge=new Vector3(frame.widthM*.31,frame.minY+.14,sign>0?frame.maxZ:frame.minZ);
 const place=(s:number,height:number,lift:number)=>bent(at(s,height,lift),s,height,sign).subtractInPlace(hinge),out=(s:number)=>new Vector3(s*Math.max(0,Math.abs(s)-.5),0,sign);
 // The shell's edges turn in, as moulded ones do.
 const rows:readonly (readonly [number,number])[]=[[.175,-.045],[.180,.006],[.095,.016],[.018,.008],[.012,-.040]],sheet=(inset:number,inwards:boolean)=>gridSurface(rows.length-1,columns,(u,v)=>{const s=(2*u-1)*.985,[height,lift]=rows[Math.round(v*(rows.length-1))]!;return place(s,height,lift-inset);},(u,v)=>{const n=out(2*u-1);if(v===0)n.y=2;else if(v===1)n.y=-2;return inwards?n.scale(-1):n;});
 const shell=sheet(0,false),scrape=sheet(.007,true);
 // Scratches down to the plastic, thickest round the kink.
 for(const [s,height,length,rise,wide] of [[-.30,.120,.20,.030,.016],[-.24,.085,.26,-.012,.022],[-.16,.055,.16,.014,.012],[.30,.100,.15,-.022,.014],[-.70,.075,.18,.010,.020],[.62,.060,.13,.016,.012]] as const){
  const start=scrape.positions.length/3,n=4;for(let i=0;i<=n;i++)for(const edge of [-1,1]){const k=i/n,p=place(s+length*(k-.5),height+rise*(k-.5)*2+edge*wide*.5*Math.sin(Math.PI*(.12+.76*k)),.0185);scrape.positions.push(p.x,p.y,p.z);scrape.uvs.push(0,0);}
  for(let i=0;i<n;i++){const a=start+i*2;scrape.indices.push(...(sign>0?[a,a+1,a+2,a+1,a+3,a+2]:[a,a+2,a+1,a+1,a+2,a+3]));}
 }
 const gap=gridSurface(3,columns,(u,v)=>at((2*u-1)*.93,.165-.135*v,.0165),u=>out(2*u-1));
 // The number plate goes with the bumper it was screwed to: its dark carrier is what stays.
 const plate=kit.plates.get(end),normals=smoothNormals(gap);
 if(plate){
  const start=gap.positions.length/3,{from,to}=plate,edge=.010,corners=[[from.x-edge,from.y-edge],[to.x+edge,from.y-edge],[to.x+edge,to.y+edge],[from.x-edge,to.y+edge]] as const;
  for(const z of [to.z,from.z-sign*.05])for(const [x,y] of corners){gap.positions.push(x,y,z);gap.uvs.push(0,0);normals.push(0,0,sign*(z===to.z?PROUD:1));}
  const faces=[[0,1,2,3],...[0,1,2,3].map(i=>[4+i,4+(i+1)%4,(i+1)%4,i])] as [number,number,number,number][];
  for(const [a,b,c,d] of faces)gap.indices.push(...(sign>0?[a,c,b,a,d,c]:[a,b,c,a,c,d]).map(i=>start+i));
 }
 return{bumper:vertices(shell),scrape:vertices(scrape),gap:vertices(gap,normals)};
}

export type TornShapes=Record<End,Record<TornPart,VertexData>>;
/** One end's loose bumper in the scene: its parts are made when it first tears, for most cars never do. */
export class LooseBumper{
 readonly pivot:TransformNode;private gap:Mesh|null=null;private readonly out:number[]=[];
 constructor(private readonly scene:Scene,private readonly root:TransformNode,private readonly end:End,private readonly shapes:Record<TornPart,VertexData>,private readonly dress:(mesh:Mesh,part:TornPart)=>void){
  this.pivot=new TransformNode(`torn-${end}-bumper-hinge`,scene);this.pivot.parent=root;this.pivot.setEnabled(false);
 }
 private make():Mesh{
  let gap!:Mesh;for(const part of TORN_PARTS){const mesh=new Mesh(`torn-${this.end}-${part}`,this.scene),bare=part==='gap';this.shapes[part].applyToMesh(mesh,bare);mesh.parent=bare?this.root:this.pivot;mesh.receiveShadows=true;mesh.isPickable=false;this.dress(mesh,part);if(bare)gap=mesh;}
  return this.gap=gap;
 }
 pose(zones:DamageZones,frame:BodyFrame):void{
  const amount=this.end==='front'?zones.front:zones.rear,hang=looseBumper(amount)>0;looseBumperPose(this.pivot,this.end==='front'?1:-1,amount,frame);
  if(!hang){this.gap?.setEnabled(false);return;}
  const gap=this.gap??this.make(),base=this.shapes.gap.positions!;gap.setEnabled(true);deformBody(base,this.out,frame,zones);raiseParts(this.out,this.shapes.gap.normals!,base,frame,zones);gap.updateVerticesData(VertexBuffer.PositionKind,this.out,true);
 }
}
