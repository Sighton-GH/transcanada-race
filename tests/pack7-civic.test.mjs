import {it,expect} from 'vitest';
import {civicKind,enrich} from '../scripts/surroundings/civic.mjs';
it('distinguishes public equipment',()=>expect(civicKind({amenity:'bench'})).not.toBe(civicKind({leisure:'playground'})));
it('keeps explicit point records',()=>{
 const p={id:'w1',tags:{leisure:'pitch'}},e={groups:{land:[p],points:[p]}};
 enrich(e);expect(e.groups.points).toHaveLength(1);
});
