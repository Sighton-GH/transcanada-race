import {expect,it} from 'vitest';
import {THINGS,LAND} from '../src/world/land-classes';
import {siteGround} from '../src/world/civic-fittings';
it('keeps industries off grass',()=>expect(siteGround(THINGS.mill,LAND.lawn)).toBe(false));
it('fits recreation to public lawns',()=>expect(siteGround(THINGS.play,LAND.lawn)).toBe(true));
it('rejects railway tracks',()=>expect(siteGround(THINGS.yard,LAND.rail)).toBe(false));
