import {expect,it} from 'vitest'
import {elements} from '../scripts/map-maker/import-osm.ts'
import {npy} from '../scripts/map-maker/import-flat.ts'
it('reads tagged XML',()=>expect(elements('<node id="2"><tag k="place" v="town"/></node>')[0].tags.place).toBe('town'))
it('rejects corrupt arrays',()=>expect(()=>npy(Buffer.alloc(10))).toThrow())
