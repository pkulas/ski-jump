import { describe, expect, it } from 'vitest';
import { PARK_CITY } from '../src/sim/hill';
import { designHill } from '../src/sim/design';
import { terrainHeight } from '../src/render/world';

describe('terrain', () => {
  it('stays below the inrun track and the landing hill along the axis', () => {
    const { hill } = designHill(PARK_CITY);
    const flat = () => 0;
    for (const p of hill.inrun) expect(terrainHeight(hill, p.x, 0, flat)).toBeLessThan(p.z - 2);
    for (const p of hill.landing) expect(terrainHeight(hill, p.x, 0, flat)).toBeLessThan(p.z);
  });
});
