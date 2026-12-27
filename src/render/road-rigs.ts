import {roadDebris} from './car-debris';
import { Quaternion,Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { VehicleDefinition, VehicleState } from '../vehicles/types';
import { segments,type Segment } from '../vehicles/traffic-rigs';
import { CarKit } from './car-kit';
import { poseMotorcycle } from './police-motorcycle';
import { type CarVisual, headlampGlow, signalGlow, poseWheels } from './car';

const poseParts:Segment[]=[];
export function poseRig(def: VehicleDefinition, carriers: TransformNode[], steer: number,hitches?:readonly number[],poses?:readonly number[]) {
  const parts=segments(def,steer,hitches,poseParts,poses);
  for(let i=0;i<parts.length;i++){
    const p=parts[i];
    const node = carriers[i]!;
    const k=(i-1)*17;
    if(i>0&&poses&&k+16<poses.length){
      const q=node.rotationQuaternion??=new Quaternion();
      q.set(poses[k+3],poses[k+4],poses[k+5],poses[k+6]);
      node.position.set(0,-def.cogHeightM,0);
      node.position.rotateByQuaternionToRef(q,node.position);
      node.position.x+=p.x;node.position.y+=poses[k+1];node.position.z+=p.z;
      continue;
    }
    node.rotationQuaternion=null;
    node.position.set(p.x, -def.cogHeightM, p.z);
    node.rotation.y = p.angle;
  }
}

/** Shared skeleton and palette with ordinary traffic. Each section is one bone.
 * Heights in this builder are from the ground, with the pivot at the centre of a unit. */
export function createRig(scene: Scene, def: VehicleDefinition, detail: number): CarVisual {
  const root = new TransformNode(def.id + '-rig', scene),
    fine = detail >= 2,
    kit = new CarKit(scene, root, 0, fine ? 1 : 0);
  const bike = def.id === 'traffic-bike',
    tow = def.id === 'traffic-boat' || def.id === 'traffic-trailer',
    snow = def.id === 'traffic-plough';
  const mat = kit.material.bind(kit);
  const paint = mat(bike ? 'road-paint' : 'paint', def.baseColor, 0.36, 0.3),
    lamps = mat(bike ? 'road-tail-lights' : 'brake-light', '#ba1c14'),
    left = mat('signal-left', '#db7910'),
    right = mat('signal', '#db7910'),
    head = mat('headlight', '#eee8cd'),
    trim = mat('trim', '#85888a', 0.65),
    black = mat('rubber', '#17191c'),
    glass = mat('window', '#172b35', 0.25, 0.13),
    panel = mat('panel', '#e1dfd6'),
    cargo = mat('load', snow ? '#e89c25' : '#976341'),
    stripe = mat('band', '#245866');
  const carriers: TransformNode[] = [],
    wheels: CarVisual['wheels'] = [];
  const node = (name: string, parent = root) => {
    const n = new TransformNode(name, scene);
    n.parent = parent;
    return n;
  };
  let part: TransformNode;
  const box = (
    name: string,
    m: typeof paint,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    l: number,
    round = 0,
    roll = 0,
  ) => kit.box(name, [w, h, l], [x, y, z], m, { parent: part, round, turn: [roll, 0, 0] });
  const axle = (z: number, r: number, span: number, front = false) => {
    // A steerable spindle per front wheel, a common rotating shaft at the rear.
    const shaft = (x: number, side: number) => {
      const steer = node('rig-axle', part),
        spin = node('rig-spin', steer);
      steer.position.set(x, r, z);
      wheels.push({ front, steer, spin, as: front ? (side < 0 ? 0 : 1) : 2 });
      return spin;
    };
    const rear = front ? undefined : shaft(0, 0);
    for (const s of [-1, 1]) {
      const mount = rear ?? shaft(s * span, s),
        x = front ? 0 : s * span;
      kit.cylinder('road-tyre', r * 2, r * 0.62, [x, 0, 0], black, {
        parent: mount,
        turn: [0, 0, Math.PI / 2],
        sides: fine ? 14 : 8,
      });
      if (fine)
        kit.cylinder('road-wheel', r * 1.14, 0.06, [x + s * r * 0.31, 0, 0], trim, {
          parent: mount,
          turn: [0, 0, Math.PI / 2],
          sides: 10,
        });
    }
  };
  const signals = (span: number, y: number, z: number) => {
    for (const s of [-1, 1])
      box('turn', s < 0 ? left : right, s * span, y, z, bike ? 0.07 : 0.14, bike ? 0.055 : 0.11, 0.06);
  };
  if (bike) {
    part = node('touring-lean');
    part.position.y = -def.cogHeightM;
    carriers.push(part);
    for (const front of [true, false]) {
      const steer = node('fork', part),
        spin = node('wheel', steer);
      steer.position.set(0, 0.31, front ? 0.78 : -0.78);
      wheels.push({ front, steer, spin });
      kit.cylinder('road-tyre', 0.62, 0.165, [0, 0, 0], black, {
        parent: spin,
        turn: [0, 0, Math.PI / 2],
        sides: fine ? 18 : 10,
      });
      kit.cylinder('road-wheel', 0.39, 0.18, [0, 0, 0], trim, { parent: spin, turn: [0, 0, Math.PI / 2], sides: 10 });
      if (fine) kit.box('spoke', [0.185, 0.04, 0.36], [0, 0, 0], black, { parent: spin });
    }
    box('frame', black, 0, 0.5, 0, 0.31, 0.48, 0.95, 0.07);
    box('tank', paint, 0, 0.84, 0.18, 0.41, 0.31, 0.57, 0.09);
    box('saddle', black, 0, 0.8, -0.44, 0.35, 0.11, 0.74, 0.03);
    box('fairing', paint, 0, 0.92, 0.65, 0.41, 0.39, 0.29, 0.08, -0.3);
    box('visor', glass, 0, 1.15, 0.57, 0.35, 0.23, 0.045, 0, -0.45);
    box('jacket', stripe, 0, 1.12, -0.19, 0.42, 0.55, 0.3, 0.09, 0.24);
    kit.oval('rider-helmet', [0.34, 0.37, 0.38], [0, 1.53, -0.08], panel, { parent: part, segments: fine ? 6 : 3 });
    box('faceplate', glass, 0, 1.54, 0.064, 0.32, 0.14, 0.12, 0.04);
    for (const s of [-1, 1]) {
      box('saddlebag', paint, s * 0.287, 0.62, -0.77, 0.22, 0.37, 0.54, 0.045);
      box('fork', trim, s * 0.103, 0.67, 0.682, 0.043, 0.78, 0.046, 0, -0.26);
      box('arm', stripe, s * 0.255, 1.16, 0.09, 0.11, 0.12, 0.57, 0.03, 0.32);
      box('thigh', black, s * 0.185, 0.805, -0.11, 0.17, 0.2, 0.46, 0.03);
      box('boot', black, s * 0.21, 0.54, 0.02, 0.15, 0.46, 0.16, 0.03, 0.38);
      box('mirror', trim, s * 0.34, 1.19, 0.39, 0.12, 0.075, 0.065, 0.02);
    }
    box('headlamp', head, 0, 0.93, 0.807, 0.24, 0.14, 0.06);
    box('tail', lamps, 0, 0.77, -1, 0.22, 0.09, 0.07);
    signals(0.21, 0.88, 0.79);
    signals(0.31, 0.68, -1.045);
  } else {
    const parts = segments(def, 0);
    for (const [index, p] of parts.entries()) {
      part = node('rig-section-' + index);
      carriers.push(part);
      part.position.set(0, -def.cogHeightM, p.z);
      const end = p.length / 2,
        rear = -end;
      if (!index) {
        const w = tow ? 2 : 2.46,
          top = tow ? 1.92 : 3.18,
          hood = tow ? 1.05 : 1.52,
          nose = end - (snow ? 1.18 : 0);
        box('rails', black, 0, tow ? 0.59 : 0.8, 0, w * 0.8, 0.32, p.length - 0.26);
        box('bonnet', paint, 0, (hood + 0.46) / 2, nose - 0.89, w, hood - 0.46, 1.72, 0.13);
        box('cab', paint, 0, hood - 0.32, nose - 2.77, w, 0.95, 2.38, 0.09);
        box('windscreen', glass, 0, (top + hood) / 2, nose - 2.69, w - 0.11, top - hood - 0.08, 2.03, 0.095);
        box('roof', paint, 0, top - 0.04, nose - 2.77, w, 0.16, 2.29, 0.07);
        box('grille', black, 0, hood * 0.69, nose - 0.03, w * 0.49, hood * 0.44, 0.12);
        box('bumper', trim, 0, 0.52, nose - 0.05, w, 0.22, 0.1);
        for (const s of [-1, 1]) {
          box('headlamp', head, s * w * 0.375, hood * 0.76, nose - 0.03, 0.32, 0.19, 0.11);
          box('pillar', paint, s * (w / 2 - 0.06), (top + hood) / 2, nose - 1.7, 0.11, top - hood, 0.13);
          if (fine) {
            box('mirror', trim, s * w * 0.5, hood + 0.48, nose - 1.86, 0.09, 0.29, 0.22);
            box('door-post', paint, s * (w / 2 - 0.05), (top + hood) / 2, nose - 3.55, 0.1, top - hood, 0.19);
            box('step', trim, s * (w / 2 - 0.1), 0.52, nose - 2.82, 0.22, 0.14, 1.47);
          }
          if (!tow && !snow)
            kit.cylinder('exhaust', 0.15, 2.62, [s * 1.04, 2.24, nose - 4.02], trim, { parent: part, sides: 7 });
        }
        signals(w * 0.452, hood * 0.93, nose - 0.047);
        if (tow) box('pickup-bed', paint, 0, 0.9, -1.79, 2, 0.48, 1.49, 0.05);
        if (snow) {
          box('hopper', cargo, 0, 1.75, -2.4, 2.36, 1.38, 3.88, 0.13);
          box('blade', cargo, 0, 0.59, end - 0.34, 2.54, 0.98, 0.2, 0.04, -0.34);
          box('blade-edge', black, 0, 0.125, end - 0.17, 2.54, 0.12, 0.14);
          box('amber-bar', cargo, 0, top + 0.08, nose - 2.81, 1.34, 0.14, 0.26);
        }
        axle(nose - 1.16, def.wheelRadiusM, tow ? 0.84 : 1.05, true);
        axle(rear + 0.78, def.wheelRadiusM, tow ? 0.84 : 1.05);
        if (!tow) axle(rear + 1.96, 0.51, 1.05);
      } else {
        const length = p.length - 0.78,
          mid = -0.28;
        box('hitch', black, 0, tow ? 0.56 : 0.86, 0, 0.65, 0.24, p.length);
        box('deck', trim, 0, tow ? 0.79 : 1.17, mid, def.widthM - 0.09, 0.19, length);
        if (def.id === 'traffic-logs') {
          for (const s of [-1, 1])
            for (let j = 0; j < 4; j++) box('stake', stripe, s * 1.2, 2.38, rear + 1 + j * 3.55, 0.12, 2.55, 0.14);
          for (let row = 0; row < 3; row++)
            for (let col = 0; col < 3; col++)
              kit.cylinder('timber', 0.735, length - 0.17, [(col - 1) * 0.75, 1.63 + 0.74 * row, mid], cargo, {
                parent: part,
                turn: [Math.PI / 2, 0, 0],
                sides: fine ? 10 : 6,
              });
        } else if (def.id === 'traffic-boat') {
          for (let i = 0; i < 5; i++)
            box(
              'hull',
              i === 0 ? stripe : panel,
              0,
              1.24,
              rear + 0.79 + i * 1.12,
              2.12 - Math.max(0, i - 2) * 0.54,
              0.72,
              1.13,
              0.08,
            );
          box('outboard', black, 0, 1, rear + 0.24, 0.47, 1.3, 0.4, 0.07);
          box('windshield', glass, 0, 1.84, 0.51, 1.6, 0.62, 0.17, 0.05, -0.36);
          box('console', panel, 0, 1.75, 0.03, 1.73, 0.44, 0.93, 0.07);
        } else {
          const base = tow ? 0.86 : 1.21,
            height = def.heightM - base;
          box('freight', panel, 0, base + height / 2, mid, def.widthM - 0.035, height, length, tow ? 0.18 : 0.055);
          for (const s of [-1, 1]) {
            box('belt', stripe, s * (def.widthM / 2 - 0.014), base + 0.42, mid, 0.026, 0.17, length - 0.16);
            if (tow) for (const u of [-1.84, 1.41]) box('window', glass, s * 1.15, 2.11, u, 0.025, 0.63, 1.26);
            if (fine) box('latch', trim, s * 0.59, base + height * 0.5, rear + 0.088, 0.058, height - 0.17, 0.07);
          }
        }
        axle(rear + (tow ? 2.44 : 1.14), def.wheelRadiusM, tow ? 0.96 : 1.06);
        axle(rear + (tow ? 3.32 : 2.39), def.wheelRadiusM, tow ? 0.96 : 1.06);
      }
      if (index === parts.length - 1) {
        box('rear-guard', trim, 0, 0.62, rear + 0.1, def.widthM - 0.24, 0.2, 0.18);
        for (const s of [-1, 1]) box('tail', lamps, s * 0.78, 0.78, rear + 0.054, 0.35, 0.19, 0.09);
        signals(1, 0.78, rear + 0.045);
      }
    }
  }
 const debris=roadDebris(root,kit,def,wheels,paint);
  return {
    root,
    wheels,
    paint,
    lamps,
    meshes: kit.meshes,
    carriers,
    cockpitEye: new Vector3(0, bike ? 1.5 : 2, 0),
    update(state: VehicleState, brake = false) {
      if (bike) poseMotorcycle(def, carriers[0]!, wheels, state);
      else {
        poseRig(def, carriers, state.steeringAngleRad,state.hitches,state.trailerPoses);
        poseWheels(def, wheels, state);
        springWheels(def,carriers,wheels,state.trailerPoses);
      }
      debris?.(state);
      lamps.emissiveColor.set(brake ? 2 : 0.65, 0.018, 0.008);
    },
    setLights(l) {
      head.emissiveColor.set(...headlampGlow(l.beam));
      left.emissiveColor.set(...signalGlow(l.left));
      right.emissiveColor.set(...signalGlow(l.right));
    },
    dispose() {
      root.dispose(false);
      for (const m of kit.materials) m.dispose();
    },
  };
}

export function springWheels(def:VehicleDefinition,carriers:TransformNode[],wheels:CarVisual['wheels'],poses?:readonly number[]){
 let last=-1,axle=0;
 for(const w of wheels){
  const unit=carriers.indexOf(w.steer.parent as TransformNode);
  if(!poses||unit<=0||unit*17>poses.length){w.steer.position.y+=def.cogHeightM;continue;}
  if(unit!==last){axle=0;last=unit;}
  const k=(unit-1)*17+13+(axle++===0?2:0);
  w.steer.position.y=def.wheelRadiusM+(poses[k]+poses[k+1])*.5;
  w.steer.rotation.z=Math.atan2(poses[k+1]-poses[k],def.widthM*.82);
 }
}
