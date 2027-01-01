import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadJson, TREE_SPECIES as SCRIPT_SPECIES, validateVegetation, vegetationIsCurrent } from '../scripts/vegetation-stretches.mjs';
import { FOLIAGE_SPECIES } from '../src/render/coastal-foliage';
import { plantTileTrees, vergeEdgeM, treeInstances, trunkFor } from '../src/render/roadside-trees';
import { HOPE_HIGHWAY_1_VEGETATION as SPEC } from '../src/world/generated/hope-highway-1-vegetation';
import { planRoadsideTrees, plannedDensity, stretchAt, waterSpanAt } from '../src/world/roadside-vegetation';
import { WorldRoute, type RoutePackage } from '../src/world/route';
import type { SurfaceSampler } from '../src/world/surface-sampler';
import { TREE_SPECIES } from '../src/world/vegetation-spec';

const routeFile = loadJson('tools/vegetation/hope-highway-1.json').routeFile as string;
const routeJson = JSON.parse(readFileSync(routeFile, 'utf8')) as RoutePackage;
const BROADLEAF = new Set(FOLIAGE_SPECIES.filter(s => s.kind === 'broadleaf').map(s => s.key));

describe('vegetation file and generator', () => {
  it('generated module matches the JSON and the JSON is valid', () => {
    expect(vegetationIsCurrent()).toEqual({ ok: true, errors: [] });
  });
  it('uses the same species, in the same order, as the foliage cards', () => {
    expect([...TREE_SPECIES]).toEqual(FOLIAGE_SPECIES.map(s => s.key));
    expect([...SCRIPT_SPECIES]).toEqual([...TREE_SPECIES]);
  });
  it('rejects gaps, unknown profiles and species, and water spans away from bridges', () => {
    const spec = structuredClone(loadJson('tools/vegetation/hope-highway-1.json'));
    spec.stretches[3].fromM += 50;
    spec.stretches[4].left = 'jungle';
    spec.profiles['open-farmland'].layers[0].species.banyan = 3;
    spec.waterSpans.push({ fromM: 130000, toM: 130100, name: 'Dry field', halfWidthM: 200, evidence: 'test' });
    const errors = validateVegetation(spec, routeJson).join('\n');
    expect(errors).toMatch(/stretches\[3\]\.fromM/);
    expect(errors).toMatch(/unknown profile jungle/);
    expect(errors).toMatch(/unknown species banyan/);
    expect(errors).toMatch(/Dry field.*not under a bridge/);
  });
});

describe('planner', () => {
  it('is deterministic and independent of how the route is split into tiles', () => {
    const key = (t: { station: number; side: number; offsetM: number }) => `${t.station.toFixed(4)}:${t.side}:${t.offsetM.toFixed(4)}`;
    const whole = planRoadsideTrees(SPEC, 109_850, 111_430).map(key).sort();
    const split = [...planRoadsideTrees(SPEC, 109_850, 110_617), ...planRoadsideTrees(SPEC, 110_617, 111_430)].map(key).sort();
    expect(split).toEqual(whole);
    expect(planRoadsideTrees(SPEC, 109_850, 111_430).map(key).sort()).toEqual(whole);
  });

  it('varies repeated section-local tree graphics without moving a saved collision trunk or changing its size',()=>{
    const a=SPEC,b={...SPEC,routeId:'hwy1-hope-cache-creek-dev-v1'},c={...SPEC,routeId:'hwy1-cache-creek-kamloops-dev-v1'};
    const physical=(trees:ReturnType<typeof planRoadsideTrees>)=>trees.map(({yaw:_yaw,...t})=>t);
    const first=planRoadsideTrees(a,1000,1600),second=planRoadsideTrees(b,1000,1600),third=planRoadsideTrees(c,1000,1600);
    expect(first.length).toBeGreaterThan(100);
    expect(physical(second)).toEqual(physical(first));expect(physical(third)).toEqual(physical(first));
    expect(second.every((t,i)=>t.yaw!==first[i]!.yaw&&t.yaw!==third[i]!.yaw&&t.yaw>=0&&t.yaw<2*Math.PI)).toBe(true);
    const key=(t:typeof second[number])=>JSON.stringify(t);
    expect([...planRoadsideTrees(b,1000,1323),...planRoadsideTrees(b,1323,1600)].map(key).sort()).toEqual(second.map(key).sort());
    expect(planRoadsideTrees(b,1000,1600)).toEqual(second);
    // The actual renderer must change the foliage card while preserving the
    // visible trunk matrix and the cylinder used by the physics installer.
    const i=first.findIndex(t=>t.heightM>3),p={...first[i]!,x:10,y:20,z:30},q={...second[i]!,x:10,y:20,z:30};
    const [left]=treeInstances([p],2),[right]=treeInstances([q],2);
    expect(left!.trunk).toEqual(right!.trunk);expect(left!.leaves).not.toEqual(right!.leaves);
    const {source:_old,...oldTrunk}=trunkFor(p)!,{source:_new,...newTrunk}=trunkFor(q)!;
    expect(oldTrunk).toEqual(newTrunk);
  });

  const density = (from: number, to: number) => ({ left: plannedDensity(SPEC, from, to, -1), right: plannedDensity(SPEC, from, to, 1) });
  const share = (from: number, to: number, test: (key: string) => boolean) => {
    const trees = planRoadsideTrees(SPEC, from, to);
    return trees.filter(t => test(t.species)).length / trees.length;
  };
  it('keeps the original forest density where the road runs through forest', () => {
    // The original game planted about 350 trees per km per side before ground checks.
    for (const [from, to] of [[1000, 9000], [135_000, 147_000], [157_000, 160_000]] as const) {
      const d = density(from, to);
      expect(d.left).toBeGreaterThan(300); expect(d.right).toBeGreaterThan(300);
    }
    expect(share(1000, 9000, key => !BROADLEAF.has(key))).toBeGreaterThan(.75);
  });
  it('thins planting through towns and suburbs, and leaves the farmland mostly open', () => {
    const urban = density(28_000, 32_000), suburb = density(53_000, 64_000), farm = density(109_000, 127_000), prairie = density(100_500, 108_000);
    for (const d of [urban, suburb]) { expect(d.left).toBeGreaterThan(120); expect(d.left).toBeLessThan(260); }
    expect(farm.left).toBeLessThan(110); expect(farm.right).toBeLessThan(110); expect(farm.left).toBeGreaterThan(40);
    expect(prairie.left).toBeLessThan(45); expect(prairie.right).toBeLessThan(45);
  });
  it('plants mostly broadleaf trees in the Fraser Valley suburbs and farmland', () => {
    expect(share(53_000, 64_000, key => BROADLEAF.has(key))).toBeGreaterThan(.5);
    expect(share(109_000, 127_000, key => BROADLEAF.has(key))).toBeGreaterThan(.5);
  });
  it('keeps the riverbank strip narrow beside the Fraser near Peters Road', () => {
    expect(stretchAt(SPEC, 150_000).left).toBe('fraser-riverbank');
    const left = planRoadsideTrees(SPEC, 148_500, 155_500).filter(t => t.side < 0);
    expect(Math.max(...left.map(t => t.offsetM))).toBeLessThanOrEqual(40);
  });
});

describe('placement on the ground', () => {
  const route = new WorldRoute(routeJson);
  /** Ground that follows the road profile (or a valley floor `drop` metres below it). */
  const ground = (drop = 0) => ({
    sample: (x: number, z: number) => {
      const p = route.project(x, z, undefined, 400);
      return { height: route.sample(p.chainage).y - drop, normal: { x: 0, y: 1, z: 0 }, surfaceIndex: 0, triangleIndex: 0, barycentric: [1, 0, 0] as const };
    },
  }) as unknown as SurfaceSampler;
  const plant = (from: number, to: number, drop = 0) => {
    const drops: Record<string, number> = {};
    const trees = plantTileTrees({ route, spec: SPEC, sampler: ground(drop), anchor: { x: 0, y: 0, z: 0 }, interval: [from, to], cardsPerTree: 3, drops });
    return { trees, drops };
  };

  it('never stands a tree on the pavement or verge of either carriageway', () => {
    for (const [from, to] of [[1000, 3000], [29_000, 31_000], [118_000, 121_000], [139_000, 141_000]] as const) {
      const { trees } = plant(from, to);
      expect(trees.length).toBeGreaterThan(50);
      for (const t of trees) {
        const p = route.project(t.x, t.z, (from + to) / 2, 600);
        expect(p.distance).toBeGreaterThanOrEqual(vergeEdgeM(route, p.chainage, p.sample.width, p.lateral < 0 ? -1 : 1) - 1e-6);
      }
    }
  });
  it('drops trees in the river under the Port Mann Bridge but not the trees on its banks', () => {
    const { trees, drops } = plant(44_000, 47_200);
    expect(drops.water ?? 0).toBeGreaterThan(50);
    for (const t of trees) {
      const p = route.project(t.x, t.z, 45_500, 2000);
      expect(waterSpanAt(SPEC, p.chainage, p.lateral)).toBeUndefined();
    }
    expect(trees.some(t => route.project(t.x, t.z, 44_300, 600).chainage < 45_000)).toBe(true);
    expect(trees.some(t => route.project(t.x, t.z, 46_500, 600).chainage > 46_150)).toBe(true);
  });
  it('replaces the blanket bridge gap: a dry short bridge keeps trees below its deck and drops those that would reach it', () => {
    // km 144.8, Popkum forest: a 53 m bridge with no modelled water under it.
    const level = plant(144_500, 145_100), valley = plant(144_500, 145_100, 45);
    expect(level.drops.deck ?? 0).toBeGreaterThan(0);
    const near = (list: typeof level.trees) => list.filter(t => { const p = route.project(t.x, t.z, 144_810, 400); return p.chainage > 144_784 && p.chainage < 144_837 && p.distance < 60; }).length;
    expect(near(valley.trees)).toBeGreaterThan(near(level.trees));
    expect(valley.drops.deck ?? 0).toBeLessThan(level.drops.deck!);
  });
});
