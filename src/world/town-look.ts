import {pack4} from '../trials/pack-4';
import {trials} from '../trials/pack-3';
// Approximate town catchments. Apply the look to mapped buildings only.
export const towns=[
 ['Vancouver',49.28,-123.10,10,6,.08,1.2],['Burnaby',49.25,-122.98,9,7,.09,1.18],
 ['Abbotsford',49.05,-122.30,10,12,.24,1],['Hope',49.38,-121.44,5,8,.51,.92],
 ['Lytton',50.23,-121.58,4,7,.42,.87],['Cache Creek',50.81,-121.32,5,11,.28,.89],
 ['Kamloops',50.67,-120.34,15,13,.15,1.08],['Salmon Arm',50.70,-119.28,7,9,.38,1],
 ['Sicamous',50.84,-118.99,5,10,.55,.93],['Revelstoke',51,-118.20,6,8,.68,1],
 ['Golden',51.30,-116.97,6,10,.63,.95],['Banff',51.18,-115.57,5,7,.88,.96],
] as const;
export function townAt(lat:number,lon:number,mode=trials.towns,frontageM=Infinity){
  if(mode==='now')return undefined;
  let best=Infinity,result;
  for(const [name,y,x,r,bay,pitched,height] of towns){
    const scale=pack4.review==='a'?111.32*Math.cos((lat+y)*Math.PI/360):71;
    const d=((lat-y)*111)**2+((lon-x)*scale)**2;
    if(d>=best||d>=r*r)continue;
    best=d;
    // More continuous shopfronts and wider walks toward the centre.
    // Preserve the measured footprint and survey height in every zone.
    const t=Math.max(0,1-Math.sqrt(d)/r);
    const core=pack4.review==='a'?t*t*(3-2*t):mode==='b'?t:0;
    const front=mode==='b'?Math.max(0,1-frontageM/95):0;
    const spacing=bay*(1-.22*core-.08*front);
    result={name,bay:spacing,pitched,height:height*(1+.14*core),
      walk:1.25+Math.max(0,12-bay)*.16+.85*core,
      yard:Math.max(3,spacing*.52),lamp:24+spacing*1.9-4*core,
      trees:9+spacing*.72,occupied:Math.min(.95,height*.74+.09*core+.04*front)};
  }
  return result;
}
