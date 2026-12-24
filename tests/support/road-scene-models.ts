import { drawModel, FACE_SIZE } from '../../src/render/scene-models';
import { Shapes } from '../../src/render/scene-shapes';
import type { SceneModel, SignFace, WreckBody, WreckHit } from '../../src/world/road-scene-layout';

/** One of every machine, sign, vehicle and wreck of a road scene; the patrol car is the game's own (tests/road-models.test.ts). */
export const MODELS: SceneModel[] = [
  ...(['cone', 'drum', 'barricade', 'barrier', 'flare', 'light-tower', 'excavator', 'paver', 'roller', 'loader', 'work-pickup', 'pipes', 'barrier-stack', 'ambulance', 'fire-engine', 'tow-truck'] as const).map(kind => ({ kind })),
  ...(Object.keys(FACE_SIZE) as SignFace[]).map(face => ({ kind: 'sign' as const, face })), { kind: 'signal', toward: 'ours' }, { kind: 'signal', toward: 'theirs' }, { kind: 'arrow-board', points: 'left' }, { kind: 'crash-truck', points: 'right' },
  { kind: 'message-board', lines: ['LANE', 'CLOSED', 'AHEAD'] }, { kind: 'message-board', lines: ['SINGLE', 'LANE', 'TRAFFIC'] }, { kind: 'dump-truck', raised: true }, { kind: 'dump-truck', raised: false }, { kind: 'earth', lengthM: 9 }, { kind: 'fresh-asphalt', lengthM: 60, widthM: 3.5 }, { kind: 'milled', lengthM: 40, widthM: 3.5 },
  { kind: 'crashed-truck', paint: 3 }, { kind: 'debris', spreadM: 6 }, { kind: 'skid', lengthM: 16 }, { kind: 'spill', radiusM: 1.4 },
  ...(['sedan', 'suv', 'pickup', 'van'] as WreckBody[]).flatMap(body => (['front', 'rear', 'side', 'roof', 'none'] as WreckHit[]).map(hit => ({ kind: 'car' as const, body, hit, paint: 2, crush: hit === 'none' ? 0 : .9 }))),
];
export const modelName = (m: SceneModel) => Object.values(m).join(' ');
export const buildModel = (model: SceneModel, detail: number, seed = 12345) => { const s = new Shapes(detail); drawModel(s, model, seed); return s; };
