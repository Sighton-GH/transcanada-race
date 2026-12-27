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
