import {expect,it} from 'vitest';
import {styleFor} from '../src/render/cabin-style';
it('covers four housings',()=>expect(new Set(['longbow-gt','monarch-ss','aurora-e','meridian-h'].map(styleFor)).size).toBe(4));
it('keeps both electrics wide',()=>expect(styleFor('vesper-e')).toBe(styleFor('aurora-e')));
