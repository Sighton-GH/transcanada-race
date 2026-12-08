import type {VehicleDefinition} from '../vehicles';
/** Original surface design parameters, not manufacturer geometry or performance claims. */
export interface CarDesign {
 name:string;widths:readonly number[];deck:readonly number[];cabinWidth:number;
 roofBack:number;roofFront:number;cabinBack:number;cabinFront:number;roofCrown:number;
 openRoof:boolean;glassRoof:boolean;driverX:number;lamp:'split'|'sweep'|'arc'|'blade';
 wing:'none'|'blade'|'bridge'|'fins';spokes:number;spokeSweep:number;accent:string;intake:number;
}
const base:CarDesign={name:'Aero coupe',widths:[.69,.91,1,.90,.92,.98,.86,.72],deck:[.42,.62,.68,.62,.57,.51,.39,.34],cabinWidth:.68,roofBack:-.13,roofFront:.045,cabinBack:-.25,cabinFront:.21,roofCrown:.045,openRoof:false,glassRoof:false,driverX:-.34,lamp:'sweep',wing:'none',spokes:5,spokeSweep:.13,accent:'#8fc2d1',intake:.66};
const designs:Record<string,Partial<CarDesign>>={
 'atlas-v16':{name:'Atlas · long shoulder coupe',widths:[.73,.94,1,.92,.91,.98,.87,.73],deck:[.44,.64,.69,.63,.58,.52,.40,.34],cabinWidth:.72,roofBack:-.135,roofFront:.06,lamp:'split',spokes:8,spokeSweep:.09,accent:'#9dc1cc'},
 'northstar-rs':{name:'Northstar · cab-forward track coupe',widths:[.65,.93,1,.85,.90,1,.80,.64],deck:[.39,.57,.64,.57,.52,.47,.34,.30],cabinWidth:.63,roofFront:.085,roofBack:-.10,lamp:'sweep',wing:'bridge',spokes:6,spokeSweep:.19,accent:'#e99b65',intake:.74},
 'boreal-absolut':{name:'Boreal · narrow canopy streamliner',widths:[.49,.78,.98,.87,.88,1,.81,.61],deck:[.39,.56,.63,.61,.55,.48,.35,.31],cabinWidth:.60,roofBack:-.15,roofFront:.065,glassRoof:true,lamp:'blade',wing:'fins',spokes:7,spokeSweep:.24,accent:'#b4d5ca',intake:.52},
 'meridian-h':{name:'Meridian · flowing hybrid tourer',widths:[.75,.94,1,.92,.92,.98,.90,.76],deck:[.44,.65,.70,.64,.61,.55,.43,.36],cabinWidth:.72,roofBack:-.14,roofFront:.045,roofCrown:.052,lamp:'arc',spokes:10,spokeSweep:.11,accent:'#c1a5eb',intake:.58},
 'aurora-e':{name:'Aurora · electric blade coupe',widths:[.68,.91,1,.87,.92,1,.86,.70],deck:[.40,.59,.66,.59,.55,.49,.38,.32],cabinWidth:.66,roofBack:-.12,roofFront:.07,lamp:'blade',wing:'blade',spokes:5,spokeSweep:.26,accent:'#6ae0d6',intake:.38},
 'longbow-gt':{name:'Longbow · central-seat longtail',widths:[.40,.72,.98,.88,.91,1,.85,.65],deck:[.31,.50,.64,.60,.55,.48,.37,.31],cabinWidth:.66,roofBack:-.17,roofFront:.075,cabinBack:-.29,cabinFront:.22,glassRoof:true,driverX:0,lamp:'split',spokes:7,spokeSweep:.18,accent:'#e6d5ac',intake:.48},
 'monarch-ss':{name:'Monarch · vaulted grand coupe',widths:[.76,.96,1,.91,.95,1,.89,.78],deck:[.47,.66,.72,.65,.61,.54,.43,.36],cabinWidth:.73,roofBack:-.12,roofFront:.045,roofCrown:.065,lamp:'arc',spokes:9,spokeSweep:.06,accent:'#ebcd89',intake:.72},
 'vector-h':{name:'Vector · compact flying-buttress coupe',widths:[.65,.93,1,.83,.86,1,.79,.60],deck:[.36,.57,.65,.56,.52,.47,.34,.28],cabinWidth:.62,roofBack:-.11,roofFront:.065,lamp:'sweep',wing:'bridge',spokes:5,spokeSweep:-.18,accent:'#ffd16b',intake:.69},
 'vesper-e':{name:'Vesper · electric sculpture GT',widths:[.73,.96,1,.88,.92,.99,.89,.75],deck:[.42,.63,.70,.61,.58,.51,.39,.34],cabinWidth:.69,roofBack:-.125,roofFront:.055,roofCrown:.06,lamp:'blade',wing:'blade',spokes:6,spokeSweep:.22,accent:'#ef8da9',intake:.39},
 'kestrel-918':{name:'Kestrel · twin-hoop open spider',widths:[.68,.91,1,.85,.88,.99,.85,.70],deck:[.41,.60,.68,.58,.54,.48,.37,.32],cabinWidth:.68,roofBack:-.10,roofFront:.065,cabinBack:-.22,cabinFront:.21,openRoof:true,lamp:'arc',wing:'none',spokes:5,spokeSweep:.10,accent:'#a1cebd',intake:.61},
};
export function carDesign(def:VehicleDefinition):CarDesign{return{...base,...designs[def.id]};}
export const BODY_STATIONS=[-.5,-.42,-.28,-.10,.13,.32,.46,.5] as const;
export function profileAt(values:readonly number[],z:number):number {
 let k=0;while(k<BODY_STATIONS.length-2&&z>BODY_STATIONS[k+1]!)k++;
 const slope=(i:number)=>(values[i+1]!-values[i]!)/(BODY_STATIONS[i+1]!-BODY_STATIONS[i]!);
 const tangent=(i:number)=>{if(i===0)return slope(0);if(i===values.length-1)return slope(i-1);const left=slope(i-1),right=slope(i);if(left*right<=0)return 0;const a=BODY_STATIONS[i]!-BODY_STATIONS[i-1]!,b=BODY_STATIONS[i+1]!-BODY_STATIONS[i]!,w1=2*b+a,w2=b+2*a;return(w1+w2)/(w1/left+w2/right);};
 const span=BODY_STATIONS[k+1]!-BODY_STATIONS[k]!,t=Math.max(0,Math.min(1,(z-BODY_STATIONS[k]!)/span));
 // Shape-preserving Hermite interpolation keeps a continuous shoulder slope
 // without overshooting authored widths or flattening every intermediate knot.
 return(2*t*t*t-3*t*t+1)*values[k]!+(t*t*t-2*t*t+t)*span*tangent(k)+(-2*t*t*t+3*t*t)*values[k+1]!+(t*t*t-t*t)*span*tangent(k+1);
}
export function bodyWidthAt(def:VehicleDefinition,design:CarDesign,z:number):number{return def.widthM*.5*profileAt(design.widths,z/def.lengthM);}
export function deckAt(def:VehicleDefinition,design:CarDesign,z:number):number{const authored=def.heightM*profileAt(design.deck,z/def.lengthM),arch=archHeightAt(def,z)-.08;return .5*(authored+arch+Math.hypot(authored-arch,.02));}
export function axlePositions(def:VehicleDefinition):readonly number[]{return[def.wheelbaseM*(1-def.frontWeightFraction),-def.wheelbaseM*def.frontWeightFraction];}
export function wheelArchRadius(def:VehicleDefinition):number{return def.wheelRadiusM+Math.max(.11,def.suspensionTravelM*.70)+.035;}
export function archHeightAt(def:VehicleDefinition,z:number):number{const r=wheelArchRadius(def);return Math.max(.235,...axlePositions(def).map(axle=>Math.abs(z-axle)<=r?def.wheelRadiusM+Math.sqrt(Math.max(0,r*r-(z-axle)**2)):.235));}

