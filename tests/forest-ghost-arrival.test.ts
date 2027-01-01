import { describe, expect, it } from 'vitest';
import { FAR_FRAGMENT, VERGE_FRAGMENT } from '../src/render/look/forest-shaders';

/**
 * At one sample per pixel (Minimum, Low, Medium, every phone) a tree used to arrive dot by dot: the share of a pixel
 * that had arrived was drawn as a stipple of separate dots with the ground showing between them, which reads as a
 * ghost tree standing in the woods. Such a tree now arrives whole at the middle of its band. Several samples a pixel
 * keep the soft edge, which is what the multisampled branch is for.
 */
const SHADERS: ReadonlyArray<readonly [string, string]> = [['the far forest', FAR_FRAGMENT], ['the verge', VERGE_FRAGMENT]];
/** The single-sample branch of the arrival, and the multisampled one it must not disturb. */
const SINGLE_SAMPLE = 'if(trDither>=trArrived){discard;}';
const MULTISAMPLED = 'if(treeEdge.x>.5){trEdge=trEdge*clamp(trArrived+(trDither-.5)*.25,0.,1.);';

describe('a tree coming in at one sample per pixel', () => {
  for (const [name, shader] of SHADERS) {
    it(`${name} arrives whole, not as a stipple of dots`, () => {
      expect(shader).toContain('if(treeEdge.x<.5){trArrived=step(.5,trArrived);}');
      // The quantisation is what the single-sample branch then reads: a share either has arrived or has not.
      expect(shader.indexOf('if(treeEdge.x<.5){trArrived=step(.5,trArrived);}')).toBeLessThan(shader.indexOf(SINGLE_SAMPLE));
    });

    it(`${name} keeps the soft edge where a pixel has several samples`, () => {
      expect(shader).toContain(MULTISAMPLED);
      // The multisampled branch is never quantised: only the single-sample share is stepped.
      expect(shader).not.toContain('if(treeEdge.x>.5){trArrived=step');
    });
  }
});
