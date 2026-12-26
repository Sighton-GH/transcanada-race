import type {SceneryLook} from './scenery-look';

export type LinearRgb=[number,number,number];
const smooth=(e0:number,e1:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-e0)/(e1-e0)));return t*t*(3-2*t);};
const lerp=(a:readonly number[],b:readonly number[],t:number)=>a.map((x,i)=>x+(b[i]!-x)*Math.min(1,Math.max(0,t))) as LinearRgb;

/**
 * Climate of the far land east of the Rockies by longitude, as shares that add up to `east`: the
 * prairies (Calgary to the edge of the Shield east of Winnipeg), the Canadian Shield (to the lower
 * Ottawa valley), the St. Lawrence lowland (to Rivière-du-Loup) and the Maritimes with the
 * Appalachian hills before them. All are 0 west of 115 W, where the mountains of the road to Banff end.
 */
export function eastClimate(lon:number){
 const east=smooth(-115,-114.3,lon),shieldOn=smooth(-96.4,-95.4,lon),lowlandOn=smooth(-77.4,-76.2,lon),maritimeOn=smooth(-70,-69.2,lon);
 return {east,prairie:east*(1-shieldOn),shield:shieldOn*(1-lowlandOn),lowland:lowlandOn*(1-maritimeOn),maritime:maritimeOn};
}
/** Height above sea level where the prairies' wooded uplands begin: the foothills, the Cypress Hills, Moose Mountain, Riding and Turtle Mountains, the woods past Ste. Anne. */
const WOODED_FROM:readonly (readonly [number,number])[]=[[-115,1300],[-113,1300],[-110,1240],[-108,1100],[-104,860],[-102,730],[-100,580],[-97.4,330],[-96,270]];
function woodedFrom(lon:number):number{
 let a=WOODED_FROM[0]!;for(const b of WOODED_FROM){if(lon<=b[0])return a===b?b[1]:a[1]+(b[1]-a[1])*(lon-a[0])/(b[0]-a[0]);a=b;}return a[1];
}
/** Colours of one season, linear RGB like the rest of the far land (far-terrain.ts). */
interface Palette {crop:LinearRgb;pasture:LinearRgb;conifer:LinearRgb;leaf:LinearRgb;/** How much of open land, and of forest seen from the side, lies under snow. */snowOpen:number;snowForest:number}
const SUMMER:Palette={crop:[.185,.15,.066],pasture:[.095,.112,.045],conifer:[.032,.053,.032],leaf:[.055,.077,.034],snowOpen:0,snowForest:0};
const PALETTES:Readonly<Record<SceneryLook,Palette>>={
 summer:SUMMER,
 spring:{...SUMMER,crop:[.105,.092,.058],pasture:[.085,.105,.045],leaf:[.066,.082,.04]},
 autumn:{...SUMMER,crop:[.175,.145,.075],pasture:[.125,.11,.05],leaf:[.17,.105,.032]},
 winter:{...SUMMER,crop:[.17,.15,.105],pasture:[.13,.12,.085],leaf:[.075,.066,.052],snowOpen:.55,snowForest:.2},
 christmas:{...SUMMER,crop:[.17,.15,.105],pasture:[.13,.12,.085],leaf:[.075,.066,.052],snowOpen:.94,snowForest:.5},
};
const SNOW:LinearRgb=[.78,.8,.84];

/**
 * Ground colour of the far land east of the Rockies: crops and pasture with wooded uplands on the
 * prairies, forest with bare granite on the steep faces of the Shield, fields below forested hills
 * along the St. Lawrence, and forest with cleared valleys (mostly farmland by the Northumberland
 * Strait) in the Maritimes. `variation` is the same stable 0..1 the western ground uses.
 */
export function eastGroundColour(heightM:number,slope:number,variation:number,look:SceneryLook,lon:number):LinearRgb{
 const v=variation-.5,k=eastClimate(lon),share=(prairie:number,shield:number,lowland:number,maritime:number)=>(prairie*k.prairie+shield*k.shield+lowland*k.lowland+maritime*k.maritime)/Math.max(1e-6,k.east),p=PALETTES[look];
 // The dry west of the prairies is mostly grain and grass, Manitoba and the east greener.
 const cropShare=smooth(-.16,.16,v+share(.06-.12*smooth(-106,-98,lon),-.3,-.1,-.12)),light=1+v*.24;
 const open=lerp(p.pasture,p.crop,cropShare).map(c=>c*light) as LinearRgb;
 // Leafy stands (aspen, birch, maple) stand out as lighter patches among the conifers.
 const forest=lerp(p.conifer,p.leaf,smooth(-.02,.3,v+share(.16,-.04,.1,.03))).map(c=>c*light) as LinearRgb;
 const farmland=smooth(-64.75,-64.2,lon);
 const wooded=share(
  Math.max(smooth(-60,140,heightM-woodedFrom(lon)+v*160),smooth(.05,.12,slope)*.45),
  1,
  Math.max(smooth(95,190,heightM+v*70),smooth(.03,.08,slope)),
  Math.min(1,Math.max(smooth(-.14,.06,.12-v-farmland*.42),smooth(170,260,heightM)*(1-farmland),smooth(.035,.09,slope))));
 let c=lerp(open,forest,wooded);
 // Bare rock: grey granite on the Shield's steep faces, little elsewhere; prairie valley walls are dry earth.
 c=lerp(c,k.prairie>.5?[.15,.122,.078]:[.125+v*.03,.115+v*.028,.108+v*.026],smooth(.1,.26,slope)*share(.8,.75,.35,.3));
 const cover=p.snowOpen+(p.snowForest-p.snowOpen)*wooded+(look==='winter'?v*.5:0);
 return p.snowOpen?lerp(c,SNOW,Math.max(0,cover)*(1-smooth(.5,.75,slope))):c;
}
