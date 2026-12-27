import {pack4} from '../trials/pack-4';
import type {TileSurface} from './interchanges';
import {cutPavement} from './pavement-cut';
import type {IndexedSurface} from './surface-sampler';

export function junction(source:TileSurface,hosts:IndexedSurface[],mode=pack4.junction){
  if(mode==='now')return cutPavement(source,hosts);
  return cutPavement(source,hosts,.32,undefined,true);
}
