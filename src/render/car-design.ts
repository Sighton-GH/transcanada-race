import type {VehicleDefinition} from '../vehicles';
/** Points of a smooth line along the car: where (share of the length, tail -.5 to nose .5) and how much. */
export type Line=readonly (readonly [at:number,value:number])[];
/** The glasshouse: where its lines run (shares of the length) and how wide and high it is (metres). */
export interface Canopy{
 /** Foot of the windscreen at its corners, its top edge, the top of the rear screen and where the roof line meets the tail. */
 front:number;header:number;rearHeader:number;end:number;
 /** Pillar between the doors and what is behind them, and the end of the side glass. */
 pillar:number;sideEnd:number;/** More pillars behind it, on cars with rear doors and windows. */pillars2?:readonly number[];/** End of the glass over the engine. */rearGlassEnd:number;
 /** Height of the roof line in the middle, from the ground, as a share of the car's height. */
 roof:Line;/** Half widths at the belt and at the roof's edges, metres. */
 belt:Line;rail:Line;/** Height of the roof's edges as a share of the middle's, over the belt. */railRise:number;/** How far the screens bow forward and back in the middle, metres. */
 bow:number;
 roofFinish:'paint'|'glass'|'carbon'|'black';pillars:'paint'|'black';quarter:'paint'|'black'|'carbon';
}
/** Original surface design parameters, not manufacturer geometry or performance claims. */
export interface CarDesign{
 name:string;accent:string;driverX:number;openRoof:boolean;
 /** Half width as a share of the widest; height of the middle of the bonnet and tail, of the wings' crests and of the widest line, metres. */
 plan:Line;deck:Line;crest:Line;waist:Line;/** Height of the underside. */sill:Line;
 /** How far the corners of the nose and tail are drawn back, metres. */noseSweep:number;tailSweep:number;
 /** Where the crests stand across the car, how square the shoulders are, how far the doors are drawn in, and how far the wheel arches stand out. */
 crestAt:number;square:number;tuck:number;flare:number;
 canopy:Canopy;
 /** An open load bed: its walls (shares of the length) and the height of its floor, metres. */bed?:{front:number;rear:number;floor:number};
 front:'twin-nostril'|'track'|'slot'|'oval'|'sealed'|'needle'|'chrome'|'hex'|'mask'|'smile';
 rear:'bar'|'track'|'boat'|'arcs'|'blade'|'longtail'|'round'|'hex'|'ring'|'split';
 lamp:'stack'|'claw'|'blade'|'arc'|'bar'|'needle'|'round'|'shard'|'vertical'|'pods';
 side:'blade'|'louvres'|'channel'|'sweep'|'ribs'|'clean'|'chrome'|'scoop'|'sculpt'|'vent';
 wing:'none'|'blade'|'bridge'|'fins'|'ducktail'|'floating';
 extras:readonly ('scoop'|'spine'|'spats'|'canards'|'buttress'|'two-tone'|'front-discs'|'shark-fin')[];
 wheel:'twin'|'split'|'turbine'|'multi'|'disc'|'aero'|'classic'|'five'|'petal'|'mesh';
 plate:string;
}
const lerpLine=(line:Line,by:Record<number,number>):Line=>line.map(([at,value])=>[at,by[at]??value]);
const plan:Line=[[-.5,.84],[-.44,.93],[-.34,.985],[-.22,1],[-.10,.975],[.06,.94],[.18,.955],[.31,1],[.40,.955],[.46,.90],[.5,.80]];
const deck:Line=[[-.5,.74],[-.47,.80],[-.38,.80],[-.25,.80],[-.10,.80],[.12,.80],[.22,.795],[.32,.735],[.40,.64],[.455,.535],[.485,.455],[.5,.40]];
const crest:Line=[[-.5,.73],[-.47,.795],[-.38,.85],[-.25,.885],[-.13,.845],[.02,.80],[.14,.80],[.24,.835],[.32,.862],[.38,.815],[.44,.665],[.48,.50],[.5,.39]];
const waist:Line=[[-.5,.55],[-.40,.64],[-.25,.66],[-.05,.61],[.12,.59],[.26,.64],[.35,.645],[.40,.56],[.47,.36],[.5,.30]];
const sill:Line=[[-.5,.33],[-.44,.25],[-.37,.15],[-.30,.125],[.40,.125],[.46,.15],[.5,.21]];
const canopy:Canopy={front:.215,header:.055,rearHeader:-.13,end:-.36,pillar:-.085,sideEnd:-.155,rearGlassEnd:-.265,
 roof:[[-.36,.70],[-.28,.80],[-.20,.90],[-.13,.962],[-.05,.996],[-.01,1],[.055,.972],[.12,.87],[.17,.765],[.215,.655]],
 belt:[[-.5,.42],[-.36,.50],[-.25,.61],[-.10,.70],[.05,.715],[.15,.695],[.215,.655],[.35,.50],[.5,.36]],
 rail:[[-.36,.36],[-.25,.44],[-.13,.505],[0,.535],[.055,.535],[.13,.585],[.215,.65]],railRise:.90,bow:.17,roofFinish:'paint',pillars:'black',quarter:'paint'};
export const BASE_DESIGN:Omit<CarDesign,'name'|'accent'|'plate'>={driverX:-.34,openRoof:false,plan,deck,crest,waist,sill,noseSweep:.24,tailSweep:.13,crestAt:.75,square:2.6,tuck:.055,flare:.012,canopy,
 front:'oval',rear:'bar',lamp:'arc',side:'sweep',wing:'none',extras:[],wheel:'five'};
const designs:Record<string,Partial<CarDesign>&Pick<CarDesign,'name'|'accent'|'plate'>>={
 // A big, calm all-wheel-drive tourer: tall stacked lamps, two nostrils, a dark spine along the roof and a tail that runs out to a full-width lamp.
 'atlas-v16':{name:'Atlas · long shoulder coupe',accent:'#9dc1cc',plate:'ATLAS 16',front:'twin-nostril',rear:'bar',lamp:'stack',side:'blade',wing:'ducktail',extras:['spine'],wheel:'multi',
  plan:lerpLine(plan,{[-.5]:.87,[-.44]:.95,[.46]:.93,[.5]:.86}),deck:[[-.5,.76],[-.47,.835],[-.38,.815],[-.25,.83],[-.10,.82],[.12,.82],[.22,.82],[.32,.77],[.40,.70],[.455,.615],[.485,.53],[.5,.46]],
  crest:lerpLine(crest,{[-.5]:.75,[-.47]:.83,[-.38]:.875,[.44]:.72,[.48]:.57,[.5]:.45}),noseSweep:.20,canopy:{...canopy,front:.225,header:.06,rearHeader:-.14,end:-.40,rearGlassEnd:-.28,sideEnd:-.175,
   roof:[[-.40,.69],[-.30,.80],[-.22,.89],[-.14,.96],[-.05,.997],[0,1],[.06,.975],[.13,.86],[.18,.76],[.225,.665]],roofFinish:'paint',pillars:'paint'}},
 // A track car for the road: cab far forward, wing on tall arms, scoop on the roof, louvres over the wheels.
 'northstar-rs':{name:'Northstar · cab-forward track coupe',accent:'#e99b65',plate:'NSTAR RS',front:'track',rear:'track',lamp:'claw',side:'louvres',wing:'bridge',extras:['scoop','canards'],wheel:'split',
  plan:[[-.5,.86],[-.44,.95],[-.34,.99],[-.24,1],[-.11,.93],[.05,.86],[.18,.90],[.32,1],[.40,.96],[.46,.86],[.5,.70]],
  deck:[[-.5,.66],[-.47,.72],[-.38,.735],[-.25,.76],[-.10,.76],[.14,.76],[.25,.73],[.33,.655],[.40,.565],[.455,.465],[.485,.39],[.5,.34]],
  crest:[[-.5,.65],[-.47,.71],[-.38,.80],[-.255,.87],[-.13,.80],[.03,.745],[.16,.765],[.25,.835],[.33,.866],[.385,.795],[.44,.60],[.48,.44],[.5,.33]],
  noseSweep:.34,tailSweep:.08,crestAt:.77,square:2.9,tuck:.085,flare:.02,
  canopy:{...canopy,front:.25,header:.085,rearHeader:-.09,end:-.36,pillar:-.055,sideEnd:-.12,rearGlassEnd:-.22,bow:.20,
   roof:[[-.36,.655],[-.28,.76],[-.18,.885],[-.09,.972],[-.02,1],[.03,.998],[.085,.968],[.15,.865],[.20,.77],[.25,.675]],
   belt:[[-.5,.34],[-.36,.40],[-.25,.52],[-.10,.655],[.05,.675],[.17,.655],[.25,.60],[.36,.42],[.5,.30]],rail:[[-.36,.28],[-.25,.36],[-.09,.47],[0,.505],[.085,.505],[.16,.545],[.25,.595]],roofFinish:'carbon'}},
 // Built for the long straight: a narrow drop-shaped canopy of glass, covered rear wheels and two fins on a boat tail.
 'boreal-absolut':{name:'Boreal · narrow canopy streamliner',accent:'#b4d5ca',plate:'BOREAL X',front:'slot',rear:'boat',lamp:'blade',side:'channel',wing:'fins',extras:['spats'],wheel:'turbine',
  plan:[[-.5,.66],[-.44,.80],[-.34,.94],[-.24,1],[-.10,.985],[.06,.93],[.18,.94],[.31,1],[.40,.94],[.46,.82],[.5,.62]],
  deck:[[-.5,.62],[-.47,.675],[-.38,.72],[-.25,.755],[-.10,.77],[.12,.77],[.22,.755],[.32,.69],[.40,.60],[.455,.50],[.485,.42],[.5,.37]],
  crest:[[-.5,.61],[-.47,.67],[-.38,.78],[-.25,.87],[-.13,.84],[.02,.785],[.14,.785],[.24,.83],[.315,.866],[.38,.80],[.44,.62],[.48,.46],[.5,.36]],
  noseSweep:.36,tailSweep:.20,crestAt:.78,square:2.7,tuck:.045,flare:.004,
  canopy:{...canopy,front:.215,header:.07,rearHeader:-.17,end:-.43,pillar:-.09,sideEnd:-.20,rearGlassEnd:-.29,bow:.26,
   roof:[[-.43,.60],[-.34,.72],[-.25,.86],[-.17,.945],[-.07,.995],[-.02,1],[.07,.955],[.13,.85],[.17,.76],[.215,.65]],
   belt:[[-.5,.12],[-.43,.17],[-.34,.29],[-.25,.42],[-.10,.585],[.05,.62],[.15,.60],[.215,.545],[.35,.40],[.5,.26]],rail:[[-.43,.10],[-.30,.24],[-.17,.38],[0,.475],[.07,.475],[.14,.505],[.215,.54]],railRise:.86,roofFinish:'glass',quarter:'black'}},
 // The flowing one: long bonnet, arcs of light, bright strip along the belt, low ducktail.
 'meridian-h':{name:'Meridian · flowing hybrid tourer',accent:'#c1a5eb',plate:'MERID H8',front:'oval',rear:'arcs',lamp:'arc',side:'sweep',wing:'ducktail',extras:[],wheel:'classic',
  plan:lerpLine(plan,{[-.5]:.78,[-.44]:.91,[.06]:.925,[.46]:.87,[.5]:.72}),deck:[[-.5,.70],[-.475,.80],[-.38,.785],[-.25,.80],[-.10,.81],[.08,.82],[.17,.835],[.27,.795],[.36,.72],[.43,.61],[.48,.485],[.5,.40]],
  crest:lerpLine(crest,{[-.5]:.69,[-.47]:.795,[-.25]:.90,[.02]:.81,[.24]:.845}),noseSweep:.33,tailSweep:.22,square:2.35,tuck:.05,flare:.006,
  canopy:{...canopy,front:.165,header:.005,rearHeader:-.17,end:-.40,pillar:-.12,sideEnd:-.215,rearGlassEnd:-.31,bow:.20,railRise:.88,
   roof:[[-.40,.685],[-.30,.805],[-.22,.90],[-.17,.945],[-.09,.99],[-.05,1],[.005,.978],[.07,.875],[.12,.775],[.165,.695]],rail:[[-.40,.33],[-.25,.45],[-.17,.505],[-.05,.545],[.005,.545],[.08,.60],[.165,.665]],
   belt:[[-.5,.40],[-.40,.46],[-.25,.61],[-.10,.70],[.05,.71],[.165,.675],[.3,.55],[.5,.36]],pillars:'paint'}},
 // Electric and folded like paper: no grille, a line of light across nose and tail, dark roof, smooth disc wheels.
 'aurora-e':{name:'Aurora · electric blade coupe',accent:'#6ae0d6',plate:'AURORA E',front:'sealed',rear:'blade',lamp:'bar',side:'ribs',wing:'blade',extras:['two-tone'],wheel:'disc',
  plan:lerpLine(plan,{[-.5]:.90,[-.44]:.96,[-.10]:.96,[.06]:.92,[.46]:.92,[.5]:.84}),deck:[[-.5,.755],[-.485,.80],[-.38,.79],[-.25,.785],[-.10,.78],[.14,.785],[.24,.765],[.33,.675],[.40,.60],[.455,.53],[.485,.485],[.5,.45]],
  crest:lerpLine(crest,{[-.5]:.74,[-.47]:.80,[-.38]:.845,[-.13]:.825,[.02]:.775,[.14]:.785,[.44]:.62,[.48]:.505,[.5]:.44}),noseSweep:.17,tailSweep:.07,crestAt:.79,square:3.3,tuck:.075,flare:.016,
  canopy:{...canopy,front:.245,header:.075,rearHeader:-.12,end:-.33,rearGlassEnd:-.25,sideEnd:-.15,bow:.13,roof:[[-.33,.70],[-.26,.80],[-.19,.895],[-.12,.96],[-.04,.998],[.01,1],[.075,.968],[.14,.862],[.19,.762],[.245,.65]],roofFinish:'black',quarter:'black'}},
 // Three seats, the driver in the middle, and a tail that seems never to end.
 'longbow-gt':{name:'Longbow · central-seat longtail',accent:'#e6d5ac',plate:'LONGBOW',driverX:0,front:'needle',rear:'longtail',lamp:'needle',side:'clean',wing:'none',extras:['front-discs','shark-fin'],wheel:'petal',
  plan:[[-.5,.52],[-.44,.70],[-.33,.945],[-.24,1],[-.10,1],[.06,.955],[.18,.955],[.315,1],[.40,.93],[.46,.78],[.5,.56]],
  deck:[[-.5,.55],[-.47,.605],[-.38,.68],[-.25,.74],[-.10,.755],[.12,.755],[.22,.735],[.32,.665],[.40,.575],[.455,.47],[.485,.39],[.5,.34]],
  crest:[[-.5,.54],[-.47,.60],[-.38,.72],[-.25,.880],[-.13,.84],[.02,.775],[.14,.78],[.24,.84],[.316,.880],[.38,.79],[.44,.59],[.48,.42],[.5,.33]],
  noseSweep:.42,tailSweep:.18,crestAt:.78,square:2.9,tuck:.03,flare:.002,
  canopy:{...canopy,front:.225,header:.07,rearHeader:-.15,end:-.42,pillar:-.10,sideEnd:-.20,rearGlassEnd:-.27,bow:.30,railRise:.86,
   roof:[[-.42,.62],[-.33,.735],[-.24,.865],[-.15,.955],[-.06,.996],[-.01,1],[.07,.958],[.13,.86],[.18,.755],[.225,.665]],
   belt:[[-.5,.10],[-.42,.17],[-.32,.33],[-.20,.53],[-.08,.655],[.05,.68],[.15,.655],[.225,.585],[.35,.42],[.5,.24]],rail:[[-.42,.09],[-.30,.25],[-.15,.42],[0,.515],[.07,.515],[.14,.55],[.225,.58]],roofFinish:'glass'}},
 // A grand coupe with a vaulted roof, bright grille and round lamps, in two colours.
 'monarch-ss':{name:'Monarch · vaulted grand coupe',accent:'#ebcd89',plate:'MONARCH',front:'chrome',rear:'round',lamp:'round',side:'chrome',wing:'none',extras:['two-tone'],wheel:'mesh',
  plan:lerpLine(plan,{[-.5]:.86,[-.44]:.95,[-.10]:.985,[.06]:.96,[.46]:.94,[.5]:.86}),deck:[[-.5,.66],[-.465,.77],[-.38,.815],[-.25,.83],[-.10,.83],[.10,.83],[.19,.835],[.29,.80],[.38,.735],[.445,.64],[.485,.53],[.5,.45]],
  crest:lerpLine(crest,{[-.5]:.65,[-.47]:.76,[-.38]:.86,[-.13]:.865,[.02]:.825,[.14]:.82,[.24]:.845,[.44]:.725,[.48]:.565,[.5]:.44}),noseSweep:.20,tailSweep:.24,crestAt:.73,square:2.4,tuck:.035,flare:.018,
  canopy:{...canopy,front:.19,header:.035,rearHeader:-.12,end:-.36,pillar:-.10,sideEnd:-.17,rearGlassEnd:-.255,bow:.15,railRise:.90,
   roof:[[-.36,.72],[-.28,.84],[-.20,.935],[-.12,.982],[-.05,1],[-.02,1],[.035,.978],[.09,.89],[.14,.785],[.19,.70]],rail:[[-.36,.38],[-.25,.48],[-.12,.55],[0,.565],[.035,.565],[.11,.615],[.19,.665]],pillars:'paint'}},
 // Short, angry and all buttress and wing.
 'vector-h':{name:'Vector · compact flying-buttress coupe',accent:'#ffd16b',plate:'VECTOR H',front:'hex',rear:'hex',lamp:'shard',side:'scoop',wing:'floating',extras:['buttress'],wheel:'five',
  plan:[[-.5,.88],[-.44,.95],[-.34,.99],[-.24,1],[-.12,.93],[.02,.85],[.17,.88],[.32,1],[.40,.955],[.46,.87],[.5,.74]],
  deck:[[-.5,.70],[-.48,.755],[-.38,.745],[-.25,.75],[-.10,.77],[.14,.765],[.235,.74],[.33,.65],[.40,.57],[.455,.485],[.485,.425],[.5,.38]],
  crest:[[-.5,.69],[-.475,.75],[-.38,.835],[-.255,.88],[-.13,.815],[.02,.755],[.16,.77],[.25,.835],[.327,.866],[.385,.79],[.44,.60],[.48,.46],[.5,.37]],
  noseSweep:.27,tailSweep:.06,crestAt:.78,square:3.1,tuck:.10,flare:.02,
  canopy:{...canopy,front:.24,header:.075,rearHeader:-.085,end:-.30,pillar:-.06,sideEnd:-.115,rearGlassEnd:-.215,bow:.15,
   roof:[[-.30,.665],[-.24,.76],[-.16,.88],[-.085,.965],[-.02,1],[.02,.999],[.075,.965],[.14,.858],[.19,.76],[.24,.66]],
   belt:[[-.5,.38],[-.30,.46],[-.20,.55],[-.08,.65],[.05,.68],[.16,.66],[.24,.61],[.36,.45],[.5,.32]],rail:[[-.30,.36],[-.20,.42],[-.085,.485],[0,.515],[.075,.515],[.15,.555],[.24,.605]],quarter:'black'}},
 // Sculpture on batteries: a pinched waist, full haunches, upright lamps and a wraparound visor of dark glass.
 'vesper-e':{name:'Vesper · electric sculpture GT',accent:'#ef8da9',plate:'VESPER E',front:'mask',rear:'ring',lamp:'vertical',side:'sculpt',wing:'none',extras:[],wheel:'aero',
  plan:[[-.5,.76],[-.44,.90],[-.34,.985],[-.24,1],[-.12,.95],[.02,.875],[.16,.90],[.32,1],[.40,.955],[.46,.885],[.5,.74]],
  deck:[[-.5,.66],[-.465,.765],[-.38,.79],[-.25,.79],[-.10,.78],[.14,.785],[.235,.785],[.32,.735],[.40,.655],[.455,.56],[.485,.475],[.5,.41]],
  crest:lerpLine(crest,{[-.5]:.65,[-.47]:.755,[-.38]:.865,[-.25]:.905,[-.13]:.835,[.02]:.765,[.14]:.775,[.24]:.835,[.32]:.866,[.44]:.68,[.48]:.52,[.5]:.40}),noseSweep:.28,tailSweep:.24,crestAt:.74,square:2.35,tuck:.095,flare:.006,
  canopy:{...canopy,front:.235,header:.05,rearHeader:-.15,end:-.38,pillar:-.10,sideEnd:-.18,rearGlassEnd:-.28,bow:.28,railRise:.87,roof:[[-.38,.695],[-.29,.80],[-.21,.90],[-.15,.95],[-.06,.996],[-.01,1],[.05,.972],[.13,.85],[.18,.755],[.235,.665]],roofFinish:'glass',pillars:'black'}},
 // Open to the sky, with a hoop and a fairing behind each head.
 'kestrel-918':{name:'Kestrel · twin-hoop open spider',accent:'#a1cebd',plate:'KESTREL',openRoof:true,front:'smile',rear:'split',lamp:'pods',side:'vent',wing:'none',extras:[],wheel:'twin',
  plan:lerpLine(plan,{[-.5]:.82,[-.10]:.95,[.06]:.915,[.18]:.94,[.46]:.88,[.5]:.76}),deck:[[-.5,.68],[-.47,.755],[-.38,.785],[-.27,.80],[-.10,.80],[.12,.78],[.22,.77],[.32,.70],[.40,.61],[.455,.51],[.485,.43],[.5,.38]],
  crest:lerpLine(crest,{[-.5]:.67,[-.47]:.75,[-.38]:.83,[-.25]:.88,[-.13]:.83,[.02]:.77,[.14]:.775,[.44]:.64,[.48]:.47,[.5]:.37}),noseSweep:.27,tailSweep:.16,crestAt:.77,square:2.9,tuck:.07,flare:.01,
  canopy:{...canopy,front:.215,header:.085,rearHeader:-.13,end:-.20,pillar:-.085,sideEnd:.03,rearGlassEnd:-.2,bow:.18,roof:[[-.20,.68],[0,.70],[.06,.90],[.085,.935],[.13,.845],[.17,.76],[.215,.655]],
   rail:[[-.20,.55],[.05,.56],[.085,.56],[.14,.60],[.215,.65]],belt:[[-.5,.42],[-.36,.52],[-.20,.65],[-.10,.70],[.05,.71],[.15,.69],[.215,.65],[.35,.50],[.5,.36]],railRise:.93,pillars:'paint'}},
};
export function carDesign(def:VehicleDefinition):CarDesign{const own=designs[def.id];if(!own)throw new Error(`No body design for ${def.id}`);return{...BASE_DESIGN,...own};}

const slopes=new WeakMap<Line,number[]>();
/** Shape-preserving smooth line through its points: no overshoot past an authored height or width. */
export function along(line:Line,at:number):number{
 const last=line.length-1;let m=slopes.get(line);
 if(!m){const slope=(i:number)=>(line[i+1]![1]-line[i]![1])/(line[i+1]![0]-line[i]![0]);
  m=line.map((_,i)=>{if(i===0)return slope(0);if(i===last)return slope(i-1);const left=slope(i-1),right=slope(i);if(left*right<=0)return 0;const a=line[i]![0]-line[i-1]![0],b=line[i+1]![0]-line[i]![0],w1=2*b+a,w2=b+2*a;return(w1+w2)/(w1/left+w2/right);});slopes.set(line,m);}
 if(at<=line[0]![0])return line[0]![1];if(at>=line[last]![0])return line[last]![1];
 let k=0;while(at>line[k+1]![0])k++;
 const span=line[k+1]![0]-line[k]![0],t=(at-line[k]![0])/span;
 return(2*t*t*t-3*t*t+1)*line[k]![1]+(t*t*t-2*t*t+t)*span*m[k]!+(-2*t*t*t+3*t*t)*line[k+1]![1]+(t*t*t-t*t)*span*m[k+1]!;
}
export function bodyWidthAt(def:VehicleDefinition,design:CarDesign,z:number):number{return def.widthM*.5*along(design.plan,z/def.lengthM);}
export function axlePositions(def:VehicleDefinition):readonly [front:number,rear:number]{return[def.wheelbaseM*(1-def.frontWeightFraction),-def.wheelbaseM*def.frontWeightFraction];}
/** Round opening in the outer skin, a hand's width over the tyre; the well behind it (car.ts) leaves room for the wheel to rise and steer. */
export function wheelArchRadius(def:VehicleDefinition,front=true):number{return def.wheelRadiusM+(front?.067:.040);}
