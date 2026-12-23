import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { keepGlassDepthPass } from '../src/render/glass-prepass';

const engines: NullEngine[] = [];
afterEach(() => { for (const engine of engines.splice(0)) engine.dispose(); });

async function glassScene(kept: boolean) {
  const engine = new NullEngine(); engines.push(engine);
  const scene = new Scene(engine), glass = new PBRMaterial('glass', scene), pane = MeshBuilder.CreateBox('pane', {}, scene);
  new FreeCamera('camera', new Vector3(0, 0, -5), scene).setTarget(Vector3.Zero());
  glass.alpha = .29; glass.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND; glass.needDepthPrePass = true; glass.environmentBRDFTexture = null; pane.material = glass;
  if (kept) keepGlassDepthPass(pane);
  /** Each draw: whether it wrote colour, the shader's features and the pass it was kept under. */
  const draws: { colour: boolean; defines: string }[] = [];
  /** How many times a shader had to be looked up again. */
  let checks = 0;
  const material = glass as unknown as { _prepareEffect(...args: unknown[]): unknown }, prepare = material._prepareEffect;
  material._prepareEffect = function (...args) { const effect = prepare.apply(this, args); if (effect) checks++; return effect; };
  const draw = engine.drawElementsType.bind(engine);
  engine.drawElementsType = (...args) => { draws.push({ colour: engine.getColorWrite(), defines: pane.subMeshes[0]!.effect!.defines }); return draw(...args); };
  const frame = () => { draws.length = 0; checks = 0; scene.render(); return { draws: [...draws], checks }; };
  frame(); await scene.whenReadyAsync();
  for (let i = 0; i < 3; i++) frame();
  return { engine, scene, frame };
}

describe('G16/G22 see-through glass', () => {
  it('draws depth, then colour, with the same shaders as Babylon alone', async () => {
    const before = (await glassScene(false)).frame(), after = (await glassScene(true)).frame();
    expect(after.draws.map(d => d.colour)).toEqual([false, true]);
    expect(after.draws).toEqual(before.draws);
    expect(after.draws[0]!.defines).toContain('DEPTHPREPASS');
    expect(after.draws[1]!.defines).not.toContain('DEPTHPREPASS');
  });
  it('keeps both shaders ready instead of rebuilding each one every frame', async () => {
    expect((await glassScene(false)).frame().checks).toBe(2);
    expect((await glassScene(true)).frame().checks).toBe(0);
  });
  it('leaves the pass the scene is drawing in as it was', async () => {
    const { engine, frame } = await glassScene(true), pass = engine.currentRenderPassId;
    frame();
    expect(engine.currentRenderPassId).toBe(pass);
  });
});
