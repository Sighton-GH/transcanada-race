import {atPlace} from './styles/select'
import {look as routeLook} from '../world/styles/active'
const smooth=(e0:number,e1:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-e0)/(e1-e0)));return t*t*(3-2*t);};
/**
 * Climate along Highway 1 by longitude and latitude (the canyon runs north from Hope, wooded and wet as
 * far as Boston Bar, bare and dry from Lytton on): the wet coast (to Hope and the lower canyon), the dry
 * interior (Lytton, Cache Creek, Kamloops), the interior wet belt (Shuswap, Monashees,
 * Selkirks) and the Rockies (east of Golden).
 */
export function farClimate(lon:number,lat=50.5){
 if(routeLook){const rain=atPlace(lon,lat)?.rain??750,dry=1-smooth(300,900,rain),coast=smooth(1500,2400,rain);return {coast,dry,wet:1-dry-coast,rockies:0}}
 const dry=smooth(-121.75,-121.35,lon)*smooth(49.85,50.2,lat)*(1-smooth(-119.7,-119.2,lon)),rockies=smooth(-117.1,-116.8,lon),wet=Math.max(0,1-dry-rockies)*smooth(-120,-119.4,lon),coast=Math.max(0,1-dry-rockies-wet);
 return {coast,dry,wet,rockies};
}
