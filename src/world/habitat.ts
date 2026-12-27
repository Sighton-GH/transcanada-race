import type {Region} from './land-classes';
export function habitat(region:Region,slope:number,high:number,wet:boolean){
  const mountain=region==='rockies'||region==='selkirk'||high>1400;
  const canyon=region==='canyon'||region==='thompson-canyon';
  const dry=region==='dry-thompson'||canyon;
  const inland=region==='shuswap'||region==='monashee'||region==='columbia';
  const cover=mountain?.43:dry?(canyon?.22:.48):inland?.82:.68;
  return {sage:dry&&!wet,cover:Math.min(1,cover+(wet?.23:0))*Math.max(.08,1-slope*.84),
    size:mountain?.74:dry&&!wet?.92:inland?2.1:1.65,
    scree:slope>(mountain?.35:canyon?.45:.78)&&!wet};
}
export const groups=[[[0,0],[2,1],[-1,2]],[[0,0],[-3,1],[1,-2],[2,-2]],[[0,0],[1,1]]] as const;

// Smooth channels in section space so adjoining tiles evaluate the same field.
export function wash(x:number,z:number){
  const v=.042*x+.019*z+.68*Math.sin(.032*z)+.43*Math.sin(.018*x-.05*z);
  return Math.max(0,1-Math.abs(Math.sin(v))*5)**2;
}
export function gullyDepth(region:Region,x:number,z:number,slope:number){
  const steep=Math.min(1,Math.max(0,(slope-.15)/.42));
  const erodible=region==='dry-thompson'?1.2:region==='canyon'||region==='thompson-canyon'?.72:
    region==='rockies'||region==='selkirk'?.55:.26;
  return wash(x,z)*steep*erodible;
}
