import {it,expect} from 'vitest';
import {wallDepth} from '../src/world/roadside-damage';
it('limits concrete chips',()=>expect(wallDepth('concrete',15)).toBeLessThan(wallDepth('wood',15)));
it('bounds glass damage',()=>expect(wallDepth('glass',100)).toBe(1));
