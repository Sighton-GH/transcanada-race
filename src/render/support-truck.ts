/**
 * The mobile service's refuelling (or charging) truck, drawn where src/vehicles/service.ts puts it: an original,
 * unbranded rigid tank truck (cab, chassis, tank or battery body, six wheels, amber beacons), and a hose boom
 * that swings out of its side to the car while the two are linked, with a glow running along it during the
 * transfer. Fictional, no real equipment details.
 */
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { getVehicleDefinition, SUPPORT_TRUCK, supportTruckVisible, type VehicleState } from '../vehicles';

/** Height of the hose boom above the road, and how far forward of the truck's centre it is. */
export const BOOM_HEIGHT_M = 1.45, BOOM_FORWARD_M = -1.1;

export class SupportTruckVisual {
  readonly root: TransformNode;
  readonly meshes: Mesh[] = [];
  private readonly tank: TransformNode;
  private readonly battery: TransformNode;
  private readonly boom: TransformNode;
  private readonly boomArm: Mesh;
  private readonly hose: Mesh;
  private readonly pulse: Mesh;
  private readonly beacon: StandardMaterial;
  private readonly materials: StandardMaterial[] = [];

  constructor(scene: Scene) {
    const root = this.root = new TransformNode('fictional-service-truck', scene);
    const material = (name: string, r: number, g: number, b: number, emissive = 0, specular = .08) => {
      const m = new StandardMaterial(`service-truck-${name}`, scene);
      m.diffuseColor = new Color3(r, g, b); m.specularColor = new Color3(specular, specular, specular);
      if (emissive) m.emissiveColor = new Color3(r * emissive, g * emissive, b * emissive);
      this.materials.push(m); return m;
    };
    const paint = material('cab-paint', .86, .88, .86, 0, .25), stripe = material('stripe', .14, .62, .58, .25), dark = material('chassis', .08, .09, .1);
    const glass = material('glass', .07, .12, .15, 0, .6), steel = material('tank-steel', .72, .74, .75, 0, .45), rubber = material('tyre', .04, .04, .045);
    const rim = material('rim', .55, .57, .58, 0, .3), tail = material('tail-lamp', .7, .05, .04, .9), head = material('head-lamp', .95, .94, .86, .7);
    this.beacon = material('beacon', 1, .58, .08, .6);
    const box = (name: string, mat: StandardMaterial, w: number, h: number, d: number, x: number, y: number, z: number, parent: TransformNode = root) => {
      const m = MeshBuilder.CreateBox(`service-truck-${name}`, { width: w, height: h, depth: d }, scene);
      m.material = mat; m.parent = parent; m.position.set(x, y, z); m.isPickable = false; this.meshes.push(m); return m;
    };
    // Local frame: +z forward, +x to the right, y up from the road. 8.4 m long, 2.5 m wide.
    const front = SUPPORT_TRUCK.lengthM / 2, rear = -SUPPORT_TRUCK.lengthM / 2;
    box('frame', dark, 1.9, .32, SUPPORT_TRUCK.lengthM - .4, 0, .78, 0);
    box('cab', paint, 2.45, 1.75, 2.15, 0, 1.92, front - 1.15);
    box('cab-roof', paint, 2.3, .28, 1.7, 0, 2.93, front - 1.3);
    box('windscreen', glass, 2.2, .82, .06, 0, 2.28, front - .06);
    for (const x of [-1, 1]) box(`side-window-${x}`, glass, .05, .7, .95, x * 1.23, 2.3, front - .85);
    box('grille', dark, 1.9, .55, .08, 0, 1.3, front - .02);
    box('bumper', dark, 2.4, .26, .22, 0, .82, front + .02);
    for (const x of [-1, 1]) box(`head-lamp-${x}`, head, .34, .16, .05, x * .86, 1.12, front + .01);
    box('cab-stripe', stripe, 2.47, .16, 2.17, 0, 1.55, front - 1.15);
    for (const x of [-.75, .75]) box(`beacon-${x}`, this.beacon, .26, .16, .26, x, 3.15, front - 1.6);
    // Fuel: a polished cylindrical tank; electric: a white battery body. Only the one for the service shows.
    this.tank = new TransformNode('service-truck-tank', scene); this.tank.parent = root;
    const shell = MeshBuilder.CreateCylinder('service-truck-tank-shell', { diameter: 2.05, height: 5.3, tessellation: 28 }, scene);
    shell.material = steel; shell.parent = this.tank; shell.rotation.x = Math.PI / 2; shell.position.set(0, 2.02, -1.45); shell.isPickable = false; this.meshes.push(shell);
    for (const z of [-4.1, 1.2]) { const cap = MeshBuilder.CreateSphere('service-truck-tank-end', { diameter: 2.05, segments: 12 }, scene); cap.scaling.z = .22; cap.material = steel; cap.parent = this.tank; cap.position.set(0, 2.02, z); cap.isPickable = false; this.meshes.push(cap); }
    box('tank-band', stripe, 2.1, .22, 5.32, 0, 1.6, -1.45, this.tank);
    box('tank-walkway', dark, .7, .06, 4.6, 0, 3.07, -1.45, this.tank);
    this.battery = new TransformNode('service-truck-battery', scene); this.battery.parent = root;
    box('battery-body', paint, 2.45, 2.25, 5.3, 0, 2.08, -1.45, this.battery);
    box('battery-band', stripe, 2.47, .22, 5.32, 0, 1.55, -1.45, this.battery);
    for (const x of [-1, 1]) box(`battery-vents-${x}`, dark, .04, .5, 3.6, x * 1.24, 2.5, -1.45, this.battery);
    box('rear-bumper', dark, 2.3, .22, .18, 0, .72, rear + .09);
    for (const x of [-1, 1]) box(`tail-lamp-${x}`, tail, .3, .16, .05, x * .9, 1.0, rear - .01);
    for (const z of [front - 1.35, rear + 2.35, rear + 1.15]) for (const x of [-1, 1]) {
      const tyre = MeshBuilder.CreateCylinder('service-truck-tyre', { diameter: 1.02, height: .36, tessellation: 18 }, scene);
      tyre.material = rubber; tyre.parent = root; tyre.rotation.z = Math.PI / 2; tyre.position.set(x * 1.03, .51, z); tyre.isPickable = false; this.meshes.push(tyre);
      const hub = MeshBuilder.CreateCylinder('service-truck-rim', { diameter: .56, height: .38, tessellation: 12 }, scene);
      hub.material = rim; hub.parent = root; hub.rotation.z = Math.PI / 2; hub.position.set(x * 1.04, .51, z); hub.isPickable = false; this.meshes.push(hub);
    }
    // The boom pivots at the tank side; its arm points along local +x and is turned to the car's side.
    this.boom = new TransformNode('service-truck-boom', scene); this.boom.parent = root; this.boom.position.set(0, BOOM_HEIGHT_M, BOOM_FORWARD_M);
    this.boomArm = MeshBuilder.CreateBox('service-truck-boom-arm', { width: 1, height: .13, depth: .13 }, scene);
    this.boomArm.material = dark; this.boomArm.parent = this.boom; this.boomArm.isPickable = false; this.meshes.push(this.boomArm);
    this.hose = MeshBuilder.CreateCylinder('service-truck-hose', { diameter: .09, height: 1, tessellation: 8 }, scene);
    this.hose.material = rubber; this.hose.parent = this.boom; this.hose.isPickable = false; this.meshes.push(this.hose);
    this.pulse = MeshBuilder.CreateSphere('service-truck-transfer-glow', { diameter: .22, segments: 6 }, scene);
    this.pulse.material = material('transfer-glow', .26, .9, .8, 1); this.pulse.parent = this.boom; this.pulse.isPickable = false; this.meshes.push(this.pulse);
    root.setEnabled(false);
  }

  /** Draw it for this car (route frame; origin is the renderer's floating origin). */
  update(state: Readonly<VehicleState>, origin: { x: number; y: number; z: number }, timeS: number, reducedMotion: boolean): void {
    const truck = state.service.truck;
    const show = !!truck && supportTruckVisible(state.service);
    this.root.setEnabled(show);
    if (!show || !truck) return;
    this.root.position.set(truck.x - origin.x, truck.y - origin.y, truck.z - origin.z);
    this.root.rotation.set(0, truck.heading, 0);
    const electric = state.service.resource === 'electric';
    this.tank.setEnabled(!electric); this.battery.setEnabled(electric);
    const active = ['approaching', 'connecting', 'transferring'].includes(state.service.phase);
    // Beacons flash while it works the road (steady with reduced motion).
    const on = !active ? 0 : reducedMotion ? .6 : Math.sin(timeS * 9) > 0 ? 1 : .08;
    this.beacon.emissiveColor.set(on, on * .58, on * .08);
    // Boom toward the car's near side, from the truck's side wall to the car's body side.
    const car = getVehicleDefinition(state.definitionId), toCar = -truck.side;
    const p = state.position, sin = Math.sin(truck.heading), cos = Math.cos(truck.heading);
    const across = (p.x - truck.x) * cos - (p.z - truck.z) * sin;
    const reach = Math.max(.2, Math.abs(across) - SUPPORT_TRUCK.widthM / 2 - car.widthM / 2 + .15), out = SUPPORT_TRUCK.widthM / 2 - .05;
    const length = Math.max(.01, reach * truck.boom);
    this.boom.setEnabled(truck.boom > .01);
    this.boomArm.scaling.x = length; this.boomArm.position.set(toCar * (out + length / 2), 0, 0);
    // The hose drops from the boom tip to the car's filler height once it has reached.
    const drop = Math.max(.01, BOOM_HEIGHT_M - car.heightM * .56);
    this.hose.setEnabled(truck.boom > .98);
    this.hose.scaling.y = drop; this.hose.position.set(toCar * (out + length), -drop / 2, 0);
    const flowing = state.service.phase === 'transferring' && truck.boom > .98;
    this.pulse.setEnabled(flowing);
    if (flowing) { const t = reducedMotion ? .5 : (timeS * 1.4) % 1; this.pulse.position.set(toCar * (out + length * t), .1, 0); }
  }

  dispose(): void { this.root.dispose(false, false); this.materials.forEach(m => m.dispose()); }
}
