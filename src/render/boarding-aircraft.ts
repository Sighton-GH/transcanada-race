import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import type { Vec3 } from '../world/geodesy';
import { batchRigMeshes } from './mesh-geometry';

/** Original, fictional cargo aircraft. Origin is on the apron under the cabin. */
export class BoardingAircraftVisual {
  readonly root: TransformNode;
  readonly meshes: Mesh[] = [];
  private readonly body: TransformNode;
  private readonly ramp: TransformNode;
  private readonly propellers: TransformNode[] = [];
  private readonly materials: StandardMaterial[] = [];

  constructor(scene: Scene) {
    this.root = new TransformNode('switchback-cargo', scene);
    this.body = new TransformNode('switchback-airframe', scene);
    this.body.parent = this.root;
    const material = (name: string, hex: string) => {
      const result = new StandardMaterial(name, scene);
      result.diffuseColor = Color3.FromHexString(hex);
      result.specularColor = new Color3(.17, .17, .17);
      this.materials.push(result);
      return result;
    };
    const paint = material('switchback-paint', '#DAD5BC');
    const blue = material('switchback-trim', '#193C47');
    const glass = material('switchback-glazing', '#183038');
    const orange = material('switchback-livery', '#DF7141');
    const dark = material('switchback-dark', '#22292B');
    const add = (mesh: Mesh, mat: StandardMaterial, x: number, y: number, z: number, parent = this.body) => {
      mesh.parent = parent; mesh.material = mat; mesh.isPickable = false;
      mesh.position.set(x, y, z);
      this.meshes.push(mesh);
      return mesh;
    };
    const box = (name: string, size: Vec3, position: Vec3, mat: StandardMaterial, parent = this.body) =>
      add(MeshBuilder.CreateBox(name, { width: size.x, height: size.y, depth: size.z }, scene),
        mat, position.x, position.y, position.z, parent);
    const shell = (name: string, diameterTop: number, diameterBottom: number, length: number,
      x: number, y: number, z: number, mat: StandardMaterial) => {
      const mesh = add(MeshBuilder.CreateCylinder(name, { height: length, diameterTop, diameterBottom, tessellation: 24 }, scene), mat, x, y, z);
      mesh.rotation.x = Math.PI / 2;
      return mesh;
    };
    shell('cargo-cabin', 3.6, 3.6, 10.4, 0, 2.75, 0, paint).scaling.z = .81;
    shell('tapered-nose', 1.15, 3.6, 3, 0, 2.75, 6.7, paint).scaling.z = .81;
    shell('rear-shell', 3.6, 2.6, 2.3, 0, 2.75, -6.35, blue).scaling.z = .81;
    const canopy = add(MeshBuilder.CreateSphere('cockpit-glazing', { diameter: 1, segments: 16 }, scene), glass, 0, 3.59, 6.2);
    canopy.scaling.set(2.96, 1.1, 2.5);
    box('upper-stabilizer', { x: 8.4, y: .15, z: 1.6 }, { x: 0, y: 5.95, z: -7.3 }, paint);
    for (const side of [-1, 1]) {
      const wing = box('swept-wing', { x: 9.65, y: .3, z: 2.9 }, { x: side * 5.95, y: 3.94, z: .8 }, paint);
      wing.rotation.y = side * .18; wing.rotation.z = side * .065;
      box('wingtip-livery', { x: .72, y: .32, z: 2.75 }, { x: side * 10.45, y: 4.2, z: 0 }, orange);
      const fin = box('tail-fin', { x: .16, y: 2.5, z: 1.8 }, { x: side * 3.1, y: 5.42, z: -7.25 }, blue);
      fin.rotation.x = -.32;
      shell('generator-nacelle', .75, 1.07, 2.85, side * 4.1, 3.78, 1.95, blue);
      const prop = new TransformNode('propeller-spin', scene);
      prop.parent = this.body; prop.position.set(side * 4.1, 3.78, 3.55);
      this.propellers.push(prop);
      for (let i = 0; i < 4; i++) {
        const angle = i * Math.PI / 2;
        const blade = box('propeller-blade', { x: .23, y: 1.3, z: .08 },
          { x: -Math.sin(angle) * .83, y: Math.cos(angle) * .83, z: 0 }, dark, prop);
        blade.rotation.z = angle;
      }
      box('landing-strut', { x: .18, y: 1.16, z: .19 }, { x: side * 1.37, y: 1.0, z: .26 }, blue);
      const tire = add(MeshBuilder.CreateCylinder('main-wheel', { height: .32, diameter: .86, tessellation: 16 }, scene), dark, side * 1.37, .43, .26);
      tire.rotation.z = Math.PI / 2;
      box('cargo-side-stripe', { x: .08, y: .25, z: 7.8 }, { x: side * 1.81, y: 2.66, z: 0 }, orange);
    }
    const noseWheel = add(MeshBuilder.CreateCylinder('nose-wheel', { height: .24, diameter: .7, tessellation: 16 }, scene), dark, 0, .35, 5);
    noseWheel.rotation.z = Math.PI / 2;
    box('nose-strut', { x: .15, y: 1.42, z: .15 }, { x: 0, y: .99, z: 5 }, paint);
    this.ramp = new TransformNode('rear-boarding-ramp', scene);
    this.ramp.parent = this.body;
    this.ramp.position.set(0, 1.52, -7.55);
    box('ramp-platform', { x: 2.32, y: .18, z: 4.1 }, { x: 0, y: 0, z: -2.05 }, blue, this.ramp);
    for (let i = 0; i < 6; i++) {
      box('ramp-tread', { x: 2.22, y: .04, z: .05 }, { x: 0, y: .1, z: -1 - i * .48 }, orange, this.ramp);
    }
    batchRigMeshes(this.meshes);
    for (const mesh of this.meshes) mesh.isPickable = false;
    this.setPose({ x: 0, y: 0, z: 0 }, 0, 0);
    this.root.setEnabled(false);
  }

  setPose(anchor: Vec3, heading: number, cinematicS: number): void {
    const seconds = Math.max(0, Math.min(12, cinematicS));
    this.root.position.set(anchor.x, anchor.y, anchor.z);
    this.root.rotation.y = heading;
    const close = Math.max(0, Math.min(1, (seconds - 2) / 3));
    this.ramp.rotation.x = -.36 + close * 1.89;
    const roll = Math.max(0, (seconds - 6) / 6);
    this.body.position.set(0, 8 * roll ** 3, 46 * roll ** 2);
    this.body.rotation.x = -.13 * roll;
    for (const prop of this.propellers) prop.rotation.z = seconds * (3 + seconds * 2);
  }

  dispose(): void {
    this.root.dispose(false);
    for (const material of this.materials) material.dispose();
  }
}
