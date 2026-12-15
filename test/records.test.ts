import { describe, expect, it } from 'vitest';
import { Records, windBand, JumpRecord } from '../src/game/records';

function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}
const rec = (o: Partial<JumpRecord>): JumpRecord => ({ hill: 'a', gate: 10, wind: 0, distance: 120, points: 60, landing: 'telemark', date: '2026-12-15 10:00', ...o });

describe('records', () => {
  it('wind bands: calm is within ±0.5 m/s', () => {
    expect(windBand(0.4).id).toBe('calm');
    expect(windBand(-0.5).id).toBe('calm');
    expect(windBand(-0.6).id).toBe('tail');
    expect(windBand(0.5).id).toBe('head');
    expect(windBand(2.2).id).toBe('head2');
    expect(windBand(-3).id).toBe('tail2');
  });

  it('ranks per hill, gate and wind band, and persists', () => {
    const st = mem();
    const r = new Records(st);
    const cfg = { hill: 'a', gate: 10, wind: 'calm' };
    expect(r.add(rec({ distance: 120 }), cfg)).toBe(1);
    expect(r.add(rec({ distance: 118 }), cfg)).toBe(2);
    expect(r.add(rec({ distance: 125, wind: 1.2 }), cfg)).toBe(0); // another band: not in this filter
    expect(r.add(rec({ distance: 130, gate: 12 }), { hill: 'a', gate: 12, wind: 'calm' })).toBe(1);
    expect(r.best(cfg)!.distance).toBe(120);
    expect(r.best({ hill: 'a' })!.distance).toBe(130);
    expect(r.top({ hill: 'a', wind: 'head' }).map((x) => x.distance)).toEqual([125]);
    expect(new Records(st).all()).toHaveLength(4);
  });
});
