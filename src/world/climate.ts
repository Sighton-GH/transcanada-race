const smooth=(e0:number,e1:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-e0)/(e1-e0)));return t*t*(3-2*t);};
/**
 * Climate along Highway 1 by longitude: the wet coast (to Hope and the lower canyon), the dry
 * interior (Lytton, Cache Creek, Kamloops), the interior wet belt (Shuswap, Monashees,
 * Selkirks) and the Rockies (east of Golden).
 */
export function farClimate(lon:number){
 const dry=smooth(-121.75,-121.35,lon)*(1-smooth(-119.7,-119.2,lon)),rockies=smooth(-117.1,-116.8,lon),wet=Math.max(0,1-dry-rockies)*smooth(-120,-119.4,lon),coast=Math.max(0,1-dry-rockies-wet);
 return {coast,dry,wet,rockies};
}
