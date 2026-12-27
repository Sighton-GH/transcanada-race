import {it,expect} from 'vitest';
import {wallMaterial} from '../src/world/roadside-buildings';
import {entrance} from '../src/world/building-shapes';
import {OPENING} from '../src/world/facade-layers';
it('distinguishes loading bays and curtain walls',()=>{
 expect(entrance(OPENING.dock)).toBe(true);
 expect(entrance(OPENING.curtain)).toBe(false);
});
it('assigns damage substrates',()=>{
 expect(wallMaterial('warehouse')).toBe('metal');
 expect(wallMaterial('greenhouse')).toBe('glass');
});
