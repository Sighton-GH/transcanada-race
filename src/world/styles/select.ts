import {look} from './active.ts'
import type {Region} from './highway-1.ts'
const bands = new Map(look?.bands.map(b=>[b.id,b]))
export function local(id:string){return bands.get(id)}
export function base(id:Region){return (bands.get(id)?.base??id) as Region}
