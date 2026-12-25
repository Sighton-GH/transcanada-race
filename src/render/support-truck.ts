/**
 * The mobile service's refuelling (or charging) truck, drawn where src/app/support-truck.ts puts it: an original,
 * unbranded rigid tank truck (cab, chassis, tank or battery body, a steering axle and a twin-tyred tandem, amber
 * beacons), and an arm folded along its side that swings out to the car, lines its nozzle up with the filler
 * (car-filler.ts) and pushes it in. It follows the filler while the two are linked and draws the nozzle straight
 * out again before it folds away. Fictional, no real equipment details.
 */
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { getVehicleDefinition, SUPPORT_TRUCK, supportTruckVisible, type VehicleState } from '../vehicles';
import { carFiller } from './car-filler';
import { annulusSurface, gridSurface, surfaceMesh, tyreSurface } from './car-surfaces';
import { batchRigMeshes } from './mesh-geometry';

/** The arm's shoulder on the truck: height above the road, distance ahead of the truck's centre and out from its middle. */
export const ARM_SHOULDER = { heightM: 1.36, forwardM: -1.15, outM: 1.33 } as const;
/** The nozzle from the wrist to its tip, how much of it goes into the filler, and how far off it lines up first. */
export const NOZZLE = { lengthM: .3, insertedM: .07, lineUpM: .24 } as const;
/** Upper arm, and the shortest the telescopic forearm gets; it slides out as far as SUPPORT_TRUCK.boomReleaseM needs. */
const UPPER_M = .85, FOREARM_MIN_M = .72, WRIST_REACH_M = 4.3;
const HOSE_POINTS = 15;

interface Shadows { addShadowCaster(mesh: Mesh, includeDescendants?: boolean): unknown; removeShadowCaster(mesh: Mesh, includeDescendants?: boolean): unknown }
const ease = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

export class SupportTruckVisual {
  readonly root: TransformNode;
  readonly meshes: Mesh[] = [];
  private readonly tank: TransformNode;
  private readonly battery: TransformNode;
  private readonly wheels: { node: TransformNode; restY: number }[] = [];
  private readonly arm: TransformNode;
  private readonly upper: TransformNode;
  private readonly forearm: TransformNode;
  private readonly slide: Mesh;
  private readonly nozzle: TransformNode;
  private readonly plug: Mesh;
  private readonly hose: Mesh;
  private readonly hosePath = Array.from({ length: HOSE_POINTS }, () => new Vector3());
  private readonly pulse: Mesh;
  private readonly beacon: PBRMaterial;
  private readonly glow: PBRMaterial;
  private readonly materials: PBRMaterial[] = [];
  private shadows: Shadows | null = null;
  /** The side it is folded on, once drawn so; 0 while it is out. */
  private folded = 0;

  constructor(scene: Scene) {
    const root = this.root = new TransformNode('fictional-service-truck', scene);
    const material = (name: string, r: number, g: number, b: number, metallic = 0, roughness = .6, emissive = 0) => {
      const m = new PBRMaterial(`service-truck-${name}`, scene);
      m.albedoColor = new Color3(r, g, b); m.metallic = metallic; m.roughness = roughness;
      if (emissive) m.emissiveColor = new Color3(r * emissive, g * emissive, b * emissive);
      this.materials.push(m); return m;
    };
    const paint = material('cab-paint', .72, .75, .74, .1, .3), stripe = material('stripe', .03, .34, .31, .1, .35), dark = material('chassis', .02, .022, .025, .2, .65);
    const glass = material('glass', .012, .02, .026, .3, .08), steel = material('tank-steel', .62, .64, .66, .85, .26), rubber = material('tyre', .012, .012, .014, 0, .9);
    const rim = material('rim', .42, .43, .45, .8, .35), tail = material('tail-lamp', .55, .012, .01, 0, .25, .9), head = material('head-lamp', .8, .79, .72, 0, .15, .7);
    this.beacon = material('beacon', 1, .4, .02, 0, .3, .6); this.glow = material('transfer-glow', .05, .8, .66, 0, .3, 1);
    const add = (m: Mesh, mat: PBRMaterial, parent: TransformNode) => { m.material = mat; m.parent = parent; m.isPickable = false; m.receiveShadows = true; this.meshes.push(m); return m; };
    const box = (name: string, mat: PBRMaterial, w: number, h: number, d: number, x: number, y: number, z: number, parent: TransformNode = root) => {
      const m = add(MeshBuilder.CreateBox(`service-truck-${name}`, { width: w, height: h, depth: d }, scene), mat, parent); m.position.set(x, y, z); return m;
    };
    /** A cylinder between two points. */
    const rod = (name: string, mat: PBRMaterial, radius: number, from: Vector3, to: Vector3, parent: TransformNode = root, tessellation = 12) => {
      const m = add(MeshBuilder.CreateCylinder(`service-truck-${name}`, { diameter: radius * 2, height: Vector3.Distance(from, to), tessellation }, scene), mat, parent);
      m.position.copyFrom(from.add(to).scale(.5)); m.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(), to.subtract(from).normalize(), new Quaternion()); return m;
    };
    /** A side outline (ahead, up; convex, front edge first going up) given a width: a cab is not a box. */
    const profile = (name: string, mat: PBRMaterial, outline: readonly (readonly [number, number])[], width: number) => {
      const positions: number[] = [], indices: number[] = [], normals: number[] = [], n = outline.length;
      for (const side of [-1, 1]) { const at = positions.length / 3; for (const [z, y] of outline) positions.push(side * width / 2, y, z); for (let i = 1; i < n - 1; i++) indices.push(at, at + (side > 0 ? i + 1 : i), at + (side > 0 ? i : i + 1)); }
      for (let i = 0; i < n; i++) { const [az, ay] = outline[i]!, [bz, by] = outline[(i + 1) % n]!, at = positions.length / 3; positions.push(-width / 2, ay, az, width / 2, ay, az, -width / 2, by, bz, width / 2, by, bz); indices.push(at, at + 1, at + 2, at + 1, at + 3, at + 2); }
      // Outward whichever way the outline ran: Babylon draws the faces that turn clockwise.
      const mid = outline.reduce((sum, [z, y]) => [sum[0]! + z / n, sum[1]! + y / n], [0, 0]);
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map(k => new Vector3(positions[indices[i + k]! * 3]!, positions[indices[i + k]! * 3 + 1]!, positions[indices[i + k]! * 3 + 2]!)) as [Vector3, Vector3, Vector3];
        const face = Vector3.Cross(b.subtract(a), c.subtract(a)), out = a.add(b).add(c).scale(1 / 3).subtract(new Vector3(0, mid[1]!, mid[0]!));
        if (Vector3.Dot(face, out) > 0) { const swap = indices[i + 1]!; indices[i + 1] = indices[i + 2]!; indices[i + 2] = swap; }
      }
      VertexData.ComputeNormals(positions, indices, normals);
      const data = new VertexData(), m = new Mesh(`service-truck-${name}`, scene); data.positions = positions; data.indices = indices; data.normals = normals; data.uvs = new Array<number>(positions.length / 3 * 2).fill(0); data.applyToMesh(m); return add(m, mat, root);
    };
    // Local frame: +z forward, +x to the right, y up from the road. 8.4 m long, 2.5 m wide.
    const front = SUPPORT_TRUCK.lengthM / 2, rear = -SUPPORT_TRUCK.lengthM / 2, sides = [-1, 1];
    for (const x of sides) box(`frame-${x}`, dark, .12, .26, SUPPORT_TRUCK.lengthM - .5, x * .42, .86, -.1);
    for (const z of [1.6, .3, -1, -2.4, -3.8]) box(`frame-cross-${z}`, dark, .8, .16, .12, 0, .86, z);
    // Cab: raked screen, sides, roof fairing, doors, bumper, grille, steps and mirrors.
    profile('cab', paint, [[front - .06, 1.12], [front, 1.62], [front - .2, 2.74], [front - .5, 2.98], [front - 2.12, 3.02], [front - 2.16, 1.12]], 2.4);
    profile('cab-roof', paint, [[front - .62, 2.95], [front - 1.1, 3.22], [front - 2.0, 3.3], [front - 2.08, 2.95]], 2.1);
    const screen = box('windscreen', glass, 2.18, .92, .03, 0, 2.21, front - .085); screen.rotation.x = -.177;
    for (const x of sides) {
      box(`side-window-${x}`, glass, .03, .68, .92, x * 1.2, 2.32, front - .92);
      box(`quarter-window-${x}`, glass, .03, .5, .34, x * 1.2, 2.38, front - 1.68);
      box(`door-line-${x}`, dark, .012, 1.42, .014, x * 1.202, 1.88, front - 1.46); box(`door-line-front-${x}`, dark, .012, 1.3, .014, x * 1.202, 1.8, front - .4);
      box(`door-handle-${x}`, dark, .04, .04, .18, x * 1.215, 1.76, front - 1.3);
      box(`step-${x}`, steel, .3, .05, .5, x * 1.06, .62, front - .5); box(`step-upper-${x}`, steel, .24, .05, .44, x * 1.1, .92, front - .5);
      box(`cab-corner-${x}`, dark, .3, .62, .78, x * 1.04, .8, front - .42);
      rod(`mirror-arm-${x}`, dark, .018, new Vector3(x * 1.18, 2.62, front - .34), new Vector3(x * 1.42, 2.62, front - .22)); box(`mirror-${x}`, dark, .16, .48, .09, x * 1.43, 2.36, front - .2);
      box(`head-lamp-${x}`, head, .36, .17, .05, x * .88, 1.02, front + .03); box(`marker-lamp-${x}`, this.beacon, .12, .05, .04, x * .9, 3.0, front - .56);
      box(`tail-lamp-${x}`, tail, .3, .13, .05, x * .92, .84, rear - .01);
      // Curved guards over the wheels, flaps behind them, and lockers under the body between the axles.
      const guard = (name: string, z: number, radius: number, from: number, to: number) => { const m = add(surfaceMesh(scene, `service-truck-guard-${name}-${x}`, gridSurface(14, 2, (u, v) => { const a = from + (to - from) * u; return new Vector3(x * (.72 + .5 * v), SUPPORT_TRUCK.wheelRadiusM + Math.sin(a) * radius, z + Math.cos(a) * radius); }, u => new Vector3(0, Math.sin(from + (to - from) * u), Math.cos(from + (to - from) * u)))), dark, root); return m; };
      const [steer, drive, trail] = SUPPORT_TRUCK.axlesM;
      guard('front', steer, .62, .1, Math.PI - .1); guard('drive', drive, .6, .25, Math.PI * .62); guard('trail', trail, .6, Math.PI * .38, Math.PI - .15);
      box(`flap-front-${x}`, dark, .42, .5, .025, x * .97, .5, steer - .72); box(`flap-rear-${x}`, dark, .5, .52, .025, x * .95, .5, trail - .72);
      box(`locker-${x}`, paint, .5, .5, 1.55, x * .92, .74, .95); box(`locker-line-${x}`, dark, .012, .44, .014, x * 1.172, .74, .95);
      box(`arm-mount-${x}`, dark, .5, .34, .3, x * 1.0, 1.12, ARM_SHOULDER.forwardM); rod(`arm-post-${x}`, steel, .06, new Vector3(x * 1.2, 1.2, ARM_SHOULDER.forwardM), new Vector3(x * 1.2, 1.44, ARM_SHOULDER.forwardM));
    }
    box('grille', dark, 1.6, .5, .05, 0, 1.4, front - .035); for (const y of [1.26, 1.4, 1.54]) box(`grille-bar-${y}`, steel, 1.5, .03, .04, 0, y, front - .015);
    box('bumper', dark, 2.42, .34, .24, 0, .78, front - .03); box('cab-stripe', stripe, 2.414, .13, 1.9, 0, 1.3, front - 1.16);
    for (const x of [-.72, .72]) { const lamp = add(MeshBuilder.CreateCylinder(`service-truck-beacon-${x}`, { diameterTop: .17, diameterBottom: .22, height: .17, tessellation: 14 }, scene), this.beacon, root); lamp.position.set(x, 3.36, front - 1.75); }
    // Fuel: a polished tank; electric: a white battery body. Only the one for the service shows.
    this.tank = new TransformNode('service-truck-tank', scene); this.tank.parent = root;
    const shell = add(MeshBuilder.CreateCylinder('service-truck-tank-shell', { diameter: 2.05, height: 5.05, tessellation: 40, cap: Mesh.NO_CAP }, scene), steel, this.tank); shell.rotation.x = Math.PI / 2; shell.position.set(0, 2.06, -1.42);
    for (const [z, turn] of [[-3.945, -1], [1.105, 1]] as const) { const cap = add(MeshBuilder.CreateSphere('service-truck-tank-end', { diameter: 2.05, segments: 20, slice: .5 }, scene), steel, this.tank); cap.rotation.x = turn * Math.PI / 2; cap.scaling.y = .22; cap.position.set(0, 2.06, z); }
    for (const z of [-3.6, -1.42, .8]) { const hoop = add(MeshBuilder.CreateCylinder('service-truck-tank-hoop', { diameter: 2.075, height: .05, tessellation: 40, cap: Mesh.NO_CAP }, scene), dark, this.tank); hoop.rotation.x = Math.PI / 2; hoop.position.set(0, 2.06, z); }
    for (const x of sides) { box(`tank-band-${x}`, stripe, .02, .2, 4.9, x * 1.015, 2.06, -1.42, this.tank); box(`tank-cradle-${x}`, dark, .3, .3, 4.6, x * .5, 1.12, -1.42, this.tank); rod(`tank-rail-${x}`, steel, .02, new Vector3(x * .36, 3.28, .7), new Vector3(x * .36, 3.28, -3.5), this.tank); for (const z of [.7, -1.4, -3.5]) rod(`tank-rail-post-${x}-${z}`, steel, .016, new Vector3(x * .36, 3.02, z), new Vector3(x * .36, 3.28, z), this.tank, 8); }
    box('tank-walkway', dark, .7, .05, 4.4, 0, 3.09, -1.4, this.tank);
    for (const z of [-2.6, -.3]) { const hatch = add(MeshBuilder.CreateCylinder('service-truck-tank-hatch', { diameter: .5, height: .12, tessellation: 20 }, scene), steel, this.tank); hatch.position.set(0, 3.15, z); }
    this.battery = new TransformNode('service-truck-battery', scene); this.battery.parent = root;
    box('battery-body', paint, 2.36, 2.14, 5.2, 0, 2.12, -1.45, this.battery); box('battery-roof', dark, 1.9, .16, 4.6, 0, 3.24, -1.45, this.battery);
    for (const x of sides) { box(`battery-band-${x}`, stripe, .012, .2, 5.2, x * 1.183, 1.62, -1.45, this.battery); for (let i = 0; i < 5; i++) box(`battery-vent-${x}-${i}`, dark, .02, .5, .6, x * 1.18, 2.55, .55 - i * .95, this.battery); for (const z of [1.12, -4.02]) box(`battery-edge-${x}-${z}`, steel, .05, 2.14, .05, x * 1.17, 2.12, z, this.battery); }
    box('rear-bumper', dark, 2.3, .14, .14, 0, .62, rear + .12); box('rear-panel', dark, 2.1, .2, .06, 0, .84, rear + .03); box('plate', paint, .34, .11, .02, 0, .84, rear - .01);
    // Six corners on their own axles: one tyre in front, two at the back.
    SUPPORT_TRUCK.axlesM.forEach((z, axle) => sides.forEach((x, i) => {
      const node = new TransformNode(`service-truck-wheel-${axle * 2 + i}`, scene); node.parent = root; node.position.set(0, SUPPORT_TRUCK.wheelRadiusM, z); this.wheels.push({ node, restY: SUPPORT_TRUCK.wheelRadiusM });
      for (const at of axle ? [.87, 1.18] : [1.05]) {
        const tyre = add(surfaceMesh(scene, 'service-truck-tyre', tyreSurface(SUPPORT_TRUCK.wheelRadiusM, .27, 36)), rubber, node); tyre.position.x = x * (at - (axle ? .015 : 0));
        const barrel = add(surfaceMesh(scene, 'service-truck-rim', annulusSurface(.27, .37, .24, 30)), rim, node); barrel.position.x = tyre.position.x;
      }
      const face = axle ? 1.16 : 1.12, disc = add(MeshBuilder.CreateCylinder('service-truck-wheel-disc', { diameter: .58, height: .03, tessellation: 24 }, scene), rim, node); disc.rotation.z = Math.PI / 2; disc.position.x = x * face;
      const hub = add(MeshBuilder.CreateCylinder('service-truck-hub', { diameter: .24, height: .13, tessellation: 16 }, scene), dark, node); hub.rotation.z = Math.PI / 2; hub.position.x = x * (face + .05);
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, hole = add(MeshBuilder.CreateCylinder('service-truck-wheel-hole', { diameter: .085, height: .034, tessellation: 10 }, scene), dark, node); hole.rotation.z = Math.PI / 2; hole.position.set(x * face, Math.cos(a) * .2, Math.sin(a) * .2); }
    }));
    // The arm: upper arm from the shoulder, a telescopic forearm from the elbow, the nozzle at the wrist, and its hose.
    this.arm = new TransformNode('service-truck-arm', scene); this.arm.parent = root;
    const x = Vector3.Right(), joint = (name: string, radius: number, parent: TransformNode, at = 0) => { const m = add(MeshBuilder.CreateSphere(`service-truck-${name}`, { diameter: radius * 2, segments: 8 }, scene), dark, parent); m.position.x = at; };
    this.upper = new TransformNode('service-truck-arm-upper', scene); this.upper.parent = this.arm; this.upper.rotationQuaternion = new Quaternion();
    rod('arm-upper-tube', stripe, .055, Vector3.Zero(), x.scale(UPPER_M), this.upper); joint('arm-shoulder', .085, this.upper); joint('arm-elbow', .075, this.upper, UPPER_M);
    this.forearm = new TransformNode('service-truck-arm-forearm', scene); this.forearm.parent = this.arm; this.forearm.rotationQuaternion = new Quaternion();
    rod('arm-sleeve', stripe, .046, Vector3.Zero(), x.scale(FOREARM_MIN_M - .1), this.forearm);
    this.slide = add(MeshBuilder.CreateCylinder('service-truck-boom-arm', { diameter: .062, height: 1, tessellation: 12 }, scene), steel, this.forearm);
    this.slide.bakeTransformIntoVertices(Matrix.RotationZ(-Math.PI / 2));
    // The nozzle points along its own -y: into the filler.
    this.nozzle = new TransformNode('service-truck-nozzle', scene); this.nozzle.parent = this.arm; this.nozzle.rotationQuaternion = new Quaternion();
    joint('wrist', .055, this.nozzle); rod('nozzle-grip', dark, .042, new Vector3(0, .02, 0), new Vector3(0, -.15, 0), this.nozzle);
    rod('nozzle-spout', steel, .021, new Vector3(0, -.14, 0), new Vector3(0, -NOZZLE.lengthM, 0), this.nozzle);
    this.plug = rod('nozzle-plug', dark, .036, new Vector3(0, -.15, 0), new Vector3(0, -NOZZLE.lengthM + NOZZLE.insertedM - .012, 0), this.nozzle);
    const tip = new TransformNode('service-truck-nozzle-tip', scene); tip.parent = this.nozzle; tip.position.y = -NOZZLE.lengthM;
    this.pulse = add(MeshBuilder.CreateTorus('service-truck-transfer-glow', { diameter: .092, thickness: .016, tessellation: 20 }, scene), this.glow, this.nozzle); this.pulse.position.y = -.11;
    this.hose = add(MeshBuilder.CreateTube('service-truck-hose', { path: this.hosePath.map((_, i) => new Vector3(i * .1, 0, 0)), radius: .028, tessellation: 8, updatable: true }, scene), rubber, this.arm);
    this.hose.alwaysSelectAsActiveMesh = true;
    batchRigMeshes(this.meshes, new Set([this.slide, this.pulse, this.plug, this.hose]));
    root.setEnabled(false);
  }

  /** Cast shadows through this generator while the truck is out (null: none). Call after update. */
  castShadows(generator: Shadows | null): void {
    const wanted = this.root.isEnabled() ? generator : null;
    if (wanted === this.shadows) return;
    // A replaced generator is gone with its list; only the current one is asked to forget the truck.
    if (this.shadows && this.shadows === generator) for (const mesh of this.meshes) this.shadows.removeShadowCaster(mesh, false);
    if (wanted) for (const mesh of this.meshes) if (mesh !== this.pulse) wanted.addShadowCaster(mesh, false);
    this.shadows = wanted;
  }

  /** Draw it for this car (route frame; origin is the renderer's floating origin). */
  update(state: Readonly<VehicleState>, origin: { x: number; y: number; z: number }, timeS: number, reducedMotion: boolean): void {
    const truck = state.service.truck;
    const show = !!truck && supportTruckVisible(state.service);
    this.root.setEnabled(show);
    if (!show || !truck) return;
    this.root.position.set(truck.x - origin.x, truck.y - origin.y, truck.z - origin.z);
    const q = truck.rotation;
    this.root.rotationQuaternion = q ? new Quaternion(q.x, q.y, q.z, q.w) : Quaternion.FromEulerAngles(0, truck.heading, 0);
    const turned = (truck.rolledM ?? 0) / SUPPORT_TRUCK.wheelRadiusM;
    this.wheels.forEach(({ node, restY }, i) => { node.position.y = restY + (truck.wheels?.[i] ?? 0); node.rotation.x = turned; });
    const electric = state.service.resource === 'electric';
    this.tank.setEnabled(!electric); this.battery.setEnabled(electric); this.plug.setEnabled(electric);
    const active = ['approaching', 'connecting', 'transferring'].includes(state.service.phase);
    // Beacons flash while it works the road (steady with reduced motion).
    const on = !active ? 0 : reducedMotion ? .6 : Math.sin(timeS * 9) > 0 ? 1 : .08;
    this.beacon.emissiveColor.set(on, on * .4, on * .03);
    this.poseArm(state, origin, truck.boom, truck.side);
    const flowing = state.service.phase === 'transferring' && truck.boom >= 1;
    this.pulse.setEnabled(flowing);
    if (flowing) { const k = reducedMotion ? 1 : .6 + .5 * Math.sin(timeS * 5); this.glow.emissiveColor.set(.05 * k, .8 * k, .66 * k); }
  }

  /** `out`: 0 folded along the truck's side, SUPPORT_TRUCK.boomAlignedAt lined up with the filler, 1 with the nozzle in it. */
  private poseArm(state: Readonly<VehicleState>, origin: { x: number; y: number; z: number }, out: number, side: -1 | 1): void {
    const toCar = -side;
    if (out <= 0 && this.folded === side) return;
    this.folded = out <= 0 ? side : 0;
    const shoulder = new Vector3(toCar * ARM_SHOULDER.outM, ARM_SHOULDER.heightM, ARM_SHOULDER.forwardM);
    // Folded: forward along the truck's side, the nozzle hanging down.
    const wrist = shoulder.add(new Vector3(toCar * .03, -.08, 1.53)), axis = Vector3.Up();
    if (out > 0) {
      const filler = carFiller(getVehicleDefinition(state.definitionId), side, state.damage), r = state.rotation;
      const car = Matrix.Compose(Vector3.One(), r ? new Quaternion(r.x, r.y, r.z, r.w) : Quaternion.FromEulerAngles(0, state.heading, 0), new Vector3(state.position.x - origin.x, state.position.y - origin.y, state.position.z - origin.z));
      const toTruck = car.multiply(Matrix.Invert(this.root.computeWorldMatrix(true)));
      const target = Vector3.TransformCoordinates(filler.position, toTruck), into = Vector3.TransformNormal(filler.axis, toTruck).normalize();
      const swing = ease(out / SUPPORT_TRUCK.boomAlignedAt), push = ease((out - SUPPORT_TRUCK.boomAlignedAt) / (1 - SUPPORT_TRUCK.boomAlignedAt));
      const lined = target.add(into.scale(NOZZLE.lengthM - NOZZLE.insertedM + (NOZZLE.insertedM + NOZZLE.lineUpM) * (1 - push)));
      // Out and over in an arc, clear of both bodies.
      const over = Vector3.Lerp(wrist, lined, .5).add(new Vector3(toCar * .3, .55, 0)), k = 1 - swing;
      wrist.scaleInPlace(k * k).addInPlace(over.scale(2 * k * swing)).addInPlace(lined.scale(swing * swing));
      Vector3.LerpToRef(axis, into, swing, axis); axis.normalize();
      // It lets go of a car that has driven out of its reach.
      const reach = wrist.subtract(shoulder), length = reach.length(); if (length > WRIST_REACH_M) wrist.copyFrom(shoulder.add(reach.scale(WRIST_REACH_M / length)));
    }
    // Two links in an upright plane, the elbow above the line from shoulder to wrist; the forearm slides out for the rest.
    const line = wrist.subtract(shoulder), span = line.length(), along = line.scale(1 / span);
    const fore = Math.max(FOREARM_MIN_M, span - UPPER_M * .9), cos = Math.max(-1, Math.min(1, (UPPER_M ** 2 + span ** 2 - fore ** 2) / (2 * UPPER_M * span)));
    const lift = Vector3.Up().subtract(along.scale(along.y)); if (lift.lengthSquared() < 1e-6) lift.set(toCar, 0, 0); lift.normalize();
    const elbow = shoulder.add(along.scale(UPPER_M * cos)).add(lift.scale(UPPER_M * Math.sqrt(1 - cos * cos)));
    const aim = (node: TransformNode, from: Vector3, to: Vector3) => { node.position.copyFrom(from); Quaternion.FromUnitVectorsToRef(Vector3.Right(), to.subtract(from).normalize(), node.rotationQuaternion!); };
    aim(this.upper, shoulder, elbow); aim(this.forearm, elbow, wrist);
    const reach = Vector3.Distance(elbow, wrist); this.slide.scaling.x = reach; this.slide.position.x = reach / 2;
    this.nozzle.position.copyFrom(wrist); Quaternion.FromUnitVectorsToRef(Vector3.Up(), axis, this.nozzle.rotationQuaternion!);
    // The hose hangs from the truck's side to the back of the nozzle.
    const start = new Vector3(toCar * 1.2, 1.12, ARM_SHOULDER.forwardM + .2), end = wrist.add(axis.scale(.03)), sag = .16 + .05 * span;
    this.hosePath.forEach((p, i) => { const t = i / (HOSE_POINTS - 1); Vector3.LerpToRef(start, end, t, p); p.y -= 4 * sag * t * (1 - t); p.x += toCar * .1 * Math.sin(Math.PI * t) * (1 - Math.min(1, out)); });
    MeshBuilder.CreateTube('service-truck-hose', { path: this.hosePath, radius: .028, instance: this.hose });
  }

  dispose(): void { this.shadows = null; this.root.dispose(false, false); this.materials.forEach(m => m.dispose()); }
}
