import {it,expect} from 'vitest';
import {habitat} from '../src/world/habitat';
it('keeps sage out of wet banks',()=>expect(habitat('dry-thompson',0,300,true).sage).toBe(false));
it('opens mountain chutes',()=>expect(habitat('rockies',.7,1700,false).scree).toBe(true));
