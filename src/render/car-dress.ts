import {bladeOpening,DUCT_DEPTH} from './side-duct';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {CarShape} from './car-body';
import {wheelArchRadius} from './car-design';
import type {CarKit,Place} from './car-kit';

export interface DressMaterials{paint:PBRMaterial;gloss:PBRMaterial;carbon:PBRMaterial;dark:PBRMaterial;trim:PBRMaterial;steel:PBRMaterial;lens:PBRMaterial;led:PBRMaterial;beam:PBRMaterial;tail:PBRMaterial;signal:PBRMaterial;plate:PBRMaterial;ink:PBRMaterial;}
type Quad=readonly [Place,Place,Place,Place];
const flip=(side:number,q:readonly Place[])=>q.map(([a,b])=>[a*side,b] as const);

/** Everything on the nose: openings, lamps, badge and number plate. */
export function dressFront(kit:CarKit,shape:CarShape,m:DressMaterials):void{
 const {design,half:W,length}=shape,{grade}=kit,nose=length/2,low=shape.sill(nose),high=shape.deck(nose),mid=(low+high)/2,tall=high-low,front='front' as const;
 const opening=(x:number,y:number,w:number,h:number,power=4,finish=m.dark)=>kit.opening('front-air-inlet',finish,front,[x,y],w,h,power,finish===m.dark?.0055:.0035);
 const rim=(x:number,y:number,w:number,h:number,power:number,finish:PBRMaterial,r=.006)=>{const n=grade===2?28:14,path=Array.from({length:n+1},(_,i)=>{const a=i/n*Math.PI*2,c=Math.cos(a),s=Math.sin(a),k=2/power;return[x+Math.sign(c)*Math.abs(c)**k*w/2,y+Math.sign(s)*Math.abs(s)**k*h/2] as const;});kit.wire('intake-rim',finish,front,path,r,.006,1);};
 const bars=(x:number,y:number,w:number,h:number,count:number,upright:boolean,finish:PBRMaterial,r=.0035)=>{if(grade===0)return;for(let i=1;i<count;i++){const t=2*i/count-1,k=(1-Math.abs(t)**4)**.25;if(upright)kit.wire('grille-bar',finish,front,[[x+t*w/2,y-h/2*k*.96],[x+t*w/2,y+h/2*k*.96]],r,.007,2);else kit.wire('grille-bar',finish,front,[[x-w/2*k*.97,y+t*h/2],[x+w/2*k*.97,y+t*h/2]],r,.007,6);}};
 const lens=(q:Quad)=>{for(const side of [-1,1])kit.panel('headlamp-lens',m.lens,front,flip(side,q) as unknown as Quad,.006);};
 /** One projector: a bright ring round a clear eye. */
 const eye=(x:number,y:number,d:number)=>{for(const side of [-1,1]){kit.opening('headlamp-projector',m.beam,front,[side*x,y],d,d,2,.010);if(grade===2){const n=16;kit.wire('headlamp-ring',m.trim,front,Array.from({length:n+1},(_,i)=>[side*x+Math.cos(i/n*2*Math.PI)*d*.62,y+Math.sin(i/n*2*Math.PI)*d*.62] as const),.0035,.010,1);}}};
 const line=(path:readonly Place[],r=.0055,finish=m.led)=>{for(const side of [-1,1])kit.wire('daylight-signature',finish,front,flip(side,path),r,.009);};
 const turn=(path:readonly Place[],r=.004)=>{for(const side of [-1,1])kit.wire('turn-signal',m.signal,front,flip(side,path),r,.009);};
 const plateY=low+.035;
 switch(design.front){
  case 'twin-nostril':for(const side of [-1,1]){for(let i=0;i<3;i++){const y=low+.045+i*tall*.27,a=W*(.17+.02*i),b=W*(.47+.035*i);kit.panel('front-air-inlet',m.dark,front,[[side*a,y],[side*b,y+.006],[side*(b+W*.012),y+.046],[side*(a+W*.012),y+.040]],.004);if(grade>0)kit.wire('nostril-lip',m.trim,front,[[side*a,y-.002],[side*b,y+.004]],.004,.007);}opening(side*W*.70,mid-.02,W*.20,tall*.60,4);bars(side*W*.70,mid-.02,W*.20,tall*.60,4,false,m.gloss,.006);}break;
  case 'track':opening(0,mid-.012,W*.78,tall*.66,6);bars(0,mid-.012,W*.78,tall*.66,5,false,m.carbon,.006);for(const side of [-1,1]){opening(side*W*.61,mid+.02,W*.22,tall*1.0,5);kit.panel('duct-blade',m.carbon,front,[[side*W*.52,low+.01],[side*W*.72,low+.05],[side*W*.71,low+.065],[side*W*.52,low+.025]],.02);}break;
  case 'slot':opening(0,mid-.02,W*.95,tall*.34,6);for(const side of [-1,1])opening(side*W*.36,high+.05,W*.20,.035,3);break;
  case 'oval':opening(0,mid,W*.62,tall*.84,2.5);bars(0,mid,W*.62,tall*.84,6,false,m.trim,.0045);rim(0,mid,W*.62,tall*.84,2.5,m.trim,.008);for(const side of [-1,1])opening(side*W*.57,mid-.03,W*.26,tall*.40,2.6);break;
  case 'sealed':opening(0,low+.045,W*1.25,.055,8);kit.seam('nose-fold',m.gloss,front,[[-W*.55,high-.03],[0,high-.055],[W*.55,high-.03]],.006);break;
  case 'needle':opening(0,mid,W*.44,tall*.44,2.4);for(const side of [-1,1])opening(side*W*.42,mid+.03,W*.16,tall*.62,2.6);break;
  case 'chrome':opening(0,mid+.02,W*.86,tall*1.02,3);bars(0,mid+.02,W*.86,tall*1.02,8,true,m.trim,.004);rim(0,mid+.02,W*.86,tall*1.02,3,m.trim,.013);for(const side of [-1,1]){opening(side*W*.68,mid-.045,W*.22,tall*.34,4);rim(side*W*.68,mid-.045,W*.22,tall*.34,4,m.trim,.004);}break;
  case 'hex':for(const side of [-1,1]){kit.panel('front-air-inlet',m.dark,front,[[side*W*.16,low+.02],[side*W*.66,low+.015],[side*W*.74,high-.01],[side*W*.30,high-.05]],.004);if(grade>0)for(const t of [.33,.66])kit.wire('grille-bar',m.carbon,front,[[side*W*(.16+.14*t),low+.02+(high-low-.07)*t],[side*W*(.66+.08*t),low+.015+(high-low-.025)*t]],.007,.008);kit.wire('intake-blade',m.paint,front,[[side*W*.16,low+.02],[side*W*.30,high-.05],[side*W*.74,high-.01]],.008,.008);}opening(0,low+.03,W*.30,.045,6);break;
  case 'mask':opening(0,mid-.01,W*1.36,tall*.60,3.4,m.gloss);for(const side of [-1,1])opening(side*W*.50,mid-.01,W*.24,tall*.36,2.4);break;
  case 'smile':kit.patch('front-air-inlet',m.dark,front,grade===2?28:12,grade===2?3:2,(u,v)=>{const x=2*u-1,lift=.05*x*x;return[x*W*.60,low+.03+lift+(tall*.50*(1-x**6)+.002)*v];},.004);if(grade>0)kit.wire('grille-bar',m.trim,front,Array.from({length:9},(_,i)=>{const x=i/4-1;return[x*W*.57,low+.03+.05*x*x+tall*.24] as const;}),.005,.008,2);break;
 }
 const at=(x:number,y:number):Place=>[W*x,y],Y=high;
 switch(design.lamp){
  case 'stack':lens([at(.55,Y+.075),at(.86,Y+.135),at(.88,Y+.205),at(.53,Y+.135)]);eye(W*.62,Y+.115,.052);eye(W*.72,Y+.137,.052);eye(W*.815,Y+.159,.052);line([at(.54,Y+.072),at(.86,Y+.133),at(.885,Y+.205)],.006);turn([at(.55,Y+.140),at(.86,Y+.208)]);break;
  case 'claw':lens([at(.52,Y+.10),at(.80,Y+.12),at(.84,Y+.30),at(.68,Y+.215)]);eye(W*.655,Y+.152,.060);eye(W*.745,Y+.195,.055);line([at(.51,Y+.095),at(.80,Y+.115),at(.845,Y+.31)],.007);line([at(.60,Y+.125),at(.70,Y+.235)],.004);turn([at(.70,Y+.225),at(.83,Y+.302)]);break;
  case 'blade':lens([at(.40,Y+.10),at(.84,Y+.21),at(.845,Y+.265),at(.42,Y+.13)]);eye(W*.72,Y+.205,.042);eye(W*.62,Y+.178,.036);line([at(.38,Y+.092),at(.85,Y+.208)],.0065);turn([at(.45,Y+.137),at(.84,Y+.268)]);break;
  case 'arc':{const arc=(r:number,from:number,to:number,cx=.71,cy=Y+.175):Place[]=>Array.from({length:grade===2?13:6},(_,i,a=[] as number[])=>{void a;const n=(grade===2?12:5),k=(from+(to-from)*i/n)*Math.PI;return[W*cx+Math.cos(k)*r*1.45,cy+Math.sin(k)*r] as const;});
   for(const side of [-1,1])kit.opening('headlamp-lens',m.lens,front,[side*W*.71,Y+.175],.30,.145,2.4,.006);eye(W*.69,Y+.170,.064);eye(W*.775,Y+.197,.042);line(arc(.070,.62,1.62),.0065);line(arc(.052,.75,1.45),.0035);turn(arc(.070,.05,.45));break;}
  case 'bar':kit.panel('light-bar-lens',m.lens,front,[at(-.80,Y+.075),at(.80,Y+.075),at(.80,Y+.115),at(-.80,Y+.115)],.004,grade===2?30:12);kit.wire('daylight-signature',m.led,front,Array.from({length:9},(_,i)=>at(-.80+i*.2,Y+.095)),.0065,.010,grade===2?4:2);for(const side of [-1,1])kit.panel('headlamp-lens',m.lens,front,flip(side,[at(.56,Y+.005),at(.80,Y+.02),at(.80,Y+.055),at(.56,Y+.045)]) as unknown as Quad,.006);eye(W*.62,Y+.030,.034);eye(W*.69,Y+.034,.034);eye(W*.76,Y+.038,.034);turn([at(.80,Y+.095),at(.88,Y+.14)],.006);break;
  case 'needle':lens([at(.52,Y+.16),at(.60,Y+.15),at(.80,Y+.36),at(.76,Y+.37)]);eye(W*.585,Y+.185,.040);eye(W*.64,Y+.235,.036);line([at(.51,Y+.155),at(.755,Y+.375)],.005);line([at(.605,Y+.145),at(.81,Y+.36)],.005);turn([at(.55,Y+.150),at(.60,Y+.142)],.006);break;
  case 'round':for(const [x,y,d] of [[.70,Y+.145,.155],[.485,Y+.085,.115]] as const){for(const side of [-1,1]){kit.opening('headlamp-lens',m.lens,front,[side*W*x,y],d,d,2,.008);const n=grade===2?18:10;kit.wire('headlamp-bezel',m.trim,front,Array.from({length:n+1},(_,i)=>[side*W*x+Math.cos(i/n*2*Math.PI)*d*.52,y+Math.sin(i/n*2*Math.PI)*d*.52] as const),.007,.013,1);const r=d*.40;kit.wire('daylight-signature',m.led,front,Array.from({length:n+1},(_,i)=>[side*W*x+Math.cos(i/n*2*Math.PI)*r,y+Math.sin(i/n*2*Math.PI)*r] as const),.0045,.011,1);}eye(W*x,y,d*.46);}turn([at(.80,Y+.075),at(.88,Y+.115)],.009);break;
  case 'shard':for(let i=0;i<3;i++){const x=.50+i*.115,y=Y+.075+i*.040;lens([at(x,y),at(x+.10,y+.022),at(x+.175,y+.115),at(x+.10,y+.085)]);line([at(x+.005,y+.002),at(x+.10,y+.022),at(x+.172,y+.112)],.0055);eye(W*(x+.088),y+.053,.034);}turn([at(.86,Y+.20),at(.89,Y+.27)],.006);break;
  case 'vertical':lens([at(.76,Y-.015),at(.845,Y+.01),at(.88,Y+.27),at(.80,Y+.24)]);eye(W*.81,Y+.045,.046);eye(W*.825,Y+.112,.046);eye(W*.838,Y+.178,.042);line([at(.755,Y-.02),at(.795,Y+.245)],.0055);line([at(.795,Y+.245),at(.60,Y+.155)],.004);turn([at(.85,Y+.005),at(.885,Y+.27)]);break;
  case 'pods':for(const side of [-1,1])kit.opening('headlamp-lens',m.lens,front,[side*W*.70,Y+.165],.235,.165,2.2,.007);for(const [x,y] of [[.655,Y+.125],[.745,Y+.145],[.665,Y+.185],[.755,Y+.21]] as const){eye(W*x,y,.038);}line(Array.from({length:grade===2?12:6},(_,i)=>{const k=(.75+i/(grade===2?11:5)*1.1)*Math.PI;return[W*.70+Math.cos(k)*.128,Y+.165+Math.sin(k)*.088] as const;}),.006);turn([at(.79,Y+.235),at(.835,Y+.17)],.005);break;
 }
 if(grade>0){
  // Bonnet seams, a badge of our own (a compass point) and the plate.
  const lid=design.canopy.front*length+.02,seams:Place[]=design.lamp==='round'?[[W*.52,lid],[W*.46,nose-.62],[W*.30,nose-.32]]:[[W*.60,lid],[W*.55,nose-.75],[W*.34,nose-.38]];for(const side of [-1,1])kit.seam('bonnet-seam',m.dark,'top',flip(side,seams),.006,.012);kit.seam('bonnet-seam',m.dark,'top',[[-seams.at(-1)![0],seams.at(-1)![1]],[seams.at(-1)![0],seams.at(-1)![1]]],.006,.012);
  const badge=high+.055,r=.027;kit.patch('compass-badge',m.trim,front,2,2,(u,v)=>{const a=(u-.5)*2,b=(v-.5)*2;return[(a+b)*r*.5,badge+(b-a)*r*.75];},.006);
  kit.numberPlate('front',design.plate,[0,plateY+.017],{plate:m.plate,ink:m.ink,frame:m.gloss},.29,.076);
 }
 // A lip under the nose that follows its outline.
 const lip=(offset:number,x:number)=>{const z=nose*(1-.16*(Math.abs(x)/W)**2),p=shape.at(4,z);void p;return nose-design.noseSweep*Math.min(1,Math.abs(x)/(W*.86))**3-.03+offset;};
 const reach=design.front==='track'||design.front==='hex'?.06:.035,wide=shape.width(nose-.10)*.97;
 for(const [name,top] of [['front-splitter',true],['front-splitter-under',false]] as const)kit.grid(name,m.dark,2,grade===2?20:8,(u,v)=>{const x=(2*u-1)*wide,z=lip(-.30+(.30+reach)*v,x);return kit.local(x,(top?.128:.105)+(v>.99?-.008*(top?1:-1):0),z);},()=>new Vector3(0,top?1:-1,0));
 if(design.extras.includes('canards'))for(const side of [-1,1])for(const [y,reachOut] of [[.36,.10],[.46,.075]] as const){const wing=kit.grid('dive-plane',m.carbon,2,4,(u,v)=>{const z=nose-.30-u*.30,x=shape.width(z)-.02-design.noseSweep*0,skin=kit.on('front',side*x*.93,y+u*.05);const base=skin??kit.local(side*x,y,z);return new Vector3(base.x+side*v*reachOut*(1-u*.35),base.y+v*.012,base.z-.01-u*.02);},()=>Vector3.Up());void wing;}
}

export function dressRear(kit:CarKit,shape:CarShape,m:DressMaterials,exhaust:boolean):void{
 const {design,half:W,length}=shape,{grade}=kit,tail=-length/2,low=shape.sill(tail),high=shape.deck(tail),tall=high-low,rear='rear' as const,w=shape.width(tail);
 const opening=(x:number,y:number,ww:number,h:number,power=4,finish=m.dark)=>kit.opening('rear-vent',finish,rear,[x,y],ww,h,power,finish===m.dark?.0085:.0065);
 const lens=(q:Quad)=>{for(const side of [-1,1])kit.panel('tail-lamp-lens',m.lens,rear,flip(side,q) as unknown as Quad,.004);};
 const glow=(path:readonly Place[],r=.007,both=true)=>{for(const side of both?[-1,1]:[1])kit.wire('rear-light',m.tail,rear,flip(side,path),r,.010);};
 const area=(q:Quad)=>{for(const side of [-1,1])kit.panel('rear-light',m.tail,rear,flip(side,q) as unknown as Quad,.009,grade===2?8:4,2);};
 const turn=(path:readonly Place[],r=.005)=>{for(const side of [-1,1])kit.wire('turn-signal',m.signal,rear,flip(side,path),r,.010);};
 const mesh=(y:number,h:number,ww:number)=>{if(grade===0)return;const rows=grade===2?5:3;for(let i=1;i<rows;i++)kit.wire('rear-grille-louvre',m.gloss,rear,[[-ww/2,y-h/2+h*i/rows],[ww/2,y-h/2+h*i/rows]],.004,.008,4);};
 const pipe=(x:number,y:number,r:number)=>{const z=(kit.on(rear,x,y)??kit.local(x,y,tail)).z;const outer=kit.cylinder('exhaust-tip',r*2,.12,[x,y,z+.02],m.steel,{turn:[Math.PI/2,0,0],sides:grade===2?22:10});outer.position.y=y-kit.cog;kit.cylinder('exhaust-mouth',r*1.66,.012,[x,y,z-.0405],m.dark,{turn:[Math.PI/2,0,0],sides:grade===2?22:10});};
 const y=(t:number)=>low+tall*t,X=(t:number)=>w*t;let plateY=y(.42);
 if(grade>0)kit.panel('rear-valance',m.carbon,rear,[[-X(.93),y(.0)],[X(.93),y(.0)],[X(.86),y(.115)],[-X(.86),y(.115)]],.004,grade===2?20:8,2);
 switch(design.rear){
  case 'bar':opening(0,y(.50),X(1.56),tall*.40,7);mesh(y(.46),tall*.30,X(1.40));kit.panel('tail-lamp-lens',m.lens,rear,[[-X(.93),y(.80)],[X(.93),y(.80)],[X(.93),y(.90)],[-X(.93),y(.90)]],.004,grade===2?28:10,1);kit.wire('rear-light',m.tail,rear,Array.from({length:9},(_,i)=>[X(-.92+i*.23),y(.85)] as const),.010,.010,grade===2?3:1);area([[X(.70),y(.72)],[X(.92),y(.74)],[X(.93),y(.80)],[X(.70),y(.79)]]);turn([[X(.70),y(.70)],[X(.92),y(.72)]]);if(exhaust)for(const x of [-.22,-.12,.12,.22])pipe(x,y(.20),.040);break;
  case 'track':opening(0,y(.46),X(1.72),tall*.62,8);mesh(y(.46),tall*.56,X(1.6));for(const side of [-1,1]){for(const [cx,cy] of [[.78,.80],[.58,.80]] as const){kit.opening('tail-lamp-lens',m.lens,rear,[side*X(cx),y(cy)],.115,.115,2,.012);const n=grade===2?20:8;kit.wire('rear-light',m.tail,rear,Array.from({length:n+1},(_,i)=>[side*X(cx)+Math.cos(i/n*2*Math.PI)*.043,y(cy)+Math.sin(i/n*2*Math.PI)*.043] as const),.0085,.018,1);kit.opening('rear-light',m.tail,rear,[side*X(cx),y(cy)],.030,.030,2,.018);}}turn([[X(.90),y(.74)],[X(.91),y(.88)]]);if(exhaust){pipe(-.055,y(.44),.052);pipe(.055,y(.44),.052);}plateY=y(.12);break;
  case 'boat':opening(0,y(.40),X(1.40),tall*.46,3);mesh(y(.38),tall*.34,X(1.2));lens([[X(.16),y(.84)],[X(.90),y(.74)],[X(.91),y(.83)],[X(.16),y(.92)]]);glow([[X(.15),y(.88)],[X(.90),y(.785)]],.009);glow([[X(.90),y(.785)],[X(.93),y(.45)]],.006);turn([[X(.50),y(.77)],[X(.89),y(.72)]]);if(exhaust)pipe(0,y(.20),.062);break;
  case 'arcs':opening(0,y(.24),X(1.35),tall*.32,3);for(const side of [-1,1])kit.opening('tail-lamp-lens',m.lens,rear,[side*X(.66),y(.70)],X(.50),tall*.36,2.3,.004);{const arc=(r:number,a:number,b:number)=>Array.from({length:grade===2?13:6},(_,i)=>{const k=(a+(b-a)*i/(grade===2?12:5))*Math.PI;return[X(.66)+Math.cos(k)*r*X(.23),y(.70)+Math.sin(k)*r*tall*.155] as const;});glow(arc(1,.15,1.35),.009);glow(arc(.62,.10,1.45),.007);turn(arc(.98,1.45,1.95));}if(exhaust)for(const x of [-.36,.36])pipe(x,y(.20),.048);plateY=y(.56);break;
  case 'blade':opening(0,y(.30),X(1.64),tall*.44,9,m.gloss);for(const [i,t] of [.91,.80,.69].entries()){kit.panel('tail-lamp-lens',m.lens,rear,[[-X(.95-i*.05),y(t-.03)],[X(.95-i*.05),y(t-.03)],[X(.95-i*.05),y(t+.03)],[-X(.95-i*.05),y(t+.03)]],.004,grade===2?26:10,1);if(i===0)kit.wire('rear-light',m.tail,rear,Array.from({length:9},(_,k)=>[X(-.94+k*.235),y(t)] as const),.009,.009,grade===2?3:1);else glow([[X(.94-i*.05),y(t)],[X(.52+i*.12),y(t)]],.007);}turn([[X(.30),y(.69)],[X(.50),y(.69)]]);plateY=y(.36);break;
  case 'longtail':opening(0,y(.36),X(1.30),tall*.50,2.4);mesh(y(.34),tall*.34,X(1.05));kit.panel('tail-lamp-lens',m.lens,rear,[[-X(.90),y(.83)],[X(.90),y(.83)],[X(.90),y(.91)],[-X(.90),y(.91)]],.004,grade===2?20:8,1);kit.wire('rear-light',m.tail,rear,Array.from({length:7},(_,i)=>[X(-.90+i*.30),y(.87)] as const),.007,.009,grade===2?3:1);glow([[X(.90),y(.87)],[X(.94),y(.42)]],.007);turn([[X(.80),y(.79)],[X(.60),y(.79)]]);if(exhaust)for(const x of [-.11,.11])pipe(x,y(.22),.040);plateY=y(.50);break;
  case 'round':opening(0,y(.22),X(1.45),tall*.30,3.4);for(const side of [-1,1])for(const [cx,d] of [[.76,.125],[.55,.105]] as const){kit.opening('tail-lamp-lens',m.lens,rear,[side*X(cx),y(.66)],d,d,2,.006);const n=grade===2?16:9;kit.wire('tail-lamp-bezel',m.trim,rear,Array.from({length:n+1},(_,i)=>[side*X(cx)+Math.cos(i/n*2*Math.PI)*d*.53,y(.66)+Math.sin(i/n*2*Math.PI)*d*.53] as const),.006,.008,1);kit.opening('rear-light',m.tail,rear,[side*X(cx),y(.66)],d*.72,d*.72,2,.012);}kit.wire('boot-strip',m.trim,rear,[[-X(.42),y(.74)],[X(.42),y(.74)]],.007,.008);turn([[X(.88),y(.60)],[X(.88),y(.73)]],.007);if(exhaust)for(const x of [-.50,-.39,.39,.50])pipe(x,y(.17),.042);plateY=y(.56);break;
  case 'hex':kit.panel('rear-vent',m.dark,rear,[[-X(.92),y(.20)],[X(.92),y(.20)],[X(.80),y(.74)],[-X(.80),y(.74)]],.004);mesh(y(.46),tall*.46,X(1.5));for(const s of [0,1,2])for(const side of [-1,1]){const a=.90-s*.15;kit.wire('rear-light',m.tail,rear,[[side*X(a),y(.90)],[side*X(a-.09),y(.83)],[side*X(a),y(.76)]],.008,.012);}turn([[X(.93),y(.88)],[X(.94),y(.70)]]);if(exhaust){for(const [px,py] of [[-.075,.42],[.075,.42],[0,.26]] as const)pipe(px,y(py),.047);}plateY=y(.12);break;
  case 'ring':opening(0,y(.24),X(1.30),tall*.28,3.4,m.gloss);{const n=grade===2?40:16,path=Array.from({length:n+1},(_,i)=>{const a=i/n*Math.PI*2,c=Math.cos(a),s=Math.sin(a);return[Math.sign(c)*Math.abs(c)**.45*X(.86),y(.68)+Math.sign(s)*Math.abs(s)**.6*tall*.17] as const;});kit.opening('tail-lamp-lens',m.lens,rear,[0,y(.68)],X(1.80),tall*.40,4.4,.003);kit.wire('rear-light',m.tail,rear,path,.009,.010,1);}turn([[X(.60),y(.68)],[X(.78),y(.68)]],.006);if(grade>0)kit.word('tail-name',m.trim,rear,'VESPER',[0,y(.655)],.045,.009);plateY=y(.36);break;
  case 'split':opening(0,y(.42),X(1.0),tall*.60,5);mesh(y(.42),tall*.52,X(.92));lens([[X(.56),y(.60)],[X(.94),y(.56)],[X(.93),y(.86)],[X(.58),y(.84)]]);for(const t of [.65,.73,.81])glow([[X(.60),y(t)],[X(.915),y(t-.015)]],.0085);turn([[X(.60),y(.57)],[X(.92),y(.535)]]);if(exhaust)for(const x of [-.20,.20])pipe(x,y(.84),.050);plateY=y(.44);break;
 }
 if(grade>0){
  kit.numberPlate('rear',design.plate,[0,plateY],{plate:m.plate,ink:m.ink,frame:m.gloss});
  if(design.rear!=='ring'&&design.rear!=='track'&&design.rear!=='hex')kit.patch('compass-badge',m.trim,rear,2,2,(u,v)=>{const a=(u-.5)*2,b=(v-.5)*2;return[(a+b)*.013,y(.965)+(b-a)*.013];},.006);
  // Boot or engine lid.
  const end=design.canopy.end*length,edge=tail+.10;for(const side of [-1,1])kit.seam('lid-seam',m.dark,'top',flip(side,[[W*.56,end+.35],[W*.58,end-.05],[X(.74),edge]]),.006,.0065);
 }
 // Diffuser: a carbon tray rising to the tail between the wheels, with upright strakes.
 const under=(v:number)=>.115+v*v*(low-.125),from=design.driverX===0?-.33*length:-.345*length;
 kit.grid('rear-diffuser',m.carbon,grade===2?6:2,4,(u,v)=>kit.local((2*u-1)*w*.90,under(v)+.004,from+(tail+.03-from)*v),()=>new Vector3(0,-1,-.2));
 if(grade>0)for(let i=-2;i<=2;i++){const x=i*w*.32;kit.grid('diffuser-strake',m.carbon,1,grade===2?5:2,(u,v)=>kit.local(x,under(u)-(.02+.05*Math.sin(Math.PI*Math.min(1,u*1.05)))*(1-v),from+.25+(tail-.015-from-.25)*u),()=>new Vector3(1,0,0));kit.grid('diffuser-strake',m.carbon,1,grade===2?5:2,(u,v)=>kit.local(x-.007,under(u)-(.02+.05*Math.sin(Math.PI*Math.min(1,u*1.05)))*(1-v),from+.25+(tail-.015-from-.25)*u),()=>new Vector3(-1,0,0));}
}

/** Doors, sills, side openings and mirrors' feet. */
export function dressSides(kit:CarKit,shape:CarShape,m:DressMaterials):void{
 const {design,length,half:W}=shape,{grade}=kit,c=design.canopy,[front,rear]=shape.axles,Rf=wheelArchRadius(shape.def,true),Rr=wheelArchRadius(shape.def,false);
 const doorFront=Math.min(c.front*length-.02,front-Rf-.10),doorRear=Math.max(rear+Rr+.16,(c.pillar-.02)*length);
 for(const side of [-1,1]){
  const view=side<0?'left' as const:'right' as const,sill=(z:number)=>shape.sill(z),belt=(z:number)=>shape.crest(z)-.03;
  const patch=(name:string,finish:PBRMaterial,q:Quad,lift=.0068)=>kit.panel(name,finish,view,q,lift);
  if(grade>0){
   const door:Place[]=[[doorFront-.05,belt(doorFront)],[doorFront+.02,.56],[doorFront-.06,.30],[doorFront-.16,sill(0)+.075],[doorRear+.12,sill(0)+.075],[doorRear+.02,.36],[doorRear-.03,.60],[doorRear+.03,belt(doorRear)]];
   kit.seam('door-shutline',m.dark,view,door,.0065);
   const rail=Array.from({length:25},(_,i):Place=>{
    const t=i/24,z=door[7]![0]*(1-t)+door[0]![0]*t;
    return [z,belt(z)+(belt(doorRear)-belt(door[7]![0]))*(1-t)+(belt(doorFront)-belt(door[0]![0]))*t];
   });
   kit.seam('door-shutline',m.dark,view,rail,.0065,.004,1);
   kit.panel('flush-door-release',design.front==='chrome'||design.lamp==='arc'?m.trim:m.gloss,view,[[doorRear+.10,.655],[doorRear+.27,.660],[doorRear+.27,.683],[doorRear+.10,.678]],.006,4,1);
  }
  // Skirt below the doors.
  kit.grid('side-skirt',m.carbon,2,grade===2?14:5,(u,v)=>{const z=rear+Rr+.03+(front-Rf-.03-(rear+Rr+.03))*u,p=shape.at(4,z);return kit.local(side*(p[0]-.012+[0,.040,.030][Math.round(v*2)]!),[.178,.128,.100][Math.round(v*2)]!,z);},()=>new Vector3(side,.3,0));
  const back=front-Rf,ahead=rear+Rr;
  switch(design.side){
   case 'blade':{
    // The throat follows the actual flank. Roll a raised lip back into
    // the paint along all four edges, with no detached blade.
    const throat:Quad=bladeOpening(ahead);
    const mouth:Quad=[[ahead+.048,.34],[ahead+.222,.32],[ahead+.313,.701],[ahead+.094,.742]];
    const insert=kit.panel('side-intake',m.dark,view,throat,.006,6,10)!;
    insert.position.x-=side*DUCT_DEPTH;
    for(let i=0;i<4;i++){
     const j=(i+1)%4,n=i%2?10:6;
     const edge=(q:Quad,k:number,u:number)=>q[i]![k]!*(1-u)+q[j]![k]!*u;
     const lip=(u:number,v:number)=>{
      const t=v===.5?.65:v,lift=v===0?.006:v===1?.001:.014;
      const at=(k:number)=>edge(throat,k,u)*(1-t)+edge(mouth,k,u)*t;
      const point=kit.on(view,at(0),at(1),lift)!;
      if(v===0)point.x-=side*DUCT_DEPTH;
      return point;
     };
     kit.grid('intake-surround',i===1?m.trim:m.carbon,2,n,lip,()=>new Vector3(side,0,0));
    }
    break;
   }
   case 'louvres':for(let i=0;i<(grade===0?2:4);i++){const z=back-.05-i*.055;patch('wing-louvre',m.dark,[[z-.030,.40+i*.02],[z,.40+i*.02],[z-.02,.70],[z-.05,.70]]);}patch('side-intake',m.dark,[[ahead+.03,.34],[ahead+.30,.30],[ahead+.20,.70],[ahead+.05,.74]]);if(grade>0)kit.wire('side-blade',m.carbon,view,[[ahead+.31,.29],[ahead+.205,.71]],.012,.010);break;
   case 'channel':patch('side-channel',m.dark,[[ahead+.04,.32],[back-.10,.42],[back-.10,.455],[ahead+.04,.47]]);break;
   case 'sweep':if(grade>0)kit.wire('side-sweep',m.trim,view,Array.from({length:9},(_,i)=>{const t=i/8;return[back-.06-(back-ahead-.16)*t,.36+.25*t*t*t+.02*Math.sin(t*Math.PI)] as const;}),.006,.007,2);patch('side-intake',m.dark,[[ahead+.04,.52],[ahead+.17,.50],[ahead+.13,.70],[ahead+.04,.73]]);break;
   case 'ribs':for(let i=0;i<(grade===0?1:3);i++)patch('side-rib',m.gloss,[[ahead+.05+i*.10,.24+i*.035],[back-.05-i*.14,.24+i*.035],[back-.08-i*.14,.256+i*.035],[ahead+.09+i*.10,.256+i*.035]],.005);patch('side-intake',m.gloss,[[ahead+.03,.40],[ahead+.12,.40],[ahead+.18,.72],[ahead+.05,.72]]);break;
   case 'clean':patch('wheel-outlet',m.dark,[[back-.09,.24],[back-.03,.30],[back-.03,.62],[back-.055,.62]]);break;
   case 'chrome':if(grade>0){kit.wire('side-strip',m.trim,view,[[back-.08,.32],[ahead+.08,.32]],.006,.007,grade===2?10:4);kit.wire('belt-strip',m.trim,view,Array.from({length:7},(_,i)=>{const z=doorFront-.08+(c.sideEnd*length-doorFront+.08)*i/6;return[z,belt(z)-.055] as const;}),.0045,.006,2);}patch('wing-vent',m.dark,[[back-.21,.52],[back-.05,.52],[back-.05,.66],[back-.17,.66]]);if(grade>0)for(let i=0;i<3;i++)kit.wire('vent-bar',m.trim,view,[[back-.195+.01*i,.545+i*.043],[back-.055,.545+i*.043]],.0055,.010);break;
   case 'scoop':patch('side-intake',m.dark,[[ahead+.03,.26],[ahead+.42,.26],[ahead+.20,.66],[ahead+.04,.78]]);if(grade>0){kit.wire('side-blade',m.carbon,view,[[ahead+.43,.25],[ahead+.205,.67],[ahead+.04,.79]],.014,.012);kit.wire('side-blade',m.carbon,view,[[ahead+.05,.44],[ahead+.31,.44]],.009,.010);}patch('wing-louvre',m.dark,[[back-.14,.30],[back-.04,.38],[back-.04,.66],[back-.09,.66]]);break;
   case 'sculpt':patch('side-intake',m.gloss,[[ahead+.035,.28],[ahead+.10,.28],[ahead+.24,.76],[ahead+.13,.80]]);if(grade>0)kit.wire('side-light-line',m.tail,view,[[ahead+.11,.28],[ahead+.25,.77]],.003,.006);break;
   case 'vent':for(const y of [.40,.50,.60])patch('side-vent',m.dark,[[ahead+.04,y],[ahead+.24-(y-.4)*.4,y],[ahead+.22-(y-.4)*.4,y+.062],[ahead+.04,y+.062]]);break;
  }
  // Side marker lamps at both ends, as cars here have.
  if(grade===2){kit.panel('side-marker',m.signal,view,[[front+Rf+.03,.50],[front+Rf+.09,.50],[front+Rf+.09,.514],[front+Rf+.03,.514]],.0085,3,1);kit.panel('side-marker',m.tail,view,[[rear-Rr-.24,.50],[rear-Rr-.15,.50],[rear-Rr-.15,.515],[rear-Rr-.24,.515]],.0085,3,1);}
 }
 void W;
}

/** Wings, fins, scoops and what else stands off the body. */
export function dressTop(kit:CarKit,shape:CarShape,m:DressMaterials):void{
 const {design,length,half:W,def}=shape,{grade}=kit,H=def.heightM,tail=-length/2,columns=[8,12,26][grade]!;
 const wing=(name:string,y:number,z:number,span:number,chord:number,camber:number,sweep:number,finish:PBRMaterial)=>{
  // An aerofoil with a top and a bottom.
  for(const top of [true,false])kit.grid(name,finish,grade===2?6:3,columns,(u,v)=>{const x=(2*u-1),t=v,thick=chord*.11*Math.sqrt(t)*(1-t)*2.6;return kit.local(x*span/2,y+camber*(1-x*x)+(1-t)*.0+chord*.16*(1-t)*0-chord*.10*Math.sin(Math.PI*t)+(1-t)*chord*.12+(top?thick:-thick*.35),z+(t-.5)*chord-sweep*x*x);},()=>new Vector3(0,top?1:-1,0));
 };
 if(design.wing==='bridge'){const y=H*.985,z=tail+.20;wing('swept-aero-wing',y,z,W*1.80,.31,.01,.0,m.carbon);for(const side of [-1,1]){kit.box('wing-end-plate',[.012,.17,.36],[side*W*.90,y-.03,z],m.carbon,{round:.005});
   // Two curved arms from the deck to the top of the wing.
   const foot=shape.topAt(W*.34,z+.32);kit.tube('wing-arm',[kit.local(side*W*.34,foot-.02,z+.36),kit.local(side*W*.34,y+.02,z+.20),kit.local(side*W*.34,y+.055,z+.08),kit.local(side*W*.34,y+.01,z-.02)],.017,m.carbon);}}
 if(design.wing==='floating'){const y=H*.86,z=tail+.14;wing('swept-aero-wing',y,z,W*1.90,.27,.0,-.05,m.gloss);for(const side of [-1,1]){const foot=shape.topAt(W*.80,z+.12);kit.grid('wing-blade',m.paint,2,4,(u,v)=>kit.local(side*(W*.80+.075*v),foot-.03+(y-foot+.04)*v,z+.17-.30*u-.05*v),()=>new Vector3(side,0,0));kit.grid('wing-blade',m.paint,2,4,(u,v)=>kit.local(side*(W*.785+.075*v),foot-.03+(y-foot+.04)*v,z+.17-.30*u-.05*v),()=>new Vector3(-side,0,0));}}
 if(design.wing==='blade'){const y=shape.crest(tail+.12)+.085,z=tail+.10;wing('swept-aero-wing',y,z,W*1.72,.20,.0,-.03,m.gloss);for(const side of [-1,1])kit.box('wing-foot',[.02,.12,.09],[side*W*.42,y-.055,z+.02],m.gloss,{round:.006});}
 if(design.wing==='ducktail')for(const under of [false,true])kit.grid('ducktail',m.paint,3,columns,(u,v)=>{const x=(2*u-1)*shape.width(tail+.03)*.94,z=tail+.20-.215*v+.10*(Math.abs(x)/W)**3,base=shape.topAt(Math.min(Math.abs(x),W*.74),Math.max(tail+.012,z))+.002;return kit.local(x,base+(under?-.004:.052*v*v*(1-(Math.abs(2*u-1))**8*.6)),z);},()=>new Vector3(0,under?-1:1,under?-.6:.1));
 if(design.wing==='fins')for(const side of [-1,1])for(const face of [-1,1])kit.grid('dorsal-stability-fin',m.paint,3,grade===2?10:5,(u,v)=>{const z=tail+.07+u*.95,x=side*(shape.width(z)*.58-v*.02)+face*(.017-.012*v)*Math.min(1,u*12+.06,(1-u)*6+.06),foot=shape.topAt(Math.abs(x),z);return kit.local(x,foot-.012+v*.12*Math.min(1,u*14+.1)*(1-u)**.75,z);},()=>new Vector3(face,0,0));
 if(design.extras.includes('shark-fin'))for(const face of [-1,1])kit.grid('spine-fin',m.paint,3,grade===2?10:5,(u,v)=>{const z=tail+.10+u*1.45,foot=Math.max(shape.deck(z),z>design.canopy.end*length?shape.roofLine(z):0);return kit.local(face*.006*(1-v*.6),foot-.012+v*.085*Math.sin(Math.PI*Math.min(1,(1-u)*.70))**.9,z);},()=>new Vector3(face,0,0));
 if(design.extras.includes('scoop')){const c=design.canopy,front=(c.header-.045)*length,back=(c.rearHeader-.02)*length;kit.grid('roof-scoop',m.carbon,[3,5,8][grade]!,[4,8,14][grade]!,(u,v)=>{const x=(2*u-1),z=front+(back-front)*v,height=.085*(1-v)**.8*(1-x**4),half=.17+.05*v;return kit.local(x*half,shape.canopyAt(Math.min(1,Math.abs(x*half)/.5),z)[1]+height+.002,z);},()=>Vector3.Up());kit.grid('roof-scoop-mouth',m.dark,2,8,(u,v)=>{const x=2*u-1;return kit.local(x*.165,shape.canopyAt(Math.min(1,Math.abs(x*.17)/.5),front)[1]+.080*(1-x**4)*v,front+.002);},()=>new Vector3(0,0,1));}
 if(design.extras.includes('spine')){const c=design.canopy;kit.grid('dark-spine',m.gloss,[8,16,40][grade]!,2,(u,v)=>{const z=c.header*length-.03+(tail+.03-c.header*length+.03)*v,x=(2*u-1)*(.045+.05*v),roof=z>c.end*length?shape.canopyAt(Math.abs(x)/.5,z)[1]:0;return kit.local(x,Math.max(roof,shape.topAt(x,z))+.004,z);},()=>Vector3.Up());}
 if(design.extras.includes('buttress'))for(const side of [-1,1])for(const face of [-1,1])kit.grid('flying-buttress',m.paint,3,[4,8,16][grade]!,(u,v)=>{const c=design.canopy,z=(c.rearHeader+.045)*length+((-.445-c.rearHeader-.045)*length)*u,rail=shape.canopyAt(1,Math.max(z,c.rearHeader*length)),x=rail[0]+.02+(W*.70-rail[0])*u**1.3,foot=shape.topAt(x,z)-.02,crown=rail[1]+(shape.topAt(W*.70,-.445*length)-rail[1])*u**.85;return kit.local(side*(x+face*(.020+.016*u)*(1-v*.55)),foot+(Math.max(foot+.004,crown)-foot)*v,z);},()=>new Vector3(side*face,.3,0));
 if(design.extras.includes('spats'))for(const side of [-1,1]){const rear=shape.axles[1],R=wheelArchRadius(def,false)-.006;kit.grid('wheel-spat',m.paint,[3,4,6][grade]!,[8,12,20][grade]!,(u,v)=>{const a=(.02+.96*u)*Math.PI,cut=.02,y=def.wheelRadiusM+Math.sin(a)*R*(1-v)+cut*v,z=rear+Math.cos(a)*R;return kit.local(side*(shape.width(z)-.006+.012*Math.sin(Math.PI*u)-(y>.62?(y-.62)*.12:0)),Math.max(cut+def.wheelRadiusM,y),z);},()=>new Vector3(side,0,0));if(grade>0)kit.box('spat-slot',[.006,.018,.34],[side*(W+.007),.50,rear],m.dark);}
 if(design.extras.includes('two-tone')&&design.front==='chrome'){const c=design.canopy;kit.patch('second-colour',m.gloss,'top',[8,12,20][grade]!,[6,10,22][grade]!,(u,v)=>{const z=c.front*length+.02+(length*.468-c.front*length)*v,wide=W*(.52-.20*v);return[(2*u-1)*wide,z];},.0045);kit.patch('second-colour',m.gloss,'top',[8,12,20][grade]!,[6,8,14][grade]!,(u,v)=>{const z=c.end*length-.01+(tail+.09-c.end*length)*v;return[(2*u-1)*W*(.52-.10*v),z];},.0028);}
 // Hoops and fairings of the open car.
 if(design.openRoof){const z=-.60;for(const side of [-1,1]){const x=side*.34,foot=.80;kit.tube('spider-roll-hoop',Array.from({length:grade===2?17:9},(_,i,a=[] as number[])=>{void a;const t=i/(grade===2?16:8),k=t*Math.PI;return kit.local(x+Math.cos(k)*.165,foot+Math.sin(k)*(H*.955-foot),z);}),.024,m.trim);
   kit.grid('sculpted-spider-buttress',m.paint,[4,6,12][grade]!,[6,8,16][grade]!,(u,v)=>{const zz=z-.02-(v*1.25),k=(2*u-1),wide=.185*(1-.35*v),deck=shape.topAt(Math.abs(x+k*wide),zz),crown=(H*.90-shape.topAt(.34,z))*(1-smoothFall(v));return kit.local(x+k*wide,deck+Math.max(0,crown)*Math.sqrt(Math.max(0,1-k*k))+.002,zz);},()=>Vector3.Up());}}
}
const smoothFall=(t:number)=>{const k=Math.max(0,Math.min(1,t));return k*k*(3-2*k);};
export interface MirrorSeat{at:Vector3;node?:TransformNode;}
/** Outside mirrors: an arm from the foot of the windscreen pillar and a tapered shell, dark below and painted above. Gives the middle of each glass. */
export function buildMirrors(kit:CarKit,shape:CarShape,m:DressMaterials):Record<-1|1,Vector3>{
 const {design,length,def}=shape,{grade}=kit,z=(design.canopy.front-.055)*length,result={} as Record<-1|1,Vector3>;
 for(const side of [-1,1] as const){
  const root=shape.width(z)*.90,y=shape.crest(z),out=shape.half+.075,height=Math.max(y+.105,def.heightM*.76),centre=new Vector3(side*out,height-kit.cog,z-.02),depth=.17;
  kit.tube('mirror-arm',[kit.local(side*root,y-.02,z+.05),kit.local(side*(root+.07),y+.05,z+.03),kit.local(side*(out-.03),height-.035,z+.02)],.012,m.gloss);
  // Rounded shell, blunt at the glass and tapering forward.
  const shell=(name:string,finish:PBRMaterial,from:number,to:number,grow:number)=>kit.grid(name,finish,[3,4,8][grade]!,[6,8,16][grade]!,(u,v)=>{const a=(from+(to-from)*u)*Math.PI,k=Math.sqrt(Math.max(0,1-v**2.2)),c=Math.cos(a),s=Math.sin(a),rx=(.112+grow)*Math.sign(c)*Math.abs(c)**.75,ry=(.060+grow)*Math.sign(s)*Math.abs(s)**.75;return new Vector3(centre.x+rx*k+side*.0,centre.y+ry*k,centre.z+v*depth);},(u)=>{const a=(from+(to-from)*u)*Math.PI;return new Vector3(Math.cos(a),Math.sin(a)*1.4,.2);});
  shell('mirror-shell',m.paint,0,1,0);shell('mirror-shell-under',m.gloss,1,2,0);
  // Dark frame round the glass.
  kit.grid('mirror-bezel',m.gloss,1,[12,16,32][grade]!,(u,v)=>{const a=u*Math.PI*2,c=Math.cos(a),s=Math.sin(a),k=v===0?1:.80;return new Vector3(centre.x+.112*k*Math.sign(c)*Math.abs(c)**.75,centre.y+.060*k*Math.sign(s)*Math.abs(s)**.75,centre.z+(v===0?0:.010));},()=>new Vector3(0,0,-1));
  if(grade>0)kit.box('mirror-repeater',[.09,.008,.010],[side*(out+.01),height-.002,z+.115],m.signal,{turn:[0,side*.5,0]});
  result[side]=new Vector3(centre.x,centre.y,centre.z+.004);
 }
 return result;
}
