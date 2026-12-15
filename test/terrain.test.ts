import { describe, expect, it } from 'vitest';
import { distanceOf } from '../src/sim/hill';
import { HILLS } from '../src/sim/hills';
import { designHill, autopilotDistance } from '../src/sim/design';
import { terrainHeight } from '../src/render/world';

describe.each(HILLS)('hill $id', (def) => {
  const D = designHill(def.spec);
  const { hill } = D;

  it('K and HS land at their distances, outrun within the FIS 88 m limit', () => {
    expect(distanceOf(hill.K.x, hill.K.z)).toBeCloseTo(def.spec.w, 0);
    expect(distanceOf(hill.L.x, hill.L.z)).toBeCloseTo(def.spec.hs, 0);
    // the 88 m limit is for normal and large hills; flying hills (HS 185+) are a class of their own
    if (def.spec.hs < 185) expect(hill.U.z).toBeGreaterThan(-88);
    expect(def.spec.betaP).toBeLessThanOrEqual(38);
  });

  it('a realistic takeoff speed lands the design jump on K, a perfect jump near HS', () => {
    expect(D.v0 * 3.6).toBeGreaterThan(80);
    expect(D.v0 * 3.6).toBeLessThan(def.spec.hs >= 185 ? 108 : 100);
    const best = autopilotDistance(hill, D.v0, 2.8, 29);
    expect(best).toBeGreaterThan(def.spec.w + 3);
    expect(best).toBeLessThan(def.spec.hs + 6);
  });

  it('terrain stays below the inrun track and the landing hill along the axis', () => {
    const flat = () => 0;
    for (const p of hill.inrun) expect(terrainHeight(hill, p.x, 0, flat, def.venue)).toBeLessThan(p.z - 2);
    for (const p of hill.landing) expect(terrainHeight(hill, p.x, 0, flat, def.venue)).toBeLessThan(p.z);
  });
});
