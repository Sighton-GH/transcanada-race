import {CreatePlane} from '@babylonjs/core/Meshes/Builders/planeBuilder';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {Scene} from '@babylonjs/core/scene';
import {CarPalette} from './car-palette';
import {keepGlassDepthPass} from './glass-prepass';

/** A restored drive may start without a nearby car. Mirrors exclude the player's
 * windows, and distant traffic uses solid glass. Put a pane in the discarded
 * cockpit passes so both the depth and blended mirror pipelines are ready. */
export function trafficGlassSample(scene: Scene): Mesh | null {
  const glass = CarPalette.of(scene).glass;
  if (scene.meshes.some(mesh => mesh.material === glass && mesh.isVisible && mesh.isEnabled())) return null;
  const pane = CreatePlane('warm-traffic-glass', {size: .01}, scene);
  pane.material = glass;
  pane.receiveShadows = true;
  pane.isPickable = false;
  keepGlassDepthPass(pane);
  return pane;
}
