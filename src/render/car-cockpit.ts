import {cabinStyle} from './cabin-style';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Matrix,Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {eyeHeight,type CabinMaterials} from './car-cabin';
import type {CarShape} from './car-body';
import type {CarKit} from './car-kit';

export interface Cockpit{steeringWheel:TransformNode;display:{at:Vector3;width:number;height:number;tilt:number};}
/** The driver's place: a wrapped dash with a hooded display, vents, a console, door panels and a wheel with grips and paddles. */
export function buildCockpit(kit:CarKit,shape:CarShape,m:CabinMaterials&{screen:PBRMaterial}):Cockpit{
 const {design,length,def}=shape,front=design.canopy.front*length,eye=eyeHeight(def.heightM),driverX=design.driverX,wide=shape.belt(.55)-.02,central=driverX===0,{grade}=kit;
 // How high the dash may stand: well under the line of sight over the bonnet.
 const top=Math.min(eye-.165,shape.topAt(wide,.75)+.03),columns=grade===2?44:20;
 // The dash as a wrapped roll: from the foot of the windscreen back over the top, round its edge and down to the knees.
 const profile:readonly (readonly [z:number,y:number])[]=[[front-.02,-.035],[front-.14,-.012],[.78,0],[.66,-.004],[.612,-.016],[.592,-.040],[.598,-.072],[.640,-.105],[.655,-.140],[.655,-.215],[.70,-.30],[.80,-.36]];
 const style=cabinStyle(def.id);
 const hood=(x:number)=>style==='wide'||style==='race'?0:style==='classic'?
   1.6*Math.exp(-(((Math.abs(x-driverX)-.095)/.105)**4)):Math.exp(-(((x-driverX)/.235)**4));
 kit.grid('wrapped-dash',style==='race'?m.carbon:m.leather,profile.length-1,columns,(u,v)=>{const row=Math.round(v*(profile.length-1)),x=(2*u-1)*wide,[z,y]=profile[row]!;
  // The windscreen's foot is bowed: the dash follows it, so that no gap shows between the two.
  if(row<2){const z1=front-.012+design.canopy.bow*(1-Math.min(1,Math.abs(x)/wide)**2)*(1-row*.35)-row*.06,deck=shape.topAt(Math.abs(x),z1)-.004-.045*(x/wide)**6,here=top-.05*(x/wide)**4;return kit.local(x,row?(here+deck)/2:deck,z1);}
  const over=y>-.05&&z<.9&&z>.58?.022*hood(x):0,curve=-.05*(x/wide)**4;return kit.local(x,top+y+over+curve,z+.05*(x/wide)**2);},(_u,v)=>v<.4?new Vector3(0,1,-.2):new Vector3(0,-.05,-1));
 // Stitching along its edge and a thin line of light under it.
 const edge=(y:number,z:number)=>Array.from({length:grade===2?25:9},(_,i)=>{const x=(i/(grade===2?24:8)*2-1)*wide*.985;return kit.local(x,top+y+.022*hood(x)-.05*(x/wide)**4,z+.05*(x/wide)**2);});
 kit.tube('dash-stitching',edge(.0035,.664),.0016,m.accent,undefined,4);kit.tube('dash-light-line',edge(-.082,.588).map(p=>new Vector3(p.x,p.y-.016,p.z+.018)),.0028,m.ambient,undefined,4);
 // Display under a hood.
 const width=style==='wide'?.46:style==='race'?.265:style==='classic'?.39:central?.36:.34,
 height=style==='wide'?.101:style==='race'?.114:.128,at=kit.local(driverX,top+.010,.572);
 kit.box('instrument-binnacle',[width+.030,height+.024,.050],[driverX,top+.010,.602],m.cabin,{round:.016,turn:[-.16,0,0]});
 if(style!=='wide'&&style!=='race')kit.grid('binnacle-hood',m.leather,4,14,(u,v)=>{const k=2*u-1;return kit.local(driverX+k*(width/2+.034),top+.086-.020*k**4-.004*v,.545+.115*v);},()=>Vector3.Up());
 if(style!=='wide'&&style!=='race')kit.grid('binnacle-hood-lining',m.cabin,2,14,(u,v)=>{const k=2*u-1;return kit.local(driverX+k*(width/2+.034),top+.080-.020*k**4-.004*v,.545+.115*v);},()=>Vector3.Down());
 if(style==='race'){
   kit.box('switch-plate',[.208,.05,.014],[driverX,top-.086,.569],m.carbon);
   for(let i=-2;i<=2;i++)kit.box('toggle',[.012,.024,.013],[driverX+i*.037,top-.085,.554],i?m.trim:m.accent,{turn:[i%2?.45:-.45,0,0]});
 }else if(style==='tour'){
   kit.tube('brushed-inlay',edge(-.10,.589),.009,m.trim,undefined,6);
   kit.tube('double-stitch',edge(.004,.673),.0014,m.accent,undefined,4);
 }else if(style==='wide'){
   kit.box('screen-plinth',[.32,.04,.026],[driverX,top-.055,.60],m.trim,{round:.01});
 }else if(style==='classic'){
   for(const side of [-1,1])kit.tube('gauge-cowl',Array.from({length:17},(_,i)=>{
     const a=i*Math.PI/16;
     return kit.local(driverX+side*.098+.093*Math.cos(a),top+.01+.072*Math.sin(a),.55);
   }),.006,m.trim,undefined,6);
 }
 // Air vents: rounded frames with vanes.
 const race=central||def.id==='longbow-gt';
 const vents=race?[-.50,.50]:[-wide*.86,.01,wide*.50,wide*.86];
 for(const x of vents){if(Math.abs(x-driverX)<.23)continue;const y=top-.046-.05*(x/wide)**4,z=.600+.05*(x/wide)**2;kit.box('vent-frame',[.125,.044,.018],[x,y,z],m.trim,{round:.012});kit.box('vent-well',[.112,.031,.010],[x,y,z-.007],m.cabin,{round:.004});for(let i=-1;i<=1;i++)kit.box('vent-vane',[.108,.0022,.010],[x,y+i*.0085,z-.012],m.carbon,{turn:[.35,0,0]});}
 // Middle: a sloping console with a touch pad, two knobs, a start button and a lit strip each side.
 const cx=central?.29:0,cw=central?.13:.20;
 kit.grid('centre-console',race?m.carbon:m.cabin,10,6,(u,v)=>{const z=.70-1.02*v,y=v<.30?top-.13-(.24*(v/.30)**1.2):.505-.10*((v-.30)/.70)**2,x=(2*u-1),k=1-x**6*.0;return kit.local(cx+x*cw/2,y-.012*x*x*k,z);},()=>new Vector3(0,1,-.6));
 for(const side of [-1,1]){kit.grid('console-side',m.cabin,1,10,(u,v)=>{const t=u,z=.70-1.02*t,y=t<.30?top-.13-(.24*(t/.30)**1.2):.505-.10*((t-.30)/.70)**2;return kit.local(cx+side*cw/2,v===0?.17:y-.012,z);},()=>new Vector3(side,0,0));
  kit.tube('console-trim',Array.from({length:9},(_,i)=>{const t=i/8,z=.69-1.0*t,y=t<.30?top-.13-(.24*(t/.30)**1.2):.505-.10*((t-.30)/.70)**2;return kit.local(cx+side*cw/2,y-.004,z);}),.0035,m.trim,undefined,5);}
 if(race){
  // A bare switch panel with guarded toggles in place of the road-car tablet.
  for(let i=-1;i<=1;i++){
   kit.box('switch-guard',[.029,.043,.022],[cx+.041*i,top-.204,.585],i?m.trim:m.accent,{turn:[.62,0,0]});
   kit.box('toggle',[.009,.023,.023],[cx+.041*i,top-.198,.566],m.cabin,{turn:[.3,0,0]});
  }
 }else{
 kit.box('console-screen',[cw*.82,.135,.008],[cx,top-.215,.594],m.carbon,{round:.004,turn:[.62,0,0]});
 for(let i=0;i<4;i++)kit.box('console-screen-line',[cw*.60*(1-i*.17),.0045,.002],[cx-cw*.07*i*.5,top-.180-i*.022,.578-.0+i*.0165],m.ambient,{turn:[.62,0,0]});
 for(const x of [-.05,.05])kit.cylinder('console-knob',.034,.022,[cx+x*(cw/.20),.520,.24],m.trim,{sides:18});kit.cylinder('start-button',.036,.012,[cx,.512,.15],m.accent,{sides:18});
 for(const x of [-.045,0,.045])kit.box('gear-switch',[.030,.010,.040],[cx+x*(cw/.20),.500,.05],m.carbon,{round:.004});
 }
 // Door panels: an arm rest, a pull and a line of light.
 for(const side of [-1,1]){
  const inner=(z:number)=>shape.belt(z)-.045;
  kit.grid('door-armrest',m.leather,6,12,(u,v)=>{const z=.50-.86*u,a=v*Math.PI,reach=.075*Math.sin(Math.PI*Math.min(1,.12+u*1.2))**.5;return kit.local(side*(inner(z)-reach*Math.sin(a)),.575+.035*u+.040*Math.cos(a),z);},(_u,v)=>new Vector3(-side*Math.sin(v*Math.PI),Math.cos(v*Math.PI),0));
  kit.tube('door-light-line',Array.from({length:9},(_,i)=>{const z=.52-.86*i/8;return kit.local(side*(inner(z)+.004),.665+.02*i/8,z);}),.0025,m.ambient,undefined,4);
  kit.tube('door-stitching',Array.from({length:9},(_,i)=>{const z=.55-1.0*i/8;return kit.local(side*(inner(z)+.022),shape.topAt(shape.belt(z),z)-.045,z);}),.0016,m.accent,undefined,4);
  kit.tube('door-pull',[kit.local(side*(inner(.30)-.02),.615,.36),kit.local(side*(inner(.30)-.055),.64,.30),kit.local(side*(inner(.18)-.055),.645,.20),kit.local(side*(inner(.10)-.02),.625,.14)],.010,m.trim);
  // Lower half of the door in the darker cloth, with a speaker.
  kit.cylinder('door-speaker',.13,.008,[side*(shape.belt(.42)-.095),.40,.42],m.carbon,{sides:22,turn:[0,0,Math.PI/2]});
 }
 // Pedals.
 for(const [x,h] of [[-.07,.07],[.07,.10]] as const)kit.box('pedal',[.055,h,.012],[driverX+x,.30,.93],m.trim,{turn:[-.5,0,0],round:.004});
 // Steering column, wheel and paddles.
 const column=new TransformNode('steering-column',kit.scene);column.parent=kit.root;column.position.set(driverX,eye-.362-kit.cog,.40);column.rotation.x=.30;
 // The column itself never moves, so its parts belong to the cabin; only the wheel turns on it.
 const columnPlace=Matrix.Compose(Vector3.One(),Quaternion.FromEulerVector(column.rotation),column.position),onColumn=(point:Vector3)=>Vector3.TransformCoordinates(point,columnPlace);
 const steeringWheel=new TransformNode('steering-wheel-input',kit.scene);steeringWheel.parent=column;
 // A rim flattened at the bottom, thicker where the hands go.
 const rim=(t:number)=>{const a=t*Math.PI*2,x=Math.sin(a)*(style==='race'?.16:style==='tour'?.179:.172),
 y=style==='classic'?.172*Math.cos(a):style==='wide'?Math.max(-.119,Math.min(.12,Math.cos(a)*.15)):
 style==='race'?Math.max(-.097,Math.min(.097,Math.cos(a)*.16)):Math.max(style==='tour'?-.15:-.128,Math.cos(a)*.160);return new Vector3(x,y,0);},n=48;
 const ring=Array.from({length:n+1},(_,i)=>rim(i/n)),tube=(name:string,from:number,to:number,r:number,finish:PBRMaterial):Mesh=>kit.tube(name,ring.slice(Math.round(from*n),Math.round(to*n)+1),r,finish,steeringWheel,10);
 tube('steering-rim',0,1,.0128,m.leather);for(const [a,b] of [[.17,.33],[.67,.83]] as const)tube('steering-grip',a,b,.0162,m.leather);
 kit.tube('steering-mark',[rim(-.008+1),rim(1),rim(.008)].map((p,i)=>i===2?rim(.008):p),.0135,m.accent,steeringWheel,10);
 kit.box('steering-hub',[.125,.085,.034],[0,-.008,.012],m.leather,{parent:steeringWheel,round:.022});
 kit.box('steering-hub-badge',[.018,.018,.003],[0,-.004,-.006],m.accent,{parent:steeringWheel,turn:[0,0,Math.PI/4]});
 for(const side of [-1,1]){
  kit.grid('steering-spoke',m.carbon,1,4,(u,v)=>new Vector3(side*(.055+.108*u),(.018-.044*v)*(1-.35*u)+.004-.012*u,.004+.010*(1-u)),()=>new Vector3(0,0,-1),steeringWheel);kit.grid('steering-spoke',m.carbon,1,4,(u,v)=>new Vector3(side*(.055+.108*u),(.018-.044*v)*(1-.35*u)+.004-.012*u,.016+.010*(1-u)),()=>new Vector3(0,0,1),steeringWheel);
  for(let i=0;i<3;i++)kit.box('wheel-button',[.012,.008,.004],[side*(.078+i*.017),.006-.002*i,.002],i===1?m.accent:m.leather,{parent:steeringWheel,round:.002});
  kit.grid('shift-paddle',m.cabin,2,4,(u,v)=>onColumn(new Vector3(side*(.075+.070*v),-.045+.125*u,.040-.006*v)),()=>Vector3.TransformNormal(new Vector3(0,0,-1),columnPlace));
 }
 kit.grid('lower-steering-spoke',m.carbon,1,1,(u,v)=>new Vector3((2*u-1)*(.030-.006*v),-.045-.080*v,.008),()=>new Vector3(0,0,-1),steeringWheel);
 kit.tube('steering-column-tube',[new Vector3(0,0,.02),new Vector3(0,-.01,.24)].map(onColumn),.032,m.cabin);
 return{steeringWheel,display:{at,width,height,tilt:-.16}};
}
