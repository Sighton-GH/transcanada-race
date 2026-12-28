import {isRig} from '../vehicles/traffic-rigs';
import {BASE_DESIGN,type CarDesign,type Line} from './car-design';
import type {VehicleDefinition} from '../vehicles/types';

/** An ordinary car, pickup or van: its lines and what it is dressed with. Original shapes, no maker's design. */
export interface RoadCar{
 kind:'car';id:string;/** Share of the vehicles of this class. */share:number;/** Height of the roof, metres; the size it collides with stays the definition's. */heightM:number;
 design:CarDesign;
 /** Height of the driver's eyes from the ground and distance of the head ahead of the middle, metres. */eye:number;head:number;
 /** Where the doors are divided (shares of the length, front to back; the first starts at the windscreen), and a sliding door's rail. */doors:readonly number[];slider?:boolean;
 grille:'slats'|'wide'|'bars'|'closed'|'mesh';lamps:'wrap'|'slim'|'block';tails:'wrap'|'bar'|'tall';
 /** Dark cladding round the wheels and along the sills. */clad?:boolean;rails?:boolean;/** Panes in the back doors of a closed van. */backPanes?:boolean;
 wheel:'five'|'multi'|'steel'|'twin'|'petal';rows:1|2|3;top?:'camper'|'ladder';
}
/** What is built from boxes and hulls instead: trucks, coaches and motorhomes (road-heavy.ts). */
export interface RoadHeavy{kind:'heavy';id:string;share:number;heightM:number;body:'box-truck'|'semi-box'|'semi-tank'|'semi-lumber'|'coach'|'motorhome'|'cabover-camper'|'tactical'|'armoured';}
export type RoadModel=RoadCar|RoadHeavy;

const plan:Line=[[-.5,.84],[-.47,.92],[-.40,.975],[-.25,1],[.22,1],[.36,.985],[.44,.93],[.48,.86],[.5,.80]],sill:Line=[[-.5,.34],[-.46,.26],[-.38,.20],[.38,.19],[.46,.21],[.5,.27]];
const base={...BASE_DESIGN,name:'',accent:'#9aa5a8',plate:'',plan,sill,driverX:-.37,crestAt:.93,square:3,tuck:.030,flare:.010,noseSweep:.20,tailSweep:.12} as const;
/** The bonnet, belt and tail heights of one body: all lines that go along it are drawn from these. */
function lines(o:{bonnet:number;nose:number;cowl:number;belt:number;tail:number;tailTop:number;cowlAt:number;tailAt:number;waist:number}):Pick<CarDesign,'deck'|'crest'|'waist'>{
 const deck:Line=[[-.5,o.tail],[-.485,o.tail+(o.tailTop-o.tail)*.72],[-.46,o.tailTop-.01],[o.tailAt,o.tailTop],[-.05,o.belt],[o.cowlAt,o.cowl],[.36,(o.cowl+o.bonnet)/2+.015],[.44,o.bonnet],[.475,o.bonnet-.07],[.492,o.nose+.05],[.5,o.nose]];
 return{deck,crest:deck.map(([at,y])=>[at,y-(at>.43||at<-.47?.012:.004)] as const),waist:[[-.5,o.waist-.02],[-.35,o.waist+.03],[0,o.waist],[.3,o.waist-.01],[.45,o.waist-.05],[.5,o.waist-.09]]};
}
/** The glasshouse of an ordinary car from the few places that set its character. */
function house(o:{front:number;header:number;rearHeader:number;end:number;pillars:readonly number[];sideEnd:number;belt:number;rail:number;foot:number;/** Height of the roof line at the rear header and halfway down the rear screen. */back:number;middle:number;tail:number;solidTail?:boolean;bow?:number;dark?:boolean}):CarDesign['canopy']{
 const f=o.front,h=o.header,r=o.rearHeader,e=o.end;
 return{front:f,header:h,rearHeader:r,end:e,pillar:o.pillars[0]!,pillars2:o.pillars.slice(1),sideEnd:o.sideEnd,rearGlassEnd:o.solidTail?r:e+(r-e)*.14,
  roof:[[e,o.tail],[e+(r-e)*.55,o.middle],[r,o.back],[r+(h-r)*.45,1],[r+(h-r)*.7,.998],[h,.968],[h+(f-h)*.5,(.968+o.foot)/2+.022],[f,o.foot]],
  belt:[[-.5,o.belt*.93],[-.42,o.belt*.97],[-.1,o.belt],[h,o.belt],[f,o.belt*.97],[.5,o.belt*.8]],rail:[[e,o.rail*.90],[r,o.rail*.95],[-.05,o.rail],[h,o.rail*.97],[f,o.belt*.95]],
  railRise:.93,bow:o.bow??.12,roofFinish:'paint',pillars:o.dark===false?'paint':'black',quarter:'paint'};
}
const car=(m:Omit<RoadCar,'kind'>):RoadCar=>({kind:'car',...m});

const SEDANS:readonly RoadModel[]=[
 car({id:'sedan',share:.46,heightM:1.45,eye:1.15,head:-.06,doors:[-.035,-.235],grille:'slats',lamps:'wrap',tails:'wrap',wheel:'multi',rows:2,
  design:{...base,...lines({bonnet:.79,nose:.58,cowl:.955,belt:.945,tail:.86,tailTop:1.03,cowlAt:.20,tailAt:-.37,waist:.64}),canopy:house({front:.205,header:.075,rearHeader:-.20,end:-.385,pillars:[-.030,-.215],sideEnd:-.285,belt:.80,rail:.575,foot:.68,back:.955,middle:.855,tail:.71})}}),
 car({id:'hatchback',share:.32,heightM:1.49,eye:1.19,head:-.02,doors:[-.020,-.225],grille:'mesh',lamps:'slim',tails:'tall',wheel:'five',rows:2,
  design:{...base,noseSweep:.26,tailSweep:.16,...lines({bonnet:.83,nose:.60,cowl:.995,belt:.975,tail:.90,tailTop:1.00,cowlAt:.22,tailAt:-.42,waist:.66}),canopy:house({front:.225,header:.085,rearHeader:-.385,end:-.485,pillars:[-.015,-.205,-.225],sideEnd:-.355,belt:.80,rail:.585,foot:.69,back:.925,middle:.82,tail:.69})}}),
 car({id:'coupe',share:.22,heightM:1.38,eye:1.10,head:-.12,doors:[-.115],grille:'wide',lamps:'slim',tails:'bar',wheel:'twin',rows:1,
  design:{...base,plan:[[-.5,.86],[-.47,.94],[-.40,.99],[-.27,1],[-.05,.975],[.15,.98],[.30,1],[.40,.97],[.46,.89],[.5,.80]],noseSweep:.24,crestAt:.90,...lines({bonnet:.77,nose:.55,cowl:.93,belt:.925,tail:.85,tailTop:1.00,cowlAt:.17,tailAt:-.38,waist:.62}),canopy:house({front:.180,header:.030,rearHeader:-.165,end:-.405,pillars:[-.105],sideEnd:-.255,belt:.78,rail:.55,foot:.69,back:.965,middle:.865,tail:.735})}}),
];
const ESTATES:readonly RoadModel[]=[
 car({id:'estate',share:.26,heightM:1.50,eye:1.17,head:.0,doors:[-.025,-.215],grille:'slats',lamps:'wrap',tails:'tall',rails:true,wheel:'twin',rows:2,
  design:{...base,...lines({bonnet:.81,nose:.59,cowl:.965,belt:.955,tail:.88,tailTop:1.00,cowlAt:.21,tailAt:-.44,waist:.65}),canopy:house({front:.215,header:.090,rearHeader:-.425,end:-.488,pillars:[-.020,-.205],sideEnd:-.415,belt:.825,rail:.60,foot:.68,back:.93,middle:.82,tail:.68})}}),
 car({id:'suv',share:.44,heightM:1.76,eye:1.43,head:.02,doors:[-.020,-.215],grille:'bars',lamps:'block',tails:'wrap',clad:true,rails:true,wheel:'five',rows:2,
  design:{...base,square:3.6,noseSweep:.16,sill:sill.map(([at,y])=>[at,y+.09] as const),...lines({bonnet:1.02,nose:.76,cowl:1.15,belt:1.13,tail:1.04,tailTop:1.17,cowlAt:.22,tailAt:-.44,waist:.80}),canopy:house({front:.220,header:.115,rearHeader:-.445,end:-.490,pillars:[-.015,-.205],sideEnd:-.405,belt:.83,rail:.625,foot:.68,back:.945,middle:.84,tail:.69,bow:.09})}}),
 car({id:'crossover',share:.30,heightM:1.65,eye:1.33,head:.0,doors:[-.025,-.220],grille:'mesh',lamps:'slim',tails:'bar',clad:true,wheel:'petal',rows:2,
  design:{...base,noseSweep:.25,tailSweep:.18,sill:sill.map(([at,y])=>[at,y+.07] as const),...lines({bonnet:.93,nose:.69,cowl:1.085,belt:1.08,tail:1.00,tailTop:1.13,cowlAt:.22,tailAt:-.43,waist:.74}),canopy:house({front:.225,header:.085,rearHeader:-.375,end:-.482,pillars:[-.020,-.210],sideEnd:-.345,belt:.825,rail:.595,foot:.685,back:.925,middle:.83,tail:.71})}}),
];
const pickupLines=lines({bonnet:1.14,nose:.86,cowl:1.27,belt:1.24,tail:1.20,tailTop:1.26,cowlAt:.22,tailAt:-.40,waist:.86});
const VANS:readonly RoadModel[]=[
 car({id:'panel-van',share:.24,heightM:2.35,eye:1.78,head:.95,doors:[.140],slider:true,grille:'wide',lamps:'block',tails:'tall',backPanes:true,wheel:'steel',rows:1,
  design:{...base,square:4.5,crestAt:.965,tuck:.02,noseSweep:.18,tailSweep:.03,plan:[[-.5,.97],[-.46,.985],[-.25,1],[.25,1],[.38,.985],[.45,.93],[.48,.87],[.5,.80]],sill:[[-.5,.40],[-.46,.34],[.38,.28],[.46,.30],[.5,.36]],...lines({bonnet:1.08,nose:.78,cowl:1.30,belt:1.30,tail:1.28,tailTop:1.30,cowlAt:.36,tailAt:-.46,waist:.84}),
   canopy:{...house({front:.372,header:.245,rearHeader:-.486,end:-.497,pillars:[.150],sideEnd:.142,belt:.935,rail:.855,foot:.57,back:.985,middle:.80,tail:.56,solidTail:true,bow:.13,dark:false})}}}),
 car({id:'pickup',share:.40,heightM:1.93,eye:1.57,head:.40,doors:[.060,-.115],grille:'bars',lamps:'block',tails:'tall',clad:true,wheel:'five',rows:2,
  design:{...base,square:4,crestAt:.94,noseSweep:.13,tailSweep:.03,plan:[[-.5,.955],[-.46,.97],[-.25,.985],[.22,1],[.36,.99],[.44,.96],[.48,.92],[.5,.88]],sill:[[-.5,.50],[-.46,.44],[-.38,.40],[.38,.36],[.46,.38],[.5,.44]],...pickupLines,bed:{front:-.196,rear:-.488,floor:.80},
   canopy:house({front:.215,header:.130,rearHeader:-.160,end:-.186,pillars:[.068,-.106],sideEnd:-.148,belt:.90,rail:.685,foot:.67,back:.955,middle:.80,tail:.66,bow:.08})}}),
 car({id:'minivan',share:.22,heightM:1.79,eye:1.42,head:.46,doors:[.085,-.110],slider:true,grille:'wide',lamps:'wrap',tails:'tall',wheel:'multi',rows:3,
  design:{...base,square:3.4,noseSweep:.24,...lines({bonnet:.95,nose:.68,cowl:1.10,belt:1.09,tail:.98,tailTop:1.10,cowlAt:.27,tailAt:-.45,waist:.76}),canopy:house({front:.285,header:.150,rearHeader:-.455,end:-.490,pillars:[.090,-.105,-.290],sideEnd:-.440,belt:.895,rail:.69,foot:.63,back:.955,middle:.83,tail:.62,bow:.16})}}),
 {kind:'heavy',id:'camper',share:.14,heightM:2.95,body:'cabover-camper'},
];
const TRUCKS:readonly RoadModel[]=[
 {kind:'heavy',id:'box-truck',share:.22,heightM:3.8,body:'box-truck'},
 {kind:'heavy',id:'semi-box',share:.32,heightM:3.95,body:'semi-box'},
 {kind:'heavy',id:'semi-tank',share:.12,heightM:3.6,body:'semi-tank'},
 {kind:'heavy',id:'semi-lumber',share:.12,heightM:3.6,body:'semi-lumber'},
 {kind:'heavy',id:'coach',share:.10,heightM:3.55,body:'coach'},
 {kind:'heavy',id:'motorhome',share:.12,heightM:3.5,body:'motorhome'},
];
const POLICE:readonly RoadModel[]=[
 car({id:'patrol',share:1,heightM:1.5,eye:1.19,head:-.06,doors:[-.035,-.235],grille:'bars',lamps:'wrap',tails:'wrap',wheel:'steel',rows:2,
  design:{...base,square:3.3,...lines({bonnet:.84,nose:.62,cowl:.99,belt:.985,tail:.90,tailTop:1.07,cowlAt:.20,tailAt:-.38,waist:.67}),canopy:house({front:.205,header:.075,rearHeader:-.205,end:-.375,pillars:[-.030,-.215],sideEnd:-.285,belt:.845,rail:.605,foot:.685,back:.955,middle:.86,tail:.72})}}),
];
const ELECTRIC:readonly RoadModel[]=[
 car({id:'electric-patrol',share:1,heightM:1.48,eye:1.17,head:-.02,doors:[-.030,-.235],grille:'closed',lamps:'slim',tails:'bar',wheel:'petal',rows:2,
  design:{...base,noseSweep:.28,tailSweep:.18,...lines({bonnet:.80,nose:.56,cowl:.955,belt:.965,tail:.92,tailTop:1.06,cowlAt:.235,tailAt:-.42,waist:.65}),canopy:house({front:.245,header:.070,rearHeader:-.185,end:-.425,pillars:[-.025,-.215],sideEnd:-.290,belt:.85,rail:.59,foot:.665,back:.965,middle:.865,tail:.725,bow:.16})}}),
];
const PURSUIT:readonly RoadModel[]=[
 car({id:'pursuit',share:1,heightM:1.42,eye:1.12,head:-.14,doors:[-.050,-.240],grille:'mesh',lamps:'slim',tails:'bar',wheel:'five',rows:1,
  design:{...base,crestAt:.90,square:3.1,flare:.022,plan:[[-.5,.88],[-.47,.95],[-.40,.99],[-.28,1],[-.08,.97],[.14,.97],[.29,1],[.40,.98],[.46,.90],[.5,.82]],sill:sill.map(([at,y])=>[at,y-.03] as const),...lines({bonnet:.80,nose:.55,cowl:.945,belt:.945,tail:.88,tailTop:1.05,cowlAt:.165,tailAt:-.39,waist:.64}),canopy:house({front:.170,header:.030,rearHeader:-.215,end:-.400,pillars:[-.050,-.225],sideEnd:-.290,belt:.835,rail:.585,foot:.685,back:.955,middle:.86,tail:.745})}}),
];
/** Emergency vehicles have one shape each: no police truck is drawn as a coach, no tow truck as a motorhome. */
const SERVICE:Readonly<Record<string,readonly RoadModel[]>>={
 'police-van':[VANS[0]!],'aid-ambulance':[VANS[0]!],
 'police-swat':[{kind:'heavy',id:'tactical',share:1,heightM:3.05,body:'tactical'}],
 'police-armoured':[{kind:'heavy',id:'armoured',share:1,heightM:2.6,body:'armoured'}],
 'aid-fire':[TRUCKS[0]!],'aid-tow':[TRUCKS[0]!],
};
/** Every model of a class of ordinary vehicle. The first is what the class was always drawn as. */
export function roadModels(def:VehicleDefinition):readonly RoadModel[]{
 const service=SERVICE[def.id];if(service)return service;
 if(def.id==='police-interceptor')return PURSUIT;if(def.id==='police-electric')return ELECTRIC;if(def.emergencyRole==='police')return POLICE;
 return def.bodyStyle==='estate'?ESTATES:def.bodyStyle==='van'?VANS:def.bodyStyle==='truck'?TRUCKS:SEDANS;
}
/** Which model one vehicle is, from its name and the drive’s season: the same in a replay, after a load and on every computer. */
export function roadModelOf(def:VehicleDefinition,id:string,season?:string):number{
 if(isRig(def.id)||def.id==='traffic-bike')return 0;
 const models=roadModels(def);if(models.length<2)return 0;
 let h=2166136261;for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619);h^=h>>>15;h=Math.imul(h,2246822519);h^=h>>>13;
 // Full-length combinations now have their own registered dimensions. Keep
 // legacy template indices addressable for existing tools and saved fixtures.
 const weight=(m:RoadModel)=>season&&m.id.startsWith('semi-')?0:m.share*((m.id==='camper'||m.id==='motorhome')?(season==='summer'?1.75:season==='winter'?.25:1):1);
 let pick=(h>>>0)/4294967296*models.reduce((sum,m)=>sum+weight(m),0);for(let i=0;i<models.length;i++){pick-=weight(models[i]!);if(pick<0)return i;}return 0;
}

/** Pure design lines shared with worker-built parking meshes. */
export const parkingModels=[...SEDANS,...ESTATES,...VANS].filter((m):m is RoadCar=>m.kind==='car');
