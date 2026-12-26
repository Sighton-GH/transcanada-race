import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {wheelArchRadius} from './car-design';
import {CarShape} from './car-body';
import {buildCanopy} from './car-canopy';
import type {CarKit,Place} from './car-kit';
import {joinSurfaces} from './car-surfaces';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {buildRoadDriver,buildRoadSeats,buildRoadTub,type RoadCabinMaterials} from './road-cabin';
import {buildRoadWheels,type RoadWheel} from './road-wheels';
import type {RoadCar} from './road-models';
import type {VehicleDefinition} from '../vehicles/types';

export interface RoadMaterials extends RoadCabinMaterials{paint:PBRMaterial;gloss:PBRMaterial;dark:PBRMaterial;trim:PBRMaterial;plastic:PBRMaterial;rubber:PBRMaterial;alloy:PBRMaterial;glass:PBRMaterial;lens:PBRMaterial;beam:PBRMaterial;led:PBRMaterial;tail:PBRMaterial;signals:(side:number)=>PBRMaterial;/** Small amber lamps that burn with the headlamps. */marker:PBRMaterial;plate:PBRMaterial;white:PBRMaterial;/** Colour of a police car's stripe. */stripe?:PBRMaterial;}
export interface RoadBuild{body:Mesh;glass:Mesh|null;wheels:RoadWheel[];/** Top of the roof over the driver, and where it runs, metres. */roof:{y:number;z:number;half:number};eye:Vector3;}
/** Letters and numbers of a plate, different on every model. */
export const plateOf=(id:string)=>{let h=7;for(const c of id)h=h*31+c.charCodeAt(0)>>>0;const letter=()=>{const at='ABCDEFGHJKLMNPRSTVWX'[h%20]!;h=Math.imul(h,48271)>>>0;return at;};return letter()+letter()+(h%10)+' '+(h>>>4)%10+(h>>>8)%10+letter();};

/** An ordinary car, pickup or van. Its size on the road is the definition's; only the height is the model's own. */
export function buildRoadCar(kit:CarKit,def:VehicleDefinition,model:RoadCar,m:RoadMaterials):RoadBuild{
 const own:VehicleDefinition={...def,heightM:model.heightM},{design}=model,shape=new CarShape(own,design),{grade}=kit,c=design.canopy,L=shape.length,W=shape.half,simple=grade===0,R=def.wheelRadiusM;
 const data=shape.build(simple?{rows:11,columns:[1,2,2,2],arch:5,cap:1}:{rows:24,columns:[2,3,4,3],arch:9,cap:1}),body=kit.surface('sculpted-body',data,m.paint,kit.root,true);
 const {glass}=buildCanopy(kit,shape,{glass:m.glass,paint:m.paint,gloss:m.gloss,carbon:m.gloss,lining:m.cabin});
 // Seams, lamps and letters lie on the body and on the painted parts over it alike.
 const roof=kit.meshes.find(mesh=>mesh.name==='curved-roof-panel');
 kit.onSkin(roof&&!simple?joinSurfaces([data,{positions:[...roof.getVerticesData(VertexBuffer.PositionKind)!],indices:[...roof.getIndices()!],uvs:[]}]):data);
 // Dark inside of the wheel arches.
 for(const [i,axle] of shape.axles.entries())for(const side of [-1,1]){
  // Use the same angular stations, lip inset and floor width as CarShape.build.
  // An independently sampled wider drum leaves a sightline behind the arch.
  const r=wheelArchRadius(own,i===0),inner=i===0?.50:.60,columns=simple?5:9;
  const rim=(u:number)=>{
   const a=u*Math.PI,z=axle+Math.cos(a)*r;
   const [x,y,depth]=shape.at(shape.downTo(R+Math.sin(a)*r,z),z);
   return kit.local(side*(x-.022),y-.002,depth);
  };
  const innerRim=(u:number)=>{const p=rim(u);p.x=side*inner;return p;};
  const floor=(p:Vector3)=>kit.local(p.x,shape.sill(p.z)-.012,p.z);
  kit.grid('wheel-well',m.dark,1,columns,(u,v)=>v?innerRim(u):rim(u),
   u=>new Vector3(0,-Math.sin(u*Math.PI),-Math.cos(u*Math.PI)));
  kit.grid('wheel-well-wall',m.dark,1,columns,(u,v)=>v?floor(innerRim(u)):innerRim(u),()=>new Vector3(side,0,0));
  for(const end of [0,1])kit.grid('wheel-well-return',m.dark,1,1,(u,v)=>{
   const p=u?innerRim(end):rim(end);return v?floor(p):p;
  },()=>new Vector3(0,0,end?1:-1));
 }
 front();rear();sides();
 const back=model.rows===1?(model.doors[0]!-.03)*L:Math.max(c.end*L+.12,c.sideEnd*L-(design.bed?-.02:.10));
 if(!simple){
  buildRoadTub(kit,shape,m,back,!design.bed&&model.rows>1);buildRoadSeats(kit,m,{eye:model.eye,head:model.head,x:-.37*W/.91,rows:model.rows,pitch:design.bed?.76:.82});
  buildRoadDriver(kit,m,{eye:model.eye,head:model.head,x:-.37*W/.91,cap:model.id==='pickup'||model.id==='panel-van'});
 }
 if(design.bed)bed();
 top();
 // Where a pressed lamp or grille would sit the height of the bonnet's edge decides, not the design.
 function edge(z:number){return shape.crest(z);}
 function front(){
  const nose=L*.5,y=edge(nose*.955),w=shape.width(nose*.94),high=model.lamps==='block'?.17:model.lamps==='slim'?.085:.125,topY=y-.045;
  const patch=(name:string,mat:PBRMaterial,q:readonly [Place,Place,Place,Place],lift=.005,n?:number,r?:number)=>kit.panel(name,mat,'front',q,lift,n??(simple?2:6),r??(simple?1:2));
  for(const s of [-1,1]){
   const inX=w*(model.lamps==='slim'?.46:.54),outX=w*.93,rise=model.lamps==='block'?0:.035;
   patch('headlamp-housing',m.lens,[[s*inX,topY-high+.02],[s*outX,topY-high+rise+.02],[s*outX,topY+rise-.01],[s*inX,topY]],.006);
   if(model.lamps==='block'){for(const k of [0,1])kit.opening('headlamp-lens',m.beam,'front',[s*(inX+(outX-inX)*(.28+k*.40)),topY-high*.48],(outX-inX)*.32,high*.62,3,.012);}
   else kit.opening('headlamp-lens',m.beam,'front',[s*(inX+(outX-inX)*.50),topY-high*.42+rise*.5],(outX-inX)*.42,high*.56,model.lamps==='slim'?5:2.4,.012);
   if(!simple){patch('daytime-lamp',m.led,[[s*(inX+.02),topY-high+.028],[s*(outX-.03),topY-high+rise+.028],[s*(outX-.03),topY-high+rise+.040],[s*(inX+.02),topY-high+.040]],.013,6,1);}
   patch('turn-lamp',m.signals(s),[[s*(outX-.055),topY-high+rise+.045],[s*(outX-.008),topY-high+rise+.045],[s*(outX-.008),topY+rise-.03],[s*(outX-.055),topY+rise-.03]],.012,2,1);
   // Fog lamp in the bumper's corner.
   const low=shape.sill(nose*.93)+.10;patch('bumper-pocket',m.dark,[[s*w*.62,low],[s*w*.88,low+.01],[s*w*.86,low+.10],[s*w*.64,low+.085]],.005,3,1);
  }
  const half=w*(model.lamps==='slim'?.42:.50),gTop=topY-.015,gHigh=model.grille==='bars'?.24:model.grille==='wide'?.19:model.grille==='closed'?.03:.13;
  if(model.grille==='closed'){if(!simple)patch('front-light-line',m.led,[[-half,gTop-.028],[half,gTop-.028],[half,gTop-.016],[-half,gTop-.016]],.008,10,1);}
  else{
   patch('grille',m.dark,[[-half*(model.grille==='wide'?.88:.97),gTop-gHigh],[half*(model.grille==='wide'?.88:.97),gTop-gHigh],[half*.97,gTop],[-half*.97,gTop]],.006,simple?4:10,simple?1:3);
   if(!simple){
    if(model.grille==='mesh')for(let i=-4;i<=4;i++)kit.wire('grille-bar',m.gloss,'front',[[i*half*.21-.02,gTop-gHigh+.012],[i*half*.21+.02,gTop-.012]],.0045,.012,2);
    const n=model.grille==='slats'?4:model.grille==='bars'?3:model.grille==='wide'?2:2;for(let i=0;i<n;i++){const v=gTop-gHigh*(i+.5)/n;kit.wire('grille-slat',model.grille==='mesh'?m.gloss:m.trim,'front',[[-half*.92,v],[0,v],[half*.92,v]],model.grille==='bars'?.012:.006,.012,3);}
   }
   // A plain badge: a small bright oval, nobody's sign.
   kit.opening('front-badge',m.trim,'front',[0,gTop-gHigh*.5],.115,.055,2,.020);
  }
  const low=shape.sill(nose*.95);
  patch('lower-intake',m.dark,[[-w*.56,low+.06],[w*.56,low+.06],[w*.52,low+.155],[-w*.52,low+.155]],.006,simple?4:14,simple?1:3);
  patch('bumper-lip',m.plastic,[[-w*.86,low+.014],[w*.86,low+.014],[w*.84,low+.050],[-w*.84,low+.050]],.010,simple?4:24,simple?1:3);
  kit.numberPlate('front',plateOf(model.id),[0,Math.min(gTop-gHigh-.075,low+.22)],{plate:m.plate,ink:m.dark,frame:m.plastic},.305,.10);
  if(!simple){const z0=c.front*L+c.bow+.06;for(const s of [-1,1])kit.seam('bonnet-shutline',m.dark,'top',[[s*W*.80,z0],[s*W*.79,nose*.84],[s*w*.52,nose*.925]],.006);
   kit.panel('wiper-panel',m.plastic,'top',[[-W*.78,c.front*L-.02],[W*.78,c.front*L-.02],[W*.70,c.front*L+c.bow*.75+.05],[-W*.70,c.front*L+c.bow*.75+.05]],.0065,8,2);
   for(const s of [-.42,.18]){const a=shape.canopyAt(Math.abs(s)*.9,c.front*L-.05),b=shape.canopyAt(Math.abs(s+.42)*.9,c.front*L-.09);kit.tube('wiper',[kit.local(Math.sign(s)*Math.abs(a[0]),a[1]+.012,a[2]+.012),kit.local(Math.sign(s+.42)*Math.abs(b[0]),b[1]+.012,b[2]+.012)],.006,m.plastic,kit.root,3);}}
 }
 function rear(){
  const end=-L*.5,tall=model.tails==='tall',w=shape.width(end*.95),topY=shape.crest(end*.97)-.03,low=shape.sill(end);
  const patch=(name:string,mat:PBRMaterial,q:readonly [Place,Place,Place,Place],lift=.006,n?:number,r?:number)=>kit.panel(name,mat,'rear',q,lift,n??(simple?2:4),r??(simple?1:tall?5:2));
  const closed=!!model.backPanes,high=tall?(closed||design.bed?.42:.30):model.tails==='bar'?.085:.15,inX=w*(tall?.80:model.tails==='bar'?.52:.55),outX=w*.955;
  for(const s of [-1,1]){
   patch('tail-lamp-housing',m.lens,[[s*inX,topY-high],[s*outX,topY-high+.01],[s*outX,topY],[s*inX,topY]],.006);
   if(tall){patch('tail-lamp',m.tail,[[s*(inX+.012),topY-high*.62],[s*(outX-.01),topY-high*.62],[s*(outX-.01),topY-.015],[s*(inX+.012),topY-.015]],.015);patch('rear-turn-lamp',m.signals(s),[[s*(inX+.012),topY-high*.80],[s*(outX-.01),topY-high*.80],[s*(outX-.01),topY-high*.65],[s*(inX+.012),topY-high*.65]],.015,4,1);patch('reversing-lamp',m.white,[[s*(inX+.012),topY-high*.96],[s*(outX-.01),topY-high*.95],[s*(outX-.01),topY-high*.83],[s*(inX+.012),topY-high*.83]],.015,4,1);}
   else{const third=(outX-inX)/3;patch('tail-lamp',m.tail,[[s*(inX+third*.9),topY-high+.012],[s*(outX-.008),topY-high+.018],[s*(outX-.008),topY-.012],[s*(inX+third*.9),topY-.012]],.014);patch('rear-turn-lamp',m.signals(s),[[s*(inX+third*.45),topY-high+.012],[s*(inX+third*.85),topY-high+.012],[s*(inX+third*.85),topY-.012],[s*(inX+third*.45),topY-.012]],.011,2,1);patch('reversing-lamp',m.white,[[s*(inX+.01),topY-high+.012],[s*(inX+third*.40),topY-high+.012],[s*(inX+third*.40),topY-.012],[s*(inX+.01),topY-.012]],.011,2,1);}
   patch('rear-reflector',m.tail,[[s*w*.70,low+.105],[s*w*.88,low+.105],[s*w*.88,low+.130],[s*w*.70,low+.130]],.007,3,1);
  }
  if(model.tails==='bar')patch('tail-lamp-strip',m.tail,[[-inX,topY-high*.62],[inX,topY-high*.62],[inX,topY-high*.36],[-inX,topY-high*.36]],.008,simple?4:10,1);
  patch('rear-bumper-trim',m.plastic,[[-w*.88,low+.006],[w*.88,low+.006],[w*.86,low+.085],[-w*.86,low+.085]],.007,simple?4:8,1);
  const plateY=design.bed?topY-.30:closed?low+.30:Math.max(low+.30,topY-high-.12);
  if(!simple)patch('plate-recess',m.dark,[[-.25,plateY-.08],[.25,plateY-.08],[.23,plateY+.085],[-.23,plateY+.085]],.004,4,1);
  kit.numberPlate('rear',plateOf(model.id),[0,plateY],{plate:m.plate,ink:m.dark,frame:m.plastic},.305,.115);
  if(!simple){
   const shut:Place[]=design.bed?[[-w*.78,topY-.01],[-w*.78,low+.20],[w*.78,low+.20],[w*.78,topY-.01]]:closed?[]:[[-w*.52,topY],[-w*.50,plateY-.13],[w*.50,plateY-.13],[w*.52,topY]];if(shut.length)kit.seam('boot-shutline',m.dark,'rear',shut,.007);
   kit.opening('rear-badge',m.trim,'rear',[0,plateY+.15],.10,.045,2,.012);if(design.bed)kit.panel('tailgate-handle',m.gloss,'rear',[[-.12,topY-.12],[.12,topY-.12],[.12,topY-.07],[-.12,topY-.07]],.012,3,1);
   if(def.propulsion!=='electric')kit.cylinder('exhaust-pipe',.055,.16,[-w*.55,low-.01,end+.10],m.trim,{turn:[Math.PI/2,0,0],sides:8});
  }
  // High brake lamp, over the rear screen or on the cab's back.
  const at=shape.canopyAt(0,(c.rearHeader-.010)*L);kit.box('high-brake-lamp',[.34,.022,.03],[0,at[1]-.012,at[2]-.012],m.tail);
 }
 function sides(){
  const [frontAxle,rearAxle]=shape.axles,Rf=wheelArchRadius(own,true),Rr=wheelArchRadius(own,false);
  for(const s of [-1,1]){
   const view=s<0?'left' as const:'right' as const,belt=(z:number)=>shape.crest(z)-.012,low=(z:number)=>shape.sill(z)+.075,start=Math.min(c.front*L-.06,frontAxle-Rf-.05);
   if(!simple){
    // On a patrol car the seams run over the white of its doors.
    const over=m.stripe?.0125:.0025;
    const cuts=[start,...model.doors.map(d=>d*L)],end=cuts.at(-1)!;
    for(let i=0;i<cuts.length;i++){
     const z=cuts[i]!,nearRear=z<rearAxle+Rr+.10;
     // Follow the rolled shoulder and lower tuck. Long chords cut through the door.
     // The last door is cut round the rear wheel.
     const path:Place[]=nearRear?[[z,belt(z)],[z+.01,R+Rr+.10],[z+.10,R+Rr*.55],[rearAxle+Rr+.09,R+.02],[rearAxle+Rr+.11,low(0)]]:[[z,belt(z)],[z+(i===0?.03:0),shape.waist(z)],[z,low(0)]];
     kit.seam('door-shutline',m.dark,view,path,.007,over,10);
    }
    kit.seam('sill-shutline',m.dark,view,[[start,low(0)],[Math.max(end,rearAxle+Rr+.11),low(0)]],.006,over,6);
    // Handles at the back edge of each door.
    for(let i=1;i<cuts.length;i++){const z=cuts[i]!+.07,y=belt(z)-(model.heightM>1.7?.16:.115);kit.panel('door-handle',model.clad||model.wheel==='steel'?m.plastic:m.paint,view,[[z,y-.014],[z+.17,y-.014],[z+.17,y+.014],[z,y+.014]],.026,3,1);kit.panel('door-handle-cup',m.dark,view,[[z+.03,y-.026],[z+.14,y-.026],[z+.14,y+.022],[z+.03,y+.022]],.004,3,1);}
    // Bright or black strip along the foot of the side windows, and a crease low on the doors.
    kit.wire('window-foot-strip',model.clad?m.gloss:m.trim,view,Array.from({length:7},(_,i)=>{const z=(c.front-.055)*L+((design.bed?c.rearHeader:c.sideEnd)*L-(c.front-.055)*L)*i/6;return[z,belt(z)+.002] as const;}),.0065,.004,1);
    if(model.slider)kit.panel('sliding-door-rail',m.dark,view,[[cuts.at(-1)!-.02,belt(0)-.075],[Math.max(rearAxle-.45,-L*.44),belt(0)-.075],[Math.max(rearAxle-.45,-L*.44),belt(0)-.060],[cuts.at(-1)!-.02,belt(0)-.060]],.004,8,1);
    if(model.slider&&cuts.length===2){const z=(rearAxle+Rr+.25);kit.seam('door-shutline',m.dark,view,[[z,model.heightM*.90],[z,belt(z)],[z,low(z)]],.007,.002,4);}
    kit.panel('side-marker',m.signals(s),view,[[frontAxle+Rf+.06,R*2+.06],[frontAxle+Rf+.15,R*2+.06],[frontAxle+Rf+.15,R*2+.085],[frontAxle+Rf+.06,R*2+.085]],.005,2,1);
    // Filler flap over the right rear wheel.
    if(s>0&&!design.bed)kit.seam('filler-shutline',m.dark,view,Array.from({length:9},(_,i)=>{const a=i/8*Math.PI*2;return[rearAxle-.10+Math.sin(a)*.085,R+Rr+.13+Math.cos(a)*.075] as const;}),.005,.002,1);
   }
   // Dark rocker, and cladding round the wheels where the model has it.
   const from=rearAxle+Rr+.02,to=frontAxle-Rf-.02,h=model.clad?.115:.055;kit.panel('rocker-trim',m.plastic,view,[[from,shape.sill(0)+.004],[to,shape.sill(0)+.004],[to,shape.sill(0)+h],[from,shape.sill(0)+h]],.008,simple?3:8,1);
   if(model.clad)for(const [axle,r] of [[frontAxle,Rf],[rearAxle,Rr]] as const)kit.patch('wheel-arch-cladding',m.plastic,view,simple?6:12,1,(u,v)=>{const a=(-.02+1.04*u)*Math.PI;return[axle+Math.cos(a)*(r+.004+.055*v),Math.max(shape.sill(axle)+.01,R+Math.sin(a)*(r+.004+.055*v))];},.009);
   // Door mirror on its foot.
   const z=(c.front-.060)*L,y=belt(z)+(model.heightM>1.7?.16:.11),out=W+.085,tallMirror=model.heightM>1.85;
   kit.box('mirror-foot',[.16,.03,.06],[s*(W-.01),y-.075,z],m.gloss,{turn:[0,0,s*.35]});
   kit.box('mirror-housing',tallMirror?[.17,.25,.10]:[.19,.125,.10],[s*out,y+(tallMirror?.03:0),z+.01],model.wheel==='steel'||model.clad?m.plastic:m.paint,{round:.045});kit.box('mirror-glass',tallMirror?[.145,.215,.006]:[.160,.098,.006],[s*out,y+(tallMirror?.03:0),z-.041],m.trim);
  }
 }
 function top(){
  const z0=c.rearHeader*L,z1=c.header*L,mid=(z0+z1)/2,at=(across:number,z:number)=>shape.canopyAt(across,z);
  if(model.rails)for(const s of [-1,1]){const points=[z1-.12,z1-.22,mid,z0+.20,z0+.10].map((z,i)=>{const p=at(.90,z);return kit.local(s*p[0],p[1]+(i===0||i===4?.004:.045),p[2]);});kit.tube('roof-rail',points,.016,m.trim,kit.root,simple?3:5);}
  if(!simple&&!model.backPanes){const p=at(0,z0+.16);kit.box('aerial-fin',[.022,.040,.13],[0,p[1]+.016,p[2]],m.gloss);}
  if(model.id==='hatchback'||model.id==='suv'||model.id==='crossover'||model.id==='estate'||model.id==='minivan'){const half=at(1,z0)[0]*.96;kit.grid('roof-spoiler',m.paint,2,simple?4:8,(u,v)=>{const x=(2*u-1)*half,q=at(Math.min(.99,Math.abs(2*u-1)),z0+.03);return new Vector3(x,q[1]-kit.cog+.006-.012*v*v-(v===1?.006:0),q[2]-.17*v);},()=>Vector3.Up());kit.grid('roof-spoiler-under',m.gloss,1,simple?4:8,(u,v)=>{const x=(2*u-1)*half,q=at(Math.min(.99,Math.abs(2*u-1)),z0+.03);return new Vector3(x,q[1]-kit.cog-.012-.022*v+.012*v,q[2]-.17*v);},()=>Vector3.Down())}
  if(model.backPanes){// Two back doors with a pane each, over the whole height of the load space.
   const high=model.heightM*.90,foot=shape.deck(-L*.49)+.14,half=at(1,z0)[0]*.90;
   for(const s of [-1,1])kit.panel('back-door-pane',m.lens,'rear',[[s*.05,foot],[s*half*.92,foot],[s*half*.86,high],[s*.05,high]],.006,4,2);
   if(!simple){kit.seam('back-door-shutline',m.dark,'rear',[[0,model.heightM*.965],[0,shape.deck(-L*.499)],[0,shape.sill(-L*.5)+.10]],.010,.003,4);for(const s of [-1,1])for(const y of [.62,1.02,1.62,2.02]){const p=kit.on('rear',s*(y>1.3?half+.02:W*.93),y,.008);if(p)kit.box('back-door-hinge',[.09,.07,.025],[p.x,y,p.z],m.plastic);}kit.box('back-door-handle',[.05,.16,.03],[.07,1.05,-L*.5-.006],m.plastic);}
  }
 }
 function bed(){
  const b=design.bed!,z0=b.rear*L,z1=b.front*L,half=shape.belt((z0+z1)/2)-.004;
  kit.box('bed-floor',[half*2,.02,z1-z0-.01],[0,b.floor+.012,(z0+z1)/2],m.plastic);
  if(!simple){for(let i=-3;i<=3;i++)kit.box('bed-rib',[.05,.014,z1-z0-.06],[i*half*.27,b.floor+.026,(z0+z1)/2],m.dark);
   for(const s of [-1,1]){kit.box('bed-rail-cap',[W-half-.01,.018,z1-z0+.04],[s*(half+W*.94*.99)/2,shape.crest((z0+z1)/2)+.006,(z0+z1)/2],m.plastic,{round:.008});kit.box('bed-wheel-box',[.20,.22,.95],[s*(half-.10),b.floor+.11,shape.axles[1]],m.plastic,{round:.04});}
   // Something in it: a toolbox behind the cab.
   kit.box('bed-toolbox',[half*1.9,.30,.42],[0,shape.crest(z1)-.12,z1-.24],m.trim,{round:.02});}
 }
 const wheels=buildRoadWheels(kit,R,def.widthM>2?.235:.215,[[0,-1],[1,1],[2,-1],[3,1]].map(([as,s])=>({x:s!*def.trackM/2,z:shape.axles[as!<2?0:1],as:as as 0|1|2|3,front:as!<2})),model.wheel,m);
 const zRoof=(c.header+c.pillar)/2*L,high=shape.canopyAt(0,zRoof);
 return{body,glass,wheels,roof:{y:high[1],z:zRoof,half:shape.canopyAt(1,zRoof)[0]},eye:kit.local(-.37*W/.91,model.eye,model.head)};
}
